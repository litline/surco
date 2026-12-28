//! The connections of the page, where the window has no WebRTC: `src/ssr/app/native/native-connection.class.ts`

use std::collections::HashMap;
use std::future::Future;
use std::sync::Mutex;

use serde::Serialize;
use tauri::State;
use tauri::ipc::{Channel, InvokeBody, Request, Response};
use tokio::sync::oneshot;

use surco_link::{Client, Link, LinkError, Node};

#[derive(Default)]
pub struct Links {
    client: Client,
    /// Parts that are moving, by the name that the page gives them
    moving: Mutex<HashMap<String, oneshot::Sender<()>>>,
    /// What is about to be sent
    loaded: Mutex<HashMap<String, Vec<u8>>>,
}

impl Links {
    /// The page that was there is not the one that is coming
    pub fn forget_page(&self) {
        self.moving.lock().unwrap().clear();
        self.loaded.lock().unwrap().clear();
    }

    async fn link(&self) -> Answer<std::sync::Arc<Link>> {
        self.client.link().await.ok_or_else(|| LinkError::Lost.into())
    }

    /// Until it ends or the page cancels it
    async fn cancellable<T>(&self, lane: &str, work: impl Future<Output = Result<T, LinkError>>) -> Answer<T> {
        let (cancel, cancelled) = oneshot::channel::<()>();

        self.moving.lock().unwrap().insert(lane.to_owned(), cancel);
        let result = tokio::select! {
            result = work => result.map_err(Failure::from),
            _ = cancelled => Err(LinkError::Lost.into()),
        };
        self.moving.lock().unwrap().remove(lane);

        result
    }
}

/// What the page knows of an error: the codes of the service, `LOST` or `BLOCKED`
#[derive(Debug, Serialize)]
pub struct Failure {
    code: &'static str,
}

impl From<LinkError> for Failure {
    fn from(error: LinkError) -> Self {
        let code = match error {
            LinkError::Refused(code) => code.as_str(),
            LinkError::Lost => "LOST",
            LinkError::Blocked => "BLOCKED",
        };

        Self { code }
    }
}

pub type Answer<T> = Result<T, Failure>;

#[tauri::command]
pub fn device(links: State<'_, Links>) -> String {
    links.client.id()
}

/// Whether it is still there has to be asked before: only then a ticket is needed
#[tauri::command]
pub async fn connect(links: State<'_, Links>, node: Node, ticket: String) -> Answer<()> {
    Ok(links.client.connect(&node, ticket).await?)
}

/// Milliseconds. It fails when there is no connection
#[tauri::command]
pub async fn round_trip(links: State<'_, Links>) -> Answer<Option<u64>> {
    Ok(links.link().await?.round_trip().map(|time| time.as_millis() as u64))
}

#[tauri::command]
pub async fn get(links: State<'_, Links>, lane: String, token: String, part: u64, length: usize) -> Answer<Response> {
    let link = links.link().await?;

    links
        .cancellable(&lane, link.get(token, part, length))
        .await
        .map(Response::new)
}

/// The bytes of a part go apart, because what goes with them can not say how it goes
#[tauri::command]
pub fn load(links: State<'_, Links>, request: Request<'_>) -> Answer<()> {
    let lane = request.headers().get("lane").and_then(|lane| lane.to_str().ok());
    let bytes = match request.body() {
        InvokeBody::Raw(bytes) => bytes.clone(),
        InvokeBody::Json(_) => vec![],
    };

    links
        .loaded
        .lock()
        .unwrap()
        .insert(lane.unwrap_or_default().to_owned(), bytes);

    Ok(())
}

#[tauri::command]
pub async fn put(links: State<'_, Links>, lane: String, token: String, part: u64, moved: Channel<u64>) -> Answer<()> {
    let bytes = links.loaded.lock().unwrap().remove(&lane).unwrap_or_default();
    let link = links.link().await?;

    links
        .cancellable(
            &lane,
            link.put(token, part, &bytes, |count| {
                let _ = moved.send(count);
            }),
        )
        .await
}

#[tauri::command]
pub fn cancel(links: State<'_, Links>, lane: String) {
    links.loaded.lock().unwrap().remove(&lane);
    links.moving.lock().unwrap().remove(&lane);
}
