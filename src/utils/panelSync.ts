import type {
  CommentCategory,
  DetachablePanelId,
  EditorFontChoice,
  HeadingLevel,
  OutlineNode,
  StoryNote,
  ThemeMode,
} from '../types/editor';
import type { EnrichedDocumentComment } from './commentsLogic';

export const PANEL_SYNC_CHANNEL = 'phosphorwrite_panel_sync_v1';
export const PANEL_SNAPSHOT_STORAGE_KEY = 'phosphorwrite_panel_snapshot_v1';
export const STORY_NOTES_STORAGE_KEY = 'phosphorwrite_story_notes_v1';

export interface WorkspacePanelSnapshot {
  updatedAt: number;
  theme: ThemeMode;
  fontChoice: EditorFontChoice;
  crtScanlines: boolean;
  crtBloom: boolean;
  crtVignette: boolean;
  activeDocId: string;
  activeDocTitle: string;
  outlineTree: OutlineNode[];
  activeHeadingId: string | null;
  storyNotes: StoryNote[];
  comments: EnrichedDocumentComment[];
  activeCommentId: string | null;
}

export type PanelSyncMessage =
  | { type: 'request-snapshot'; panel: DetachablePanelId }
  | { type: 'snapshot'; payload: WorkspacePanelSnapshot }
  | { type: 'jump-heading'; pos: number; id: string }
  | { type: 'insert-heading'; level: HeadingLevel }
  | { type: 'story-notes-replace'; notes: StoryNote[] }
  | { type: 'comment-select'; commentId: string }
  | { type: 'comment-create'; category: CommentCategory; body: string }
  | { type: 'comment-update'; id: string; body: string; category: CommentCategory }
  | { type: 'comment-toggle-resolve'; id: string }
  | { type: 'comment-delete'; id: string }
  | { type: 'comment-print' }
  | { type: 'panel-closed'; panel: DetachablePanelId }
  | { type: 'panel-redock'; panel: DetachablePanelId };

export function savePanelSnapshotToStorage(snapshot: WorkspacePanelSnapshot): void {
  try {
    localStorage.setItem(PANEL_SNAPSHOT_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage quota errors
  }
}

export function loadPanelSnapshotFromStorage(): WorkspacePanelSnapshot | null {
  try {
    const raw = localStorage.getItem(PANEL_SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WorkspacePanelSnapshot;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function postPanelSyncMessage(msg: PanelSyncMessage): void {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(PANEL_SYNC_CHANNEL);
    ch.postMessage(msg);
    ch.close();
  } catch {
    // ignore BroadcastChannel issues
  }
}

export function subscribePanelSync(
  handler: (msg: PanelSyncMessage) => void
): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  try {
    const ch = new BroadcastChannel(PANEL_SYNC_CHANNEL);
    ch.onmessage = (event: MessageEvent<PanelSyncMessage>) => {
      if (event.data && typeof event.data === 'object' && 'type' in event.data) {
        handler(event.data);
      }
    };
    return () => {
      try {
        ch.close();
      } catch {
        // ignore
      }
    };
  } catch {
    return () => {};
  }
}

export function getDetachedPanelFromUrl(): DetachablePanelId | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('panel');
  if (raw === 'outline' || raw === 'story-notes' || raw === 'comments') {
    return raw;
  }
  return null;
}
