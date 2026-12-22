import type { StoryNote, WriterDocument } from '../types/editor';

const DB_NAME = 'phosphorwrite_manuscripts_v1';
const DB_VERSION = 2;
const STORE_NAME = 'workspace';
const HANDLES_STORE_NAME = 'file_handles';
const DOCS_RECORD_KEY = 'documents';
const STORY_NOTES_RECORD_KEY = 'story_notes';

function openManuscriptDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
        if (!db.objectStoreNames.contains(HANDLES_STORE_NAME)) {
          db.createObjectStore(HANDLES_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Persists full novel manuscripts (including 300+ page books exceeding localStorage's 5MB cap)
 * into browser/WebView IndexedDB.
 */
export async function saveDocumentsToIndexedDb(docs: WriterDocument[]): Promise<boolean> {
  const db = await openManuscriptDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(docs, DOCS_RECORD_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadDocumentsFromIndexedDb(): Promise<WriterDocument[] | null> {
  const db = await openManuscriptDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(DOCS_RECORD_KEY);
      req.onsuccess = () => {
        db.close();
        const result = req.result;
        resolve(Array.isArray(result) && result.length > 0 ? (result as WriterDocument[]) : null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function saveStoryNotesToIndexedDb(notes: StoryNote[]): Promise<boolean> {
  const db = await openManuscriptDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(notes, STORY_NOTES_RECORD_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadStoryNotesFromIndexedDb(): Promise<StoryNote[] | null> {
  const db = await openManuscriptDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(STORY_NOTES_RECORD_KEY);
      req.onsuccess = () => {
        db.close();
        const result = req.result;
        resolve(Array.isArray(result) ? (result as StoryNote[]) : null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

/**
 * Persists a browser FileSystemFileHandle (Chrome/Edge/Brave/PWA) in IndexedDB so
 * Cmd+S can continue saving directly back to the source .docx/.odt/.md file across sessions.
 */
export async function saveFileHandleToIndexedDb(
  docId: string,
  handle: unknown
): Promise<boolean> {
  const db = await openManuscriptDb();
  if (!db || !db.objectStoreNames.contains(HANDLES_STORE_NAME)) {
    db?.close();
    return false;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(HANDLES_STORE_NAME, 'readwrite');
      tx.objectStore(HANDLES_STORE_NAME).put(handle, docId);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadFileHandleFromIndexedDb<T = unknown>(
  docId: string
): Promise<T | null> {
  const db = await openManuscriptDb();
  if (!db || !db.objectStoreNames.contains(HANDLES_STORE_NAME)) {
    db?.close();
    return null;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(HANDLES_STORE_NAME, 'readonly');
      const req = tx.objectStore(HANDLES_STORE_NAME).get(docId);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as T | undefined) ?? null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function deleteFileHandleFromIndexedDb(docId: string): Promise<void> {
  const db = await openManuscriptDb();
  if (!db || !db.objectStoreNames.contains(HANDLES_STORE_NAME)) {
    db?.close();
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(HANDLES_STORE_NAME, 'readwrite');
      tx.objectStore(HANDLES_STORE_NAME).delete(docId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
