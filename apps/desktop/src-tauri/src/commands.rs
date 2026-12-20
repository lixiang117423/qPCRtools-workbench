use base64::Engine;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::time::{Duration, UNIX_EPOCH};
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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiHttpResponsePayload {
    pub status: u16,
    pub ok: bool,
    pub body: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelsDevCachePayload {
    pub mtime_ms: u64,
    pub data: String,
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

fn qpcrtools_config_dir() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "Unable to resolve user home directory".to_string())?;
    Ok(home.join(".qpcrtools"))
}

fn ensure_private_dir(dir: &PathBuf) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| format!("Failed to create directory: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(dir, fs::Permissions::from_mode(0o700));
    }
    Ok(())
}

/// 桌面端零 CORS AI HTTP 请求桥接（仅允许 http/https 协议，透传状态码供 TS 客户端处理重连/双鉴权）
#[tauri::command]
pub async fn ai_http_request(
    url: String,
    method: String,
    headers: HashMap<String, String>,
    body: Option<String>,
    timeout_ms: Option<u64>,
) -> Result<AiHttpResponsePayload, String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return Err("Only http:// and https:// URLs are permitted for AI requests.".to_string());
    }

    let timeout = Duration::from_millis(timeout_ms.unwrap_or(60_000).clamp(1_000, 120_000));
    let client = reqwest::Client::builder()
        .timeout(timeout)
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;

    let mut header_map = HeaderMap::new();
    for (k, v) in headers {
        if let (Ok(name), Ok(val)) = (
            HeaderName::from_bytes(k.as_bytes()),
            HeaderValue::from_str(&v),
        ) {
            header_map.insert(name, val);
        }
    }

    let builder = match method.trim().to_uppercase().as_str() {
        "GET" => client.get(trimmed),
        "POST" => client.post(trimmed),
        other => return Err(format!("Unsupported HTTP method for AI proxy: {other}")),
    };

    let builder = builder.headers(header_map);
    let builder = if let Some(payload) = body {
        builder.body(payload)
    } else {
        builder
    };

    let resp = builder
        .send()
        .await
        .map_err(|e| format!("AI HTTP request failed: {e}"))?;
    let status = resp.status().as_u16();
    let ok = resp.status().is_success();
    let text = resp
        .text()
        .await
        .map_err(|e| format!("Failed to read AI HTTP response body: {e}"))?;

    Ok(AiHttpResponsePayload {
        status,
        ok,
        body: text,
    })
}

/// 从 ~/.qpcrtools/ai-settings.json 读取持久化 AI 全局配置（独立于 .qpcrproj 工程文件）
#[tauri::command]
pub fn load_ai_settings() -> Result<Option<String>, String> {
    let path = qpcrtools_config_dir()?.join("ai-settings.json");
    if !path.is_file() {
        return Ok(None);
    }
    let content =
        fs::read_to_string(&path).map_err(|e| format!("Failed to read AI settings: {e}"))?;
    Ok(Some(content))
}

/// 将全局 AI 配置原子写入 ~/.qpcrtools/ai-settings.json（POSIX 下强制 0600 权限保护密钥）
#[tauri::command]
pub fn save_ai_settings(json_data: String) -> Result<bool, String> {
    let dir = qpcrtools_config_dir()?;
    ensure_private_dir(&dir)?;
    let path = dir.join("ai-settings.json");
    let tmp_path = dir.join("ai-settings.json.tmp");
    fs::write(&tmp_path, json_data.as_bytes())
        .map_err(|e| format!("Failed to write temporary AI settings: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&tmp_path, fs::Permissions::from_mode(0o600));
    }
    fs::rename(&tmp_path, &path).map_err(|e| format!("Failed to save AI settings: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }
    Ok(true)
}

/// 读取 ~/.qpcrtools/cache/models_dev.json 本地 24h 模型目录缓存
#[tauri::command]
pub fn load_models_dev_cache() -> Result<Option<ModelsDevCachePayload>, String> {
    let path = qpcrtools_config_dir()?.join("cache").join("models_dev.json");
    if !path.is_file() {
        return Ok(None);
    }
    let meta = fs::metadata(&path).map_err(|e| format!("Failed to stat cache file: {e}"))?;
    let mtime_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let data = fs::read_to_string(&path).map_err(|e| format!("Failed to read cache file: {e}"))?;
    Ok(Some(ModelsDevCachePayload { mtime_ms, data }))
}

/// 原子写入 ~/.qpcrtools/cache/models_dev.json 本地模型目录缓存
#[tauri::command]
pub fn save_models_dev_cache(json_data: String) -> Result<bool, String> {
    let cache_dir = qpcrtools_config_dir()?.join("cache");
    fs::create_dir_all(&cache_dir).map_err(|e| format!("Failed to create cache dir: {e}"))?;
    let path = cache_dir.join("models_dev.json");
    let tmp_path = cache_dir.join("models_dev.json.tmp");
    fs::write(&tmp_path, json_data.as_bytes())
        .map_err(|e| format!("Failed to write cache temp file: {e}"))?;
    fs::rename(&tmp_path, &path).map_err(|e| format!("Failed to save cache file: {e}"))?;
    Ok(true)
}
