pub(crate) mod consts;
pub(crate) mod origin;

pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running Fern");
}
