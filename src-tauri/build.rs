fn main() {
    // The one command the offline page may call. The main window (the Fern site) has no capability at all.
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&["retry_launch"])),
    )
    .expect("failed to run the Tauri build script");
}
