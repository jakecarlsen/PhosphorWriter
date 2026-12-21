import React from 'react';
import { ArrowRight, Check, ChevronRight, X } from 'lucide-react';
import type { ProseMirrorIssueRange } from '../types/editor';

interface IssuePopoverProps {
  issue: ProseMirrorIssueRange;
  totalIssues: number;
  currentIndex: number;
  onApply: (issue: ProseMirrorIssueRange) => void;
  onDismiss: (issue: ProseMirrorIssueRange) => void;
  onNext: () => void;
  onClose: () => void;
}

export const IssuePopover: React.FC<IssuePopoverProps> = ({
  issue,
  totalIssues,
  currentIndex,
  onApply,
  onDismiss,
  onNext,
  onClose,
}) => {
  const isSpelling = issue.category === 'spelling';

  return (
    <div
      role="dialog"
      aria-label={`${isSpelling ? 'Spelling' : 'Grammar'} suggestion`}
      className="no-print fixed bottom-12 right-4 sm:right-6 z-40 w-[min(92vw,360px)] rounded-md border p-4 shadow-xl"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: 'var(--border-strong)',
      }}
    >
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="flex items-center gap-2 text-xs">
          <span
            className="font-semibold"
            style={{
              color: isSpelling ? 'var(--spell-underline)' : 'var(--grammar-underline)',
            }}
          >
            {isSpelling ? 'Spelling' : 'Grammar'}
          </span>
          <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
          <span className="font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {currentIndex + 1} of {totalIssues}
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close suggestion"
          className="inline-flex items-center justify-center w-6 h-6 rounded cursor-pointer"
          style={{ color: 'var(--text-muted)' }}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div
        className="flex flex-wrap items-center gap-2 text-sm py-2 px-2.5 rounded border mb-2.5 font-mono"
        style={{
          backgroundColor: 'var(--bg-sheet)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <span className="line-through opacity-75" style={{ color: 'var(--danger)' }}>
          {issue.original}
        </span>
        <ArrowRight className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
        <span className="font-semibold" style={{ color: 'var(--accent)' }}>
          {issue.suggestion}
        </span>
      </div>

      <p className="text-xs leading-relaxed mb-3" style={{ color: 'var(--text-secondary)' }}>
        {issue.explanation}
      </p>

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onApply(issue)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded cursor-pointer focus-visible:outline-2"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
              outlineColor: 'var(--accent)',
            }}
          >
            <Check className="w-3.5 h-3.5" />
            <span>Apply fix</span>
          </button>

          <button
            type="button"
            onClick={() => onDismiss(issue)}
            className="px-2.5 py-1.5 text-xs rounded border cursor-pointer focus-visible:outline-2"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
              outlineColor: 'var(--accent)',
            }}
          >
            Ignore
          </button>
        </div>

        {totalIssues > 1 && (
          <button
            type="button"
            onClick={onNext}
            className="inline-flex items-center gap-0.5 text-xs font-medium cursor-pointer focus-visible:outline-2"
            style={{ color: 'var(--text-secondary)', outlineColor: 'var(--accent)' }}
          >
            <span>Next</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
