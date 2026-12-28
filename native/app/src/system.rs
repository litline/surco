//! What is done in one way in computers, and in another one in phones (`system_android.rs`)

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use tauri::ipc::Channel;
use tauri::webview::WebviewWindowBuilder;
use tauri::{AppHandle, Builder, Manager, WebviewWindow, Wry};

use crate::WINDOW;
use crate::commands::{Notice, Playing, Press};

/// What a page has to say that it draws the bar of the window
const PATIENCE: Duration = Duration::from_secs(5);

/// The pages that have been in the window, and the last one that draws its bar
static PAGES: AtomicU64 = AtomicU64::new(0);
static DRAWN: AtomicU64 = AtomicU64::new(0);

pub fn plugins(builder: Builder<Wry>) -> Builder<Wry> {
    // Two would only be noise
    builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
        if let Some(window) = app.get_webview_window(WINDOW) {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }))
}

pub fn open(window: WebviewWindowBuilder<'_, Wry, tauri::App>) -> tauri::Result<()> {
    // The page has its own places to leave files. In Linux nothing arrives to them
    #[cfg(not(target_os = "linux"))]
    let window = window.disable_drag_drop_handler();

    let window = window
        .title("Surco")
        .inner_size(1200.0, 800.0)
        .min_inner_size(360.0, 480.0)
        .decorations(false)
        .build()?;

    #[cfg(target_os = "linux")]
    {
        window.with_webview(|webview| {
            crate::webkit::keep_files(&webview.inner());
            crate::webkit::choose_files(&webview.inner());
        })?;

        let page = window.clone();

        window.on_window_event(move |event| {
            if let tauri::WindowEvent::DragDrop(event) = event {
                let event = event.clone();
                let _ = page.with_webview(move |webview| crate::webkit::drag(&webview.inner(), event));
            }
        });
    }
    #[cfg(not(target_os = "linux"))]
    let _ = window;

    Ok(())
}

/// A page that does not load, or one of before, has no buttons: the ones of the system come back, or the window could
/// not be closed
pub fn loading(window: &WebviewWindow) {
    let page = PAGES.fetch_add(1, Ordering::SeqCst) + 1;
    let window = window.clone();

    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(PATIENCE).await;

        if PAGES.load(Ordering::SeqCst) == page && DRAWN.load(Ordering::SeqCst) != page {
            let _ = window.set_decorations(true);
        }
    });
}

pub fn frame(window: &WebviewWindow) {
    DRAWN.store(PAGES.load(Ordering::SeqCst), Ordering::SeqCst);
    let _ = window.set_decorations(false);
}

pub async fn theme(_: &AppHandle, _: bool) {}

/// Only phones ask the user before using the network
pub async fn near(_: &AppHandle, _: Vec<String>) {}

/// The window itself tells the system what is playing, and computers do not stop what is behind another window
pub async fn playing(_: &AppHandle, _: Option<Playing>) {}

pub fn on_press(_: &AppHandle, _: Channel<Press>) {}

pub async fn keeping(_: &AppHandle, _: Option<Notice>) {}
