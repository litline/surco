/// Every command needs a permission, and only the page of Surco has them (src/lib.rs)
const COMMANDS: &[&str] = &[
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

fn main() {
    println!("cargo:rerun-if-env-changed=SURCO_URL");
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("the app can not be built");
}
