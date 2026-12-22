import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Loader2,
  ScanText,
  X,
} from 'lucide-react';
import type { ProofreadWindowSelection } from '../types/editor';

interface EditPassBarProps {
  activeWindow: ProofreadWindowSelection | null;
  windowIssueCount: number;
  isChecking: boolean;
  autoFollowCursor: boolean;
  aheadParagraphs: number;
  onStartAtCursor: () => void;
  onPrevWindow: () => void;
  onNextWindow: () => void;
  onToggleAutoFollow: () => void;
  onChangeAheadParagraphs: (count: number) => void;
  onOpenWindowIssue: () => void;
  onClose: () => void;
}

export const EditPassBar: React.FC<EditPassBarProps> = ({
  activeWindow,
  windowIssueCount,
  isChecking,
  autoFollowCursor,
  aheadParagraphs,
  onStartAtCursor,
  onPrevWindow,
  onNextWindow,
  onToggleAutoFollow,
  onChangeAheadParagraphs,
  onOpenWindowIssue,
  onClose,
}) => {
  const startNum = activeWindow ? activeWindow.startIndex + 1 : 0;
  const endNum = activeWindow ? activeWindow.endIndex + 1 : 0;
  const total = activeWindow?.totalBlocks ?? 0;
  const pct = total > 0 ? Math.min(100, Math.round((endNum / total) * 100)) : 0;
  const atStart = !activeWindow || activeWindow.startIndex <= 0;
  const atEnd = !activeWindow || activeWindow.endIndex >= total - 1;

  return (
    <div
      role="region"
      aria-label="Long editing pass controls"
      className="no-print flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b text-xs shrink-0"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: 'var(--accent)',
      }}
    >
      {/* Left: Mode label, paragraph range & progress */}
      <div className="flex flex-wrap items-center gap-2.5">
        <span
          className="inline-flex items-center gap-1.5 font-semibold"
          style={{ color: 'var(--accent)' }}
        >
          <ScanText className="w-3.5 h-3.5" />
          <span>Edit Pass</span>
        </span>

        {activeWindow && total > 0 ? (
          <span
            className="font-mono tabular-nums"
            style={{ color: 'var(--text-primary)' }}
          >
            ¶ {startNum}–{endNum} of {total}{' '}
            <span style={{ color: 'var(--text-muted)' }}>({pct}%)</span>
          </span>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>Place cursor to begin</span>
        )}

        <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>

        {isChecking ? (
          <span className="inline-flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>Scanning window...</span>
          </span>
        ) : windowIssueCount > 0 ? (
          <button
            type="button"
            onClick={onOpenWindowIssue}
            className="underline underline-offset-2 font-medium cursor-pointer"
            style={{ color: 'var(--accent)' }}
          >
            {windowIssueCount} {windowIssueCount === 1 ? 'issue' : 'issues'} in window
          </button>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>Window clean</span>
        )}
      </div>

      {/* Right: Cursor anchor, step navigation, window size & auto-follow */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={onStartAtCursor}
          disabled={isChecking}
          title="Anchor Edit Pass at your current cursor paragraph and scan forward"
          className="inline-flex items-center gap-1 px-2.5 h-7 rounded border cursor-pointer disabled:opacity-40 focus-visible:outline-2"
          style={{
            backgroundColor: 'var(--bg-sheet)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
            outlineColor: 'var(--accent)',
          }}
        >
          <Crosshair className="w-3 h-3" />
          <span>Start at Cursor</span>
        </button>

        <button
          type="button"
          onClick={onPrevWindow}
          disabled={isChecking || atStart}
          aria-label="Previous paragraphs window"
          className="inline-flex items-center gap-0.5 px-2 h-7 rounded border cursor-pointer disabled:opacity-35 focus-visible:outline-2"
          style={{
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
            outlineColor: 'var(--accent)',
          }}
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Prev</span>
        </button>

        <button
          type="button"
          onClick={onNextWindow}
          disabled={isChecking || atEnd}
          aria-label="Next paragraphs window"
          className="inline-flex items-center gap-0.5 px-2.5 h-7 rounded font-medium cursor-pointer disabled:opacity-35 focus-visible:outline-2"
          style={{
            backgroundColor: 'var(--accent)',
            color: 'var(--accent-fg)',
            outlineColor: 'var(--accent)',
          }}
        >
          <span>Next Window</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>

        <select
          aria-label="Paragraphs ahead per Edit Pass window"
          value={aheadParagraphs}
          onChange={(e) => onChangeAheadParagraphs(Number(e.target.value))}
          className="h-7 px-2 rounded border font-mono text-[11px] cursor-pointer focus-visible:outline-2"
          style={{
            backgroundColor: 'var(--bg-sheet)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
            outlineColor: 'var(--accent)',
          }}
        >
          <option value={2}>+2 ¶</option>
          <option value={3}>+3 ¶</option>
          <option value={4}>+4 ¶</option>
          <option value={6}>+6 ¶</option>
          <option value={8}>+8 ¶</option>
        </select>

        <button
          type="button"
          role="switch"
          aria-checked={autoFollowCursor}
          onClick={onToggleAutoFollow}
          title="Automatically roll the Edit Pass window forward as you move your cursor down the document"
          className="px-2 h-7 rounded border cursor-pointer focus-visible:outline-2"
          style={{
            backgroundColor: autoFollowCursor ? 'var(--accent-soft)' : 'transparent',
            borderColor: autoFollowCursor ? 'var(--accent)' : 'var(--border-subtle)',
            color: autoFollowCursor ? 'var(--accent)' : 'var(--text-muted)',
            outlineColor: 'var(--accent)',
          }}
        >
          Follow cursor: {autoFollowCursor ? 'On' : 'Off'}
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label="Exit Edit Pass"
          title="Exit Edit Pass and return to normal look-back proofreading"
          className="inline-flex items-center justify-center w-7 h-7 rounded cursor-pointer"
          style={{ color: 'var(--text-muted)' }}
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
