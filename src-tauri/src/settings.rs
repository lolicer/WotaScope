use jsonc_parser::{
    cst::{CstInputValue, CstObject, CstRootNode},
    parse_to_serde_value, ParseOptions,
};
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File},
    io::{self, Write},
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
};
use tempfile::NamedTempFile;

#[cfg(test)]
mod tests;

// 宽、高为逻辑尺寸；位置为 Windows 虚拟桌面的物理坐标。
#[derive(Clone, Copy, Default, Debug, Deserialize, PartialEq)]
#[serde(default)]
pub struct Geometry {
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub maximized: bool,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    #[default]
    System,
    Light,
    Dark,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Playback {
    pub auto_match_bpm: bool,
}

impl Default for Playback {
    fn default() -> Self {
        Self {
            auto_match_bpm: true,
        }
    }
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    schema_version: u32,
    pub theme_mode: ThemeMode,
    pub playback: Playback,
    pub window: Geometry,
}

const DEFAULTS: &str = r#"{
  "schemaVersion": 1,
  // 主题模式：system、light、dark
  "themeMode": "system",
  // 是否根据主视频的 BPM 自动匹配播放速度
  "playback": {
    "autoMatchBpm": true
  },
  // 窗口关闭时保存正常尺寸和位置
  "window": {}
}
"#;

const OPTIONS: ParseOptions = ParseOptions {
    allow_comments: true,
    allow_trailing_commas: true,
    allow_missing_commas: false,
    allow_loose_object_property_names: false,
    allow_single_quoted_strings: false,
    allow_hexadecimal_numbers: false,
    allow_unary_plus_numbers: false,
    allow_bare_decimal_point_numbers: false,
    allow_non_finite_numbers: false,
    allow_extended_string_escapes: false,
};

fn parse(text: &str) -> io::Result<Settings> {
    let settings: Settings = parse_to_serde_value(text, &OPTIONS)
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e.to_string()))?;
    if settings.schema_version > 1 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "设置文件版本过高",
        ));
    }
    Ok(settings)
}

fn check_path(path: &Path) -> io::Result<()> {
    match path.symlink_metadata() {
        Ok(meta) if meta.file_attributes() & 0x400 != 0 => Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "数据目录内存在重解析点",
        )),
        Ok(_) => Ok(()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e),
    }
}

fn set(object: &CstObject, key: &str, value: impl Into<CstInputValue>) {
    if let Some(property) = object.get(key) {
        property.set_value(value.into());
    } else {
        object.append(key, value.into());
    }
}

enum Change {
    Load,
    Theme(ThemeMode),
    AutoMatch(bool),
    Window(Geometry),
}

pub struct SettingsStore {
    dir: PathBuf,
}

impl SettingsStore {
    pub fn open(root: &Path) -> io::Result<Self> {
        let store = Self {
            dir: root.join("data"),
        };
        for dir in [&store.dir, &store.webview_path()] {
            check_path(dir)?;
            fs::create_dir_all(dir)?;
            // 目录可能已存在但当前用户无写权限。
            NamedTempFile::new_in(dir)?.close()?;
        }
        Ok(store)
    }

    pub fn webview_path(&self) -> PathBuf {
        self.dir.join("webview2")
    }

    pub fn load(&self) -> io::Result<Settings> {
        self.transaction(Change::Load)
    }

    pub fn save_window(&self, geometry: Geometry) -> io::Result<()> {
        self.transaction(Change::Window(geometry)).map(|_| ())
    }

    pub fn set_auto_match(&self, enabled: bool) -> io::Result<()> {
        self.transaction(Change::AutoMatch(enabled)).map(|_| ())
    }

    pub fn set_theme_mode(&self, mode: ThemeMode) -> io::Result<()> {
        self.transaction(Change::Theme(mode)).map(|_| ())
    }

    fn transaction(&self, change: Change) -> io::Result<Settings> {
        check_path(&self.dir)?;
        // 锁独立于可替换的 JSONC，避免不同实例锁在不同版本的文件上。
        let lock_path = self.dir.join("settings.lock");
        check_path(&lock_path)?;
        let guard = File::options()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(lock_path)?;
        guard.lock()?;

        let path = self.dir.join("settings.jsonc");
        check_path(&path)?;
        let original = match fs::read_to_string(&path) {
            Ok(s) => Some(s),
            Err(e) if e.kind() == io::ErrorKind::NotFound => None,
            Err(e) => return Err(e),
        };
        let raw = original.as_deref().unwrap_or(DEFAULTS);
        let text = raw.trim_start_matches('\u{feff}');
        let current = parse(text)?;
        if matches!(change, Change::Load) && current.schema_version == 1 && original.is_some() {
            return Ok(current);
        }

        // 只编辑已知节点，原有注释、格式和第三方字段一起保留。
        let root = CstRootNode::parse(text, &OPTIONS)
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e.to_string()))?;
        let obj = root
            .object_value()
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "设置须为 JSON 对象"))?;
        if current.schema_version == 0 {
            set(&obj, "schemaVersion", 1);
        }
        match change {
            Change::Load => {}
            Change::Theme(mode) => {
                let value = match mode {
                    ThemeMode::System => "system",
                    ThemeMode::Light => "light",
                    ThemeMode::Dark => "dark",
                };
                set(&obj, "themeMode", value);
            }
            Change::AutoMatch(enabled) => {
                let playback = obj.object_value_or_set("playback");
                set(&playback, "autoMatchBpm", enabled);
            }
            Change::Window(g) => {
                let window = obj.object_value_or_set("window");
                if let Some(x) = g.x {
                    set(&window, "x", x);
                }
                if let Some(y) = g.y {
                    set(&window, "y", y);
                }
                if let Some(width) = g.width {
                    set(&window, "width", width);
                }
                if let Some(height) = g.height {
                    set(&window, "height", height);
                }
                set(&window, "maximized", g.maximized);
            }
        }
        let updated = root.to_string();
        let settings = parse(&updated)?;
        if original.is_none() || text != updated {
            let mut tmp = NamedTempFile::new_in(&self.dir)?;
            if raw.starts_with('\u{feff}') {
                tmp.write_all("\u{feff}".as_bytes())?;
            }
            tmp.write_all(updated.as_bytes())?;
            tmp.as_file().sync_all()?;
            tmp.persist(path)?;
        }
        Ok(settings)
    }
}
