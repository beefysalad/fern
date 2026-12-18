pub(crate) mod consts;
pub(crate) mod deeplink;
pub(crate) mod exchange;
pub(crate) mod flow;
pub(crate) mod launch;
pub(crate) mod nav_policy;
pub(crate) mod origin;
pub(crate) mod sentinel;

use tauri::{AppHandle, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use url::Url;

/// Opens the Fern window. Startup and the offline page's Retry both call this, so they cannot differ.
/// (Task 10 replaces this body with the fully guarded window: navigation hook, popup denial, token and frame handling.)
pub(crate) fn create_main_window<R: Runtime>(app: &AppHandle<R>, origin: &Url) -> tauri::Result<WebviewWindow<R>> {
    let today = origin.join("/today").expect("origin joins /today");
    WebviewWindowBuilder::new(app, "main", WebviewUrl::External(today))
        .title("Fern")
        .inner_size(1280.0, 860.0)
        .build()
}

pub fn run() {
    launch::register_offline_protocol(tauri::Builder::default())
        .invoke_handler(tauri::generate_handler![launch::retry_launch])
        .setup(|app| {
            launch::start(app.handle());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Fern");
}
