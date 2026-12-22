import test from 'node:test';
import assert from 'node:assert/strict';
import {
  base64ToUint8Array,
  getDisplayFileName,
  inferEditableFormatFromName,
  isEditableExportFormat,
  uint8ArrayToBase64,
  writeBytesToSourceDiskFile,
  type FileSystemFileHandleLike,
} from './nativeFileBridge';
import { buildDocxBytes, parseDocxBytesToHtml } from './documentExport';

test('inferEditableFormatFromName identifies editable source formats accurately', () => {
  assert.equal(inferEditableFormatFromName('MyNovel.docx'), 'docx');
  assert.equal(inferEditableFormatFromName('CHAPTER_1.DOCX'), 'docx');
  assert.equal(inferEditableFormatFromName('draft.odt'), 'odt');
  assert.equal(inferEditableFormatFromName('notes.md'), 'md');
  assert.equal(inferEditableFormatFromName('outline.markdown'), 'md');
  assert.equal(inferEditableFormatFromName('plain.txt'), 'md');
  assert.equal(inferEditableFormatFromName('book.epub'), null);
  assert.equal(inferEditableFormatFromName('proof.pdf'), null);
  assert.equal(inferEditableFormatFromName('index.html'), null);
});

test('getDisplayFileName extracts basename from macOS, Linux, and Windows paths', () => {
  assert.equal(getDisplayFileName('/Users/jakecarlsen/Documents/MyNovel.docx'), 'MyNovel.docx');
  assert.equal(getDisplayFileName('C:\\Users\\Jake\\Novel.docx'), 'Novel.docx');
  assert.equal(getDisplayFileName('ChapterOne.odt'), 'ChapterOne.odt');
});

test('isEditableExportFormat distinguishes writable source formats from one-way exports', () => {
  assert.equal(isEditableExportFormat('docx'), true);
  assert.equal(isEditableExportFormat('odt'), true);
  assert.equal(isEditableExportFormat('md'), true);
  assert.equal(isEditableExportFormat('pdf'), false);
  assert.equal(isEditableExportFormat('epub'), false);
});

test('uint8ArrayToBase64 and base64ToUint8Array round-trip real binary DOCX bytes losslessly', async () => {
  const docxBytes = await buildDocxBytes(
    'Source Test',
    '<h1>Chapter One</h1><p>Direct source-file save test.</p>'
  );
  const encoded = uint8ArrayToBase64(docxBytes);
  const decoded = base64ToUint8Array(encoded);
  assert.equal(decoded.byteLength, docxBytes.byteLength);
  for (let i = 0; i < docxBytes.byteLength; i++) {
    assert.equal(decoded[i], docxBytes[i]);
  }
  const parsedHtml = await parseDocxBytesToHtml(decoded);
  assert.ok(parsedHtml.includes('Direct source-file save test.'));
});

test('writeBytesToSourceDiskFile overwrites a browser FileSystemFileHandle with write permission check', async () => {
  let writtenBlob: Blob | null = null;
  let closed = false;
  let permissionRequested = false;

  const mockHandle: FileSystemFileHandleLike = {
    name: 'Novel.docx',
    async getFile() {
      return new File([], 'Novel.docx');
    },
    async queryPermission() {
      return 'prompt';
    },
    async requestPermission() {
      permissionRequested = true;
      return 'granted';
    },
    async createWritable() {
      return {
        async write(data) {
          writtenBlob =
            data instanceof Blob
              ? data
              : new Blob([data instanceof Uint8Array ? (data.buffer as ArrayBuffer) : data]);
        },
        async close() {
          closed = true;
        },
      };
    },
  };

  const docxBytes = await buildDocxBytes('Novel', '<p>Updated directly on disk.</p>');
  const blob = new Blob([docxBytes.buffer as ArrayBuffer]);
  const res = await writeBytesToSourceDiskFile(
    { kind: 'web-handle', handle: mockHandle, format: 'docx', name: 'Novel.docx' },
    docxBytes,
    blob
  );

  assert.equal(res.ok, true);
  assert.equal(permissionRequested, true);
  assert.equal(closed, true);
  assert.ok(writtenBlob !== null);

  const savedBuf = await (writtenBlob as Blob).arrayBuffer();
  const roundTripped = await parseDocxBytesToHtml(savedBuf);
  assert.ok(roundTripped.includes('Updated directly on disk.'));
});

test('printCurrentDocument invokes native Tauri print_document when available and falls back to window.print', async () => {
  const { printCurrentDocument } = await import('./nativeFileBridge');
  const g = globalThis as unknown as {
    window?: {
      __TAURI_INTERNALS__?: { invoke: (cmd: string) => Promise<unknown> };
      print?: () => void;
    };
  };
  const prevWindow = g.window;

  try {
    let tauriCmd = '';
    let browserPrintCalled = false;
    g.window = {
      __TAURI_INTERNALS__: {
        invoke: async (cmd: string) => {
          tauriCmd = cmd;
        },
      },
      print: () => {
        browserPrintCalled = true;
      },
    };
    const nativeRes = await printCurrentDocument();
    assert.equal(nativeRes.method, 'tauri');
    assert.equal(tauriCmd, 'print_document');
    assert.equal(browserPrintCalled, false);

    // Browser fallback when not running in Tauri desktop
    g.window = {
      print: () => {
        browserPrintCalled = true;
      },
    };
    const webRes = await printCurrentDocument();
    assert.equal(webRes.method, 'browser');
    assert.equal(browserPrintCalled, true);
  } finally {
    g.window = prevWindow;
  }
});
