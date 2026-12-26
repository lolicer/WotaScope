mod media;
mod settings;
mod shell;
use settings::{SettingsStore, ThemeMode};
use tauri::Manager;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Preferences {
    auto_match_bpm: bool,
    theme_mode: ThemeMode,
}

#[tauri::command]
fn get_settings(store: tauri::State<'_, SettingsStore>) -> Preferences {
    let settings = store.load().unwrap_or_default();
    Preferences {
        auto_match_bpm: settings.playback.auto_match_bpm,
        theme_mode: settings.theme_mode,
    }
}

#[tauri::command]
fn set_theme_mode(store: tauri::State<'_, SettingsStore>, mode: ThemeMode) -> Result<(), String> {
    store.set_theme_mode(mode).map_err(|err| err.to_string())
}

#[tauri::command]
fn set_auto_match_bpm(store: tauri::State<'_, SettingsStore>, enabled: bool) -> Result<(), String> {
    store.set_auto_match(enabled).map_err(|err| err.to_string())
}

pub fn run() {
    tauri::Builder::default()
        .manage(media::Sources::default())
        .setup(|app| {
            let exe = std::env::current_exe()?;
            let root = exe.parent().ok_or("无法定位安装目录")?;
            let store = match SettingsStore::open(root) {
                Ok(store) => store,
                Err(err) if err.kind() == std::io::ErrorKind::PermissionDenied => {
                    let fallback = app.path().app_local_data_dir()?;
                    eprintln!("安装目录不可写，改用 {} ({err})", fallback.display());
                    SettingsStore::open(&fallback)?
                }
                Err(err) => return Err(err.into()),
            };
            let state = store.load().unwrap_or_else(|err| {
                eprintln!("保留原设置文件，使用默认值 ({err})");
                Default::default()
            });
            let profile = store.webview_path();
            app.manage(store);
            shell::create(app, profile, state.window)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            set_theme_mode,
            set_auto_match_bpm,
            shell::text_scale,
            media::open_media,
            media::read_range,
            media::close_media
        ])
        .run(tauri::generate_context!())
        .expect("WotaScope 启动失败");
}
