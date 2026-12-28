//! What Surco needs of Android, written in Kotlin (`kotlin/`). This only passes it to Rust

#![cfg(target_os = "android")]

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{Manager, Runtime};

/// What happens without asking for it
#[derive(Deserialize)]
#[serde(tag = "event", rename_all = "lowercase")]
pub enum Event {
    /// The browser comes back from the login
    Login { code: String },
    /// In the lock screen, or in the headphones
    Press { action: String, seconds: Option<f64> },
}

pub struct Android<R: Runtime>(PluginHandle<R>);

pub trait AndroidExt<R: Runtime> {
    fn android(&self) -> &Android<R>;
}

impl<R: Runtime, M: Manager<R>> AndroidExt<R> for M {
    fn android(&self) -> &Android<R> {
        self.state::<Android<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("surco-android")
        .setup(|app, api| {
            app.manage(Android(
                api.register_android_plugin("dev.xuty.surco.android", "AndroidPlugin")?,
            ));

            Ok(())
        })
        .build()
}

impl<R: Runtime> Android<R> {
    /// Also with what happened before calling this, as what the app was opened with
    pub fn listen(&self, on_event: impl Fn(Event) + Send + Sync + 'static) {
        let events: Channel<Value> = Channel::new(move |body| {
            if let InvokeResponseBody::Json(text) = body
                && let Ok(event) = serde_json::from_str(&text)
            {
                on_event(event);
            }

            Ok(())
        });

        let _ = self.0.run_mobile_plugin::<Value>("listen", json!({ "events": events }));
    }

    /// While something plays, the app is not stopped
    pub async fn playing(&self, now: Option<impl Serialize>) {
        self.call("playing", json!({ "now": now })).await;
    }

    /// Nor while something is downloaded, if the user has seen it start
    pub async fn keeping(&self, notice: Option<impl Serialize>) {
        self.call("keeping", json!({ "notice": notice })).await;
    }

    /// Asks the user for the network of the house, only once and only if one of these is there
    pub async fn near(&self, addresses: Vec<String>) {
        self.call("near", json!({ "addresses": addresses })).await;
    }

    /// The bars of the system take the colours of the page
    pub async fn theme(&self, dark: bool) {
        self.call("theme", json!({ "dark": dark })).await;
    }

    /// None of them is a reason to stop
    async fn call(&self, command: &str, values: Value) {
        let _ = self.0.run_mobile_plugin_async::<Value>(command, values).await;
    }
}
