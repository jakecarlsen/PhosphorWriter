import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  RotateCcw,
  Settings,
  X,
} from 'lucide-react';
import { formatModelSize } from '../utils/localModelCatalog';
import {
  formatDownloadSpeed,
  formatEta,
  selectPrimaryDownloadJob,
  type ModelDownloadJob,
} from '../utils/modelDownloadLogic';

interface ModelDownloadBarProps {
  jobs: ModelDownloadJob[];
  onCancel: (jobId: string) => void;
  onRetry: (jobId: string) => void;
  onDismiss: (jobId: string) => void;
  onPullViaOllama: (ollamaTag: string, dismissJobId: string) => void;
  onOpenAiSettings: () => void;
}

export const ModelDownloadBar: React.FC<ModelDownloadBarProps> = ({
  jobs,
  onCancel,
  onRetry,
  onDismiss,
  onPullViaOllama,
  onOpenAiSettings,
}) => {
  const primary = selectPrimaryDownloadJob(jobs);
  if (!primary) return null;

  const isActive =
    primary.status === 'connecting' ||
    primary.status === 'downloading' ||
    primary.status === 'verifying';
  const isError = primary.status === 'error';
  const isCompleted = primary.status === 'completed';

  const otherActiveCount = jobs.filter(
    (j) =>
      j.id !== primary.id &&
      (j.status === 'connecting' || j.status === 'downloading' || j.status === 'verifying')
  ).length;

  const speedText = formatDownloadSpeed(primary.speedBytesPerSec);
  const etaText = formatEta(primary.etaSeconds);
  const bytesText =
    primary.totalBytes > 0
      ? `${formatModelSize(primary.downloadedBytes)} / ${formatModelSize(primary.totalBytes)}`
      : primary.downloadedBytes > 0
        ? formatModelSize(primary.downloadedBytes)
        : '';

  return (
    <div
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      data-testid="model-download-bar"
      data-download-status={primary.status}
      className="no-print shrink-0 border-t px-3 sm:px-4 py-2 text-xs select-none"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: isError ? 'var(--danger)' : isActive ? 'var(--accent)' : 'var(--border-strong)',
        color: 'var(--text-primary)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        {/* Left: Status Icon + Model Name + Stage / Error Text */}
        <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
          {isActive && (
            <Loader2
              className="w-4 h-4 shrink-0 animate-spin mt-0.5 sm:mt-0"
              style={{ color: 'var(--accent)' }}
            />
          )}
          {isCompleted && (
            <CheckCircle2
              className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0"
              style={{ color: 'var(--accent)' }}
            />
          )}
          {isError && (
            <AlertTriangle
              className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0"
              style={{ color: 'var(--danger)' }}
            />
          )}

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-semibold font-mono truncate" style={{ color: 'var(--text-primary)' }}>
                AI Model: {primary.title}
              </span>

              {isActive && (
                <>
                  <span style={{ color: 'var(--text-secondary)' }}>{primary.stageLabel}</span>
                  <span className="font-mono text-[11px]" style={{ color: 'var(--accent)' }}>
                    {primary.totalBytes > 0 || primary.percent > 0 ? `${primary.percent}%` : '…'}
                  </span>
                  {bytesText && (
                    <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {bytesText}
                    </span>
                  )}
                  {speedText && (
                    <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      · {speedText}
                    </span>
                  )}
                  {etaText && (
                    <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      · {etaText}
                    </span>
                  )}
                  {otherActiveCount > 0 && (
                    <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      (+{otherActiveCount} more)
                    </span>
                  )}
                </>
              )}

              {isCompleted && (
                <span style={{ color: 'var(--accent)' }}>
                  {primary.stageLabel} — keep writing or switch models in AI &amp; Setup.
                </span>
              )}

              {isError && (
                <span className="font-medium" style={{ color: 'var(--danger)' }}>
                  {primary.error || 'Download failed.'}
                </span>
              )}
            </div>

            {/* Active progress track */}
            {isActive && (
              <div
                className="h-1.5 w-full max-w-xl rounded overflow-hidden"
                style={{ backgroundColor: 'var(--bg-canvas)' }}
                role="progressbar"
                aria-label={`Downloading ${primary.title}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={primary.percent}
              >
                <div
                  className={`h-full transition-all duration-200 ${
                    primary.status === 'connecting' && primary.percent === 0 ? 'animate-pulse' : ''
                  }`}
                  style={{
                    width: `${
                      primary.status === 'connecting' && primary.percent === 0
                        ? 18
                        : Math.max(4, Math.min(100, primary.percent))
                    }%`,
                    backgroundColor: 'var(--accent)',
                  }}
                />
              </div>
            )}

            {/* Actionable troubleshooting hint on error */}
            {isError && primary.helpHint && (
              <p className="text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                {primary.helpHint}
              </p>
            )}
          </div>
        </div>

        {/* Right: Contextual Actions */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {isError && primary.fallbackOllamaTag && (
            <button
              type="button"
              onClick={() => onPullViaOllama(primary.fallbackOllamaTag!, primary.id)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-fg)',
                borderColor: 'var(--accent)',
              }}
            >
              <Download className="w-3 h-3" />
              <span>Pull {primary.fallbackOllamaTag} via Ollama</span>
            </button>
          )}

          {isError && primary.fallbackDownloadUrl && (
            <a
              href={primary.fallbackDownloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              download={primary.targetName}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                borderColor: 'var(--border-strong)',
              }}
            >
              <ExternalLink className="w-3 h-3" />
              <span>Download .gguf</span>
            </a>
          )}

          {isError && primary.retryMeta && primary.kind === 'ollama-pull' && (
            <button
              type="button"
              onClick={() => onRetry(primary.id)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent)',
                borderColor: 'var(--accent)',
              }}
            >
              <RotateCcw className="w-3 h-3" />
              <span>Retry</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenAiSettings}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-secondary)',
              borderColor: 'var(--border-strong)',
            }}
          >
            <Settings className="w-3 h-3" />
            <span>AI Setup</span>
          </button>

          {isActive ? (
            <button
              type="button"
              onClick={() => onCancel(primary.id)}
              aria-label={`Cancel download of ${primary.title}`}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--danger)',
                borderColor: 'var(--border-strong)',
              }}
            >
              <X className="w-3 h-3" />
              <span>Cancel</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onDismiss(primary.id)}
              aria-label={`Dismiss download status for ${primary.title}`}
              className="inline-flex items-center justify-center w-6 h-6 rounded border cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
                borderColor: 'var(--border-strong)',
              }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
