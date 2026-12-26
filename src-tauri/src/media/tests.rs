use super::*;
use std::fs;
use std::io::Write;
use tempfile::tempdir;

#[test]
fn duplicate_paths_are_independent_and_have_no_sidecars() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("荧光 棒.mp4");
    fs::write(&path, b"0123456789").unwrap();
    let store = Sources::default();
    let files = store
        .register("main", vec![path.clone(), path.clone()], 9)
        .unwrap();
    assert_eq!(files.len(), 2);
    assert_eq!(files[0].name, "荧光 棒.mp4");
    assert_ne!(files[0].id, files[1].id);
    assert!(store.close("foreign", &files[0].id).is_err());
    assert!(store.source("foreign", &files[0].id).is_err());
    store.close("main", &files[0].id).unwrap();
    assert!(store.source("main", &files[0].id).is_err());
    let source = store.source("main", &files[1].id).unwrap();
    assert_eq!(source.read(2, 5).unwrap(), b"23456");
    drop(source);
    store.close("main", &files[1].id).unwrap();
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    fs::rename(&path, dir.path().join("new.mp4")).unwrap();
}

#[test]
fn validates_range_and_detects_external_changes() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("sample.mp4");
    fs::write(&path, b"abc").unwrap();
    let f = Source::open(&path).unwrap();
    assert!(f.read(0, MAX_READ + 1).is_err());
    assert!(f.read(0, 4).is_err());
    assert!(f.read(u64::MAX, 1).is_err());
    assert!(f.read(3, 0).unwrap().is_empty());
    assert_eq!(f.read(2, 1).unwrap(), b"c");
    fs::write(path, b"ab").unwrap();
    assert!(f.read(0, 1).is_err());
}

#[test]
fn big_offsets_are_not_truncated() {
    use std::io::{Seek, SeekFrom};
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::{
        Foundation::HANDLE,
        System::{Ioctl::FSCTL_SET_SPARSE, IO::DeviceIoControl},
    };
    let dir = tempdir().unwrap();
    let path = dir.path().join("large.mov");
    let mut f = File::create(&path).unwrap();
    let mut bytes = 0;
    // SAFETY: 句柄仅用于当前测试文件，先标记为稀疏文件避免实际写入 4 GiB。
    unsafe {
        DeviceIoControl(
            HANDLE(f.as_raw_handle()),
            FSCTL_SET_SPARSE,
            None,
            0,
            None,
            0,
            Some(&mut bytes),
            None,
        )
    }
    .unwrap();
    let offset = (1u64 << 32) + 23;
    f.seek(SeekFrom::Start(offset)).unwrap();
    f.write_all(b"tail").unwrap();
    drop(f);
    let source = Source::open(&path).unwrap();
    assert_eq!(source.size, offset + 4);
    assert_eq!(source.read(offset, 4).unwrap(), b"tail");
}

#[test]
fn limits_are_enforced_and_partial_failure_does_not_leave_unowned_handles() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("sample");
    fs::write(&path, b"abc").unwrap();
    let store = Sources::default();
    let missing = dir.path().join("gone");
    let first = store
        .register("main", vec![missing, path.clone()], 2)
        .unwrap();
    assert_eq!(first.len(), 1);
    let batch = store.register("main", vec![path.clone(); 14], 9).unwrap();
    assert_eq!(batch.len(), 8);
    assert!(store.register("main", vec![path], 1).unwrap().is_empty());
}
