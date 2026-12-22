import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  ExternalLink,
  PanelLeftClose,
  Pencil,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  StoryNote,
  StoryNoteCategory,
  StoryNoteSortMode,
  ThemeMode,
} from '../types/editor';
import {
  STORY_NOTE_CATEGORIES,
  filterAndSortStoryNotes,
  getStoryNoteCategoryMeta,
  parseNoteTags,
  summarizeStoryNoteCounts,
} from '../utils/storyNotesLogic';

interface StoryNotesPanelProps {
  notes: StoryNote[];
  activeDocumentId: string;
  activeDocumentTitle: string;
  theme: ThemeMode;
  compactHeader?: boolean;
  isDetachedView?: boolean;
  onCreateNote: (payload: {
    title: string;
    category: StoryNoteCategory;
    body: string;
    tags: string[];
    documentId?: string;
  }) => void;
  onUpdateNote: (
    id: string,
    updates: {
      title: string;
      category: StoryNoteCategory;
      body: string;
      tags: string[];
      documentId?: string;
    }
  ) => void;
  onTogglePinNote: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onDetach?: () => void;
  onRedock?: () => void;
}

export const StoryNotesPanel: React.FC<StoryNotesPanelProps> = ({
  notes,
  activeDocumentId,
  activeDocumentTitle,
  theme,
  compactHeader = false,
  isDetachedView = false,
  onCreateNote,
  onUpdateNote,
  onTogglePinNote,
  onDeleteNote,
  onDetach,
  onRedock,
}) => {
  const isCrt84 = theme === 'amber84';
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<StoryNoteCategory | 'all'>('all');
  const [scope, setScope] = useState<'all' | 'document'>('all');
  const [sortMode, setSortMode] = useState<StoryNoteSortMode>('pinned-recent');

  // Composer state
  const [composerOpen, setComposerOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftCategory, setDraftCategory] = useState<StoryNoteCategory>('general');
  const [draftBody, setDraftBody] = useState('');
  const [draftTags, setDraftTags] = useState('');
  const [draftLinkToDoc, setDraftLinkToDoc] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState<StoryNoteCategory>('general');
  const [editBody, setEditBody] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editLinkToDoc, setEditLinkToDoc] = useState(false);

  const counts = useMemo(() => summarizeStoryNoteCounts(notes), [notes]);
  const visibleNotes = useMemo(
    () =>
      filterAndSortStoryNotes(notes, {
        searchQuery,
        category: categoryFilter,
        scope,
        activeDocumentId,
        sort: sortMode,
      }),
    [notes, searchQuery, categoryFilter, scope, activeDocumentId, sortMode]
  );

  const openComposer = () => {
    setComposerOpen(true);
    setDraftError(null);
    if (categoryFilter !== 'all') {
      setDraftCategory(categoryFilter);
    }
    window.setTimeout(() => titleInputRef.current?.focus(), 20);
  };

  const handleSubmitDraft = (e: React.FormEvent) => {
    e.preventDefault();
    const title = draftTitle.trim();
    const body = draftBody.trim();
    if (!title) {
      setDraftError('Give this reference note a title.');
      return;
    }
    if (!body) {
      setDraftError('Add note details before saving.');
      return;
    }
    onCreateNote({
      title,
      category: draftCategory,
      body,
      tags: parseNoteTags(draftTags),
      documentId: draftLinkToDoc ? activeDocumentId : undefined,
    });
    setDraftTitle('');
    setDraftBody('');
    setDraftTags('');
    setDraftLinkToDoc(false);
    setDraftError(null);
    setComposerOpen(false);
  };

  const beginEdit = (note: StoryNote) => {
    setEditingId(note.id);
    setEditTitle(note.title);
    setEditCategory(note.category);
    setEditBody(note.body);
    setEditTags(note.tags.join(', '));
    setEditLinkToDoc(Boolean(note.documentId));
  };

  const handleSaveEdit = (e: React.FormEvent, id: string) => {
    e.preventDefault();
    const title = editTitle.trim();
    const body = editBody.trim();
    if (!title || !body) return;
    onUpdateNote(id, {
      title,
      category: editCategory,
      body,
      tags: parseNoteTags(editTags),
      documentId: editLinkToDoc ? activeDocumentId : undefined,
    });
    setEditingId(null);
  };

  return (
    <section
      aria-label="Project notes and story bible"
      className="flex flex-col h-full min-h-0 select-none"
      style={{
        backgroundColor: 'var(--bg-surface)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Pane Header */}
      <div
        className={`flex items-center justify-between gap-2 px-3 border-b shrink-0 ${
          compactHeader ? 'py-2' : 'py-2.5'
        }`}
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-baseline gap-2 min-w-0">
          <h2
            className="text-xs font-semibold tracking-wide whitespace-nowrap truncate"
            style={{ color: 'var(--text-primary)' }}
          >
            Project Notes
          </h2>
          <span
            className="font-mono tabular-nums text-[10px] whitespace-nowrap"
            style={{ color: 'var(--text-muted)' }}
          >
            {counts.total}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={openComposer}
            aria-label="Add project note"
            title="Create new Plot, Setting, Character, World, Technical, or General note"
            className="inline-flex items-center gap-1 px-2 h-6 text-[11px] font-medium rounded border cursor-pointer whitespace-nowrap focus-visible:outline-2"
            style={{
              backgroundColor: 'var(--accent)',
              borderColor: 'var(--accent)',
              color: 'var(--accent-fg)',
              outlineColor: 'var(--accent)',
            }}
          >
            <Plus className="w-3 h-3" />
            <span>New</span>
          </button>

          {onDetach && !isDetachedView && (
            <button
              type="button"
              onClick={onDetach}
              aria-label="Detach project notes to separate window"
              title="Pull out into a separate window (drag to a second monitor on desktop)"
              className="inline-flex items-center justify-center w-6 h-6 rounded border cursor-pointer focus-visible:outline-2"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
                backgroundColor: 'var(--bg-elevated)',
                outlineColor: 'var(--accent)',
              }}
            >
              <ExternalLink className="w-3 h-3" />
            </button>
          )}

          {onRedock && isDetachedView && (
            <button
              type="button"
              onClick={onRedock}
              aria-label="Re-dock project notes into main window"
              title="Re-dock back into main PhosphorWrite window"
              className="inline-flex items-center gap-1 px-2 h-6 text-[11px] rounded border cursor-pointer focus-visible:outline-2"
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
        </div>
      </div>

      {/* Composer Form */}
      {composerOpen && (
        <form
          onSubmit={handleSubmitDraft}
          aria-label="New project note form"
          className="p-2.5 border-b space-y-2 shrink-0"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              New Reference Note
            </span>
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              aria-label="Cancel new project note"
              className="w-5 h-5 inline-flex items-center justify-center rounded cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* 6 Scrivener Categories */}
          <div
            role="radiogroup"
            aria-label="Project note category"
            className="grid grid-cols-3 gap-1"
          >
            {STORY_NOTE_CATEGORIES.map((cat) => {
              const selected = draftCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setDraftCategory(cat.id)}
                  className="flex items-center gap-1 px-1.5 py-1 text-[10px] font-medium rounded border text-left cursor-pointer whitespace-nowrap"
                  style={{
                    backgroundColor: selected ? cat.softVar : 'var(--bg-sheet)',
                    borderColor: selected ? cat.colorVar : 'var(--border-subtle)',
                    color: selected ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  <span className="font-mono shrink-0" style={{ color: cat.colorVar }} aria-hidden="true">
                    {cat.crtGlyph}
                  </span>
                  <span className="truncate">{isCrt84 ? cat.crtCode : cat.shortLabel}</span>
                </button>
              );
            })}
          </div>

          <input
            ref={titleInputRef}
            type="text"
            aria-label="Project note title"
            value={draftTitle}
            onChange={(e) => {
              setDraftTitle(e.target.value);
              if (draftError) setDraftError(null);
            }}
            placeholder="Title (e.g. Captain Elara, Orbital Station, Act III Twist)"
            className="w-full h-7 px-2 text-xs rounded border focus:outline-none focus-visible:outline-2"
            style={{
              backgroundColor: 'var(--bg-sheet)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
              outlineColor: 'var(--accent)',
            }}
          />

          <textarea
            aria-label="Project note details"
            rows={3}
            value={draftBody}
            onChange={(e) => {
              setDraftBody(e.target.value);
              if (draftError) setDraftError(null);
            }}
            placeholder={getStoryNoteCategoryMeta(draftCategory).placeholder}
            className="w-full p-2 text-xs rounded border resize-y focus:outline-none focus-visible:outline-2"
            style={{
              backgroundColor: 'var(--bg-sheet)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
              outlineColor: 'var(--accent)',
            }}
          />

          <div className="flex items-center gap-2">
            <input
              type="text"
              aria-label="Project note tags"
              value={draftTags}
              onChange={(e) => setDraftTags(e.target.value)}
              placeholder="Tags (comma-separated)"
              className="flex-1 h-7 px-2 text-[11px] rounded border font-mono"
              style={{
                backgroundColor: 'var(--bg-sheet)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <label className="flex items-center gap-1.5 text-[11px] cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={draftLinkToDoc}
              onChange={(e) => setDraftLinkToDoc(e.target.checked)}
            />
            <span className="truncate">
              Link only to “{activeDocumentTitle || 'Current document'}”
            </span>
          </label>

          {draftError && (
            <p role="alert" className="text-[11px]" style={{ color: 'var(--danger)' }}>
              {draftError}
            </p>
          )}

          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              className="px-2 py-1 text-[11px] rounded border cursor-pointer"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
            >
              Save Note
            </button>
          </div>
        </form>
      )}

      {/* Search, Scope, Sort & Category Filters */}
      <div
        className="p-2.5 border-b space-y-2 shrink-0"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="relative">
          <Search
            className="w-3.5 h-3.5 pointer-events-none absolute left-2 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="text"
            aria-label="Search project notes"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search characters, lore, specs..."
            className="w-full h-7 pl-7 pr-6 text-xs rounded border focus:outline-none focus-visible:outline-2"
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
              onClick={() => setSearchQuery('')}
              aria-label="Clear project notes search"
              className="absolute right-1 top-1/2 -translate-y-1/2 w-5 h-5 inline-flex items-center justify-center rounded cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Scope & Sort Row */}
        <div className="flex items-center justify-between gap-1.5">
          <div
            role="group"
            aria-label="Project notes scope"
            className="flex items-center p-0.5 rounded border shrink-0"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'document', label: 'This Doc' },
              ] as const
            ).map((opt) => {
              const active = scope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setScope(opt.id)}
                  className="px-1.5 py-0.5 text-[10px] font-medium rounded cursor-pointer whitespace-nowrap"
                  style={{
                    backgroundColor: active ? 'var(--accent)' : 'transparent',
                    color: active ? 'var(--accent-fg)' : 'var(--text-secondary)',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <select
            aria-label="Sort project notes"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as StoryNoteSortMode)}
            className="h-6 px-1 text-[10px] rounded border cursor-pointer flex-1 min-w-[84px]"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <option value="pinned-recent">Pinned First</option>
            <option value="newest">Recently Edited</option>
            <option value="title">Title (A–Z)</option>
            <option value="category">By Category</option>
          </select>
        </div>

        {/* 6 Category Filter Buttons */}
        <div
          role="group"
          aria-label="Filter project notes by category"
          className="flex flex-wrap items-center gap-1"
        >
          <button
            type="button"
            aria-pressed={categoryFilter === 'all'}
            onClick={() => setCategoryFilter('all')}
            className="px-1.5 py-0.5 text-[10px] font-medium rounded border cursor-pointer whitespace-nowrap"
            style={{
              backgroundColor: categoryFilter === 'all' ? 'var(--accent-soft)' : 'transparent',
              borderColor: categoryFilter === 'all' ? 'var(--accent)' : 'var(--border-subtle)',
              color: categoryFilter === 'all' ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            All
          </button>
          {STORY_NOTE_CATEGORIES.map((cat) => {
            const active = categoryFilter === cat.id;
            const count = counts.byCategory[cat.id];
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={active}
                onClick={() => setCategoryFilter(active ? 'all' : cat.id)}
                title={cat.label}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium rounded border cursor-pointer whitespace-nowrap tabular-nums"
                style={{
                  backgroundColor: active ? cat.softVar : 'transparent',
                  borderColor: active ? cat.colorVar : 'var(--border-subtle)',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <span className="font-mono" style={{ color: cat.colorVar }} aria-hidden="true">
                  {cat.crtGlyph}
                </span>
                <span>{isCrt84 ? cat.crtCode : cat.shortLabel}</span>
                {count > 0 && (
                  <span className="font-mono text-[9px]" style={{ color: 'var(--text-muted)' }}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Reference Notes Cards */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-2 select-text">
        {visibleNotes.length === 0 ? (
          <div
            className="p-3.5 rounded border text-center space-y-2"
            style={{
              backgroundColor: 'var(--bg-sheet)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              {notes.length === 0
                ? 'No project notes yet'
                : 'No notes match this filter'}
            </p>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Keep plot arcs, character sheets, settings, world lore, and technical references right alongside your manuscript.
            </p>
            {notes.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setCategoryFilter('all');
                  setScope('all');
                }}
                className="px-2 py-1 text-[11px] rounded border cursor-pointer"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          visibleNotes.map((note) => {
            const meta = getStoryNoteCategoryMeta(note.category);
            const isEditing = editingId === note.id;

            return (
              <article
                key={note.id}
                data-story-note-id={note.id}
                className="rounded border p-2.5 space-y-1.5 transition-colors"
                style={{
                  backgroundColor: 'var(--bg-sheet)',
                  borderColor: note.pinned ? meta.colorVar : 'var(--border-subtle)',
                }}
              >
                {isEditing ? (
                  <form onSubmit={(e) => handleSaveEdit(e, note.id)} className="space-y-2">
                    <div className="grid grid-cols-3 gap-1">
                      {STORY_NOTE_CATEGORIES.map((cat) => {
                        const sel = editCategory === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setEditCategory(cat.id)}
                            className="flex items-center gap-1 px-1.5 py-0.5 text-[10px] rounded border cursor-pointer"
                            style={{
                              backgroundColor: sel ? cat.softVar : 'transparent',
                              borderColor: sel ? cat.colorVar : 'var(--border-subtle)',
                              color: sel ? 'var(--text-primary)' : 'var(--text-muted)',
                            }}
                          >
                            <span style={{ color: cat.colorVar }}>{cat.crtGlyph}</span>
                            <span className="truncate">{cat.shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                    <input
                      type="text"
                      aria-label={`Edit title for ${note.title}`}
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full h-7 px-2 text-xs rounded border"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <textarea
                      aria-label={`Edit details for ${note.title}`}
                      rows={4}
                      value={editBody}
                      onChange={(e) => setEditBody(e.target.value)}
                      className="w-full p-2 text-xs rounded border resize-y"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <input
                      type="text"
                      aria-label={`Edit tags for ${note.title}`}
                      value={editTags}
                      onChange={(e) => setEditTags(e.target.value)}
                      placeholder="Tags (comma-separated)"
                      className="w-full h-7 px-2 text-[11px] font-mono rounded border"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <label className="flex items-center gap-1.5 text-[10px] cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                      <input
                        type="checkbox"
                        checked={editLinkToDoc}
                        onChange={(e) => setEditLinkToDoc(e.target.checked)}
                      />
                      <span>Link only to current document</span>
                    </label>
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-2 py-0.5 text-[11px] rounded border cursor-pointer"
                        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-semibold rounded cursor-pointer"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                      >
                        <Check className="w-3 h-3" />
                        <span>Save</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    {/* Unboxed Metadata Row (Zero Pills) */}
                    <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono">
                      <div className="flex items-center gap-1 min-w-0 truncate">
                        <span style={{ color: meta.colorVar }} className="font-semibold shrink-0">
                          {meta.crtGlyph} [{meta.crtCode}]
                        </span>
                        <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
                        <span className="font-sans truncate" style={{ color: 'var(--text-secondary)' }}>
                          {meta.shortLabel}
                        </span>
                        {note.documentId && (
                          <>
                            <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
                            <span style={{ color: 'var(--text-muted)' }}>Doc</span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onTogglePinNote(note.id)}
                          aria-label={note.pinned ? `Unpin ${note.title}` : `Pin ${note.title}`}
                          title={note.pinned ? 'Unpin note' : 'Pin to top'}
                          className="w-5 h-5 inline-flex items-center justify-center rounded cursor-pointer"
                          style={{ color: note.pinned ? 'var(--accent)' : 'var(--text-muted)' }}
                        >
                          <Pin className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => beginEdit(note)}
                          aria-label={`Edit ${note.title}`}
                          title="Edit note"
                          className="w-5 h-5 inline-flex items-center justify-center rounded cursor-pointer"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteNote(note.id)}
                          aria-label={`Delete ${note.title}`}
                          title="Delete note"
                          className="w-5 h-5 inline-flex items-center justify-center rounded cursor-pointer"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    <h3
                      className="text-xs font-semibold leading-snug break-words"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {note.title}
                    </h3>

                    <p
                      className="text-[11px] leading-relaxed whitespace-pre-wrap break-words"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {note.body}
                    </p>

                    {note.tags.length > 0 && (
                      <div className="pt-1 font-mono text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
                        {note.tags.map((t) => `#${t}`).join('  ')}
                      </div>
                    )}
                  </>
                )}
              </article>
            );
          })
        )}
      </div>
    </section>
  );
};
