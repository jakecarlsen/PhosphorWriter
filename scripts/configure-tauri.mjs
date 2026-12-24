import fs from 'node:fs';
import path from 'node:path';

const tauriDir = path.resolve(process.cwd(), 'src-tauri');
const confPath = path.join(tauriDir, 'tauri.conf.json');
const cargoPath = path.join(tauriDir, 'Cargo.toml');
const libRsPath = path.join(tauriDir, 'src', 'lib.rs');

if (!fs.existsSync(confPath)) {
  console.error('Error: src-tauri/tauri.conf.json not found. Run npx tauri init first.');
  process.exit(1);
}

// 1. Configure tauri.conf.json
const conf = JSON.parse(fs.readFileSync(confPath, 'utf8'));
conf.productName = 'PhosphorWrite';
conf.version = '1.0.0';
conf.identifier = 'com.phosphorwrite.editor';
conf.build = {
  ...(conf.build || {}),
  frontendDist: '../dist',
  devUrl: 'http://localhost:3000',
  beforeDevCommand: 'npm run dev',
  beforeBuildCommand: 'npm run build',
};
conf.app = conf.app || {};
conf.app.withGlobalTauri = true;
conf.app.security = { ...(conf.app.security || {}), csp: null };
conf.app.windows = [
  {
    label: 'main',
    title: 'PhosphorWrite',
    width: 1360,
    height: 860,
    minWidth: 390,
    minHeight: 600,
    resizable: true,
  },
];

// Include pre-bundled llama-server binary directory in resources ONLY if llama-server actually exists
const stagedLlamaDir = path.join(tauriDir, 'resources', 'llama-bin');
const stagedLlamaBin = path.join(stagedLlamaDir, 'llama-server');
const hasStagedLlama = fs.existsSync(stagedLlamaBin);

conf.bundle = {
  ...(conf.bundle || {}),
  active: true,
  targets: 'all',
  ...(hasStagedLlama ? { resources: ['resources/llama-bin/*'] } : {}),
};
if (!hasStagedLlama && conf.bundle.resources) {
  delete conf.bundle.resources;
}
fs.writeFileSync(confPath, JSON.stringify(conf, null, 2) + '\n', 'utf8');

// 1b. Allow detached multi-monitor windows (panel-*) in Tauri v2 capabilities
const capPath = path.join(tauriDir, 'capabilities', 'default.json');
if (fs.existsSync(capPath)) {
  try {
    const cap = JSON.parse(fs.readFileSync(capPath, 'utf8'));
    const windows = Array.isArray(cap.windows) ? cap.windows : ['main'];
    if (!windows.includes('panel-*')) {
      windows.push('panel-*');
    }
    cap.windows = windows;
    fs.writeFileSync(capPath, JSON.stringify(cap, null, 2) + '\n', 'utf8');
  } catch (err) {
    console.warn('Warning: could not update capabilities/default.json:', err);
  }
}

// 2. Ensure tauri-plugin-dialog = "2" is present in Cargo.toml
let cargoToml = fs.readFileSync(cargoPath, 'utf8');
if (!cargoToml.includes('tauri-plugin-dialog')) {
  cargoToml = cargoToml.replace(
    /(\[dependencies\]\s*\n)/,
    '$1tauri-plugin-dialog = "2"\n'
  );
  fs.writeFileSync(cargoPath, cargoToml, 'utf8');
}

// 3. Write native Rust commands:
//    - Open / Save / Save As / Print
//    - Native multi-monitor detached panels (WebviewWindowBuilder)
//    - Zero-Ollama Embedded Local AI engine (llama-server manager + GGUF downloader + engine updater)
const libRs = `use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    mpsc, Arc, Mutex,
};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{Emitter, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenedFilePayload {
    path: String,
    name: String,
    bytes_base64: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SavedFilePayload {
    path: String,
    name: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct LocalGgufFilePayload {
    file_name: String,
    file_path: String,
    size_bytes: u64,
    modified_at_ms: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct EmbeddedAiStatusPayload {
    engine_installed: bool,
    engine_path: Option<String>,
    engine_version: Option<String>,
    models_dir: String,
    running: bool,
    active_model_path: Option<String>,
    port: u16,
    installed_models: Vec<LocalGgufFilePayload>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DownloadProgressPayload {
    file_name: String,
    downloaded_bytes: u64,
    total_bytes: u64,
    percent: u8,
    status: String,
    message: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StartedEnginePayload {
    base_url: String,
    model_path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdatedEnginePayload {
    engine_path: String,
    engine_version: String,
}

struct ActiveDownloadEntry {
    progress: DownloadProgressPayload,
    cancel_flag: Arc<AtomicBool>,
}

struct ActiveDownloadsHandle(Mutex<HashMap<String, ActiveDownloadEntry>>);

impl ActiveDownloadsHandle {
    fn new() -> Self {
        Self(Mutex::new(HashMap::new()))
    }

    fn start(&self, file_name: &str, total_bytes: u64) -> Arc<AtomicBool> {
        let cancel_flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut map) = self.0.lock() {
            map.insert(
                file_name.to_string(),
                ActiveDownloadEntry {
                    progress: DownloadProgressPayload {
                        file_name: file_name.to_string(),
                        downloaded_bytes: 0,
                        total_bytes,
                        percent: 0,
                        status: "connecting".to_string(),
                        message: None,
                    },
                    cancel_flag: Arc::clone(&cancel_flag),
                },
            );
        }
        cancel_flag
    }

    fn update(&self, payload: &DownloadProgressPayload) {
        if let Ok(mut map) = self.0.lock() {
            if let Some(entry) = map.get_mut(&payload.file_name) {
                entry.progress = payload.clone();
            }
        }
    }

    fn get(&self, file_name: &str) -> Option<DownloadProgressPayload> {
        self.0
            .lock()
            .ok()
            .and_then(|map| map.get(file_name).map(|e| e.progress.clone()))
    }

    fn cancel(&self, file_name: &str) -> bool {
        if let Ok(map) = self.0.lock() {
            if let Some(entry) = map.get(file_name) {
                entry.cancel_flag.store(true, Ordering::Relaxed);
                return true;
            }
        }
        false
    }

    fn remove(&self, file_name: &str) {
        if let Ok(mut map) = self.0.lock() {
            map.remove(file_name);
        }
    }
}

struct ManagedLlamaState {
    child: Option<Child>,
    active_model_path: Option<String>,
    port: u16,
}

struct EmbeddedServerHandle(Mutex<ManagedLlamaState>);

impl EmbeddedServerHandle {
    fn new() -> Self {
        Self(Mutex::new(ManagedLlamaState {
            child: None,
            active_model_path: None,
            port: 11435,
        }))
    }

    fn stop_locked(state: &mut ManagedLlamaState) {
        if let Some(mut child) = state.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        state.active_model_path = None;
    }

    fn stop(&self) {
        if let Ok(mut guard) = self.0.lock() {
            Self::stop_locked(&mut guard);
        }
    }
}

const B64_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn base64_encode(input: &[u8]) -> String {
    let mut out = String::with_capacity(((input.len() + 2) / 3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;

        out.push(B64_TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(B64_TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(B64_TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(B64_TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn base64_decode(input: &str) -> Result<Vec<u8>, String> {
    let mut vals: Vec<u8> = Vec::with_capacity(input.len());
    for byte in input.bytes() {
        if byte.is_ascii_whitespace() {
            continue;
        }
        if byte == b'=' {
            break;
        }
        let v = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return Err(format!("Invalid base64 byte: {}", byte)),
        };
        vals.push(v);
    }

    let mut out = Vec::with_capacity((vals.len() * 3) / 4);
    let mut i = 0;
    while i + 1 < vals.len() {
        let a = vals[i] as u32;
        let b = vals[i + 1] as u32;
        out.push(((a << 2) | (b >> 4)) as u8);
        if i + 2 < vals.len() {
            let c = vals[i + 2] as u32;
            out.push((((b & 0x0F) << 4) | (c >> 2)) as u8);
            if i + 3 < vals.len() {
                let d = vals[i + 3] as u32;
                out.push((((c & 0x03) << 6) | d) as u8);
            }
        }
        i += 4;
    }
    Ok(out)
}

fn atomic_write_file(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("document");
    let tmp_path = path.with_file_name(format!(".{}.phosphorwrite.tmp", file_name));
    if fs::write(&tmp_path, bytes).is_ok() {
        if fs::rename(&tmp_path, path).is_ok() {
            return Ok(());
        }
        let _ = fs::remove_file(&tmp_path);
    }
    fs::write(path, bytes).map_err(|e| format!("Failed to write file: {}", e))
}

fn is_safe_gguf_filename(name: &str) -> bool {
    if name.is_empty() || name.len() > 180 {
        return false;
    }
    if name.contains('/') || name.contains('\\\\') || name.contains("..") {
        return false;
    }
    let lower = name.to_ascii_lowercase();
    if !lower.ends_with(".gguf") {
        return false;
    }
    name.bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-')
}

fn is_trusted_https_url(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else {
        return false;
    };
    let host = rest.split('/').next().unwrap_or("").to_ascii_lowercase();
    matches!(
        host.as_str(),
        "huggingface.co"
            | "cdn-lfs.hf.co"
            | "cdn-lfs-us-1.hf.co"
            | "github.com"
            | "objects.githubusercontent.com"
            | "release-assets.githubusercontent.com"
    ) || host.ends_with(".huggingface.co")
}

fn get_models_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Could not resolve app data directory: {}", e))?;
    let dir = base.join("models");
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create models directory: {}", e))?;
    Ok(dir)
}

fn get_engine_bin_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Could not resolve app data directory: {}", e))?;
    let dir = base.join("bin");
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create engine bin directory: {}", e))?;
    Ok(dir)
}

fn locate_llama_server_binary(app: &tauri::AppHandle) -> Option<(PathBuf, Option<String>)> {
    // 1. User-updated engine inside AppData/bin (preferred so engine updates override bundled binary)
    if let Ok(bin_dir) = get_engine_bin_dir(app) {
        let candidate = bin_dir.join("llama-server");
        if candidate.is_file() {
            let ver = fs::read_to_string(bin_dir.join("engine-version.txt"))
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            return Some((candidate, ver));
        }
    }

    // 2. Pre-bundled engine inside Tauri app bundle resources
    if let Ok(res_dir) = app.path().resource_dir() {
        let bundled = res_dir.join("resources").join("llama-bin").join("llama-server");
        if bundled.is_file() {
            let ver = fs::read_to_string(
                res_dir.join("resources").join("llama-bin").join("engine-version.txt"),
            )
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
            return Some((bundled, ver.or(Some("bundled".to_string()))));
        }
    }

    // 3. System Homebrew / PATH fallback if user already installed llama.cpp
    for sys_path in ["/opt/homebrew/bin/llama-server", "/usr/local/bin/llama-server", "/usr/bin/llama-server"] {
        let p = PathBuf::from(sys_path);
        if p.is_file() {
            return Some((p, Some("system".to_string())));
        }
    }

    None
}

fn scan_models_in_dir(dir: &Path) -> Vec<LocalGgufFilePayload> {
    let mut list = Vec::new();
    let Ok(entries) = fs::read_dir(dir) else {
        return list;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if !name.to_ascii_lowercase().ends_with(".gguf") {
            continue;
        }
        let meta = entry.metadata().ok();
        let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let modified_at_ms = meta
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        list.push(LocalGgufFilePayload {
            file_name: name.to_string(),
            file_path: path.to_string_lossy().to_string(),
            size_bytes,
            modified_at_ms,
        });
    }
    list.sort_by(|a, b| b.modified_at_ms.cmp(&a.modified_at_ms));
    list
}

fn find_file_recursive(root: &Path, target_name: &str) -> Option<PathBuf> {
    let entries = fs::read_dir(root).ok()?;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            if let Some(found) = find_file_recursive(&p, target_name) {
                return Some(found);
            }
        } else if p.file_name().and_then(|n| n.to_str()) == Some(target_name) {
            return Some(p);
        }
    }
    None
}

#[tauri::command]
async fn pick_open_document(app: tauri::AppHandle) -> Result<Option<OpenedFilePayload>, String> {
    let (tx, rx) = mpsc::channel();
    app.dialog()
        .file()
        .add_filter("Documents", &["docx", "odt", "md", "markdown", "txt", "html", "htm"])
        .pick_file(move |file_path| {
            let _ = tx.send(file_path);
        });

    let selected = tauri::async_runtime::spawn_blocking(move || rx.recv().ok().flatten())
        .await
        .map_err(|e| format!("File dialog interrupted: {}", e))?;

    let Some(file_path) = selected else {
        return Ok(None);
    };

    let path_buf = file_path
        .into_path()
        .map_err(|_| "Selected file is not a local filesystem path.".to_string())?;

    let bytes = tauri::async_runtime::spawn_blocking({
        let read_path = path_buf.clone();
        move || fs::read(&read_path).map_err(|e| format!("Failed to read file: {}", e))
    })
    .await
    .map_err(|e| format!("File read failed: {}", e))??;

    let name = path_buf
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("document")
        .to_string();

    Ok(Some(OpenedFilePayload {
        path: path_buf.to_string_lossy().to_string(),
        name,
        bytes_base64: base64_encode(&bytes),
    }))
}

#[tauri::command]
async fn write_file_bytes(path: String, bytes_base64: String) -> Result<(), String> {
    let bytes = base64_decode(&bytes_base64)?;
    tauri::async_runtime::spawn_blocking(move || atomic_write_file(Path::new(&path), &bytes))
        .await
        .map_err(|e| format!("Save task interrupted: {}", e))?
}

#[tauri::command]
async fn pick_save_document(
    app: tauri::AppHandle,
    default_name: String,
    extension: String,
    filter_label: String,
    bytes_base64: String,
) -> Result<Option<SavedFilePayload>, String> {
    let (tx, rx) = mpsc::channel();
    let clean_ext = extension.trim_start_matches('.').to_string();

    let mut builder = app.dialog().file().set_file_name(&default_name);
    if !clean_ext.is_empty() {
        builder = builder.add_filter(&filter_label, &[clean_ext.as_str()]);
    }
    builder.save_file(move |file_path| {
        let _ = tx.send(file_path);
    });

    let selected = tauri::async_runtime::spawn_blocking(move || rx.recv().ok().flatten())
        .await
        .map_err(|e| format!("Save dialog interrupted: {}", e))?;

    let Some(file_path) = selected else {
        return Ok(None);
    };

    let path_buf = file_path
        .into_path()
        .map_err(|_| "Selected destination is not a local filesystem path.".to_string())?;

    let bytes = base64_decode(&bytes_base64)?;
    tauri::async_runtime::spawn_blocking({
        let write_path = path_buf.clone();
        move || atomic_write_file(&write_path, &bytes)
    })
    .await
    .map_err(|e| format!("Save task interrupted: {}", e))??;

    let name = path_buf
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(&default_name)
        .to_string();

    Ok(Some(SavedFilePayload {
        path: path_buf.to_string_lossy().to_string(),
        name,
    }))
}

#[tauri::command]
fn print_document(webview: tauri::WebviewWindow) -> Result<(), String> {
    webview
        .print()
        .map_err(|e| format!("Native print dialog failed: {}", e))
}

#[tauri::command]
fn open_detached_panel(
    app: tauri::AppHandle,
    panel: String,
    title: String,
    width: f64,
    height: f64,
) -> Result<(), String> {
    let clean_panel = match panel.as_str() {
        "outline" | "story-notes" | "comments" => panel,
        _ => return Err("Unsupported detached panel identifier.".to_string()),
    };
    let label = format!("panel-{}", clean_panel);

    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let url = WebviewUrl::App(PathBuf::from(format!("index.html?panel={}", clean_panel)));
    WebviewWindowBuilder::new(&app, &label, url)
        .title(&title)
        .inner_size(width.clamp(300.0, 960.0), height.clamp(420.0, 1100.0))
        .min_inner_size(280.0, 380.0)
        .resizable(true)
        .build()
        .map_err(|e| format!("Could not open detached window: {}", e))?;

    Ok(())
}

#[tauri::command]
fn close_detached_panel(app: tauri::AppHandle, panel: String) -> Result<(), String> {
    let label = format!("panel-{}", panel);
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.close();
    }
    Ok(())
}

#[tauri::command]
fn get_embedded_ai_status(
    app: tauri::AppHandle,
    server: tauri::State<'_, EmbeddedServerHandle>,
) -> Result<EmbeddedAiStatusPayload, String> {
    let models_dir = get_models_dir(&app)?;
    let installed_models = scan_models_in_dir(&models_dir);
    let engine = locate_llama_server_binary(&app);

    let (running, active_model_path, port) = {
        let mut guard = server
            .0
            .lock()
            .map_err(|_| "Embedded AI server state lock error.".to_string())?;
        let mut is_running = false;
        if let Some(child) = guard.child.as_mut() {
            match child.try_wait() {
                Ok(None) => is_running = true,
                _ => {
                    guard.child = None;
                    guard.active_model_path = None;
                }
            }
        }
        (is_running, guard.active_model_path.clone(), guard.port)
    };

    Ok(EmbeddedAiStatusPayload {
        engine_installed: engine.is_some(),
        engine_path: engine.as_ref().map(|(p, _)| p.to_string_lossy().to_string()),
        engine_version: engine.and_then(|(_, v)| v),
        models_dir: models_dir.to_string_lossy().to_string(),
        running,
        active_model_path,
        port,
        installed_models,
    })
}

#[tauri::command]
async fn pick_local_gguf_model(
    app: tauri::AppHandle,
) -> Result<Option<LocalGgufFilePayload>, String> {
    let (tx, rx) = mpsc::channel();
    app.dialog()
        .file()
        .add_filter("GGUF Local AI Models", &["gguf"])
        .pick_file(move |file_path| {
            let _ = tx.send(file_path);
        });

    let selected = tauri::async_runtime::spawn_blocking(move || rx.recv().ok().flatten())
        .await
        .map_err(|e| format!("Model file dialog interrupted: {}", e))?;

    let Some(file_path) = selected else {
        return Ok(None);
    };

    let path_buf = file_path
        .into_path()
        .map_err(|_| "Selected model is not a local filesystem path.".to_string())?;

    let meta = fs::metadata(&path_buf).map_err(|e| format!("Could not inspect model file: {}", e))?;
    let file_name = path_buf
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("model.gguf")
        .to_string();

    Ok(Some(LocalGgufFilePayload {
        file_name,
        file_path: path_buf.to_string_lossy().to_string(),
        size_bytes: meta.len(),
        modified_at_ms: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0),
    }))
}

fn probe_remote_content_length(url: &str) -> Option<u64> {
    let out = Command::new("curl")
        .args(["-sI", "--connect-timeout", "5", "--max-time", "6", url])
        .output()
        .ok()?;
    let headers = String::from_utf8_lossy(&out.stdout);
    let mut linked_size: Option<u64> = None;
    let mut content_len: Option<u64> = None;
    for line in headers.lines() {
        let lower = line.to_ascii_lowercase();
        if let Some(rest) = lower.strip_prefix("x-linked-size:") {
            if let Ok(val) = rest.trim().parse::<u64>() {
                if val > 0 {
                    linked_size = Some(val);
                }
            }
        } else if let Some(rest) = lower.strip_prefix("content-length:") {
            if let Ok(val) = rest.trim().parse::<u64>() {
                if val > 100_000 {
                    content_len = Some(val);
                }
            }
        }
    }
    linked_size.or(content_len)
}

#[tauri::command]
fn get_local_download_progress(
    downloads: tauri::State<'_, ActiveDownloadsHandle>,
    file_name: String,
) -> Option<DownloadProgressPayload> {
    downloads.get(&file_name)
}

#[tauri::command]
fn cancel_local_model_download(
    downloads: tauri::State<'_, ActiveDownloadsHandle>,
    file_name: String,
) -> Result<bool, String> {
    if !is_safe_gguf_filename(&file_name) {
        return Err("Invalid GGUF model filename.".to_string());
    }
    Ok(downloads.cancel(&file_name))
}

#[tauri::command]
async fn download_local_model(
    app: tauri::AppHandle,
    url: String,
    file_name: String,
    expected_bytes: u64,
) -> Result<LocalGgufFilePayload, String> {
    if !is_trusted_https_url(&url) {
        return Err("Blocked untrusted download host. Only Hugging Face and GitHub HTTPS URLs are permitted.".to_string());
    }
    if !is_safe_gguf_filename(&file_name) {
        return Err("Invalid GGUF model filename.".to_string());
    }

    let models_dir = get_models_dir(&app)?;
    let final_path = models_dir.join(&file_name);
    let tmp_path = models_dir.join(format!(".{}.part", file_name));

    let app_clone = app.clone();
    let file_name_clone = file_name.clone();
    let tmp_clone = tmp_path.clone();
    let final_clone = final_path.clone();

    tauri::async_runtime::spawn_blocking(move || -> Result<LocalGgufFilePayload, String> {
        let cancel_flag = app_clone
            .try_state::<ActiveDownloadsHandle>()
            .map(|h| h.start(&file_name_clone, expected_bytes))
            .unwrap_or_else(|| Arc::new(AtomicBool::new(false)));

        let publish = |payload: DownloadProgressPayload| {
            if let Some(h) = app_clone.try_state::<ActiveDownloadsHandle>() {
                h.update(&payload);
            }
            let _ = app_clone.emit("embedded-model-download-progress", payload);
        };

        publish(DownloadProgressPayload {
            file_name: file_name_clone.clone(),
            downloaded_bytes: 0,
            total_bytes: expected_bytes,
            percent: 0,
            status: "connecting".to_string(),
            message: None,
        });

        let total_bytes = probe_remote_content_length(&url).unwrap_or(expected_bytes);

        if cancel_flag.load(Ordering::Relaxed) {
            if let Some(h) = app_clone.try_state::<ActiveDownloadsHandle>() {
                h.remove(&file_name_clone);
            }
            return Err("Download cancelled.".to_string());
        }

        let _ = fs::remove_file(&tmp_clone);

        let mut child = Command::new("curl")
            .args([
                "-fL",
                "--connect-timeout",
                "20",
                "--speed-limit",
                "1024",
                "--speed-time",
                "45",
                "--retry",
                "2",
                "--silent",
                "--show-error",
                "-o",
            ])
            .arg(&tmp_clone)
            .arg(&url)
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| {
                if let Some(h) = app_clone.try_state::<ActiveDownloadsHandle>() {
                    h.remove(&file_name_clone);
                }
                format!("Failed to start curl download: {}", e)
            })?;

        let exit_status = loop {
            if cancel_flag.load(Ordering::Relaxed) {
                let _ = child.kill();
                let _ = child.wait();
                let _ = fs::remove_file(&tmp_clone);
                publish(DownloadProgressPayload {
                    file_name: file_name_clone.clone(),
                    downloaded_bytes: 0,
                    total_bytes,
                    percent: 0,
                    status: "cancelled".to_string(),
                    message: Some("Download cancelled.".to_string()),
                });
                if let Some(h) = app_clone.try_state::<ActiveDownloadsHandle>() {
                    h.remove(&file_name_clone);
                }
                return Err("Download cancelled.".to_string());
            }

            let bytes = fs::metadata(&tmp_clone).map(|m| m.len()).unwrap_or(0);
            let effective_total = total_bytes.max(bytes);
            let pct = if effective_total > 0 {
                ((bytes.saturating_mul(100)) / effective_total).min(99) as u8
            } else {
                0
            };

            publish(DownloadProgressPayload {
                file_name: file_name_clone.clone(),
                downloaded_bytes: bytes,
                total_bytes: effective_total,
                percent: pct,
                status: if bytes > 0 {
                    "downloading".to_string()
                } else {
                    "connecting".to_string()
                },
                message: None,
            });

            match child.try_wait() {
                Ok(Some(status)) => break status,
                Ok(None) => std::thread::sleep(Duration::from_millis(350)),
                Err(e) => {
                    let _ = child.kill();
                    let _ = fs::remove_file(&tmp_clone);
                    if let Some(h) = app_clone.try_state::<ActiveDownloadsHandle>() {
                        h.remove(&file_name_clone);
                    }
                    return Err(format!("Download process error: {}", e));
                }
            }
        };

        let mut stderr_text = String::new();
        if let Some(mut err_pipe) = child.stderr.take() {
            let _ = err_pipe.read_to_string(&mut stderr_text);
        }

        if !exit_status.success() {
            let _ = fs::remove_file(&tmp_clone);
            let trimmed = stderr_text.trim().to_string();
            let detail = if !trimmed.is_empty() {
                trimmed
            } else {
                format!(
                    "Download failed (curl exit {}). Check internet connection or Hugging Face availability.",
                    exit_status
                )
            };
            publish(DownloadProgressPayload {
                file_name: file_name_clone.clone(),
                downloaded_bytes: 0,
                total_bytes,
                percent: 0,
                status: "error".to_string(),
                message: Some(detail.clone()),
            });
            if let Some(h) = app_clone.try_state::<ActiveDownloadsHandle>() {
                h.remove(&file_name_clone);
            }
            return Err(detail);
        }

        fs::rename(&tmp_clone, &final_clone)
            .map_err(|e| format!("Failed to finalize model file: {}", e))?;
        let final_size = fs::metadata(&final_clone).map(|m| m.len()).unwrap_or(total_bytes);

        publish(DownloadProgressPayload {
            file_name: file_name_clone.clone(),
            downloaded_bytes: final_size,
            total_bytes: final_size,
            percent: 100,
            status: "completed".to_string(),
            message: None,
        });
        if let Some(h) = app_clone.try_state::<ActiveDownloadsHandle>() {
            h.remove(&file_name_clone);
        }

        Ok(LocalGgufFilePayload {
            file_name: file_name_clone,
            file_path: final_clone.to_string_lossy().to_string(),
            size_bytes: final_size,
            modified_at_ms: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0),
        })
    })
    .await
    .map_err(|e| format!("Download task interrupted: {}", e))?
}

#[tauri::command]
fn delete_local_model(
    app: tauri::AppHandle,
    server: tauri::State<'_, EmbeddedServerHandle>,
    file_name: String,
) -> Result<(), String> {
    if !is_safe_gguf_filename(&file_name) {
        return Err("Invalid model filename.".to_string());
    }
    let models_dir = get_models_dir(&app)?;
    let target = models_dir.join(&file_name);
    let target_str = target.to_string_lossy().to_string();

    if let Ok(mut guard) = server.0.lock() {
        if guard.active_model_path.as_deref() == Some(target_str.as_str()) {
            EmbeddedServerHandle::stop_locked(&mut guard);
        }
    }

    if target.exists() {
        fs::remove_file(&target).map_err(|e| format!("Could not delete model file: {}", e))?;
    }
    Ok(())
}

#[tauri::command]
async fn update_llama_engine(
    app: tauri::AppHandle,
    server: tauri::State<'_, EmbeddedServerHandle>,
    url: String,
    version_tag: String,
) -> Result<UpdatedEnginePayload, String> {
    if !is_trusted_https_url(&url) {
        return Err("Blocked untrusted engine download URL.".to_string());
    }
    server.stop();

    let bin_dir = get_engine_bin_dir(&app)?;
    let tmp_dir = bin_dir.join(".update-stage");
    let _ = fs::remove_dir_all(&tmp_dir);
    fs::create_dir_all(&tmp_dir).map_err(|e| format!("Could not prepare staging directory: {}", e))?;

    let is_zip = url.to_ascii_lowercase().ends_with(".zip");
    let archive_path = tmp_dir.join(if is_zip { "llama.zip" } else { "llama.tar.gz" });

    let bin_dir_clone = bin_dir.clone();
    let tag_clone = version_tag.clone();

    tauri::async_runtime::spawn_blocking(move || -> Result<UpdatedEnginePayload, String> {
        let dl = Command::new("curl")
            .args(["-fL", "--retry", "2", "--silent", "--show-error", "-o"])
            .arg(&archive_path)
            .arg(&url)
            .status()
            .map_err(|e| format!("Failed to launch curl for engine update: {}", e))?;
        if !dl.success() {
            let _ = fs::remove_dir_all(&tmp_dir);
            return Err("Failed to download llama.cpp engine archive.".to_string());
        }

        let extract = if is_zip {
            Command::new("unzip")
                .args(["-oq"])
                .arg(&archive_path)
                .arg("-d")
                .arg(&tmp_dir)
                .status()
        } else {
            Command::new("tar")
                .args(["-xzf"])
                .arg(&archive_path)
                .arg("-C")
                .arg(&tmp_dir)
                .status()
        }
        .map_err(|e| format!("Failed to extract engine archive: {}", e))?;

        if !extract.success() {
            let _ = fs::remove_dir_all(&tmp_dir);
            return Err("Could not unpack downloaded llama-server archive.".to_string());
        }

        let Some(found_bin) = find_file_recursive(&tmp_dir, "llama-server") else {
            let _ = fs::remove_dir_all(&tmp_dir);
            return Err("Archive did not contain a llama-server binary.".to_string());
        };

        // Copy llama-server and sibling shared libraries (.dylib / .so / .metallib)
        let source_dir = found_bin.parent().unwrap_or(&tmp_dir);
        if let Ok(entries) = fs::read_dir(source_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if !p.is_file() {
                    continue;
                }
                let Some(fname) = p.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };
                if fname == "llama-server"
                    || fname.ends_with(".dylib")
                    || fname.ends_with(".metallib")
                    || fname.contains(".so")
                {
                    let dest = bin_dir_clone.join(fname);
                    let _ = fs::copy(&p, &dest);
                }
            }
        }

        let final_bin = bin_dir_clone.join("llama-server");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if let Ok(meta) = fs::metadata(&final_bin) {
                let mut perms = meta.permissions();
                perms.set_mode(0o755);
                let _ = fs::set_permissions(&final_bin, perms);
            }
        }

        let _ = fs::write(bin_dir_clone.join("engine-version.txt"), &tag_clone);
        let _ = fs::remove_dir_all(&tmp_dir);

        Ok(UpdatedEnginePayload {
            engine_path: final_bin.to_string_lossy().to_string(),
            engine_version: tag_clone,
        })
    })
    .await
    .map_err(|e| format!("Engine update interrupted: {}", e))?
}

#[tauri::command]
async fn start_embedded_model(
    app: tauri::AppHandle,
    server: tauri::State<'_, EmbeddedServerHandle>,
    model_path: String,
    port: u16,
) -> Result<StartedEnginePayload, String> {
    let target_port = if port >= 1024 { port } else { 11435 };
    let path_obj = PathBuf::from(&model_path);
    if !path_obj.is_file() {
        return Err(format!("Local GGUF model file not found at: {}", model_path));
    }

    let Some((engine_bin, _)) = locate_llama_server_binary(&app) else {
        return Err(
            "Built-in llama-server engine is not installed yet. Click 'Install / Update Engine' in AI & Setup."
                .to_string(),
        );
    };

    // Fast path: already running with this exact model
    {
        let mut guard = server
            .0
            .lock()
            .map_err(|_| "Embedded server state unavailable.".to_string())?;
        if guard.active_model_path.as_deref() == Some(model_path.as_str())
            && guard.port == target_port
        {
            if let Some(child) = guard.child.as_mut() {
                if matches!(child.try_wait(), Ok(None)) {
                    return Ok(StartedEnginePayload {
                        base_url: format!("http://127.0.0.1:{}", target_port),
                        model_path,
                    });
                }
            }
        }
        // Single-model RAM swap: terminate any previous model before loading the new one
        EmbeddedServerHandle::stop_locked(&mut guard);

        let bin_dir = engine_bin.parent().map(|p| p.to_path_buf());
        let mut cmd = Command::new(&engine_bin);
        cmd.args([
            "--model",
            &model_path,
            "--host",
            "127.0.0.1",
            "--port",
            &target_port.to_string(),
            "-ngl",
            "99",
            "--ctx-size",
            "8192",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

        if let Some(dir) = bin_dir {
            cmd.current_dir(dir);
        }

        let child = cmd
            .spawn()
            .map_err(|e| format!("Failed to start built-in llama-server: {}", e))?;

        guard.child = Some(child);
        guard.active_model_path = Some(model_path.clone());
        guard.port = target_port;
    }

    // Wait briefly until local 127.0.0.1:port accepts TCP connections (up to 30 seconds for 12B load)
    let addr = format!("127.0.0.1:{}", target_port);
    let ready = tauri::async_runtime::spawn_blocking(move || {
        for _ in 0..120 {
            if TcpStream::connect_timeout(
                &addr.parse().unwrap(),
                Duration::from_millis(200),
            )
            .is_ok()
            {
                return true;
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        false
    })
    .await
    .unwrap_or(false);

    if !ready {
        return Err(
            "Built-in local engine took too long to load the model. Ensure your Mac/PC has enough free RAM and try again."
                .to_string(),
        );
    }

    Ok(StartedEnginePayload {
        base_url: format!("http://127.0.0.1:{}", target_port),
        model_path,
    })
}

#[tauri::command]
fn stop_embedded_server(server: tauri::State<'_, EmbeddedServerHandle>) -> Result<(), String> {
    server.stop();
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(EmbeddedServerHandle::new())
        .manage(ActiveDownloadsHandle::new())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            pick_open_document,
            write_file_bytes,
            pick_save_document,
            print_document,
            open_detached_panel,
            close_detached_panel,
            get_embedded_ai_status,
            pick_local_gguf_model,
            download_local_model,
            get_local_download_progress,
            cancel_local_model_download,
            delete_local_model,
            update_llama_engine,
            start_embedded_model,
            stop_embedded_server
        ])
        .build(tauri::generate_context!())
        .expect("error while building PhosphorWrite");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(handle) = app_handle.try_state::<EmbeddedServerHandle>() {
                handle.stop();
            }
        }
    });
}
`;

fs.writeFileSync(libRsPath, libRs, 'utf8');
console.log(
  'Configured Tauri v2 bundle + native Open/Save/Print + Multi-Monitor Detached Windows + Zero-Ollama Embedded AI Engine.'
);
