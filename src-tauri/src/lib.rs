pub(crate) mod consts;
pub(crate) mod deeplink;
pub(crate) mod exchange;
pub(crate) mod flow;
pub(crate) mod launch;
pub(crate) mod menu;
pub(crate) mod nav_policy;
pub(crate) mod orchestrate;
pub(crate) mod origin;
pub(crate) mod sentinel;

use orchestrate::ShellState;
use std::sync::Arc;
use tauri::{
    AppHandle, Manager, RunEvent, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
    webview::{NewWindowResponse, PageLoadEvent},
};
use tauri_plugin_deep_link::DeepLinkExt;
use url::Url;

// Reuse the same isolated browsing profile on every launch, with distinct debug and release profiles.
const DEBUG_PROFILE: [u8; 16] = [
    0x7c, 0x4d, 0x5d, 0xb8, 0x40, 0xd2, 0x4c, 0x43, 0x85, 0x13, 0x51, 0x99, 0x70, 0x2d, 0x95, 0xbd,
];
const RELEASE_PROFILE: [u8; 16] = [
    0x81, 0x37, 0xa5, 0x6f, 0x5d, 0xac, 0x45, 0xff, 0x8a, 0xa7, 0x0f, 0x94, 0x90, 0xbb, 0xb6, 0xeb,
];

/// Startup and Retry share this one fully guarded window builder.
pub(crate) fn create_main_window<R: Runtime>(
    app: &AppHandle<R>,
    origin: &Url,
) -> tauri::Result<WebviewWindow<R>> {
    if let Some(window) = app.get_webview_window(launch::MAIN_LABEL) {
        return Ok(window);
    }
    let state = app.state::<Arc<ShellState>>().inner().clone();
    state.replace_document();
    let today = origin.join("/today").expect("origin joins /today");
    // WebView2 must have its separate child-frame navigation handler installed before any remote content loads.
    #[cfg(windows)]
    let initial = Url::parse("about:blank").expect("valid blank URL");
    #[cfg(not(windows))]
    let initial = today.clone();
    let profile = if cfg!(debug_assertions) {
        DEBUG_PROFILE
    } else {
        RELEASE_PROFILE
    };
    let nav_state = Arc::clone(&state);
    let nav_origin = origin.clone();
    let nav_app = app.clone();
    let load_state = Arc::clone(&state);
    let load_origin = origin.clone();
    let window = WebviewWindowBuilder::new(app, launch::MAIN_LABEL, WebviewUrl::External(initial))
        .title("Fern")
        .inner_size(1280.0, 860.0)
        .min_inner_size(640.0, 480.0)
        .visible(!cfg!(windows))
        .profile_identifier(profile)
        .initialization_script(orchestrate::initialization_script(
            origin,
            &app.package_info().version.to_string(),
        ))
        .on_navigation(move |url| nav_state.navigation(&nav_app, &nav_origin, url))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_page_load(move |window, payload| match payload.event() {
            PageLoadEvent::Started => load_state.document_started(),
            PageLoadEvent::Finished => load_state.make_ready(&window, &load_origin, payload.url()),
        })
        .build()?;
    window.on_window_event(move |event| {
        if matches!(
            event,
            WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed
        ) {
            state.replace_document();
        }
    });
    #[cfg(windows)]
    if let Err(error) = install_frame_guard(&window, origin)
        .and_then(|()| window.navigate(today))
        .and_then(|()| window.show())
    {
        let _ = window.close();
        return Err(error);
    }
    Ok(window)
}

#[cfg(any(windows, test))]
fn frame_navigation_allowed(raw: &str, origin: &Url) -> bool {
    Url::parse(raw).is_ok_and(|url| {
        matches!(
            nav_policy::decide(&url, origin, None, |_| false),
            nav_policy::NavDecision::Allow
        )
    })
}

#[cfg(windows)]
fn install_frame_guard<R: Runtime>(window: &WebviewWindow<R>, origin: &Url) -> tauri::Result<()> {
    use webview2_com::{NavigationStartingEventHandler, take_pwstr};
    use windows::core::PWSTR;
    let origin = origin.clone();
    let (tx, rx) = std::sync::mpsc::channel();
    window.with_webview(move |platform| {
        let registered = unsafe {
            platform.controller().CoreWebView2().and_then(|webview| {
                let handler = NavigationStartingEventHandler::create(Box::new(move |_, args| {
                    let Some(args) = args else {
                        return Ok(());
                    };
                    let mut uri = PWSTR::null();
                    let allow = args.Uri(&mut uri).is_ok()
                        && frame_navigation_allowed(&take_pwstr(uri), &origin);
                    // A frame never dispatches any sentinel, even with a valid token.
                    args.SetCancel(!allow)?;
                    Ok(())
                }));
                let mut registration = 0i64;
                webview.add_FrameNavigationStarting(&handler, &mut registration)
            })
        };
        let _ = tx.send(registered.is_ok());
    })?;
    if rx.recv_timeout(std::time::Duration::from_secs(10)) == Ok(true) {
        Ok(())
    } else {
        Err(std::io::Error::other("could not register WebView2 frame navigation guard").into())
    }
}

pub fn run() {
    use tauri_plugin_window_state::StateFlags;
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            orchestrate::restore_window(app)
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_denylist(&[launch::OFFLINE_LABEL])
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .build(),
        )
        .manage(Arc::new(ShellState::default()))
        .menu(menu::build)
        .on_menu_event(menu::handle);
    let app = launch::register_offline_protocol(builder)
        .invoke_handler(tauri::generate_handler![launch::retry_launch])
        .setup(|app| {
            let state = app.state::<Arc<ShellState>>().inner().clone();
            let handle = app.handle().clone();
            let live = Arc::clone(&state);
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    live.handle_link(&handle, &url, true);
                }
            });
            if let Ok(Some(urls)) = app.deep_link().get_current() {
                for url in urls {
                    state.handle_link(app.handle(), &url, false);
                }
            }
            launch::start(app.handle());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Fern");
    #[cfg(target_os = "macos")]
    let mut closing_last = false;
    app.run(move |app, event| {
        #[cfg(target_os = "macos")]
        match event {
            RunEvent::WindowEvent {
                event: WindowEvent::CloseRequested { .. },
                ..
            } => {
                closing_last = app.webview_windows().len() == 1;
            }
            RunEvent::ExitRequested {
                code: None, api, ..
            } if closing_last => {
                closing_last = false;
                api.prevent_exit();
            }
            RunEvent::Reopen {
                has_visible_windows: false,
                ..
            } => orchestrate::restore_window(app),
            _ => {}
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app, event);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn webview2_frame_guard_never_dispatches_sentinels() {
        let origin = Url::parse("https://fernlife.site").unwrap();
        for url in [
            "https://fernlife.site/today",
            "https://challenges.cloudflare.com/frame",
        ] {
            assert!(frame_navigation_allowed(url, &origin));
        }
        for url in [
            "https://fernlife.site/desktop/start-google?t=token",
            "https://fernlife.site/desktop/connect-calendar?intent=test&t=token",
            "https://fernlife.site/desktop/open?url=https%3A%2F%2Fexample.com&t=token",
            "https://fernlife.site/desktop/start-google",
            "https://example.com/",
            "fern-offline://localhost/",
            "file:///etc/passwd",
            "invalid",
        ] {
            assert!(!frame_navigation_allowed(url, &origin));
        }
    }

    #[test]
    fn debug_and_release_use_different_persistent_profiles() {
        assert_ne!(DEBUG_PROFILE, RELEASE_PROFILE);
    }
}
