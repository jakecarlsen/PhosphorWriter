import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Columns2, ListTree, PanelLeftClose, X } from 'lucide-react';
import type {
  DetachablePanelId,
  HeadingLevel,
  LeftRailMode,
  OutlineNode,
  StoryNote,
  StoryNoteCategory,
  ThemeMode,
} from '../types/editor';
import { OutlinePaneContent } from './OutlinePaneContent';
import { StoryNotesPanel } from './StoryNotesPanel';

interface LeftWorkspaceRailProps {
  isOpen: boolean;
  mode: LeftRailMode;
  theme: ThemeMode;
  nodes: OutlineNode[];
  activeHeadingId: string | null;
  storyNotes: StoryNote[];
  activeDocumentId: string;
  activeDocumentTitle: string;
  detachedPanels: Record<DetachablePanelId, boolean>;
  onChangeMode: (mode: LeftRailMode) => void;
  onCloseMobile: () => void;
  onJumpToHeading: (pos: number, id: string) => void;
  onInsertHeading: (level: HeadingLevel) => void;
  onCreateStoryNote: (payload: {
    title: string;
    category: StoryNoteCategory;
    body: string;
    tags: string[];
    documentId?: string;
  }) => void;
  onUpdateStoryNote: (
    id: string,
    updates: {
      title: string;
      category: StoryNoteCategory;
      body: string;
      tags: string[];
      documentId?: string;
    }
  ) => void;
  onTogglePinStoryNote: (id: string) => void;
  onDeleteStoryNote: (id: string) => void;
  onDetachPanel: (panel: DetachablePanelId) => void;
  onRedockPanel: (panel: DetachablePanelId) => void;
}

export const LeftWorkspaceRail: React.FC<LeftWorkspaceRailProps> = ({
  isOpen,
  mode,
  theme,
  nodes,
  activeHeadingId,
  storyNotes,
  activeDocumentId,
  activeDocumentTitle,
  detachedPanels,
  onChangeMode,
  onCloseMobile,
  onJumpToHeading,
  onInsertHeading,
  onCreateStoryNote,
  onUpdateStoryNote,
  onTogglePinStoryNote,
  onDeleteStoryNote,
  onDetachPanel,
  onRedockPanel,
}) => {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  // Adjustable vertical split ratio (percentage for Outline top pane in Stacked mode)
  const [splitPercent, setSplitPercent] = useState<number>(38);
  const stackContainerRef = useRef<HTMLDivElement | null>(null);
  const isResizingRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktop(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (!isResizingRef.current || !stackContainerRef.current) return;
      const rect = stackContainerRef.current.getBoundingClientRect();
      if (rect.height <= 0) return;
      const pct = ((e.clientY - rect.top) / rect.height) * 100;
      setSplitPercent(Math.max(20, Math.min(72, Math.round(pct))));
    };
    const onPointerUp = () => {
      isResizingRef.current = false;
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  if (!isOpen) return null;

  const renderDetachedPlaceholder = (panel: 'outline' | 'story-notes', label: string) => (
    <div
      className="flex flex-col items-center justify-center text-center p-5 gap-2.5 flex-1"
      style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
    >
      <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
        {label} is detached
      </p>
      <p className="text-[11px] leading-relaxed max-w-[220px]" style={{ color: 'var(--text-muted)' }}>
        Open in a separate window so you can keep it on another monitor while writing.
      </p>
      <button
        type="button"
        onClick={() => onRedockPanel(panel)}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border cursor-pointer"
        style={{
          borderColor: 'var(--accent)',
          color: 'var(--accent)',
          backgroundColor: 'var(--accent-soft)',
        }}
      >
        <PanelLeftClose className="w-3.5 h-3.5" />
        <span>Re-dock {label}</span>
      </button>
    </div>
  );

  const railContent = (
    <aside
      aria-label="Workspace navigation and project notes"
      className="no-print flex flex-col h-full w-72 shrink-0 border-r select-none"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Left Rail Mode Switcher: Outline | Notes | Stacked (Dual Pane for 24" monitors) */}
      <div
        className="flex items-center justify-between gap-1.5 px-2.5 py-2 border-b shrink-0"
        style={{
          borderColor: 'var(--border-subtle)',
          backgroundColor: 'var(--bg-elevated)',
        }}
      >
        <div
          role="group"
          aria-label="Left sidebar view mode"
          className="flex items-center flex-1 p-0.5 rounded border"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {(
            [
              { id: 'outline', label: 'Outline', icon: ListTree, title: 'Show Document Outline only' },
              { id: 'story-notes', label: 'Binder', icon: BookOpen, title: 'Show Project Notes & Story Bible only' },
              { id: 'stacked', label: 'Stacked', icon: Columns2, title: 'Show Outline + Project Notes stacked vertically' },
            ] as const
          ).map(({ id, label, icon: Icon, title }) => {
            const active = mode === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                title={title}
                onClick={() => onChangeMode(id)}
                className="flex-1 inline-flex items-center justify-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? 'var(--accent-fg)' : 'var(--text-secondary)',
                }}
              >
                <Icon className="w-3 h-3 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {!isDesktop && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close left sidebar"
            className="inline-flex items-center justify-center w-7 h-7 rounded cursor-pointer shrink-0"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Body Area */}
      {mode === 'outline' && (
        <div className="flex-1 min-h-0 flex flex-col">
          {detachedPanels.outline ? (
            renderDetachedPlaceholder('outline', 'Document Outline')
          ) : (
            <OutlinePaneContent
              nodes={nodes}
              activeHeadingId={activeHeadingId}
              onJumpToHeading={onJumpToHeading}
              onInsertHeading={onInsertHeading}
              onDetach={() => onDetachPanel('outline')}
            />
          )}
        </div>
      )}

      {mode === 'story-notes' && (
        <div className="flex-1 min-h-0 flex flex-col">
          {detachedPanels['story-notes'] ? (
            renderDetachedPlaceholder('story-notes', 'Project Notes')
          ) : (
            <StoryNotesPanel
              notes={storyNotes}
              activeDocumentId={activeDocumentId}
              activeDocumentTitle={activeDocumentTitle}
              theme={theme}
              onCreateNote={onCreateStoryNote}
              onUpdateNote={onUpdateStoryNote}
              onTogglePinNote={onTogglePinStoryNote}
              onDeleteNote={onDeleteStoryNote}
              onDetach={() => onDetachPanel('story-notes')}
            />
          )}
        </div>
      )}

      {mode === 'stacked' && (
        <div ref={stackContainerRef} className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {/* Top Half: Document Outline */}
          <div
            className="min-h-0 flex flex-col overflow-hidden"
            style={{ height: `${splitPercent}%` }}
          >
            {detachedPanels.outline ? (
              renderDetachedPlaceholder('outline', 'Document Outline')
            ) : (
              <OutlinePaneContent
                nodes={nodes}
                activeHeadingId={activeHeadingId}
                compactHeader
                onJumpToHeading={onJumpToHeading}
                onInsertHeading={onInsertHeading}
                onDetach={() => onDetachPanel('outline')}
              />
            )}
          </div>

          {/* Draggable Horizontal Split Handle */}
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Resize Outline and Project Notes split"
            tabIndex={0}
            onPointerDown={(e) => {
              e.preventDefault();
              isResizingRef.current = true;
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSplitPercent((p) => Math.max(20, p - 5));
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSplitPercent((p) => Math.min(72, p + 5));
              }
            }}
            title="Drag to resize Outline / Project Notes split"
            className="h-2 shrink-0 border-y flex items-center justify-center cursor-row-resize"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)',
            }}
          >
            <span
              className="w-8 h-0.5 rounded-full"
              style={{ backgroundColor: 'var(--border-strong)' }}
            />
          </div>

          {/* Bottom Half: Project Notes (Story Bible) */}
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {detachedPanels['story-notes'] ? (
              renderDetachedPlaceholder('story-notes', 'Project Notes')
            ) : (
              <StoryNotesPanel
                notes={storyNotes}
                activeDocumentId={activeDocumentId}
                activeDocumentTitle={activeDocumentTitle}
                theme={theme}
                compactHeader
                onCreateNote={onCreateStoryNote}
                onUpdateNote={onUpdateStoryNote}
                onTogglePinNote={onTogglePinStoryNote}
                onDeleteNote={onDeleteStoryNote}
                onDetach={() => onDetachPanel('story-notes')}
              />
            )}
          </div>
        </div>
      )}
    </aside>
  );

  if (isDesktop) {
    return <div className="flex h-full shrink-0">{railContent}</div>;
  }

  return (
    <div className="fixed inset-0 z-40 flex">
      <div
        className="fixed inset-0 bg-black/50"
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <div className="relative z-10 h-full">{railContent}</div>
    </div>
  );
};
