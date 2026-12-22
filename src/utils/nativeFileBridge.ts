import type { EditableFileFormat } from '../types/editor';
import type { ExportFormat } from './documentExport';

export interface FileSystemWritableLike {
  write: (data: Blob | ArrayBuffer | Uint8Array) => Promise<void>;
  close: () => Promise<void>;
}

export interface FileSystemFileHandleLike {
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<FileSystemWritableLike>;
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<string>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<string>;
}

interface TauriOpenedFilePayload {
  path: string;
  name: string;
  bytesBase64: string;
}

interface TauriSavedFilePayload {
  path: string;
  name: string;
}

interface TauriWindowLike extends Window {
  __TAURI_INTERNALS__?: {
    invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
  __TAURI__?: {
    core?: {
      invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    };
  };
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    excludeAcceptAllOption?: boolean;
    types?: Array<{
      description: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<FileSystemFileHandleLike[]>;
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: Array<{
      description: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<FileSystemFileHandleLike>;
}

export type OpenedDiskDocumentResult =
  | {
      kind: 'tauri';
      path: string;
      name: string;
      format: EditableFileFormat | null;
      bytes: Uint8Array;
    }
  | {
      kind: 'web-handle';
      handle: FileSystemFileHandleLike;
      name: string;
      format: EditableFileFormat | null;
      bytes: Uint8Array;
    }
  | { kind: 'cancelled' }
  | { kind: 'fallback-input' };

export type SaveAsDiskResult =
  | { kind: 'tauri'; path: string; name: string }
  | { kind: 'web-handle'; handle: FileSystemFileHandleLike; name: string }
  | { kind: 'download'; name: string }
  | { kind: 'cancelled' };

export type LinkedSourceTarget =
  | { kind: 'tauri'; path: string; format: EditableFileFormat; name: string }
  | { kind: 'web-handle'; handle: FileSystemFileHandleLike; format: EditableFileFormat; name: string };

export function inferEditableFormatFromName(filename: string): EditableFileFormat | null {
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.odt')) return 'odt';
  if (lower.endsWith('.md') || lower.endsWith('.markdown') || lower.endsWith('.txt')) return 'md';
  return null;
}

export function getDisplayFileName(filePathOrName: string): string {
  const trimmed = filePathOrName.trim();
  if (!trimmed) return 'Untitled';
  const segments = trimmed.split(/[/\\]/);
  return segments[segments.length - 1] || trimmed;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined' && typeof window === 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    let chunkStr = '';
    for (let j = 0; j < slice.length; j++) {
      chunkStr += String.fromCharCode(slice[j]);
    }
    binary += chunkStr;
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const cleaned = base64.replace(/\s+/g, '');
  if (typeof Buffer !== 'undefined' && typeof window === 'undefined') {
    const buf = Buffer.from(cleaned, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function getTauriInvoke():
  | (<T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>)
  | null {
  if (typeof window === 'undefined') return null;
  const win = window as TauriWindowLike;
  if (typeof win.__TAURI_INTERNALS__?.invoke === 'function') {
    return win.__TAURI_INTERNALS__.invoke.bind(win.__TAURI_INTERNALS__);
  }
  if (typeof win.__TAURI__?.core?.invoke === 'function') {
    return win.__TAURI__.core.invoke.bind(win.__TAURI__.core);
  }
  return null;
}

export function isEditableExportFormat(format: ExportFormat): format is EditableFileFormat {
  return format === 'docx' || format === 'odt' || format === 'md';
}

/**
 * Opens a document from disk while retaining a direct write target whenever the host
 * supports it:
 *   1. Native Tauri desktop app -> native macOS/Linux Open dialog + real disk path
 *   2. Desktop Chromium / Edge / Brave / PWA -> File System Access API writable handle
 *   3. Safari / Firefox / restricted iframe -> signals caller to trigger <input type="file">
 */
export async function openDocumentFromDisk(): Promise<OpenedDiskDocumentResult> {
  const tauriInvoke = getTauriInvoke();
  if (tauriInvoke) {
    try {
      const result = await tauriInvoke<TauriOpenedFilePayload | null>('pick_open_document');
      if (!result) return { kind: 'cancelled' };
      const name = result.name || getDisplayFileName(result.path);
      return {
        kind: 'tauri',
        path: result.path,
        name,
        format: inferEditableFormatFromName(name),
        bytes: base64ToUint8Array(result.bytesBase64 || ''),
      };
    } catch {
      // Older Tauri binary without native file commands: fall through cleanly
    }
  }

  const pickerWin = typeof window !== 'undefined' ? (window as TauriWindowLike) : null;
  if (pickerWin && typeof pickerWin.showOpenFilePicker === 'function') {
    try {
      const handles = await pickerWin.showOpenFilePicker({
        multiple: false,
        types: [
          {
            description: 'Documents (.docx, .odt, .md, .txt, .html)',
            accept: {
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
              'application/vnd.oasis.opendocument.text': ['.odt'],
              'text/markdown': ['.md', '.markdown'],
              'text/plain': ['.txt'],
              'text/html': ['.html', '.htm'],
            },
          },
        ],
      });
      const handle = handles?.[0];
      if (!handle) return { kind: 'cancelled' };
      const file = await handle.getFile();
      const buffer = await file.arrayBuffer();
      const name = handle.name || file.name;
      return {
        kind: 'web-handle',
        handle,
        name,
        format: inferEditableFormatFromName(name),
        bytes: new Uint8Array(buffer),
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { kind: 'cancelled' };
      }
      // Inside cross-origin iframe (e.g. preview sandbox), fall back cleanly to <input type="file">
    }
  }

  return { kind: 'fallback-input' };
}

/**
 * Overwrites the linked source file directly on disk (native Tauri path or browser FileSystemFileHandle).
 */
export async function writeBytesToSourceDiskFile(
  target: LinkedSourceTarget,
  bytes: Uint8Array,
  blob: Blob
): Promise<{ ok: boolean; error?: string }> {
  if (target.kind === 'tauri') {
    const tauriInvoke = getTauriInvoke();
    if (!tauriInvoke) {
      return { ok: false, error: 'Native desktop file bridge is unavailable.' };
    }
    try {
      await tauriInvoke('write_file_bytes', {
        path: target.path,
        bytesBase64: uint8ArrayToBase64(bytes),
      });
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to write directly to source file.',
      };
    }
  }

  try {
    if (typeof target.handle.queryPermission === 'function') {
      const state = await target.handle.queryPermission({ mode: 'readwrite' });
      if (state !== 'granted' && typeof target.handle.requestPermission === 'function') {
        const nextState = await target.handle.requestPermission({ mode: 'readwrite' });
        if (nextState !== 'granted') {
          return { ok: false, error: 'Write permission to the source file was denied.' };
        }
      }
    }
    const writable = await target.handle.createWritable();
    await writable.write(blob);
    await writable.close();
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to overwrite linked file.',
    };
  }
}

/**
 * Prompts a native Save As dialog (Tauri desktop or Chromium File System Access API),
 * writes the payload, and returns the newly linked disk target. Falls back to standard download.
 */
export async function saveDocumentAsToDisk(options: {
  filename: string;
  extension: string;
  filterLabel: string;
  mimeType: string;
  bytes: Uint8Array;
  blob: Blob;
  triggerDownloadFallback: (blob: Blob, filename: string) => void;
}): Promise<SaveAsDiskResult> {
  const { filename, extension, filterLabel, mimeType, bytes, blob, triggerDownloadFallback } = options;

  const tauriInvoke = getTauriInvoke();
  if (tauriInvoke) {
    try {
      const saved = await tauriInvoke<TauriSavedFilePayload | null>('pick_save_document', {
        defaultName: filename,
        extension: extension.replace(/^\./, ''),
        filterLabel,
        bytesBase64: uint8ArrayToBase64(bytes),
      });
      if (!saved) return { kind: 'cancelled' };
      return {
        kind: 'tauri',
        path: saved.path,
        name: saved.name || getDisplayFileName(saved.path),
      };
    } catch {
      // Older Tauri binary without native save command: fall through to browser path
    }
  }

  const pickerWin = typeof window !== 'undefined' ? (window as TauriWindowLike) : null;
  if (pickerWin && typeof pickerWin.showSaveFilePicker === 'function') {
    try {
      const handle = await pickerWin.showSaveFilePicker({
        suggestedName: filename,
        types: [
          {
            description: filterLabel,
            accept: { [mimeType.split(';')[0]]: [extension] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return {
        kind: 'web-handle',
        handle,
        name: handle.name || filename,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { kind: 'cancelled' };
      }
      // Restricted iframe: fall back to browser download
    }
  }

  triggerDownloadFallback(blob, filename);
  return { kind: 'download', name: filename };
}

/**
 * Prints the current document reliably across both desktop native macOS/Linux Tauri apps
 * (invoking native Cocoa WKWebView print_document via Rust WebviewWindow::print()) and web browsers.
 */
export async function printCurrentDocument(): Promise<{ method: 'tauri' | 'browser' }> {
  const tauriInvoke = getTauriInvoke();
  if (tauriInvoke) {
    try {
      await tauriInvoke('print_document');
      return { method: 'tauri' };
    } catch {
      // Fallback to browser window.print() if running inside an older Tauri binary
    }
  }
  if (typeof window !== 'undefined' && typeof window.print === 'function') {
    window.print();
  }
  return { method: 'browser' };
}

