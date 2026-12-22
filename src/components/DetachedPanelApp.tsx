import React, { useEffect, useMemo, useState } from 'react';
import type {
  CommentCategory,
  CommentSortMode,
  CommentStatusFilter,
  DetachablePanelId,
  StoryNote,
  StoryNoteCategory,
} from '../types/editor';
import { DEFAULT_STORY_NOTES } from '../utils/storyNotesLogic';
import { filterAndSortComments } from '../utils/commentsLogic';
import {
  STORY_NOTES_STORAGE_KEY,
  loadPanelSnapshotFromStorage,
  postPanelSyncMessage,
  subscribePanelSync,
  type WorkspacePanelSnapshot,
} from '../utils/panelSync';
import { closeNativeDetachedPanel } from '../services/embeddedAiService';
import { OutlinePaneContent } from './OutlinePaneContent';
import { StoryNotesPanel } from './StoryNotesPanel';
import { CommentsSidebar } from './CommentsSidebar';

interface DetachedPanelAppProps {
  panel: DetachablePanelId;
}

function buildInitialSnapshot(): WorkspacePanelSnapshot {
  const stored = loadPanelSnapshotFromStorage();
  if (stored) return stored;

  let notes = DEFAULT_STORY_NOTES;
  try {
    const rawNotes = localStorage.getItem(STORY_NOTES_STORAGE_KEY);
    if (rawNotes) {
      const parsed = JSON.parse(rawNotes) as StoryNote[];
      if (Array.isArray(parsed)) notes = parsed;
    }
  } catch {
    // use defaults
  }

  return {
    updatedAt: Date.now(),
    theme: 'amber',
    fontChoice: 'mono',
    crtScanlines: true,
    crtBloom: true,
    crtVignette: true,
    activeDocId: 'doc-1',
    activeDocTitle: 'PhosphorWrite Manuscript',
    outlineTree: [],
    activeHeadingId: null,
    storyNotes: notes,
    comments: [],
    activeCommentId: null,
  };
}

/**
 * Full-viewport standalone window view for native multi-monitor detached panels
 * (loaded via `index.html?panel=story-notes`, `?panel=outline`, or `?panel=comments`).
 */
export const DetachedPanelApp: React.FC<DetachedPanelAppProps> = ({ panel }) => {
  const [snapshot, setSnapshot] = useState<WorkspacePanelSnapshot>(() => buildInitialSnapshot());
  const [commentSearch, setCommentSearch] = useState('');
  const [commentStatusFilter, setCommentStatusFilter] = useState<CommentStatusFilter>('open');
  const [commentCategoryFilter, setCommentCategoryFilter] = useState<CommentCategory | 'all'>('all');
  const [commentSortMode, setCommentSortMode] = useState<CommentSortMode>('doc-order');
  const [commentComposerOpen, setCommentComposerOpen] = useState(false);

  // Apply synced theme & CRT attributes onto <html>
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', snapshot.theme);
    root.setAttribute('data-scanlines', snapshot.crtScanlines ? 'true' : 'false');
    root.setAttribute('data-crt-bloom', snapshot.crtBloom ? 'true' : 'false');
    root.setAttribute('data-crt-vignette', snapshot.crtVignette ? 'true' : 'false');
  }, [snapshot.theme, snapshot.crtScanlines, snapshot.crtBloom, snapshot.crtVignette]);

  // Subscribe to live state broadcasts from the main editor window
  useEffect(() => {
    const unsub = subscribePanelSync((msg) => {
      if (msg.type === 'snapshot') {
        setSnapshot(msg.payload);
      } else if (msg.type === 'story-notes-replace') {
        setSnapshot((prev) => ({ ...prev, storyNotes: msg.notes }));
      }
    });

    postPanelSyncMessage({ type: 'request-snapshot', panel });

    const onStorage = () => {
      const next = loadPanelSnapshotFromStorage();
      if (next) setSnapshot(next);
    };
    const onBeforeUnload = () => {
      postPanelSyncMessage({ type: 'panel-closed', panel });
    };

    window.addEventListener('storage', onStorage);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      unsub();
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [panel]);

  const updateNotesAndBroadcast = (updater: (prev: StoryNote[]) => StoryNote[]) => {
    setSnapshot((prev) => {
      const nextNotes = updater(prev.storyNotes);
      try {
        localStorage.setItem(STORY_NOTES_STORAGE_KEY, JSON.stringify(nextNotes));
      } catch {
        // ignore
      }
      postPanelSyncMessage({ type: 'story-notes-replace', notes: nextNotes });
      return { ...prev, storyNotes: nextNotes };
    });
  };

  const handleRedock = async () => {
    postPanelSyncMessage({ type: 'panel-redock', panel });
    const closedNative = await closeNativeDetachedPanel(panel);
    if (!closedNative && window.history.length > 1) {
      window.location.href = '/';
    }
  };

  const visibleComments = useMemo(
    () =>
      filterAndSortComments(snapshot.comments, {
        searchQuery: commentSearch,
        status: commentStatusFilter,
        category: commentCategoryFilter,
        sort: commentSortMode,
      }),
    [
      snapshot.comments,
      commentSearch,
      commentStatusFilter,
      commentCategoryFilter,
      commentSortMode,
    ]
  );

  return (
    <div
      className={`h-screen w-full flex flex-col overflow-hidden pw-crt-surface pw-font-${snapshot.fontChoice}`}
      style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}
    >
      <div className="pw-crt-glass-overlay" aria-hidden="true" />

      {panel === 'outline' && (
        <OutlinePaneContent
          nodes={snapshot.outlineTree}
          activeHeadingId={snapshot.activeHeadingId}
          isDetachedView
          onJumpToHeading={(pos, id) =>
            postPanelSyncMessage({ type: 'jump-heading', pos, id })
          }
          onInsertHeading={(level) =>
            postPanelSyncMessage({ type: 'insert-heading', level })
          }
          onRedock={() => {
            void handleRedock();
          }}
        />
      )}

      {panel === 'story-notes' && (
        <StoryNotesPanel
          notes={snapshot.storyNotes}
          activeDocumentId={snapshot.activeDocId}
          activeDocumentTitle={snapshot.activeDocTitle}
          theme={snapshot.theme}
          isDetachedView
          onCreateNote={(payload) => {
            const now = Date.now();
            const created: StoryNote = {
              id: `sn-${now}-${Math.random().toString(36).slice(2, 6)}`,
              title: payload.title,
              category: payload.category,
              body: payload.body,
              tags: payload.tags,
              pinned: false,
              documentId: payload.documentId,
              createdAt: now,
              updatedAt: now,
            };
            updateNotesAndBroadcast((prev) => [created, ...prev]);
          }}
          onUpdateNote={(id, updates) => {
            updateNotesAndBroadcast((prev) =>
              prev.map((n) =>
                n.id === id ? { ...n, ...updates, updatedAt: Date.now() } : n
              )
            );
          }}
          onTogglePinNote={(id) => {
            updateNotesAndBroadcast((prev) =>
              prev.map((n) =>
                n.id === id ? { ...n, pinned: !n.pinned, updatedAt: Date.now() } : n
              )
            );
          }}
          onDeleteNote={(id) => {
            updateNotesAndBroadcast((prev) => prev.filter((n) => n.id !== id));
          }}
          onRedock={() => {
            void handleRedock();
          }}
        />
      )}

      {panel === 'comments' && (
        <CommentsSidebar
          isOpen
          embeddedInWindow
          isDetachedView
          theme={snapshot.theme}
          allComments={snapshot.comments}
          visibleComments={visibleComments}
          activeCommentId={snapshot.activeCommentId}
          searchQuery={commentSearch}
          statusFilter={commentStatusFilter}
          categoryFilter={commentCategoryFilter}
          sortMode={commentSortMode}
          composerOpen={commentComposerOpen}
          composerContext={{ quotedText: '', hasSelection: false }}
          onChangeSearch={setCommentSearch}
          onChangeStatusFilter={setCommentStatusFilter}
          onChangeCategoryFilter={setCommentCategoryFilter}
          onChangeSortMode={setCommentSortMode}
          onOpenComposer={() => setCommentComposerOpen(true)}
          onCancelComposer={() => setCommentComposerOpen(false)}
          onCreateComment={(payload) => {
            postPanelSyncMessage({
              type: 'comment-create',
              category: payload.category,
              body: payload.body,
            });
            setCommentComposerOpen(false);
          }}
          onSelectComment={(comment) => {
            postPanelSyncMessage({ type: 'comment-select', commentId: comment.id });
          }}
          onUpdateComment={(id, updates) => {
            postPanelSyncMessage({
              type: 'comment-update',
              id,
              body: updates.body,
              category: updates.category,
            });
          }}
          onToggleResolveComment={(id) => {
            postPanelSyncMessage({ type: 'comment-toggle-resolve', id });
          }}
          onDeleteComment={(id) => {
            postPanelSyncMessage({ type: 'comment-delete', id });
          }}
          onPrintWithComments={() => {
            postPanelSyncMessage({ type: 'comment-print' });
          }}
          onRedock={() => {
            void handleRedock();
          }}
          onClose={() => {
            void handleRedock();
          }}
        />
      )}
    </div>
  );
};
