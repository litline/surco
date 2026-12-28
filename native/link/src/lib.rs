//! Moves parts between the page and the transfer service of Vitral, through QUIC. It is what `RtcConnection` does in a
//! browser, for the window of Linux, which has no WebRTC. Parts are small and stay in memory: the page plays them

use std::str::FromStr;
use std::sync::Arc;
use std::time::{Duration, Instant};

use iroh::endpoint::{Connection, RecvStream};
use iroh::{Endpoint, EndpointAddr, EndpointId, RelayUrl, SecretKey, TransportAddr};
use ring::digest::{Context, SHA256};
use thiserror::Error;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::Mutex;

use vitral_protocol::{ALPN, Answer, CHUNK, HASH, Request, builder, oldest_first, read_message, write_message};

pub use vitral_protocol::{ErrorCode, Node};

const CONNECTING: Duration = Duration::from_secs(15);
/// They start talking through a relay, and find the way between them in a moment
const GOING_DIRECT: Duration = Duration::from_secs(6);
/// The parts of an upload. The page says the length: nobody can make it ask for more memory
const LARGEST: usize = 16 << 20;

#[derive(Debug, Error)]
pub enum LinkError {
    /// The service said no to a part
    #[error("{0}")]
    Refused(#[from] ErrorCode),
    /// The connection is not there anymore. The part can go through another one
    #[error("Connection lost")]
    Lost,
    /// Neither directly nor through a relay
    #[error("No connection")]
    Blocked,
}

/// This device. It has an identity only while the program is open, and one connection that all the parts share
pub struct Client {
    key: SecretKey,
    endpoint: Mutex<Option<(Vec<String>, Endpoint)>>,
    link: Mutex<Option<Arc<Link>>>,
}

impl Default for Client {
    fn default() -> Self {
        Self {
            key: SecretKey::generate(),
            endpoint: Mutex::default(),
            link: Mutex::default(),
        }
    }
}

impl Client {
    /// The API needs it to give the ticket
    pub fn id(&self) -> String {
        self.key.public().to_string()
    }

    pub async fn link(&self) -> Option<Arc<Link>> {
        self.link.lock().await.clone().filter(|link| link.is_alive())
    }

    /// Several ask for it at the same time, and only the first one opens it
    pub async fn connect(&self, node: &Node, ticket: String) -> Result<(), LinkError> {
        let mut kept = self.link.lock().await;

        if kept.as_ref().is_some_and(|link| link.is_alive()) {
            return Ok(());
        }

        let endpoint = self.endpoint(&node.relays).await?;
        let link = tokio::time::timeout(CONNECTING, Link::open(&endpoint, node, ticket))
            .await
            .map_err(|_| LinkError::Blocked)??;

        *kept = Some(Arc::new(link));

        Ok(())
    }

    async fn endpoint(&self, relays: &[String]) -> Result<Endpoint, LinkError> {
        let mut kept = self.endpoint.lock().await;

        if let Some((_, endpoint)) = kept.as_ref().filter(|(used, _)| used == relays) {
            return Ok(endpoint.clone());
        }

        let urls: Vec<RelayUrl> = relays.iter().filter_map(|url| url.parse().ok()).collect();
        let endpoint = builder(&urls)
            .secret_key(self.key.clone())
            .bind()
            .await
            .map_err(|_| LinkError::Blocked)?;

        // Whoever administrates it has changed the relays
        if let Some((_, old)) = kept.replace((relays.to_vec(), endpoint.clone())) {
            old.close().await;
        }

        Ok(endpoint)
    }
}

/// A connection with the service. Any number of parts can go at the same time
pub struct Link {
    connection: Connection,
    /// Of sending a part. With a slow network it is better to end them one by one than all of them at the end
    turn: Mutex<()>,
}

impl Link {
    async fn open(endpoint: &Endpoint, node: &Node, ticket: String) -> Result<Self, LinkError> {
        let id = EndpointId::from_str(&node.id).map_err(|_| LinkError::Blocked)?;
        let relay = node
            .relay
            .iter()
            .filter_map(|url| url.parse().ok())
            .map(TransportAddr::Relay);
        let addresses = node
            .addresses
            .iter()
            .filter_map(|address| address.parse().ok())
            .map(TransportAddr::Ip);
        let connection = endpoint
            .connect(EndpointAddr::from_parts(id, relay.chain(addresses)), ALPN)
            .await
            .map_err(|_| LinkError::Blocked)?;
        let link = Self {
            connection,
            turn: Mutex::default(),
        };

        link.hello(ticket).await?;
        link.go_direct().await;

        Ok(link)
    }

    pub fn is_alive(&self) -> bool {
        self.connection.close_reason().is_none()
    }

    pub fn round_trip(&self) -> Option<Duration> {
        self.connection
            .paths()
            .iter()
            .find(|path| path.is_selected())
            .map(|path| path.rtt())
    }

    pub async fn get(&self, token: String, part: u64, length: usize) -> Result<Vec<u8>, LinkError> {
        if length > LARGEST {
            return Err(ErrorCode::BadRequest.into());
        }

        let (mut send, mut receive) = self.connection.open_bi().await.map_err(|_| LinkError::Lost)?;

        write_message(&mut send, &Request::Get { token, part })
            .await
            .map_err(|_| self.broken())?;
        let _ = send.finish();
        self.answer(&mut receive).await?;

        let mut bytes = vec![0; length];
        let mut expected = [0; HASH];

        AsyncReadExt::read_exact(&mut receive, &mut bytes)
            .await
            .map_err(|_| self.broken())?;
        AsyncReadExt::read_exact(&mut receive, &mut expected)
            .await
            .map_err(|_| self.broken())?;

        if digest(&bytes) == expected {
            Ok(bytes)
        } else {
            Err(ErrorCode::Corrupt.into())
        }
    }

    /// It ends when the part is safe in Vitral. `on_bytes` is told what has gone each time
    pub async fn put(&self, token: String, part: u64, bytes: &[u8], on_bytes: impl Fn(u64)) -> Result<(), LinkError> {
        let turn = self.turn.lock().await;
        let (mut send, mut receive) = self.connection.open_bi().await.map_err(|_| LinkError::Lost)?;

        oldest_first(&send);
        write_message(&mut send, &Request::Put { token, part })
            .await
            .map_err(|_| self.broken())?;

        for chunk in bytes.chunks(CHUNK) {
            // It was refused halfway: the answer says why
            if AsyncWriteExt::write_all(&mut send, chunk).await.is_err() {
                self.answer(&mut receive).await?;

                return Err(self.broken());
            }

            on_bytes(chunk.len() as u64);
        }

        if AsyncWriteExt::write_all(&mut send, &digest(bytes)).await.is_ok() {
            let _ = send.finish();
        }

        drop(turn);
        self.answer(&mut receive).await
    }

    async fn hello(&self, ticket: String) -> Result<(), LinkError> {
        let (mut send, mut receive) = self.connection.open_bi().await.map_err(|_| LinkError::Lost)?;

        write_message(&mut send, &Request::Hello { ticket })
            .await
            .map_err(|_| self.broken())?;
        let _ = send.finish();

        self.answer(&mut receive).await
    }

    /// The relays are slow, and of someone else: only if there is no other way
    async fn go_direct(&self) {
        let start = Instant::now();
        let direct = || {
            self.connection
                .paths()
                .iter()
                .any(|path| path.is_selected() && path.is_ip())
        };

        while !direct() && self.is_alive() && start.elapsed() < GOING_DIRECT {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }

    async fn answer(&self, receive: &mut RecvStream) -> Result<(), LinkError> {
        match read_message(receive).await {
            Ok(Answer::Ok) => Ok(()),
            Ok(Answer::Error { code }) => Err(code.into()),
            Err(_) => Err(self.broken()),
        }
    }

    /// Only the part, or everything
    fn broken(&self) -> LinkError {
        if self.is_alive() {
            ErrorCode::Unavailable.into()
        } else {
            LinkError::Lost
        }
    }
}

fn digest(bytes: &[u8]) -> [u8; HASH] {
    let mut hash = Context::new(&SHA256);

    hash.update(bytes);
    hash.finish().as_ref().try_into().expect("SHA-256 has 32 bytes")
}
