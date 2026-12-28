//! What `surco-link` does in the app of Linux, for a browser: parts of songs through QUIC. A browser can not send what it
//! wants to an address, so all of it goes through a relay, which can not read it. It is only for the networks where WebRTC
//! does not connect: `src/ssr/app/relay`.
//!
//! The messages are the ones of `vitral-protocol`, which can not be used here: it needs the network of the system

use std::cell::RefCell;
use std::str::FromStr;

use iroh::endpoint::{Connection, RecvStream, SendStream, presets};
use iroh::{Endpoint, EndpointAddr, EndpointId, RelayMap, RelayMode, RelayUrl, SecretKey, TransportAddr};
use js_sys::{Function, Uint8Array};
use ring::digest::{Context, SHA256};
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

const ALPN: &[u8] = b"vitral/parts/1";
/// The messages only have a token and some numbers
const LONGEST: usize = 16 * 1024;
const CHUNK: usize = 64 * 1024;
const HASH: usize = 32;
/// The parts of an upload. Nobody can make it ask for more memory
const LARGEST: usize = 16 << 20;

/// The codes of the service, `LOST` or `BLOCKED`: the same ones that the app of Linux says
type Answer<T> = Result<T, JsValue>;

const LOST: &str = "LOST";
const BLOCKED: &str = "BLOCKED";

fn fail<T>(code: &str) -> Answer<T> {
    Err(JsValue::from_str(code))
}

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum Request<'a> {
    Hello { ticket: &'a str },
    Get { token: &'a str, part: u32 },
    Put { token: &'a str, part: u32 },
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum Reply {
    Ok,
    Error { code: String },
}

/// This page. It has an identity only while it is open, and one connection that all the parts share
#[wasm_bindgen]
pub struct Client {
    key: SecretKey,
    // Nothing waits with one of them taken: there is only one thread
    endpoint: RefCell<Option<Endpoint>>,
    connection: RefCell<Option<Connection>>,
}

#[wasm_bindgen]
impl Client {
    #[wasm_bindgen(constructor)]
    #[allow(clippy::new_without_default)]
    pub fn new() -> Self {
        Self {
            key: SecretKey::generate(),
            endpoint: RefCell::default(),
            connection: RefCell::default(),
        }
    }

    /// The API needs it to give the ticket
    #[wasm_bindgen(getter)]
    pub fn id(&self) -> String {
        self.key.public().to_string()
    }

    #[wasm_bindgen(getter)]
    pub fn alive(&self) -> bool {
        self.connection
            .borrow()
            .as_ref()
            .is_some_and(|connection| connection.close_reason().is_none())
    }

    /// `relay` is the one where the service is. Without `relays`, both sides use the public ones of iroh
    pub async fn connect(&self, id: String, relay: String, relays: Vec<String>, ticket: String) -> Answer<()> {
        self.close();

        let id = EndpointId::from_str(&id).or_else(|_| fail(BLOCKED))?;
        let relay = RelayUrl::from_str(&relay).or_else(|_| fail(BLOCKED))?;
        let known: Vec<RelayUrl> = relays.iter().filter_map(|url| url.parse().ok()).collect();
        let mode = if known.is_empty() {
            RelayMode::Default
        } else {
            RelayMode::Custom(RelayMap::from_iter(known))
        };
        let endpoint = Endpoint::builder(presets::Minimal)
            .relay_mode(mode)
            .secret_key(self.key.clone())
            .bind()
            .await
            .or_else(|_| fail(BLOCKED))?;

        self.endpoint.replace(Some(endpoint.clone()));

        let connection = endpoint
            .connect(EndpointAddr::from_parts(id, [TransportAddr::Relay(relay)]), ALPN)
            .await
            .or_else(|_| fail(BLOCKED))?;

        self.connection.replace(Some(connection));

        let (mut send, mut receive) = self.open().await?;

        write_message(&mut send, &Request::Hello { ticket: &ticket }).await?;
        let _ = send.finish();
        read_answer(&mut receive).await
    }

    /// `moved` is told what has arrived each time. When it says `false`, nobody waits for it anymore
    pub async fn get(&self, token: String, part: u32, length: usize, moved: Function) -> Answer<Uint8Array> {
        if length > LARGEST {
            return fail("BAD_REQUEST");
        }

        let (mut send, mut receive) = self.open().await?;

        write_message(&mut send, &Request::Get { token: &token, part }).await?;
        let _ = send.finish();
        read_answer(&mut receive).await?;

        let mut bytes = vec![0; length];
        let mut expected = [0; HASH];

        for chunk in bytes.chunks_mut(CHUNK) {
            read(&mut receive, chunk).await?;
            tell(&moved, chunk.len())?;
        }

        read(&mut receive, &mut expected).await?;

        if digest(&bytes) == expected {
            Ok(Uint8Array::from(bytes.as_slice()))
        } else {
            fail("CORRUPT")
        }
    }

    /// It ends when the part is safe in Vitral
    pub async fn put(&self, token: String, part: u32, bytes: Vec<u8>, moved: Function) -> Answer<()> {
        let (mut send, mut receive) = self.open().await?;

        write_message(&mut send, &Request::Put { token: &token, part }).await?;

        for chunk in bytes.chunks(CHUNK) {
            // It was refused halfway: the answer says why
            if send.write_all(chunk).await.is_err() {
                read_answer(&mut receive).await?;

                return fail(LOST);
            }

            tell(&moved, chunk.len())?;
        }

        if send.write_all(&digest(&bytes)).await.is_ok() {
            let _ = send.finish();
        }

        read_answer(&mut receive).await
    }

    /// Milliseconds
    #[wasm_bindgen(js_name = roundTrip)]
    pub fn round_trip(&self) -> Option<f64> {
        self.connection
            .borrow()
            .as_ref()?
            .paths()
            .iter()
            .find(|path| path.is_selected())
            .map(|path| path.rtt().as_secs_f64() * 1000.0)
    }

    pub fn close(&self) {
        if let Some(connection) = self.connection.take() {
            connection.close(0u32.into(), b"");
        }

        if let Some(endpoint) = self.endpoint.take() {
            wasm_bindgen_futures::spawn_local(async move { endpoint.close().await });
        }
    }

    async fn open(&self) -> Answer<(SendStream, RecvStream)> {
        let connection = self.connection.borrow().clone();

        match connection {
            Some(connection) => connection.open_bi().await.or_else(|_| fail(LOST)),
            None => fail(LOST),
        }
    }
}

fn tell(moved: &Function, count: usize) -> Answer<()> {
    let goes_on = moved.call1(&JsValue::NULL, &JsValue::from_f64(count as f64))?;

    if goes_on.as_bool() == Some(false) {
        fail(LOST)
    } else {
        Ok(())
    }
}

async fn write_message(send: &mut SendStream, message: &Request<'_>) -> Answer<()> {
    let text = serde_json::to_vec(message).or_else(|_| fail("BAD_REQUEST"))?;

    send.write_all(&(text.len() as u32).to_be_bytes())
        .await
        .or_else(|_| fail(LOST))?;
    send.write_all(&text).await.or_else(|_| fail(LOST))
}

async fn read_answer(receive: &mut RecvStream) -> Answer<()> {
    let mut length = [0; 4];

    read(receive, &mut length).await?;
    let length = u32::from_be_bytes(length) as usize;

    if length > LONGEST {
        return fail(LOST);
    }

    let mut text = vec![0; length];

    read(receive, &mut text).await?;

    match serde_json::from_slice(&text) {
        Ok(Reply::Ok) => Ok(()),
        Ok(Reply::Error { code }) => fail(&code),
        Err(_) => fail(LOST),
    }
}

async fn read(receive: &mut RecvStream, bytes: &mut [u8]) -> Answer<()> {
    receive.read_exact(bytes).await.or_else(|_| fail(LOST))
}

fn digest(bytes: &[u8]) -> [u8; HASH] {
    let mut hash = Context::new(&SHA256);

    hash.update(bytes);
    hash.finish().as_ref().try_into().expect("SHA-256 has 32 bytes")
}
