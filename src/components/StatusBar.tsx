import React from 'react';
import { RefreshCw } from 'lucide-react';
import type { AiProvider, DocumentMetrics } from '../types/editor';

export interface SaveFeedbackNotice {
  text: string;
  tone: 'disk' | 'app' | 'warning';
}

interface StatusBarProps {
  metrics: DocumentMetrics;
  currentPage: number;
  totalPages: number;
  pageSetupSummary: string;
  activeSectionTitle: string | null;
  linkedFileName?: string | null;
  hasDirectDiskLink?: boolean;
  saveFeedback?: SaveFeedbackNotice | null;
  proofreadEnabled: boolean;
  proofreadStatus: 'idle' | 'checking' | 'error';
  proofreadError: string | null;
  issueCount: number;
  provider: AiProvider;
  activeModel: string;
  windowLabel: string | null;
  openCommentCount: number;
  onOpenPageSetup: () => void;
  onOpenComments: () => void;
  onRunProofreadNow: () => void;
  onOpenFirstIssue: () => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  metrics,
  currentPage,
  totalPages,
  pageSetupSummary,
  activeSectionTitle,
  linkedFileName,
  hasDirectDiskLink = false,
  saveFeedback,
  proofreadEnabled,
  proofreadStatus,
  proofreadError,
  issueCount,
  provider,
  activeModel,
  windowLabel,
  openCommentCount,
  onOpenPageSetup,
  onOpenComments,
  onRunProofreadNow,
  onOpenFirstIssue,
}) => {
  const safeTotal = Math.max(1, totalPages);
  const safeCurrent = Math.max(1, Math.min(safeTotal, currentPage));
  const pageCountLabel =
    safeTotal > 1 ? `Page ${safeCurrent} of ${safeTotal}` : '1 page';

  return (
    <footer
      aria-label="Document metrics"
      className="no-print flex items-center justify-between gap-4 border-t px-4 py-1.5 text-xs shrink-0 overflow-x-auto"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        color: 'var(--text-secondary)',
      }}
    >
      {/* Left: Tabular writing metrics (clean unboxed text with typographic separators) */}
      <div className="flex items-center gap-2 font-mono tabular-nums whitespace-nowrap shrink-0">
        <button
          type="button"
          onClick={onOpenPageSetup}
          aria-label={`Page count: ${pageCountLabel}. Open Page Setup`}
          title={`${pageCountLabel} · ${pageSetupSummary} — click to adjust paper size & margins`}
          className="cursor-pointer hover:underline underline-offset-2 focus-visible:outline-2"
          style={{ color: 'var(--text-primary)', outlineColor: 'var(--accent)' }}
        >
          {pageCountLabel}
        </button>
        <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
        <span>{metrics.words.toLocaleString()} words</span>
        <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
        <span>{metrics.lines.toLocaleString()} lines</span>
        <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
        <span title={`${metrics.charactersNoSpaces.toLocaleString()} without spaces`}>
          {metrics.characters.toLocaleString()} chars
        </span>
        <span aria-hidden="true" className="hidden sm:inline" style={{ color: 'var(--text-muted)' }}>·</span>
        <span className="hidden sm:inline">
          {metrics.paragraphs.toLocaleString()} {metrics.paragraphs === 1 ? 'paragraph' : 'paragraphs'}
        </span>
        <span aria-hidden="true" className="hidden md:inline" style={{ color: 'var(--text-muted)' }}>·</span>
        <span className="hidden md:inline">
          {metrics.readingTimeMinutes === 0 ? '< 1 min read' : `${metrics.readingTimeMinutes} min read`}
        </span>
        {openCommentCount > 0 && (
          <>
            <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
            <button
              type="button"
              onClick={onOpenComments}
              aria-label={`Open notes panel (${openCommentCount} open)`}
              className="cursor-pointer hover:underline underline-offset-2 focus-visible:outline-2"
              style={{ color: 'var(--accent)', outlineColor: 'var(--accent)' }}
            >
              {openCommentCount} {openCommentCount === 1 ? 'note' : 'notes'}
            </button>
          </>
        )}
        {saveFeedback ? (
          <>
            <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
            <span
              role="status"
              className="truncate max-w-[300px]"
              style={{
                color:
                  saveFeedback.tone === 'warning'
                    ? 'var(--danger)'
                    : saveFeedback.tone === 'disk'
                      ? 'var(--accent)'
                      : 'var(--text-secondary)',
                fontFamily: 'var(--font-ui)',
              }}
              title={saveFeedback.text}
            >
              {saveFeedback.text}
            </span>
          </>
        ) : linkedFileName && hasDirectDiskLink ? (
          <>
            <span aria-hidden="true" className="hidden lg:inline" style={{ color: 'var(--text-muted)' }}>·</span>
            <span
              className="hidden lg:inline truncate max-w-[200px]"
              style={{ color: 'var(--accent)', fontFamily: 'var(--font-ui)' }}
              title={`Save (Ctrl/Cmd+S) writes directly back to ${linkedFileName}`}
            >
              File: {linkedFileName}
            </span>
          </>
        ) : activeSectionTitle ? (
          <>
            <span aria-hidden="true" className="hidden lg:inline" style={{ color: 'var(--text-muted)' }}>·</span>
            <span
              className="hidden lg:inline truncate max-w-[200px]"
              style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-ui)' }}
              title={`Current section: ${activeSectionTitle}`}
            >
              Section: {activeSectionTitle}
            </span>
          </>
        ) : null}
      </div>

      {/* Right: Completely silent when Proofreading is OFF (true distraction-free mode) */}
      {proofreadEnabled && (
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          {proofreadStatus === 'checking' && (
            <span style={{ color: 'var(--text-muted)' }}>
              {windowLabel ? `Checking ${windowLabel}...` : 'Checking spelling & grammar...'}
            </span>
          )}

          {proofreadStatus === 'error' && proofreadError && (
            <span
              className="truncate max-w-[280px]"
              style={{ color: 'var(--danger)' }}
              title={proofreadError}
            >
              {proofreadError}
            </span>
          )}

          {proofreadStatus === 'idle' && issueCount > 0 && (
            <button
              type="button"
              onClick={onOpenFirstIssue}
              className="underline underline-offset-2 cursor-pointer font-medium focus-visible:outline-2"
              style={{ color: 'var(--accent)', outlineColor: 'var(--accent)' }}
            >
              {issueCount} {issueCount === 1 ? 'issue flagged' : 'issues flagged'}
            </button>
          )}

          {proofreadStatus === 'idle' && issueCount === 0 && (
            <span style={{ color: 'var(--text-muted)' }}>No spelling or grammar issues</span>
          )}

          {windowLabel && proofreadStatus !== 'checking' && (
            <>
              <span aria-hidden="true" className="hidden md:inline" style={{ color: 'var(--text-muted)' }}>·</span>
              <span
                className="hidden md:inline font-mono text-[11px]"
                style={{ color: 'var(--text-muted)' }}
                title="Only this rolling paragraph slice is sent to the AI model"
              >
                {windowLabel}
              </span>
            </>
          )}

          <span aria-hidden="true" className="hidden sm:inline" style={{ color: 'var(--text-muted)' }}>·</span>
          <span className="hidden sm:inline font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {provider === 'ollama'
              ? `Ollama (${activeModel})`
              : provider === 'embedded'
                ? `Built-in (${activeModel})`
                : `Cloud (${activeModel})`}
          </span>

          <button
            type="button"
            onClick={onRunProofreadNow}
            disabled={proofreadStatus === 'checking'}
            aria-label="Run spelling and grammar check now"
            title="Check active window now"
            className="inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 focus-visible:outline-2"
            style={{ color: 'var(--text-secondary)', outlineColor: 'var(--accent)' }}
          >
            <RefreshCw className={`w-3 h-3 ${proofreadStatus === 'checking' ? 'animate-spin' : ''}`} />
            <span className="hidden md:inline">Check</span>
          </button>
        </div>
      )}
    </footer>
  );
};
