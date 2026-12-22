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
conf.app.security = { ...(conf.app.security || {}), csp: null };
conf.app.windows = [
  {
    title: 'PhosphorWrite',
    width: 1360,
    height: 860,
    minWidth: 390,
    minHeight: 600,
    resizable: true,
  },
];
conf.bundle = {
  ...(conf.bundle || {}),
  active: true,
  targets: 'all',
};
fs.writeFileSync(confPath, JSON.stringify(conf, null, 2) + '\n', 'utf8');

// 2. Ensure tauri-plugin-dialog = "2" is present in Cargo.toml
let cargoToml = fs.readFileSync(cargoPath, 'utf8');
if (!cargoToml.includes('tauri-plugin-dialog')) {
  cargoToml = cargoToml.replace(
    /(\[dependencies\]\s*\n)/,
    '$1tauri-plugin-dialog = "2"\n'
  );
  fs.writeFileSync(cargoPath, cargoToml, 'utf8');
}

// 3. Write native Rust Open / Save / Save As commands with atomic disk writes
const libRs = `use serde::Serialize;
use std::fs;
use std::path::Path;
use std::sync::mpsc;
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            pick_open_document,
            write_file_bytes,
            pick_save_document,
            print_document
        ])
        .run(tauri::generate_context!())
        .expect("error while running PhosphorWrite");
}
`;

fs.writeFileSync(libRsPath, libRs, 'utf8');
console.log('Configured Tauri v2 bundle + native Open/Save/Save As/Print commands.');
