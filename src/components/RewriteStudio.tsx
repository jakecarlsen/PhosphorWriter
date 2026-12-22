import React from 'react';
import {
  Check,
  Copy,
  ListPlus,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import type { RewriteResult } from '../types/editor';
import { ACTIONABLE_REWRITE_PRESET } from '../utils/documentLogic';

interface RewritePromptBarProps {
  prompt: string;
  scope: 'document' | 'selection';
  rewriteModelName?: string;
  isGenerating: boolean;
  statusMessage?: string | null;
  error: string | null;
  onChangePrompt: (value: string) => void;
  onRunRewrite: (instructionsOverride?: string) => void;
  onClosePermission: () => void;
}

export const RewritePromptBar: React.FC<RewritePromptBarProps> = ({
  prompt,
  scope,
  rewriteModelName,
  isGenerating,
  statusMessage,
  error,
  onChangePrompt,
  onRunRewrite,
  onClosePermission,
}) => {
  const handlePresetClick = () => {
    onChangePrompt(ACTIONABLE_REWRITE_PRESET);
    onRunRewrite(ACTIONABLE_REWRITE_PRESET);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || isGenerating) return;
    onRunRewrite();
  };

  return (
    <section
      aria-label="AI rewrite instructions"
      className="no-print border-b px-4 py-3 shrink-0"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: 'var(--border-strong)',
      }}
    >
      <div className="max-w-5xl mx-auto space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold" style={{ color: 'var(--accent)' }}>
              AI Rewrite Permitted
            </span>
            <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
            <span style={{ color: 'var(--text-secondary)' }}>
              Target: {scope === 'selection' ? 'Highlighted selection' : 'Entire document'}
            </span>
            {rewriteModelName && (
              <>
                <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
                <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>
                  Model: {rewriteModelName}
                </span>
              </>
            )}
            <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
            <span style={{ color: 'var(--text-muted)' }}>
              Original text stays untouched until you apply changes
            </span>
          </div>

          <button
            type="button"
            onClick={onClosePermission}
            aria-label="Revoke AI rewrite permission"
            className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded cursor-pointer focus-visible:outline-2"
            style={{ color: 'var(--text-muted)', outlineColor: 'var(--accent)' }}
          >
            <X className="w-3.5 h-3.5" />
            <span>Lock Rewrites</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <input
            type="text"
            aria-label="Rewrite instructions"
            value={prompt}
            onChange={(e) => onChangePrompt(e.target.value)}
            placeholder="Describe how to rephrase or restructure this writing (e.g., concise executive email)..."
            className="flex-1 h-9 px-3 text-xs rounded border focus:outline-none focus-visible:outline-2"
            style={{
              backgroundColor: 'var(--bg-sheet)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
              outlineColor: 'var(--accent)',
            }}
          />

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isGenerating}
              onClick={handlePresetClick}
              className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 text-xs font-medium rounded border transition-colors text-left sm:whitespace-nowrap cursor-pointer disabled:opacity-50 focus-visible:outline-2"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--accent)',
                color: 'var(--accent)',
                outlineColor: 'var(--accent)',
              }}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>Direct, brief, understandable &amp; actionable</span>
            </button>

            <button
              type="submit"
              disabled={isGenerating || !prompt.trim()}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-4 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45 focus-visible:outline-2"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-fg)',
                outlineColor: 'var(--accent)',
              }}
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Revising...</span>
                </>
              ) : (
                <span>Revise</span>
              )}
            </button>
          </div>
        </form>

        {isGenerating && statusMessage && (
          <p className="text-xs font-mono" style={{ color: 'var(--accent)' }}>
            {statusMessage}
          </p>
        )}

        {error && (
          <p role="alert" className="text-xs" style={{ color: 'var(--danger)' }}>
            {error}
          </p>
        )}
      </div>
    </section>
  );
};

interface SideBySideRevisionPaneProps {
  result: RewriteResult;
  onApplyReplace: () => void;
  onAppendBelow: () => void;
  onCopyText: () => void;
  copied: boolean;
  onDiscard: () => void;
}

export const SideBySideRevisionPane: React.FC<SideBySideRevisionPaneProps> = ({
  result,
  onApplyReplace,
  onAppendBelow,
  onCopyText,
  copied,
  onDiscard,
}) => {
  return (
    <aside
      aria-label="Side-by-side AI revision proposal"
      className="no-print flex flex-col w-full lg:w-[46%] xl:w-[44%] border-t lg:border-t-0 lg:border-l h-full min-h-[380px] shrink-0 overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-strong)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between gap-2 px-4 py-3 border-b shrink-0"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="min-w-0">
          <h2
            className="text-sm font-semibold truncate"
            style={{ color: 'var(--text-primary)', fontFamily: 'var(--font-display)' }}
          >
            Suggested Revision
          </h2>
          <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
            Side-by-side comparison · {result.providerUsed === 'ollama' ? 'Local Ollama' : 'Cloud API'} ({result.modelUsed})
          </p>
        </div>

        <button
          type="button"
          onClick={onDiscard}
          aria-label="Close side-by-side revision pane"
          className="inline-flex items-center justify-center w-8 h-8 rounded cursor-pointer focus-visible:outline-2"
          style={{ color: 'var(--text-secondary)', outlineColor: 'var(--accent)' }}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Changes Summary */}
      {result.changesSummary.length > 0 && (
        <div
          className="px-4 py-3 border-b shrink-0"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <p className="text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
            Key revisions applied
          </p>
          <ul className="m-0 pl-4 list-disc space-y-1 text-xs" style={{ color: 'var(--text-primary)' }}>
            {result.changesSummary.map((item, idx) => (
              <li key={idx} className="leading-snug">
                {item}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Rendered Rich Revision Preview */}
      <div className="flex-1 overflow-y-auto px-5 py-5" style={{ backgroundColor: 'var(--bg-sheet)' }}>
        <div
          className="pw-editor-content"
          dangerouslySetInnerHTML={{ __html: result.revisedHtml }}
        />
      </div>

      {/* Explicit Apply / Append / Discard Footer */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t shrink-0"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onApplyReplace}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
              outlineColor: 'var(--accent)',
            }}
          >
            <Check className="w-3.5 h-3.5" />
            <span>{result.scope === 'selection' ? 'Replace Selection' : 'Apply to Document'}</span>
          </button>

          <button
            type="button"
            onClick={onAppendBelow}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded border transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2"
            style={{
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
              backgroundColor: 'var(--bg-surface)',
              outlineColor: 'var(--accent)',
            }}
          >
            <ListPlus className="w-3.5 h-3.5" />
            <span>Insert Below</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCopyText}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded cursor-pointer focus-visible:outline-2"
            style={{ color: 'var(--text-secondary)', outlineColor: 'var(--accent)' }}
          >
            <Copy className="w-3.5 h-3.5" />
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={onDiscard}
            className="px-2.5 py-1.5 text-xs rounded cursor-pointer focus-visible:outline-2"
            style={{ color: 'var(--text-muted)', outlineColor: 'var(--accent)' }}
          >
            Discard
          </button>
        </div>
      </div>
    </aside>
  );
};
