use crate::{launch::MAIN_LABEL, orchestrate::ShellState, origin};
use std::sync::Arc;
use tauri::{
    AppHandle, Manager, Runtime,
    menu::{Menu, MenuBuilder, MenuEvent, MenuItem, SubmenuBuilder},
};

pub(crate) fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let file = SubmenuBuilder::new(
        app,
        if cfg!(target_os = "macos") {
            "Fern"
        } else {
            "File"
        },
    );
    #[cfg(target_os = "macos")]
    let file = file
        .hide()
        .hide_others()
        .separator()
        .close_window()
        .quit()
        .build()?;
    #[cfg(not(target_os = "macos"))]
    let file = file
        .item(&MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?)
        .build()?;

    let edit = SubmenuBuilder::new(app, "Edit");
    #[cfg(target_os = "macos")]
    let edit = edit.undo().redo();
    #[cfg(not(target_os = "macos"))]
    let edit = edit
        .item(&MenuItem::with_id(
            app,
            "undo",
            "Undo",
            true,
            Some("Ctrl+Z"),
        )?)
        .item(&MenuItem::with_id(
            app,
            "redo",
            "Redo",
            true,
            Some("Ctrl+Y"),
        )?);
    let edit = edit.separator().cut().copy().paste().select_all().build()?;
    let menu = MenuBuilder::new(app).item(&file).item(&edit);
    #[cfg(debug_assertions)]
    let menu = menu.item(
        &SubmenuBuilder::new(app, "Debug")
            .item(&MenuItem::with_id(
                app,
                "debug-frame-test",
                "Debug: frame test",
                true,
                None::<&str>,
            )?)
            .build()?,
    );
    menu.build()
}

pub(crate) fn handle<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    match event.id().as_ref() {
        "quit" => app.exit(0),
        #[cfg(not(target_os = "macos"))]
        "undo" | "redo" => {
            if let Some(window) = app.get_webview_window(MAIN_LABEL) {
                let command = if event.id().as_ref() == "undo" {
                    "undo"
                } else {
                    "redo"
                };
                let configured =
                    serde_json::to_string(&origin::configured().origin().ascii_serialization())
                        .expect("origin serializes");
                let _ = window.eval(format!("(()=>{{if(window.self===window.top&&location.origin==={configured})document.execCommand('{command}');}})()"));
            }
        }
        #[cfg(debug_assertions)]
        "debug-frame-test" => {
            if let Some(window) = app.get_webview_window(MAIN_LABEL) {
                app.state::<Arc<ShellState>>()
                    .inner()
                    .frame_test(&window, &origin::configured());
            }
        }
        _ => {}
    }
}
