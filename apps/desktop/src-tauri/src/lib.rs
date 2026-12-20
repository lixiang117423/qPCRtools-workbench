mod commands;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            commands::save_file_bytes,
            commands::open_project_file,
            commands::ai_http_request,
            commands::load_ai_settings,
            commands::save_ai_settings,
            commands::load_models_dev_cache,
            commands::save_models_dev_cache,
        ])
        .run(tauri::generate_context!())
        .expect("error while running qPCRtools Workbench");
}
