use crate::exchange;
use crate::origin;
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindowBuilder};
use url::Url;

pub(crate) const OFFLINE_LABEL: &str = "offline";
pub(crate) const MAIN_LABEL: &str = "main";
const OFFLINE_SCHEME: &str = "fern-offline";
const OFFLINE_HTML: &str = include_str!("../offline/index.html");

/// Where the bundled offline page lives. Tauri serves a custom scheme as `fern-offline://localhost/` on macOS and Linux and as
/// `http://fern-offline.localhost/` on Windows, so the exact form depends on the platform.
fn offline_url_for(windows: bool) -> Url {
    Url::parse(if windows { "http://fern-offline.localhost/" } else { "fern-offline://localhost/" }).expect("offline URL is valid")
}

pub(crate) fn offline_url() -> Url {
    offline_url_for(cfg!(windows))
}

fn is_offline_page_for(url: &Url, windows: bool) -> bool {
    let want = offline_url_for(windows);
    url.scheme() == want.scheme() && url.host_str() == want.host_str() && url.port().is_none() && url.username().is_empty() && url.password().is_none() && url.path() == "/" && url.query().is_none() && url.fragment().is_none()
}

/// True only for the bundled offline page on this platform: exact scheme, host and path, no port.
pub(crate) fn is_offline_page(url: &Url) -> bool {
    is_offline_page_for(url, cfg!(windows))
}

/// Serves the embedded offline page, and nothing else, on the `fern-offline` scheme.
pub(crate) fn register_offline_protocol<R: Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder.register_uri_scheme_protocol(OFFLINE_SCHEME, |_ctx, request| {
        let found = request.uri().path() == "/";
        tauri::http::Response::builder()
            .status(if found { 200 } else { 404 })
            .header("Content-Type", "text/html; charset=utf-8")
            .header("Cache-Control", "no-store")
            .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'")
            .body(if found { OFFLINE_HTML.as_bytes().to_vec() } else { Vec::new() })
            .expect("static response is valid")
    })
}

/// The command is for the offline page only: its window label must be `offline` and it must be showing the offline page.
fn caller_allowed(label: &str, url: Option<&Url>) -> bool {
    label == OFFLINE_LABEL && url.is_some_and(is_offline_page)
}

#[tauri::command]
pub(crate) async fn retry_launch<R: Runtime>(window: tauri::WebviewWindow<R>, app: AppHandle<R>) -> Result<(), String> {
    if !caller_allowed(window.label(), window.url().ok().as_ref()) {
        return Err("not allowed".into());
    }
    open_main_or_offline(&app).await.map_err(|e| match e {
        LaunchError::Unreachable => "offline".to_string(),
        LaunchError::Window(_) => "window".to_string(),
    })
}

/// Why a launch attempt did not end with the Fern window open.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum LaunchError {
    /// Fern did not answer; the offline window is showing.
    Unreachable,
    /// A window could not be built.
    Window(String),
}

/// What one launch attempt does, given what exists right now.
#[derive(Debug, PartialEq, Eq)]
enum LaunchStep {
    /// A Fern window is already open: reuse it (and close the offline window), never build a second `main`.
    UseMain,
    CreateMain,
    ShowOffline,
    /// Already offline and still unreachable: leave the one offline window alone.
    KeepOffline,
}

fn plan_launch(reachable: bool, has_main: bool, has_offline: bool) -> LaunchStep {
    match (has_main, reachable, has_offline) {
        (true, _, _) => LaunchStep::UseMain,
        (false, true, _) => LaunchStep::CreateMain,
        (false, false, false) => LaunchStep::ShowOffline,
        (false, false, true) => LaunchStep::KeepOffline,
    }
}

/// Only one launch attempt runs at a time, from the probe through creating the window, so startup and Retry (or two Retries) cannot both build one.
static LAUNCH_LOCK: tauri::async_runtime::Mutex<()> = tauri::async_runtime::Mutex::const_new(());

async fn serialized<T>(attempt: impl std::future::Future<Output = T>) -> T {
    let _turn = LAUNCH_LOCK.lock().await;
    attempt.await
}

fn show_offline_window<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    WebviewWindowBuilder::new(app, OFFLINE_LABEL, WebviewUrl::CustomProtocol(offline_url()))
        .title("Fern")
        .inner_size(480.0, 360.0)
        .resizable(false)
        // This window shows only the bundled page: nothing else may load in it and it may not open windows.
        .on_navigation(is_offline_page)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()
        .map(|_| ())
}

/// Opens the Fern window when Fern answers (closing the offline window), or shows the offline window once when it does not.
async fn open_main_or_offline<R: Runtime>(app: &AppHandle<R>) -> Result<(), LaunchError> {
    serialized(async {
        let origin = origin::configured();
        let reachable = exchange::probe(&origin).await;
        let main = app.get_webview_window(MAIN_LABEL);
        let offline = app.get_webview_window(OFFLINE_LABEL);
        match plan_launch(reachable, main.is_some(), offline.is_some()) {
            LaunchStep::UseMain => {
                if let Some(main) = main {
                    let _ = main.show();
                    let _ = main.set_focus();
                }
                if let Some(offline) = offline {
                    let _ = offline.close();
                }
                Ok(())
            }
            LaunchStep::CreateMain => {
                crate::create_main_window(app, &origin).map_err(|e| LaunchError::Window(e.to_string()))?;
                if let Some(offline) = offline {
                    let _ = offline.close();
                }
                Ok(())
            }
            LaunchStep::ShowOffline => {
                show_offline_window(app).map_err(|e| LaunchError::Window(e.to_string()))?;
                Err(LaunchError::Unreachable)
            }
            LaunchStep::KeepOffline => Err(LaunchError::Unreachable),
        }
    })
    .await
}

/// Startup: the same path as Retry, so the two cannot differ. A window that cannot be built is reported, not swallowed.
pub(crate) fn start<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(LaunchError::Window(reason)) = open_main_or_offline(&app).await {
            eprintln!("Fern could not open its window: {reason}");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::Path;

    fn u(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    #[test]
    fn the_offline_page_is_exactly_the_platforms_url() {
        assert!(is_offline_page_for(&u("fern-offline://localhost/"), false));
        assert!(is_offline_page_for(&u("http://fern-offline.localhost/"), true));
        assert!(is_offline_page(&offline_url()));
        for bad in ["fern-offline://evil/", "fern-offline://localhost:8080/", "fern-offline://localhost/index.html", "fern-offline://localhost/x", "fern-offline://user@localhost/", "https://fern-offline.localhost/", "http://fern-offline.localhost:3000/", "https://fernlife.site/"] {
            assert!(!is_offline_page_for(&u(bad), false), "mac {bad}");
        }
        for bad in ["http://evil.localhost/", "http://fern-offline.localhost:3000/", "http://fern-offline.localhost/index.html", "https://fern-offline.localhost/"] {
            assert!(!is_offline_page_for(&u(bad), true), "windows {bad}");
        }
    }

    #[test]
    fn the_offline_page_check_ignores_nothing_in_the_url() {
        for bad in ["fern-offline://localhost/?x=1", "fern-offline://localhost/#top", "fern-offline://localhost.evil.example/", "fern-offline://localhost//"] {
            assert!(!is_offline_page_for(&u(bad), false), "mac {bad}");
        }
        for bad in ["http://fern-offline.localhost/?x=1", "http://fern-offline.localhost/#top", "http://fern-offline.localhost.evil.example/", "http://evil.example/", "http://localhost/"] {
            assert!(!is_offline_page_for(&u(bad), true), "windows {bad}");
        }
    }

    #[test]
    fn a_launch_attempt_reuses_a_live_window_and_never_builds_a_second() {
        assert_eq!(plan_launch(true, true, false), LaunchStep::UseMain);
        assert_eq!(plan_launch(false, true, true), LaunchStep::UseMain);
        assert_eq!(plan_launch(true, false, false), LaunchStep::CreateMain);
        assert_eq!(plan_launch(true, false, true), LaunchStep::CreateMain);
        assert_eq!(plan_launch(false, false, false), LaunchStep::ShowOffline);
        assert_eq!(plan_launch(false, false, true), LaunchStep::KeepOffline);
    }

    #[test]
    fn launch_attempts_run_one_at_a_time() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        use std::sync::Arc;
        let active = Arc::new(AtomicUsize::new(0));
        let overlapped = Arc::new(AtomicUsize::new(0));
        let tasks: Vec<_> = (0..4)
            .map(|_| {
                let (active, overlapped) = (active.clone(), overlapped.clone());
                tauri::async_runtime::spawn(async move {
                    serialized(async {
                        if active.fetch_add(1, Ordering::SeqCst) != 0 {
                            overlapped.fetch_add(1, Ordering::SeqCst);
                        }
                        std::thread::sleep(std::time::Duration::from_millis(40));
                        active.fetch_sub(1, Ordering::SeqCst);
                    })
                    .await
                })
            })
            .collect();
        tauri::async_runtime::block_on(async {
            for task in tasks {
                task.await.unwrap();
            }
        });
        assert_eq!(overlapped.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn each_platform_rejects_the_others_form() {
        assert!(!is_offline_page_for(&u("http://fern-offline.localhost/"), false));
        assert!(!is_offline_page_for(&u("fern-offline://localhost/"), true));
    }

    #[test]
    fn retry_launch_is_for_the_offline_window_on_the_offline_page_only() {
        let page = offline_url();
        assert!(caller_allowed("offline", Some(&page)));
        assert!(!caller_allowed("main", Some(&page)));
        assert!(!caller_allowed("offline", Some(&u("https://fernlife.site/today"))));
        assert!(!caller_allowed("offline", Some(&u("http://localhost:3000/"))));
        assert!(!caller_allowed("offline", None));
    }

    #[test]
    fn the_capability_grants_retry_to_the_offline_window_and_nothing_else() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("capabilities");
        let files: Vec<_> = fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        assert_eq!(files, vec!["offline.json".to_string()], "no other capability file may exist");
        let cap: serde_json::Value = serde_json::from_str(&fs::read_to_string(dir.join("offline.json")).unwrap()).unwrap();
        assert_eq!(cap["windows"], serde_json::json!(["offline"]));
        assert_eq!(cap["permissions"], serde_json::json!(["allow-retry-launch"]));
        assert!(cap.get("remote").is_none() && cap.get("webviews").is_none());
        assert!(cap.get("platforms").is_none_or(|p| p.is_array()));
    }

    #[test]
    fn the_config_declares_no_window_and_no_dev_url() {
        let conf: serde_json::Value = serde_json::from_str(&fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("tauri.conf.json")).unwrap()).unwrap();
        assert_eq!(conf["app"]["windows"], serde_json::json!([]));
        // A devUrl would make the Fern window at localhost:3000 count as local and give the site access to commands.
        assert!(conf["build"].get("devUrl").is_none());
        assert_eq!(conf["app"]["withGlobalTauri"], serde_json::json!(false));
    }

    #[test]
    fn the_offline_page_calls_only_retry_and_loads_nothing_remote() {
        assert!(OFFLINE_HTML.contains("retry_launch"));
        assert!(!OFFLINE_HTML.contains("http://") && !OFFLINE_HTML.contains("https://"));
        assert!(!OFFLINE_HTML.contains("src="));
    }
}
