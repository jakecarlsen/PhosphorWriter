import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  CornerDownRight,
  ExternalLink,
  MessageSquarePlus,
  PanelLeftClose,
  Pencil,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CommentCategory,
  CommentSortMode,
  CommentStatusFilter,
  ThemeMode,
} from '../types/editor';
import {
  COMMENT_CATEGORIES,
  formatCommentReferenceTag,
  formatCommentTimestamp,
  getCommentCategoryMeta,
  summarizeCommentCounts,
  type EnrichedDocumentComment,
} from '../utils/commentsLogic';

export interface ComposerDraftContext {
  quotedText: string;
  sectionTitle?: string;
  hasSelection: boolean;
}

interface CommentsSidebarProps {
  isOpen: boolean;
  theme: ThemeMode;
  allComments: EnrichedDocumentComment[];
  visibleComments: EnrichedDocumentComment[];
  activeCommentId: string | null;
  searchQuery: string;
  statusFilter: CommentStatusFilter;
  categoryFilter: CommentCategory | 'all';
  sortMode: CommentSortMode;
  composerOpen: boolean;
  composerContext: ComposerDraftContext | null;
  onChangeSearch: (q: string) => void;
  onChangeStatusFilter: (status: CommentStatusFilter) => void;
  onChangeCategoryFilter: (cat: CommentCategory | 'all') => void;
  onChangeSortMode: (sort: CommentSortMode) => void;
  onOpenComposer: () => void;
  onCancelComposer: () => void;
  onCreateComment: (payload: { category: CommentCategory; body: string }) => void;
  onSelectComment: (comment: EnrichedDocumentComment) => void;
  onUpdateComment: (id: string, updates: { body: string; category: CommentCategory }) => void;
  onToggleResolveComment: (id: string) => void;
  onDeleteComment: (id: string) => void;
  onPrintWithComments: () => void;
  onClose: () => void;
  onDetach?: () => void;
  onRedock?: () => void;
  isDetachedView?: boolean;
  embeddedInWindow?: boolean;
}

export const CommentsSidebar: React.FC<CommentsSidebarProps> = ({
  isOpen,
  theme,
  allComments,
  visibleComments,
  activeCommentId,
  searchQuery,
  statusFilter,
  categoryFilter,
  sortMode,
  composerOpen,
  composerContext,
  onChangeSearch,
  onChangeStatusFilter,
  onChangeCategoryFilter,
  onChangeSortMode,
  onOpenComposer,
  onCancelComposer,
  onCreateComment,
  onSelectComment,
  onUpdateComment,
  onToggleResolveComment,
  onDeleteComment,
  onPrintWithComments,
  onClose,
  onDetach,
  onRedock,
  isDetachedView = false,
  embeddedInWindow = false,
}) => {
  const [draftCategory, setDraftCategory] = useState<CommentCategory>('idea');
  const [draftBody, setDraftBody] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState('');
  const [editCategory, setEditCategory] = useState<CommentCategory>('idea');

  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktop(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const isCrt84 = theme === 'amber84';
  const counts = summarizeCommentCounts(allComments);

  useEffect(() => {
    if (composerOpen) {
      setDraftError(null);
      window.setTimeout(() => {
        composerTextareaRef.current?.focus();
      }, 20);
    }
  }, [composerOpen, composerContext]);

  useEffect(() => {
    if (!activeCommentId || !isOpen) return;
    const el = cardRefs.current.get(activeCommentId);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeCommentId, isOpen]);

  if (!isOpen) return null;

  const handleSubmitDraft = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draftBody.trim();
    if (!cleaned) {
      setDraftError('Enter a note before saving.');
      return;
    }
    onCreateComment({ category: draftCategory, body: cleaned });
    setDraftBody('');
    setDraftError(null);
  };

  const beginEdit = (comment: EnrichedDocumentComment) => {
    setEditingId(comment.id);
    setEditBody(comment.body);
    setEditCategory(comment.category);
  };

  const handleSaveEdit = (e: React.FormEvent, id: string) => {
    e.preventDefault();
    const cleaned = editBody.trim();
    if (!cleaned) return;
    onUpdateComment(id, { body: cleaned, category: editCategory });
    setEditingId(null);
  };

  const sidebarPanel = (
    <aside
      aria-label="Document notes and comments"
      className={`no-print flex flex-col h-full select-none ${
        embeddedInWindow ? 'w-full' : 'w-80 shrink-0 border-l'
      }`}
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Panel Header */}
      <div
        className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b shrink-0"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-baseline gap-2 min-w-0">
          <h2
            className="text-xs font-semibold tracking-wide whitespace-nowrap"
            style={{ color: 'var(--text-primary)' }}
          >
            Notes
          </h2>
          <span
            className="font-mono tabular-nums text-[11px] whitespace-nowrap"
            style={{ color: 'var(--text-muted)' }}
          >
            {counts.open} open
            {counts.resolved > 0 ? ` · ${counts.resolved} resolved` : ''}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenComposer}
            aria-label="Add new note"
            title="Add note to selection or cursor (Ctrl/Cmd+Shift+M)"
            className="inline-flex items-center gap-1 px-2 h-7 text-xs font-medium rounded border cursor-pointer transition-colors whitespace-nowrap focus-visible:outline-2"
            style={{
              backgroundColor: 'var(--accent)',
              borderColor: 'var(--accent)',
              color: 'var(--accent-fg)',
              outlineColor: 'var(--accent)',
            }}
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
          <button
            type="button"
            onClick={onPrintWithComments}
            aria-label="Print pages with notes"
            title="Print pages with notes included"
            className="inline-flex items-center justify-center w-7 h-7 rounded border cursor-pointer transition-colors focus-visible:outline-2"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
              backgroundColor: 'var(--bg-elevated)',
              outlineColor: 'var(--accent)',
            }}
          >
            <Printer className="w-3.5 h-3.5" />
          </button>
          {onDetach && !isDetachedView && (
            <button
              type="button"
              onClick={onDetach}
              aria-label="Detach notes panel to separate window"
              title="Pull out into a separate window (drag to a second monitor on desktop)"
              className="inline-flex items-center justify-center w-7 h-7 rounded border cursor-pointer transition-colors focus-visible:outline-2"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
                backgroundColor: 'var(--bg-elevated)',
                outlineColor: 'var(--accent)',
              }}
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
          {onRedock && isDetachedView && (
            <button
              type="button"
              onClick={onRedock}
              aria-label="Re-dock notes panel into main window"
              className="inline-flex items-center gap-1 px-2 h-7 text-[11px] rounded border cursor-pointer transition-colors focus-visible:outline-2"
              style={{
                borderColor: 'var(--border-strong)',
                color: 'var(--text-secondary)',
                backgroundColor: 'var(--bg-elevated)',
                outlineColor: 'var(--accent)',
              }}
            >
              <PanelLeftClose className="w-3 h-3" />
              <span>Re-dock</span>
            </button>
          )}
          {!embeddedInWindow && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notes panel"
              className="inline-flex items-center justify-center w-7 h-7 rounded cursor-pointer focus-visible:outline-2"
              style={{ color: 'var(--text-muted)', outlineColor: 'var(--accent)' }}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* New Note Composer */}
      {composerOpen && (
        <form
          onSubmit={handleSubmitDraft}
          aria-label="New note composer"
          className="p-3 border-b space-y-2.5 shrink-0"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              New Note
            </span>
            <span
              className="text-[11px] truncate max-w-[180px]"
              style={{ color: 'var(--text-muted)' }}
              title={composerContext?.quotedText || 'General document note'}
            >
              {composerContext?.quotedText
                ? `“${composerContext.quotedText}”`
                : 'General document note'}
            </span>
          </div>

          {/* Category Selector (Color + Monochrome CRT 84 Symbol) */}
          <div
            role="radiogroup"
            aria-label="Note category"
            className="grid grid-cols-2 gap-1"
          >
            {COMMENT_CATEGORIES.map((cat) => {
              const selected = draftCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setDraftCategory(cat.id)}
                  className="flex items-center gap-1.5 px-2 py-1.5 text-[11px] font-medium rounded border text-left cursor-pointer transition-colors whitespace-nowrap focus-visible:outline-2"
                  style={{
                    backgroundColor: selected ? cat.softVar : 'var(--bg-sheet)',
                    borderColor: selected ? cat.colorVar : 'var(--border-subtle)',
                    color: selected ? 'var(--text-primary)' : 'var(--text-secondary)',
                    outlineColor: 'var(--accent)',
                  }}
                >
                  <span
                    className="font-mono text-xs shrink-0"
                    style={{ color: cat.colorVar }}
                    aria-hidden="true"
                  >
                    {cat.crtGlyph}
                  </span>
                  <span className="truncate">{cat.shortLabel}</span>
                  {isCrt84 && (
                    <span
                      className="ml-auto font-mono text-[10px] shrink-0"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      [{cat.crtCode}]
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {isCrt84 && (
            <div
              className="font-mono text-[10px] px-2 py-1 border"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-canvas)',
                color: 'var(--text-secondary)',
              }}
            >
              CRT 84 clue: {getCommentCategoryMeta(draftCategory).crtGlyph}{' '}
              [{getCommentCategoryMeta(draftCategory).crtCode}] ·{' '}
              {getCommentCategoryMeta(draftCategory).crtPatternHint}
            </div>
          )}

          <textarea
            ref={composerTextareaRef}
            aria-label="Note text"
            rows={3}
            value={draftBody}
            onChange={(e) => {
              setDraftBody(e.target.value);
              if (draftError) setDraftError(null);
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                handleSubmitDraft(e);
              } else if (e.key === 'Escape') {
                e.stopPropagation();
                onCancelComposer();
              }
            }}
            placeholder="Leave a note for yourself..."
            className="w-full p-2 text-xs rounded border resize-y focus:outline-none focus-visible:outline-2"
            style={{
              backgroundColor: 'var(--bg-sheet)',
              borderColor: draftError ? 'var(--danger)' : 'var(--border-strong)',
              color: 'var(--text-primary)',
              outlineColor: 'var(--accent)',
            }}
          />

          {draftError && (
            <p role="alert" className="text-[11px]" style={{ color: 'var(--danger)' }}>
              {draftError}
            </p>
          )}

          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
              Ctrl/Cmd+Enter
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onCancelComposer}
                className="px-2.5 py-1 text-xs rounded border cursor-pointer"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1 text-xs font-semibold rounded cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                Save Note
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Search, Status Filter, Sort & Category Filter Bar */}
      <div
        className="p-3 border-b space-y-2 shrink-0"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {/* Search Input */}
        <div className="relative">
          <Search
            className="w-3.5 h-3.5 pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="text"
            aria-label="Find notes"
            value={searchQuery}
            onChange={(e) => onChangeSearch(e.target.value)}
            placeholder="Find notes, quotes, or tags..."
            className="w-full h-8 pl-8 pr-7 text-xs rounded border focus:outline-none focus-visible:outline-2"
            style={{
              backgroundColor: 'var(--bg-sheet)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
              outlineColor: 'var(--accent)',
            }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onChangeSearch('')}
              aria-label="Clear note search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 inline-flex items-center justify-center rounded cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Status Tabs + Sort Dropdown */}
        <div className="flex items-center justify-between gap-1.5">
          <div
            role="group"
            aria-label="Filter notes by status"
            className="flex items-center p-0.5 rounded border shrink-0"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {(
              [
                { id: 'open', label: `Open ${counts.open}` },
                { id: 'resolved', label: `Done ${counts.resolved}` },
                { id: 'all', label: `All ${counts.total}` },
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChangeStatusFilter(tab.id)}
                  className="px-1.5 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap tabular-nums"
                  style={{
                    backgroundColor: active ? 'var(--accent)' : 'transparent',
                    color: active ? 'var(--accent-fg)' : 'var(--text-secondary)',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <select
            aria-label="Sort notes"
            value={sortMode}
            onChange={(e) => onChangeSortMode(e.target.value as CommentSortMode)}
            className="h-7 px-1 text-[11px] rounded border cursor-pointer min-w-[92px] flex-1"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <option value="doc-order">Doc Order</option>
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="category">By Meaning</option>
            <option value="status">Open First</option>
          </select>
        </div>

        {/* Meaning / Category Filter Row */}
        <div
          role="group"
          aria-label="Filter notes by meaning"
          className="flex flex-wrap items-center gap-1"
        >
          <button
            type="button"
            aria-pressed={categoryFilter === 'all'}
            onClick={() => onChangeCategoryFilter('all')}
            className="px-2 py-0.5 text-[11px] font-medium rounded border cursor-pointer transition-colors whitespace-nowrap"
            style={{
              backgroundColor: categoryFilter === 'all' ? 'var(--accent-soft)' : 'transparent',
              borderColor: categoryFilter === 'all' ? 'var(--accent)' : 'var(--border-subtle)',
              color: categoryFilter === 'all' ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            All
          </button>
          {COMMENT_CATEGORIES.map((cat) => {
            const active = categoryFilter === cat.id;
            const catCount = counts.byCategory[cat.id];
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={active}
                title={`${cat.label} (${cat.crtPatternHint} in CRT 84)`}
                onClick={() => onChangeCategoryFilter(active ? 'all' : cat.id)}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-medium rounded border cursor-pointer transition-colors whitespace-nowrap tabular-nums"
                style={{
                  backgroundColor: active ? cat.softVar : 'transparent',
                  borderColor: active ? cat.colorVar : 'var(--border-subtle)',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <span className="font-mono" style={{ color: cat.colorVar }} aria-hidden="true">
                  {cat.crtGlyph}
                </span>
                <span>{cat.shortLabel}</span>
                {catCount > 0 && (
                  <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {catCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Authentic Monochrome Visual Clue Legend when CRT 84 mode is active */}
        {isCrt84 && (
          <div
            className="pt-1.5 border-t font-mono text-[10px] leading-relaxed"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
          >
            CRT 84 key: ◈ solid · ▲ double · ◉ dotted · ◆ dashed · ? reverse
          </div>
        )}
      </div>

      {/* Scrollable Notes List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 select-text">
        {visibleComments.length === 0 ? (
          <div
            className="p-4 rounded border text-center space-y-2"
            style={{
              backgroundColor: 'var(--bg-sheet)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              {allComments.length === 0
                ? 'No notes on this document yet'
                : 'No notes match your current filter'}
            </p>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {allComments.length === 0
                ? 'Select any phrase and press Ctrl/Cmd+Shift+M (or click Add) to attach a color-coded note.'
                : 'Try clearing your search text or switching back to All notes.'}
            </p>
            {allComments.length > 0 && (searchQuery || categoryFilter !== 'all' || statusFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  onChangeSearch('');
                  onChangeCategoryFilter('all');
                  onChangeStatusFilter('all');
                }}
                className="px-2.5 py-1 text-xs rounded border cursor-pointer"
                style={{
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          visibleComments.map((comment) => {
            const meta = getCommentCategoryMeta(comment.category);
            const isActive = comment.id === activeCommentId;
            const isEditing = editingId === comment.id;
            const refTag = formatCommentReferenceTag(comment.docNumber, comment.category);

            return (
              <article
                key={comment.id}
                ref={(node) => {
                  if (node) cardRefs.current.set(comment.id, node);
                  else cardRefs.current.delete(comment.id);
                }}
                data-comment-card-id={comment.id}
                className={`rounded border p-3 space-y-2 transition-colors pw-comment-card-${comment.category}`}
                style={{
                  backgroundColor: isActive ? 'var(--bg-elevated)' : 'var(--bg-sheet)',
                  borderColor: isActive ? meta.colorVar : 'var(--border-subtle)',
                  opacity: comment.resolved && !isActive ? 0.78 : 1,
                }}
              >
                {/* Clean Unboxed Metadata Header (Zero Pills) */}
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 min-w-0 font-mono tabular-nums truncate">
                    <span
                      className="font-semibold shrink-0"
                      style={{ color: meta.colorVar }}
                      title={`${meta.label} (${meta.crtPatternHint} in CRT 84)`}
                    >
                      {meta.crtGlyph} [{refTag}]
                    </span>
                    <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
                    <span className="truncate font-sans font-medium" style={{ color: 'var(--text-primary)' }}>
                      {meta.shortLabel}
                    </span>
                    {comment.pageNumber !== null && (
                      <>
                        <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
                        <span style={{ color: 'var(--text-muted)' }}>p.{comment.pageNumber}</span>
                      </>
                    )}
                  </div>
                  <span
                    className="font-mono text-[10px] shrink-0"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {comment.resolved ? 'Done' : formatCommentTimestamp(comment.updatedAt)}
                  </span>
                </div>

                {/* Clickable Quoted Passage Anchor */}
                {comment.quotedText && (
                  <button
                    type="button"
                    onClick={() => onSelectComment(comment)}
                    aria-label={`Jump to note #${comment.docNumber} passage`}
                    className="w-full text-left text-[11px] italic leading-snug px-2 py-1 rounded transition-colors cursor-pointer line-clamp-2 focus-visible:outline-2"
                    style={{
                      backgroundColor: meta.softVar,
                      color: 'var(--text-secondary)',
                      outlineColor: 'var(--accent)',
                    }}
                    title="Click to jump to this passage in the document"
                  >
                    “{comment.quotedText}”
                  </button>
                )}

                {/* Note Body or Inline Editor */}
                {isEditing ? (
                  <form onSubmit={(e) => handleSaveEdit(e, comment.id)} className="space-y-2">
                    <div className="flex flex-wrap gap-1">
                      {COMMENT_CATEGORIES.map((cat) => {
                        const sel = editCategory === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setEditCategory(cat.id)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] rounded border cursor-pointer"
                            style={{
                              backgroundColor: sel ? cat.softVar : 'transparent',
                              borderColor: sel ? cat.colorVar : 'var(--border-subtle)',
                              color: sel ? 'var(--text-primary)' : 'var(--text-muted)',
                            }}
                          >
                            <span style={{ color: cat.colorVar }}>{cat.crtGlyph}</span>
                            <span>{cat.shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                    <textarea
                      aria-label={`Edit note #${comment.docNumber}`}
                      rows={3}
                      value={editBody}
                      onChange={(e) => setEditBody(e.target.value)}
                      className="w-full p-2 text-xs rounded border resize-y"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-2 py-1 text-[11px] rounded border cursor-pointer"
                        style={{
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer"
                        style={{
                          backgroundColor: 'var(--accent)',
                          color: 'var(--accent-fg)',
                        }}
                      >
                        <Check className="w-3 h-3" />
                        <span>Save</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <p
                    className="text-xs leading-relaxed whitespace-pre-wrap break-words"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {comment.body}
                  </p>
                )}

                {/* Card Actions Row */}
                {!isEditing && (
                  <div
                    className="flex items-center justify-between gap-1 pt-1.5 border-t text-[11px]"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectComment(comment)}
                      aria-label={`Locate note #${comment.docNumber} in document`}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded cursor-pointer hover:underline underline-offset-2 focus-visible:outline-2"
                      style={{ color: 'var(--text-secondary)', outlineColor: 'var(--accent)' }}
                    >
                      <CornerDownRight className="w-3 h-3" />
                      <span>{comment.anchorFrom !== null ? 'Locate' : 'General'}</span>
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => beginEdit(comment)}
                        aria-label={`Edit note #${comment.docNumber}`}
                        title="Edit note or meaning"
                        className="inline-flex items-center justify-center w-6 h-6 rounded cursor-pointer focus-visible:outline-2"
                        style={{ color: 'var(--text-muted)', outlineColor: 'var(--accent)' }}
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleResolveComment(comment.id)}
                        aria-label={
                          comment.resolved
                            ? `Reopen note #${comment.docNumber}`
                            : `Resolve note #${comment.docNumber}`
                        }
                        title={comment.resolved ? 'Reopen note' : 'Mark note resolved'}
                        className="inline-flex items-center justify-center w-6 h-6 rounded cursor-pointer focus-visible:outline-2"
                        style={{
                          color: comment.resolved ? 'var(--accent)' : 'var(--text-muted)',
                          outlineColor: 'var(--accent)',
                        }}
                      >
                        {comment.resolved ? (
                          <RotateCcw className="w-3 h-3" />
                        ) : (
                          <CheckCircle2 className="w-3 h-3" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteComment(comment.id)}
                        aria-label={`Delete note #${comment.docNumber}`}
                        title="Delete note"
                        className="inline-flex items-center justify-center w-6 h-6 rounded cursor-pointer focus-visible:outline-2"
                        style={{ color: 'var(--text-muted)', outlineColor: 'var(--accent)' }}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </aside>
  );

  if (embeddedInWindow) {
    return <div className="flex flex-1 min-h-0 w-full">{sidebarPanel}</div>;
  }

  if (isDesktop) {
    return <div className="flex h-full shrink-0">{sidebarPanel}</div>;
  }

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div
        className="fixed inset-0 bg-black/50"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 h-full">{sidebarPanel}</div>
    </div>
  );
};
