import React, { useEffect, useState } from 'react';
import { FileText, MessageSquareText, Printer, SlidersHorizontal, X } from 'lucide-react';
import type { CommentCategory, PrintCommentsMode } from '../types/editor';
import {
  COMMENT_CATEGORIES,
  selectCommentsForPrint,
  type EnrichedDocumentComment,
} from '../utils/commentsLogic';

export interface PrintJobOptions {
  commentsMode: PrintCommentsMode;
  includeResolved: boolean;
  categoryFilter: CommentCategory | 'all';
}

interface PrintOptionsModalProps {
  isOpen: boolean;
  initialCommentsMode: PrintCommentsMode;
  documentTitle: string;
  pageSetupSummary: string;
  comments: EnrichedDocumentComment[];
  onExecutePrint: (options: PrintJobOptions) => void;
  onOpenPageSetup: () => void;
  onClose: () => void;
}

export const PrintOptionsModal: React.FC<PrintOptionsModalProps> = ({
  isOpen,
  initialCommentsMode,
  documentTitle,
  pageSetupSummary,
  comments,
  onExecutePrint,
  onOpenPageSetup,
  onClose,
}) => {
  const [commentsMode, setCommentsMode] = useState<PrintCommentsMode>(initialCommentsMode);
  const [includeResolved, setIncludeResolved] = useState<boolean>(false);
  const [categoryFilter, setCategoryFilter] = useState<CommentCategory | 'all'>('all');

  useEffect(() => {
    if (!isOpen) return;
    setCommentsMode(initialCommentsMode);
    setIncludeResolved(false);
    setCategoryFilter('all');
  }, [isOpen, initialCommentsMode]);

  if (!isOpen) return null;

  const selectedNotes = selectCommentsForPrint(comments, {
    includeResolved,
    categoryFilter,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onExecutePrint({
      commentsMode,
      includeResolved,
      categoryFilter,
    });
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Print document options"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-md border overflow-hidden shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-strong)',
          color: 'var(--text-primary)',
        }}
      >
        <div
          className="flex items-center justify-between px-5 py-3.5 border-b shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Printer className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <h2
              className="text-base font-bold truncate"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Print Document
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close print options"
            className="inline-flex items-center justify-center w-8 h-8 rounded cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Document & Page Setup Summary */}
          <div
            className="flex items-center justify-between gap-2 px-3 py-2.5 rounded border"
            style={{
              backgroundColor: 'var(--bg-sheet)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="min-w-0">
              <div className="font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                {documentTitle || 'Untitled Document'}
              </div>
              <div className="font-mono text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                {pageSetupSummary}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenPageSetup();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border text-[11px] font-medium shrink-0 cursor-pointer"
              style={{
                borderColor: 'var(--border-strong)',
                color: 'var(--text-secondary)',
              }}
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>Page Setup</span>
            </button>
          </div>

          {/* Print Layout Mode */}
          <div className="space-y-2">
            <span className="block font-semibold" style={{ color: 'var(--text-secondary)' }}>
              Comments in Print Output
            </span>
            <div role="radiogroup" aria-label="Comments print layout" className="space-y-2">
              {(
                [
                  {
                    id: 'none' as const,
                    title: 'Clean Manuscript (No Comments)',
                    desc: 'Prints crisp black-on-white pages with all comment highlights and markers hidden.',
                    icon: FileText,
                  },
                  {
                    id: 'inline' as const,
                    title: 'Pages + Inline Comments',
                    desc: 'Prints numbered markers ([1·REV]) in the text and bordered note callouts directly under each commented paragraph on the same page.',
                    icon: MessageSquareText,
                  },
                  {
                    id: 'endnotes' as const,
                    title: 'Numbered Markers + Notes Appendix',
                    desc: 'Keeps page flow clean with numbered tags ([1·REV]) inline, followed by a dedicated Author Notes & Comments summary starting on a fresh page.',
                    icon: MessageSquareText,
                  },
                ]
              ).map((option) => {
                const active = commentsMode === option.id;
                const Icon = option.icon;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setCommentsMode(option.id)}
                    className="w-full flex items-start gap-3 p-3 rounded border text-left cursor-pointer transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-sheet)',
                      borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                    }}
                  >
                    <Icon
                      className="w-4 h-4 mt-0.5 shrink-0"
                      style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }}
                    />
                    <div className="space-y-0.5">
                      <div
                        className="font-semibold"
                        style={{ color: active ? 'var(--accent)' : 'var(--text-primary)' }}
                      >
                        {option.title}
                      </div>
                      <div className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                        {option.desc}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Comment Filter Controls (only when printing with comments) */}
          {commentsMode !== 'none' && (
            <div
              className="p-3 rounded border space-y-3"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <label className="block space-y-1">
                  <span className="block text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Note Meaning Filter
                  </span>
                  <select
                    aria-label="Filter printed notes by meaning"
                    value={categoryFilter}
                    onChange={(e) =>
                      setCategoryFilter(e.target.value as CommentCategory | 'all')
                    }
                    className="w-full h-8 px-2 rounded border text-xs cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-sheet)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="all">All meanings</option>
                    {COMMENT_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.crtGlyph} {cat.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex items-center gap-2 pt-3 sm:pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeResolved}
                    onChange={(e) => setIncludeResolved(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span style={{ color: 'var(--text-secondary)' }}>
                    Include resolved notes
                  </span>
                </label>
              </div>

              <div
                className="font-mono text-[11px] pt-2 border-t tabular-nums"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: selectedNotes.length > 0 ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                {selectedNotes.length === 0
                  ? 'No matching notes to include — pages will print cleanly.'
                  : `${selectedNotes.length} ${selectedNotes.length === 1 ? 'note' : 'notes'} will print ${
                      commentsMode === 'inline'
                        ? 'inline on their pages'
                        : 'in the Notes Appendix'
                    }.`}
              </div>
            </div>
          )}

          {/* Footer Buttons */}
          <div
            className="flex items-center justify-end gap-2 pt-3 border-t"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs rounded border cursor-pointer"
              style={{
                borderColor: 'var(--border-strong)',
                color: 'var(--text-secondary)',
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded cursor-pointer"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-fg)',
              }}
            >
              <Printer className="w-3.5 h-3.5" />
              <span>
                {commentsMode !== 'none' && selectedNotes.length > 0
                  ? `Print with ${selectedNotes.length} ${selectedNotes.length === 1 ? 'Note' : 'Notes'}`
                  : 'Print Now'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
