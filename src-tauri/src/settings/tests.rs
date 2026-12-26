use super::*;
use std::sync::{Arc, Barrier};

fn setup() -> (tempfile::TempDir, SettingsStore) {
    let dir = tempfile::tempdir().unwrap();
    let store = SettingsStore::open(dir.path()).unwrap();
    (dir, store)
}

#[test]
fn portable_paths_and_default_settings() {
    let (dir, store) = setup();
    assert_eq!(store.webview_path(), dir.path().join("data/webview2"));
    assert!(store.webview_path().is_dir());
    let initial = store.load().unwrap();
    assert!(initial.playback.auto_match_bpm);
    assert_eq!(initial.theme_mode, ThemeMode::System);
    let text = fs::read_to_string(dir.path().join("data/settings.jsonc")).unwrap();
    assert!(text.contains("//"));
    assert!(text.contains(r#""themeMode": "system""#));
    store.set_auto_match(false).unwrap();
    assert!(!store.load().unwrap().playback.auto_match_bpm);
}

#[test]
fn theme_round_trips_without_rewriting_legacy_settings_on_load() {
    let (dir, store) = setup();
    let path = dir.path().join("data/settings.jsonc");
    let original = r#"{
      "schemaVersion": 1,
      // 保留旧版偏好
      "playback": {"autoMatchBpm": false},
      "window": {"width": 900},
      "extra": "keep"
    }"#;
    fs::write(&path, original).unwrap();
    assert_eq!(store.load().unwrap().theme_mode, ThemeMode::System);
    assert_eq!(fs::read_to_string(&path).unwrap(), original);
    for mode in [ThemeMode::Light, ThemeMode::Dark, ThemeMode::System] {
        store.set_theme_mode(mode).unwrap();
        let loaded = store.load().unwrap();
        assert_eq!(loaded.theme_mode, mode);
        assert!(!loaded.playback.auto_match_bpm);
        assert_eq!(loaded.window.width, Some(900.));
        let text = fs::read_to_string(&path).unwrap();
        assert!(text.contains("// 保留旧版偏好"));
        assert!(text.contains(r#""extra": "keep""#));
    }
}

#[test]
fn preserves_comments_unknown_fields_and_migrates_unversioned_file() {
    let (dir, store) = setup();
    let path = dir.path().join("data/settings.jsonc");
    let original = r#"{
      // 兼容未指定版本的设置
      "playback": {"autoMatchBpm": /* 注释 */ false, "futureOption": 0.53},
      "window": {"futureWindow": "keep"},
      "resource": "https://example.org/a"
    }"#;
    fs::write(&path, original).unwrap();
    assert!(!store.load().unwrap().playback.auto_match_bpm);
    store.set_auto_match(true).unwrap();
    store
        .save_window(Geometry {
            width: Some(900.),
            ..Default::default()
        })
        .unwrap();
    let after = fs::read_to_string(&path).unwrap();
    for expected in [
        "// 兼容",
        "/* 注释 */",
        "futureOption",
        "0.53",
        "futureWindow",
        "https://example.org/a",
    ] {
        assert!(after.contains(expected), "{after}");
    }
    let loaded = store.load().unwrap();
    assert_eq!(loaded.schema_version, 1);
    assert_eq!(loaded.window.width, Some(900.));
    assert!(loaded.playback.auto_match_bpm);
}

#[test]
fn preserves_damaged_or_unsupported_file() {
    let (dir, store) = setup();
    let path = dir.path().join("data/settings.jsonc");
    for invalid in [
        "{",
        "",
        r#"{"schemaVersion":2}"#,
        r#"{"playback":{"autoMatchBpm":"bad"}}"#,
        r#"{"themeMode":"sepia"}"#,
        r#"{"window":42}"#,
    ] {
        fs::write(&path, invalid).unwrap();
        assert!(store.load().is_err());
        assert!(store.set_auto_match(true).is_err());
        assert!(store.set_theme_mode(ThemeMode::Dark).is_err());
        assert!(store.save_window(Geometry::default()).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), invalid);
    }
}

#[test]
fn competing_writers_merge_independent_fields() {
    let (dir, store) = setup();
    let second = SettingsStore::open(dir.path()).unwrap();
    let barrier = Arc::new(Barrier::new(2));
    let signal = barrier.clone();
    let writer = std::thread::spawn(move || {
        signal.wait();
        second.set_auto_match(false).unwrap();
    });
    barrier.wait();
    store
        .save_window(Geometry {
            width: Some(727.),
            height: Some(520.),
            ..Default::default()
        })
        .unwrap();
    writer.join().unwrap();
    let loaded = store.load().unwrap();
    assert_eq!(loaded.window.height, Some(520.));
    assert!(!loaded.playback.auto_match_bpm);
}

#[test]
fn locked_destination_preserves_original_and_removes_temporary() {
    use std::os::windows::fs::OpenOptionsExt;
    let (dir, store) = setup();
    store.load().unwrap();
    let path = dir.path().join("data/settings.jsonc");
    let _handle = File::options()
        .read(true)
        .share_mode(1)
        .open(&path)
        .unwrap();
    assert!(store.set_auto_match(false).is_err());
    assert!(store.load().unwrap().playback.auto_match_bpm);
    assert_eq!(fs::read_dir(dir.path().join("data")).unwrap().count(), 3);
}
