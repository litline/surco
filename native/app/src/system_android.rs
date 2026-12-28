//! The same as `system.rs`, for phones. What needs Android itself is in `native/android`

use tauri::ipc::Channel;
use tauri::webview::WebviewWindowBuilder;
use tauri::{AppHandle, Builder, Manager, WebviewWindow, Wry};
use tauri_plugin_surco_android::{AndroidExt, Event};

use std::sync::Mutex;

use crate::commands::{Notice, Playing, Press};
use crate::login;

/// The page that wants to know which buttons are pressed
#[derive(Default)]
struct Listener(Mutex<Option<Channel<Press>>>);

pub fn plugins(builder: Builder<Wry>) -> Builder<Wry> {
    builder.plugin(tauri_plugin_surco_android::init())
}

pub fn open(window: WebviewWindowBuilder<'_, Wry, tauri::App>) -> tauri::Result<()> {
    let app = window.build()?.app_handle().clone();
    let handle = app.clone();

    app.manage(Listener::default());
    app.android().listen(move |event| match event {
        Event::Login { code } => login::arrived(&handle, &code),
        Event::Press { action, seconds } => {
            if let Some(page) = &*handle.state::<Listener>().0.lock().unwrap() {
                let _ = page.send(Press { action, seconds });
            }
        }
    });

    Ok(())
}

/// Phones do not have windows
pub fn loading(_: &WebviewWindow) {}

pub fn frame(_: &WebviewWindow) {}

pub async fn theme(app: &AppHandle, dark: bool) {
    app.android().theme(dark).await;
}

pub async fn near(app: &AppHandle, addresses: Vec<String>) {
    app.android().near(addresses).await;
}

pub async fn playing(app: &AppHandle, now: Option<Playing>) {
    app.android().playing(now).await;
}

pub fn on_press(app: &AppHandle, pressed: Channel<Press>) {
    *app.state::<Listener>().0.lock().unwrap() = Some(pressed);
}

pub async fn keeping(app: &AppHandle, notice: Option<Notice>) {
    app.android().keeping(notice).await;
}
