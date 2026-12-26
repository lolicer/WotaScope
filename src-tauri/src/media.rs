use std::{
    collections::HashMap,
    ffi::OsString,
    fs::File,
    io::{self, Read, Seek, SeekFrom},
    os::windows::ffi::OsStringExt,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::SystemTime,
};
use tauri::{async_runtime::spawn_blocking, ipc::Response, State, WebviewWindow};
use tokio::sync::Semaphore;
use uuid::Uuid;
use windows::{
    core::{w, HRESULT},
    Win32::{
        Foundation::{ERROR_CANCELLED, HWND},
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER,
            COINIT_APARTMENTTHREADED,
        },
        UI::Shell::{
            Common::COMDLG_FILTERSPEC, FileOpenDialog, IFileOpenDialog, FOS_ALLOWMULTISELECT,
            FOS_DONTADDTORECENT, FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM, FOS_NOCHANGEDIR,
            SIGDN_FILESYSPATH,
        },
    },
};

#[cfg(test)]
mod tests;

const MAX_VIDEOS: usize = 9;
const MAX_READ: usize = 8 * 1024 * 1024;
static READ_SLOTS: Semaphore = Semaphore::const_new(8);
static DIALOG: Semaphore = Semaphore::const_new(1);

#[derive(serde::Serialize)]
pub struct MediaInfo {
    id: String,
    name: String,
    size: u64,
}

// 每次用户选择都授予独立的只读资源。前端不传入路径，移除一份也不影响同一文件的其他实例。
struct Source {
    file: Mutex<File>,
    size: u64,
    modified: SystemTime,
}

impl Source {
    fn open(path: &Path) -> io::Result<Self> {
        let file = File::open(path)?;
        let meta = file.metadata()?;
        if !meta.is_file() || meta.len() > (1u64 << 53) - 1 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "文件类型或长度无效",
            ));
        }
        Ok(Self {
            file: Mutex::new(file),
            size: meta.len(),
            modified: meta.modified()?,
        })
    }

    fn read(&self, offset: u64, length: usize) -> io::Result<Vec<u8>> {
        if length > MAX_READ || offset > self.size || length as u64 > self.size - offset {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "读取区间越界"));
        }
        let mut file = self
            .file
            .lock()
            .map_err(|_| io::Error::other("读取锁不可用"))?;
        let meta = file.metadata()?;
        if meta.len() != self.size || meta.modified()? != self.modified {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "文件已发生变化"));
        }
        let mut data = vec![0; length];
        file.seek(SeekFrom::Start(offset))?;
        file.read_exact(&mut data)?;
        Ok(data)
    }
}

struct Grant {
    owner: String,
    source: Arc<Source>,
}

#[derive(Default)]
pub struct Sources(Mutex<HashMap<String, Grant>>);

impl Sources {
    fn register(
        &self,
        owner: &str,
        paths: Vec<PathBuf>,
        limit: usize,
    ) -> Result<Vec<MediaInfo>, String> {
        let mut opened = Vec::new();
        let mut last_error = None;
        for path in paths.into_iter().take(limit.min(MAX_VIDEOS)) {
            match Source::open(&path) {
                Ok(source) => {
                    let name = path
                        .file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .into_owned();
                    opened.push((name, source));
                }
                Err(err) => last_error = Some(err.to_string()),
            }
        }
        if opened.is_empty() {
            if let Some(err) = last_error {
                return Err(err);
            }
        }

        let mut grants = self.0.lock().map_err(|_| "媒体列表不可用")?;
        let available = MAX_VIDEOS.saturating_sub(grants.len());
        let mut infos = Vec::new();
        for (name, source) in opened.into_iter().take(available) {
            let id = Uuid::new_v4().to_string();
            infos.push(MediaInfo {
                id: id.clone(),
                name,
                size: source.size,
            });
            grants.insert(
                id,
                Grant {
                    owner: owner.into(),
                    source: Arc::new(source),
                },
            );
        }
        Ok(infos)
    }

    fn source(&self, owner: &str, id: &str) -> Result<Arc<Source>, String> {
        self.0
            .lock()
            .map_err(|_| "媒体列表不可用")?
            .get(id)
            .filter(|g| g.owner == owner)
            .map(|g| g.source.clone())
            .ok_or_else(|| "视频已关闭或不可访问".into())
    }

    fn close(&self, owner: &str, id: &str) -> Result<(), String> {
        let mut grants = self.0.lock().map_err(|_| "媒体列表不可用")?;
        if grants.get(id).is_some_and(|g| g.owner != owner) {
            return Err("不可访问其他窗口的视频".into());
        }
        grants.remove(id);
        Ok(())
    }
}

fn select_files(owner: isize, limit: usize) -> windows::core::Result<Vec<PathBuf>> {
    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            // SAFETY: 仅由本线程在 CoInitializeEx 成功后创建。所有 COM 对象先于它释放。
            unsafe { CoUninitialize() }
        }
    }

    // SAFETY: owner 来自命令调用窗口的 HWND，整个 COM 会话在同一阻塞线程内完成。
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
        let _apartment = Apartment;
        let dialog: IFileOpenDialog =
            CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
        dialog.SetOptions(
            dialog.GetOptions()?
                | FOS_FORCEFILESYSTEM
                | FOS_FILEMUSTEXIST
                | FOS_ALLOWMULTISELECT
                | FOS_NOCHANGEDIR
                | FOS_DONTADDTORECENT,
        )?;
        dialog.SetFileTypes(&[COMDLG_FILTERSPEC {
            pszName: w!("视频"),
            pszSpec: w!("*.mp4;*.avi;*.mkv;*.flv;*.mov;*.wmv"),
        }])?;
        if let Err(err) = dialog.Show(Some(HWND(owner as _))) {
            if err.code() == HRESULT::from_win32(ERROR_CANCELLED.0) {
                return Ok(vec![]);
            }
            return Err(err);
        }

        let items = dialog.GetResults()?;
        let mut paths = Vec::new();
        for i in 0..items.GetCount()?.min(limit as u32) {
            let item = items.GetItemAt(i)?;
            let raw = item.GetDisplayName(SIGDN_FILESYSPATH)?;
            let path = OsString::from_wide(raw.as_wide());
            CoTaskMemFree(Some(raw.0.cast()));
            paths.push(PathBuf::from(path));
        }
        Ok(paths)
    }
}

#[tauri::command]
pub async fn open_media(window: WebviewWindow, limit: usize) -> Result<Vec<MediaInfo>, String> {
    use tauri::Manager;
    let limit = limit.min(MAX_VIDEOS);
    if limit == 0 {
        return Ok(vec![]);
    }
    let guard = DIALOG.try_acquire().map_err(|_| "已有文件选择窗口")?;
    let owner = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
    spawn_blocking(move || {
        let _guard = guard;
        let paths = select_files(owner, limit).map_err(|e| e.to_string())?;
        window
            .state::<Sources>()
            .register(window.label(), paths, limit)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn read_range(
    window: WebviewWindow,
    sources: State<'_, Sources>,
    id: String,
    offset: u64,
    length: usize,
) -> Result<Response, String> {
    let slot = READ_SLOTS.acquire().await.map_err(|e| e.to_string())?;
    let source = sources.source(window.label(), &id)?;
    spawn_blocking(move || {
        let _slot = slot;
        source
            .read(offset, length)
            .map(Response::new)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn close_media(
    window: WebviewWindow,
    sources: State<'_, Sources>,
    id: String,
) -> Result<(), String> {
    sources.close(window.label(), &id)
}
