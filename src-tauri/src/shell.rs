use crate::settings::{Geometry, SettingsStore};
use std::path::PathBuf;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    webview::{Color, NewWindowResponse},
    App, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetWindowPlacement, SW_SHOWMAXIMIZED, WINDOWPLACEMENT, WPF_RESTORETOMAXIMIZED,
};

#[tauri::command]
pub fn text_scale() -> f64 {
    windows::UI::ViewManagement::UISettings::new()
        .and_then(|settings| settings.TextScaleFactor())
        .unwrap_or(1.0)
}

fn tray(app: &App) -> tauri::Result<()> {
    let exit = MenuItem::with_id(app, "exit", "Exit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&exit])?;
    let mut builder = TrayIconBuilder::new().tooltip("WotaScope").menu(&menu);
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder
        .on_menu_event(|app, event| {
            if event.id.as_ref() == "exit" {
                if let Some(main) = app.get_webview_window("main") {
                    let _ = main.close();
                }
            }
        })
        .build(app)?;
    Ok(())
}
fn axis(
    origin: i32,
    span: u32,
    dpi: f64,
    saved_origin: Option<i32>,
    logical: Option<f64>,
) -> (i32, u32) {
    // 避免启动时恢复成几乎不可见的窗口，界面挂载后再按控件尺寸计算最小值。
    let min_start = (span as f64 * 0.4 / dpi).min(160.);
    let previous = logical.filter(|n| n.is_finite() && *n >= min_start);
    let size = previous
        .map(|n| n * dpi)
        .unwrap_or(span as f64 * 0.8)
        .round()
        .clamp(1., span.max(1) as f64) as u32;
    let available = span.saturating_sub(size) as i32;
    let pos = saved_origin
        .filter(|&v| previous.is_some() && v >= origin && v <= origin.saturating_add(available))
        .unwrap_or(origin + available / 2);
    (pos, size)
}

fn target_monitor(app: &App, saved: Geometry) -> tauri::Result<Option<Monitor>> {
    if let (Some(x), Some(y)) = (saved.x, saved.y) {
        if let Some(monitor) = app.monitor_from_point(x.into(), y.into())? {
            return Ok(Some(monitor));
        }
    }
    app.primary_monitor()
}

// Windows 在最大化、最小化期间仍保存正常窗口矩形，避免把最大化尺寸写回设置。
fn normal_placement(window: &WebviewWindow) -> Option<Geometry> {
    let mut p = WINDOWPLACEMENT {
        length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
        ..Default::default()
    };
    let hwnd = window.hwnd().ok()?;
    // SAFETY: 在窗口关闭请求中读取仍有效的句柄，p 为尺寸已初始化的输出缓冲区。
    unsafe { GetWindowPlacement(hwnd, &mut p) }.ok()?;
    let m = window.current_monitor().ok()??;
    let r = p.rcNormalPosition;
    let dpi = m.scale_factor();
    let area = m.work_area();
    // rcNormalPosition 相对工作区，设置中使用虚拟桌面坐标。
    Some(Geometry {
        width: Some(f64::from(r.right - r.left) / dpi),
        height: Some(f64::from(r.bottom - r.top) / dpi),
        x: Some(r.left + area.position.x - m.position().x),
        y: Some(r.top + area.position.y - m.position().y),
        maximized: p.showCmd == SW_SHOWMAXIMIZED.0 as u32
            || p.flags.contains(WPF_RESTORETOMAXIMIZED),
    })
}

pub fn create(app: &App, profile: PathBuf, saved: Geometry) -> tauri::Result<()> {
    let dev = if tauri::is_dev() {
        app.config().build.dev_url.clone()
    } else {
        None
    };
    // 首个 WebView 创建之前就指定 profile，避免提前生成默认 AppData 目录。
    let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
        .title("WotaScope")
        .data_directory(profile)
        .decorations(false)
        .shadow(false)
        .visible(false)
        .background_color(Color(30, 31, 34, 255))
        .on_navigation(move |url| match &dev {
            Some(local) => url.origin() == local.origin(),
            None => {
                url.scheme() == "http"
                    && url.host_str() == Some("tauri.localhost")
                    && url.port().is_none()
            }
        })
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()?;

    if let Some(m) = target_monitor(app, saved)? {
        let area = m.work_area();
        let (x, width) = axis(
            area.position.x,
            area.size.width,
            m.scale_factor(),
            saved.x,
            saved.width,
        );
        let (y, height) = axis(
            area.position.y,
            area.size.height,
            m.scale_factor(),
            saved.y,
            saved.height,
        );
        window.set_position(PhysicalPosition::new(x, y))?;
        window.set_size(PhysicalSize::new(width, height))?;
    } else {
        window.center()?;
    }
    if saved.maximized {
        window.maximize()?;
    }
    let handle = app.handle().clone();
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { .. } = event {
            if let Some(geometry) = handle
                .get_webview_window("main")
                .as_ref()
                .and_then(normal_placement)
            {
                if geometry != saved {
                    if let Err(err) = handle.state::<SettingsStore>().save_window(geometry) {
                        eprintln!("窗口设置保存失败 ({err})");
                    }
                }
            }
        }
    });
    window.show()?;
    if let Err(err) = tray(app) {
        eprintln!("托盘创建失败 ({err})");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn invalid_or_offscreen_window_recentered() {
        assert_eq!(axis(0, 1000, 1., Some(-1000), Some(500.)), (250, 500));
        assert_eq!(axis(40, 1000, 1., Some(40), Some(0.)), (140, 800));
        assert_eq!(axis(40, 1000, 1., Some(40), Some(1.)), (140, 800));
        assert_eq!(axis(0, 1000, 1., Some(i32::MAX), Some(600.)), (200, 600));
    }

    #[test]
    fn negative_monitor_origin_and_high_dpi() {
        assert_eq!(
            axis(-1920, 1920, 1.5, Some(-1610), Some(800.)),
            (-1610, 1200)
        );
        assert_eq!(
            axis(-2160, 2160, 2., Some(-1800), Some(2048.)),
            (-2160, 2160)
        );
    }
}
