use base64::Engine;
use serde::Serialize;
use std::fs;
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedFilePayload {
    pub name: String,
    pub base64_data: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub os: String,
    pub arch: String,
}

#[tauri::command]
pub fn get_app_info() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
    }
}

#[tauri::command]
pub fn save_file_bytes(
    app: AppHandle,
    default_name: String,
    base64_data: String,
) -> Result<bool, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(base64_data)
        .map_err(|e| format!("Failed to decode base64 payload: {e}"))?;

    let target = app
        .dialog()
        .file()
        .set_file_name(&default_name)
        .blocking_save_file();

    let Some(file_path) = target else {
        return Ok(false);
    };

    let path = file_path
        .into_path()
        .map_err(|e| format!("Invalid save path: {e}"))?;

    // 原子写入：先写临时同目录文件再 rename，防止中断损坏工程文件
    let tmp_path = path.with_extension("qpcr_tmp");
    fs::write(&tmp_path, &bytes).map_err(|e| format!("Failed to write file: {e}"))?;
    fs::rename(&tmp_path, &path).map_err(|e| format!("Failed to finalize file: {e}"))?;
    Ok(true)
}

#[tauri::command]
pub fn open_project_file(app: AppHandle) -> Result<Option<OpenedFilePayload>, String> {
    let selected = app
        .dialog()
        .file()
        .add_filter("qPCRtools Project", &["qpcrproj", "json"])
        .blocking_pick_file();

    let Some(file_path) = selected else {
        return Ok(None);
    };

    let path = file_path
        .into_path()
        .map_err(|e| format!("Invalid selected path: {e}"))?;
    let bytes = fs::read(&path).map_err(|e| format!("Failed to read project file: {e}"))?;
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("project.qpcrproj")
        .to_string();

    Ok(Some(OpenedFilePayload {
        name,
        base64_data: base64::engine::general_purpose::STANDARD.encode(bytes),
    }))
}
