pub(crate) mod consts;
pub(crate) mod deeplink;
pub(crate) mod flow;
pub(crate) mod nav_policy;
pub(crate) mod origin;
pub(crate) mod sentinel;

pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running Fern");
}
