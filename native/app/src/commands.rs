//! What the page can ask in any system. Only phones do something with most of it

use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, WebviewWindow};

use crate::system;

/// They are the ones that build.rs declares. The first ones are of `link.rs`, only in Linux
pub const ALL: [&str; 13] = [
    "device",
    "connect",
    "round_trip",
    "get",
    "load",
    "put",
    "cancel",
    "frame",
    "theme",
    "near",
    "playing",
    "on_press",
    "keeping",
];

/// What the lock screen shows
#[derive(Clone, Deserialize, Serialize)]
pub struct Playing {
    title: String,
    artist: String,
    album: String,
    /// An image in base64. Only with a new song: without it, the one of before stays
    cover: Option<String>,
    playing: bool,
    /// Seconds
    position: f64,
    duration: f64,
}

/// A button of the lock screen or of the headphones
#[derive(Clone, Deserialize, Serialize)]
pub struct Press {
    pub action: String,
    /// Only to go to another place of the song
    pub seconds: Option<f64>,
}

/// How the downloads go, in the words of the page
#[derive(Clone, Deserialize, Serialize)]
pub struct Notice {
    title: String,
    text: String,
    /// From 0 to 100
    percent: u8,
}

/// The page has the buttons of the window, and moves it: the ones of the system are not needed
#[tauri::command]
pub fn frame(window: WebviewWindow) {
    system::frame(&window);
}

/// The user can choose another one than the one of the device, and the bars of a phone are around the page
#[tauri::command]
pub async fn theme(handle: AppHandle, dark: bool) {
    system::theme(&handle, dark).await;
}

/// Before connecting with any of these addresses. It ends when the user has answered, if there was something to ask
#[tauri::command]
pub async fn near(handle: AppHandle, addresses: Vec<String>) {
    system::near(&handle, addresses).await;
}

/// Phones stop what is not seen, except if it plays. Nothing takes the lock screen away
#[tauri::command]
pub async fn playing(handle: AppHandle, now: Option<Playing>) {
    system::playing(&handle, now).await;
}

/// Only for the last one that asks
#[tauri::command]
pub fn on_press(handle: AppHandle, pressed: Channel<Press>) {
    system::on_press(&handle, pressed);
}

/// The same with the downloads. Nothing takes the notice away
#[tauri::command]
pub async fn keeping(handle: AppHandle, notice: Option<Notice>) {
    system::keeping(&handle, notice).await;
}
