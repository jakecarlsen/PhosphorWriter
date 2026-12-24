import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  AlertTriangle,
  Check,
  Cloud,
  Copy,
  Cpu,
  Download,
  HardDrive,
  Keyboard,
  Laptop,
  Loader2,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import type { AiSettings } from '../types/editor';
import {
  fetchOllamaModels,
  unloadOllamaModel,
  type OllamaModelInfo,
} from '../services/aiService';
import {
  cancelModelDownloadJob,
  dismissModelDownloadJob,
  getModelDownloadJobsSnapshot,
  onOllamaModelPulled,
  retryModelDownloadJob,
  startOllamaModelPull,
  subscribeModelDownloads,
} from '../services/modelDownloadManager';
import { formatModelSize } from '../utils/localModelCatalog';
import { formatDownloadSpeed, formatEta } from '../utils/modelDownloadLogic';
import { PWAInstallButton } from './PWAInstallButton';
import { EmbeddedModelManager } from './EmbeddedModelManager';

const CommandBlock: React.FC<{ command: string; label?: string }> = ({ command, label }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div
      className="mt-1.5 rounded border overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        borderColor: 'var(--border-strong)',
      }}
    >
      <div
        className="flex items-center justify-between gap-2 px-2.5 py-1 border-b text-[11px]"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-muted)',
        }}
      >
        <span className="font-mono">{label || 'Terminal'}</span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={`Copy ${label || 'terminal command'}`}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded cursor-pointer hover:opacity-100 focus-visible:outline-2"
          style={{
            color: copied ? 'var(--accent)' : 'var(--text-secondary)',
            outlineColor: 'var(--accent)',
          }}
        >
          {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre
        className="m-0 px-3 py-2 font-mono text-[11px] leading-relaxed overflow-x-auto select-all whitespace-pre"
        style={{ color: 'var(--accent)' }}
      >
        <code>{command}</code>
      </pre>
    </div>
  );
};

interface SettingsModalProps {
  isOpen: boolean;
  initialTab?: 'ai' | 'shortcuts' | 'desktop';
  settings: AiSettings;
  onUpdateSettings: (next: AiSettings) => void;
  onClose: () => void;
}

const RECOMMENDED_PROOFREAD_MODELS: Array<{ tag: string; note: string }> = [
  { tag: 'gemma4:e4b', note: 'Fast · 4B' },
  { tag: 'gemma4:e2b', note: 'Fastest · 2B' },
  { tag: 'gemma3:4b', note: 'Light · 4B' },
  { tag: 'gemma3:1b', note: 'Tiny · 1B' },
  { tag: 'gemma4:12b', note: '12B' },
];

const RECOMMENDED_REWRITE_MODELS: Array<{ tag: string; note: string }> = [
  { tag: 'gemma4:12b', note: 'Balanced · 12B' },
  { tag: 'gemma4:26b', note: 'Deep · 26B' },
  { tag: 'gemma3:12b', note: '12B' },
  { tag: 'gemma4:e4b', note: '4B' },
  { tag: 'qwen2.5:14b', note: '14B' },
];

const SHORTCUTS = [
  { keys: 'Ctrl / Cmd + O', action: 'Open document from disk (.docx, .odt, .md, .txt, .html)' },
  { keys: 'Ctrl / Cmd + S', action: 'Save directly to source file & local app backup' },
  { keys: 'Ctrl / Cmd + Shift + S', action: 'Save As / Export (DOCX, ODT, PDF, EPUB, MD)' },
  { keys: 'Ctrl / Cmd + B', action: 'Bold' },
  { keys: 'Ctrl / Cmd + I', action: 'Italic' },
  { keys: 'Ctrl / Cmd + U', action: 'Underline' },
  { keys: 'Ctrl / Cmd + Shift + 1–8', action: 'Heading 1 through Heading 8 (or Ctrl / Cmd + 1–8)' },
  { keys: 'Ctrl / Cmd + Shift + 0', action: 'Body text paragraph (or Ctrl / Cmd + 0)' },
  { keys: 'Ctrl / Cmd + Z / Shift + Z', action: 'Undo / Redo' },
  { keys: 'Ctrl / Cmd + F', action: 'Find and replace' },
  { keys: 'Ctrl / Cmd + Shift + M', action: 'Add a note / comment to selection or cursor' },
  { keys: 'Ctrl / Cmd + Shift + L', action: 'Show or hide the Notes & Comments panel' },
  { keys: 'Ctrl / Cmd + P', action: 'Print document (with optional comments)' },
  { keys: 'Ctrl / Cmd + Shift + P', action: 'Toggle background AI proofreading' },
  { keys: 'Ctrl / Cmd + Shift + E', action: 'Toggle Long Editing Pass mode' },
  { keys: 'Ctrl / Cmd + Shift + R', action: 'Toggle AI rewrite permission bar' },
  { keys: 'Ctrl / Cmd + Shift + F', action: 'Toggle distraction-free focus mode' },
  { keys: 'Ctrl / Cmd + /', action: 'Open AI settings & shortcuts' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  initialTab = 'ai',
  settings,
  onUpdateSettings,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'ai' | 'shortcuts' | 'desktop'>(initialTab);
  const [ollamaModels, setOllamaModels] = useState<OllamaModelInfo[]>([]);
  const [ollamaLoading, setOllamaLoading] = useState(false);
  const [unloadingRam, setUnloadingRam] = useState(false);
  const [ollamaMessage, setOllamaMessage] = useState<string | null>(null);
  const [ollamaError, setOllamaError] = useState<string | null>(null);

  const downloadJobs = useSyncExternalStore(
    subscribeModelDownloads,
    getModelDownloadJobsSnapshot,
    getModelDownloadJobsSnapshot
  );

  const ollamaJobs = useMemo(
    () => downloadJobs.filter((j) => j.kind === 'ollama-pull'),
    [downloadJobs]
  );

  useEffect(() => {
    if (!isOpen) return;
    return onOllamaModelPulled((modelTag) => {
      setOllamaMessage(`Downloaded ${modelTag} — ready to use in PhosphorWrite.`);
      setOllamaError(null);
      void fetchOllamaModels(settings.ollamaBaseUrl)
        .then((models) => setOllamaModels(models))
        .catch(() => null);
    });
  }, [isOpen, settings.ollamaBaseUrl]);

  if (!isOpen) return null;

  const handlePullOllamaModel = (modelTag: string) => {
    const clean = modelTag.trim();
    if (!clean) return;
    setOllamaError(null);
    setOllamaMessage(
      `Downloading ${clean} in the background — you can close this window and keep writing while tracking progress in the bottom bar.`
    );
    startOllamaModelPull(settings.ollamaBaseUrl, clean);
  };

  const handleSwitchToOllamaAndPull = (ollamaTag: string, dismissJobId?: string) => {
    if (dismissJobId) {
      dismissModelDownloadJob(dismissJobId);
    }
    const isRewriteTag = /12b|26b|27b|14b/i.test(ollamaTag);
    onUpdateSettings({
      ...settings,
      provider: 'ollama',
      ...(isRewriteTag ? { ollamaRewriteModel: ollamaTag } : { ollamaModel: ollamaTag }),
    });
    startOllamaModelPull(settings.ollamaBaseUrl, ollamaTag);
    setOllamaMessage(
      `Switched to Local Ollama and started downloading ${ollamaTag} in the background.`
    );
  };

  const getOllamaJobForTag = (tag: string) => {
    const clean = tag.trim();
    if (!clean) return null;
    return ollamaJobs.find((j) => j.targetName === clean) ?? null;
  };

  const handleFreeRamNow = async () => {
    setUnloadingRam(true);
    setOllamaError(null);
    setOllamaMessage(null);
    try {
      const uniqueModels = Array.from(
        new Set([settings.ollamaModel, settings.ollamaRewriteModel].filter(Boolean))
      );
      for (const modelTag of uniqueModels) {
        await unloadOllamaModel(settings.ollamaBaseUrl, modelTag);
      }
      setOllamaMessage(
        uniqueModels.length > 0
          ? `Sent unload signal (keep_alive: 0) for ${uniqueModels.join(' & ')}. RAM freed.`
          : 'No active model tags configured.'
      );
    } catch (err) {
      setOllamaError(err instanceof Error ? err.message : 'Unable to unload models.');
    } finally {
      setUnloadingRam(false);
    }
  };

  const handleScanOllama = async () => {
    setOllamaLoading(true);
    setOllamaError(null);
    setOllamaMessage(null);
    try {
      const models = await fetchOllamaModels(settings.ollamaBaseUrl);
      setOllamaModels(models);
      if (models.length === 0) {
        setOllamaMessage('Connected to Ollama, but no models are pulled yet. Click Download next to any model above.');
      } else {
        setOllamaMessage(`Connected. Found ${models.length} installed local model${models.length === 1 ? '' : 's'}.`);
      }
    } catch (err) {
      setOllamaError(err instanceof Error ? err.message : 'Unable to reach Ollama.');
    } finally {
      setOllamaLoading(false);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="AI Engine, Shortcuts, and Cross-Platform Build Guide"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[86vh] flex flex-col rounded-md border overflow-hidden shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-strong)',
          color: 'var(--text-primary)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-3.5 border-b shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <h2
            className="text-base font-bold"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Settings &amp; Platform Setup
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="inline-flex items-center justify-center w-8 h-8 rounded cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div
          role="tablist"
          className="flex items-center gap-1 px-5 pt-2.5 border-b shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {(
            [
              { id: 'ai', label: 'AI Engine & Models', icon: Cpu },
              { id: 'shortcuts', label: 'Keyboard Shortcuts', icon: Keyboard },
              { id: 'desktop', label: 'macOS, Fedora & Android', icon: Laptop },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(id)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer"
                style={{
                  borderColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs leading-relaxed">
          {activeTab === 'ai' && (
            <>
              <div>
                <p className="font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>
                  AI Backend Provider
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    aria-pressed={settings.provider === 'ollama'}
                    onClick={() => onUpdateSettings({ ...settings, provider: 'ollama' })}
                    className="text-left p-3 rounded border transition-colors cursor-pointer"
                    style={{
                      backgroundColor: settings.provider === 'ollama' ? 'var(--accent-soft)' : 'var(--bg-sheet)',
                      borderColor: settings.provider === 'ollama' ? 'var(--accent)' : 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-center gap-1.5 font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>
                      <Cpu className="w-4 h-4 shrink-0" />
                      <span>Local Ollama</span>
                    </div>
                    <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      Use your existing locally installed Ollama models (e.g. Gemma 4 4B &amp; 12B) without re-downloading.
                    </p>
                  </button>

                  <button
                    type="button"
                    aria-pressed={settings.provider === 'embedded'}
                    onClick={() => onUpdateSettings({ ...settings, provider: 'embedded' })}
                    className="text-left p-3 rounded border transition-colors cursor-pointer"
                    style={{
                      backgroundColor: settings.provider === 'embedded' ? 'var(--accent-soft)' : 'var(--bg-sheet)',
                      borderColor: settings.provider === 'embedded' ? 'var(--accent)' : 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-center gap-1.5 font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>
                      <HardDrive className="w-4 h-4 shrink-0" />
                      <span>Built-in Engine</span>
                    </div>
                    <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      Zero-Ollama local AI. Download &amp; auto-update Gemma 4, 5, 6, 7+ GGUF models or pick your own files.
                    </p>
                  </button>

                  <button
                    type="button"
                    aria-pressed={settings.provider === 'cloud'}
                    onClick={() => onUpdateSettings({ ...settings, provider: 'cloud' })}
                    className="text-left p-3 rounded border transition-colors cursor-pointer"
                    style={{
                      backgroundColor: settings.provider === 'cloud' ? 'var(--accent-soft)' : 'var(--bg-sheet)',
                      borderColor: settings.provider === 'cloud' ? 'var(--accent)' : 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-center gap-1.5 font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>
                      <Cloud className="w-4 h-4 shrink-0" />
                      <span>Cloud API</span>
                    </div>
                    <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      Instant online proofreading &amp; rewrites in browser preview or on Android / Samsung DeX.
                    </p>
                  </button>
                </div>
              </div>

              {settings.provider === 'embedded' ? (
                <EmbeddedModelManager
                  settings={settings}
                  onUpdateSettings={onUpdateSettings}
                  onPullViaOllama={handleSwitchToOllamaAndPull}
                />
              ) : settings.provider === 'ollama' ? (
                <div
                  className="space-y-4 p-4 rounded border"
                  style={{
                    backgroundColor: 'var(--bg-sheet)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <label className="block space-y-1">
                    <span className="block font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Ollama Server URL
                    </span>
                    <input
                      type="url"
                      value={settings.ollamaBaseUrl}
                      onChange={(e) =>
                        onUpdateSettings({ ...settings, ollamaBaseUrl: e.target.value })
                      }
                      className="w-full sm:w-80 h-9 px-3 rounded border font-mono text-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </label>

                  {/* Dual-Model Selection: Fast Proofread vs Capable Rewrite */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {(() => {
                      const proofreadJob = getOllamaJobForTag(settings.ollamaModel);
                      const isProofreadPulling =
                        proofreadJob?.status === 'connecting' ||
                        proofreadJob?.status === 'downloading' ||
                        proofreadJob?.status === 'verifying';
                      return (
                        <div
                          className="space-y-2 p-3 rounded border"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          <label className="block space-y-1">
                            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                              1. Real-Time Proofread Model (Fast)
                            </span>
                            <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              Used for spelling &amp; grammar while you type
                            </span>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={settings.ollamaModel}
                                onChange={(e) =>
                                  onUpdateSettings({ ...settings, ollamaModel: e.target.value })
                                }
                                placeholder="gemma4:e4b"
                                className="min-w-0 flex-1 h-8 px-2.5 rounded border font-mono text-xs"
                                style={{
                                  backgroundColor: 'var(--bg-sheet)',
                                  borderColor: 'var(--border-strong)',
                                  color: 'var(--text-primary)',
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => handlePullOllamaModel(settings.ollamaModel)}
                                disabled={isProofreadPulling || !settings.ollamaModel.trim()}
                                aria-label={`Download proofread model ${settings.ollamaModel || 'selected'}`}
                                className="inline-flex items-center gap-1 h-8 px-2.5 rounded border text-[11px] font-medium cursor-pointer disabled:opacity-50 shrink-0"
                                style={{
                                  backgroundColor: isProofreadPulling ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                                  borderColor: isProofreadPulling ? 'var(--accent)' : 'var(--border-strong)',
                                  color: isProofreadPulling ? 'var(--accent)' : 'var(--text-primary)',
                                }}
                              >
                                {isProofreadPulling ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Download className="w-3 h-3" />
                                )}
                                <span>
                                  {isProofreadPulling ? `${proofreadJob?.percent ?? 0}%` : 'Download'}
                                </span>
                              </button>
                            </div>
                          </label>
                          <div className="flex flex-wrap gap-1">
                            {RECOMMENDED_PROOFREAD_MODELS.map(({ tag, note }) => (
                              <button
                                key={tag}
                                type="button"
                                onClick={() => onUpdateSettings({ ...settings, ollamaModel: tag })}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono text-[10px] cursor-pointer"
                                style={{
                                  backgroundColor:
                                    settings.ollamaModel === tag ? 'var(--accent)' : 'var(--bg-elevated)',
                                  color:
                                    settings.ollamaModel === tag ? 'var(--accent-fg)' : 'var(--text-secondary)',
                                  borderColor:
                                    settings.ollamaModel === tag ? 'var(--accent)' : 'var(--border-subtle)',
                                }}
                              >
                                <span>{tag}</span>
                                <span className="opacity-70">({note})</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                    {(() => {
                      const rewriteJob = getOllamaJobForTag(settings.ollamaRewriteModel);
                      const isRewritePulling =
                        rewriteJob?.status === 'connecting' ||
                        rewriteJob?.status === 'downloading' ||
                        rewriteJob?.status === 'verifying';
                      return (
                        <div
                          className="space-y-2 p-3 rounded border"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          <label className="block space-y-1">
                            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                              2. AI Rewrite Model (Capable)
                            </span>
                            <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              Used on demand when you request rewrites
                            </span>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={settings.ollamaRewriteModel}
                                onChange={(e) =>
                                  onUpdateSettings({ ...settings, ollamaRewriteModel: e.target.value })
                                }
                                placeholder="gemma4:12b"
                                className="min-w-0 flex-1 h-8 px-2.5 rounded border font-mono text-xs"
                                style={{
                                  backgroundColor: 'var(--bg-sheet)',
                                  borderColor: 'var(--border-strong)',
                                  color: 'var(--text-primary)',
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => handlePullOllamaModel(settings.ollamaRewriteModel)}
                                disabled={isRewritePulling || !settings.ollamaRewriteModel.trim()}
                                aria-label={`Download rewrite model ${settings.ollamaRewriteModel || 'selected'}`}
                                className="inline-flex items-center gap-1 h-8 px-2.5 rounded border text-[11px] font-medium cursor-pointer disabled:opacity-50 shrink-0"
                                style={{
                                  backgroundColor: isRewritePulling ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                                  borderColor: isRewritePulling ? 'var(--accent)' : 'var(--border-strong)',
                                  color: isRewritePulling ? 'var(--accent)' : 'var(--text-primary)',
                                }}
                              >
                                {isRewritePulling ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Download className="w-3 h-3" />
                                )}
                                <span>
                                  {isRewritePulling ? `${rewriteJob?.percent ?? 0}%` : 'Download'}
                                </span>
                              </button>
                            </div>
                          </label>
                          <div className="flex flex-wrap gap-1">
                            {RECOMMENDED_REWRITE_MODELS.map(({ tag, note }) => (
                              <button
                                key={tag}
                                type="button"
                                onClick={() => onUpdateSettings({ ...settings, ollamaRewriteModel: tag })}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono text-[10px] cursor-pointer"
                                style={{
                                  backgroundColor:
                                    settings.ollamaRewriteModel === tag ? 'var(--accent)' : 'var(--bg-elevated)',
                                  color:
                                    settings.ollamaRewriteModel === tag ? 'var(--accent-fg)' : 'var(--text-secondary)',
                                  borderColor:
                                    settings.ollamaRewriteModel === tag ? 'var(--accent)' : 'var(--border-subtle)',
                                }}
                              >
                                <span>{tag}</span>
                                <span className="opacity-70">({note})</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Live Background Ollama Download Status (continues if modal closes) */}
                  {ollamaJobs.length > 0 && (
                    <div className="space-y-2">
                      {ollamaJobs.map((job) => {
                        const active =
                          job.status === 'connecting' ||
                          job.status === 'downloading' ||
                          job.status === 'verifying';
                        const errored = job.status === 'error';
                        const speed = formatDownloadSpeed(job.speedBytesPerSec);
                        const eta = formatEta(job.etaSeconds);
                        return (
                          <div
                            key={job.id}
                            role={errored ? 'alert' : 'status'}
                            className="p-3 rounded border space-y-1.5"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: errored
                                ? 'var(--danger)'
                                : active
                                  ? 'var(--accent)'
                                  : 'var(--border-strong)',
                            }}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <div className="flex items-center gap-1.5 min-w-0">
                                {active && (
                                  <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" style={{ color: 'var(--accent)' }} />
                                )}
                                {errored && (
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--danger)' }} />
                                )}
                                {job.status === 'completed' && (
                                  <Check className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                                )}
                                <span className="font-mono font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                                  {job.title}
                                </span>
                                <span style={{ color: errored ? 'var(--danger)' : 'var(--text-secondary)' }}>
                                  {errored ? job.error : job.stageLabel}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 font-mono shrink-0">
                                {active && job.totalBytes > 0 && (
                                  <span style={{ color: 'var(--text-muted)' }}>
                                    {formatModelSize(job.downloadedBytes)} / {formatModelSize(job.totalBytes)} ({job.percent}%)
                                  </span>
                                )}
                                {active && speed && (
                                  <span style={{ color: 'var(--text-muted)' }}>{speed}</span>
                                )}
                                {active && eta && (
                                  <span style={{ color: 'var(--text-muted)' }}>{eta}</span>
                                )}
                                {errored && job.retryMeta && (
                                  <button
                                    type="button"
                                    onClick={() => retryModelDownloadJob(job.id)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] cursor-pointer"
                                    style={{
                                      borderColor: 'var(--accent)',
                                      color: 'var(--accent)',
                                      backgroundColor: 'var(--accent-soft)',
                                    }}
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>Retry</span>
                                  </button>
                                )}
                                {active ? (
                                  <button
                                    type="button"
                                    onClick={() => cancelModelDownloadJob(job.id)}
                                    className="px-2 py-0.5 rounded border text-[10px] cursor-pointer"
                                    style={{
                                      borderColor: 'var(--border-strong)',
                                      color: 'var(--danger)',
                                      backgroundColor: 'var(--bg-elevated)',
                                    }}
                                  >
                                    Cancel
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => dismissModelDownloadJob(job.id)}
                                    aria-label={`Dismiss status for ${job.title}`}
                                    className="p-0.5 rounded cursor-pointer"
                                    style={{ color: 'var(--text-muted)' }}
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                            {active && (
                              <div
                                className="h-1.5 w-full rounded overflow-hidden"
                                style={{ backgroundColor: 'var(--bg-canvas)' }}
                              >
                                <div
                                  className="h-full transition-all"
                                  style={{
                                    width: `${Math.max(4, job.percent)}%`,
                                    backgroundColor: 'var(--accent)',
                                  }}
                                />
                              </div>
                            )}
                            {errored && job.helpHint && (
                              <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                {job.helpHint}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Single-Model RAM Swap Toggle for 16-18GB Apple Silicon Macs */}
                  <div
                    className="flex flex-wrap items-center justify-between gap-3 p-3 rounded border"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: settings.autoUnloadOnModelSwap
                        ? 'var(--accent)'
                        : 'var(--border-subtle)',
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                        Auto-Swap RAM Between Models (16–18GB Mac)
                      </p>
                      <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        Automatically unloads the idle model (<code className="font-mono">keep_alive: 0</code>)
                        before loading the other so your 4B proofreader and 12B/26B rewriter never run in memory at the same time.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.autoUnloadOnModelSwap}
                      onClick={() =>
                        onUpdateSettings({
                          ...settings,
                          autoUnloadOnModelSwap: !settings.autoUnloadOnModelSwap,
                        })
                      }
                      className="px-3 py-1 rounded text-xs font-semibold border cursor-pointer shrink-0"
                      style={{
                        backgroundColor: settings.autoUnloadOnModelSwap
                          ? 'var(--accent)'
                          : 'transparent',
                        color: settings.autoUnloadOnModelSwap
                          ? 'var(--accent-fg)'
                          : 'var(--text-secondary)',
                        borderColor: settings.autoUnloadOnModelSwap
                          ? 'var(--accent)'
                          : 'var(--border-strong)',
                      }}
                    >
                      {settings.autoUnloadOnModelSwap ? 'On' : 'Off'}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={handleScanOllama}
                      disabled={ollamaLoading}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border font-medium cursor-pointer disabled:opacity-50"
                      style={{
                        borderColor: 'var(--accent)',
                        color: 'var(--accent)',
                        backgroundColor: 'var(--accent-soft)',
                      }}
                    >
                      {ollamaLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>Test Connection &amp; List Local Models</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleFreeRamNow}
                      disabled={unloadingRam}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border font-medium cursor-pointer disabled:opacity-50"
                      style={{
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-secondary)',
                        backgroundColor: 'var(--bg-surface)',
                      }}
                    >
                      {unloadingRam && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Free RAM Now</span>
                    </button>
                  </div>

                  {ollamaMessage && (
                    <p style={{ color: 'var(--accent)' }}>{ollamaMessage}</p>
                  )}
                  {ollamaError && (
                    <p style={{ color: 'var(--danger)' }}>{ollamaError}</p>
                  )}

                  {ollamaModels.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Installed on your machine (assign to Proofread or Rewrite):
                      </p>
                      <div className="space-y-1.5">
                        {ollamaModels.map((m) => {
                          const isProofread = settings.ollamaModel === m.name;
                          const isRewrite = settings.ollamaRewriteModel === m.name;
                          return (
                            <div
                              key={m.name}
                              className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded border"
                              style={{
                                borderColor: 'var(--border-subtle)',
                                backgroundColor: 'var(--bg-elevated)',
                              }}
                            >
                              <span className="font-mono text-[11px]" style={{ color: 'var(--text-primary)' }}>
                                {m.name}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => onUpdateSettings({ ...settings, ollamaModel: m.name })}
                                  className="px-2 py-0.5 rounded border text-[10px] font-medium cursor-pointer"
                                  style={{
                                    backgroundColor: isProofread ? 'var(--accent)' : 'var(--bg-surface)',
                                    color: isProofread ? 'var(--accent-fg)' : 'var(--text-secondary)',
                                    borderColor: isProofread ? 'var(--accent)' : 'var(--border-strong)',
                                  }}
                                >
                                  {isProofread ? '✓ Proofread' : 'Use for Proofread'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onUpdateSettings({ ...settings, ollamaRewriteModel: m.name })}
                                  className="px-2 py-0.5 rounded border text-[10px] font-medium cursor-pointer"
                                  style={{
                                    backgroundColor: isRewrite ? 'var(--accent)' : 'var(--bg-surface)',
                                    color: isRewrite ? 'var(--accent-fg)' : 'var(--text-secondary)',
                                    borderColor: isRewrite ? 'var(--accent)' : 'var(--border-strong)',
                                  }}
                                >
                                  {isRewrite ? '✓ Rewrite' : 'Use for Rewrite'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="pt-2 border-t space-y-2" style={{ borderColor: 'var(--border-subtle)' }}>
                    <p className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Background Ollama Workflow (macOS &amp; Linux)
                    </p>
                    <p style={{ color: 'var(--text-muted)' }}>
                      Keep Ollama running in the background on <code className="font-mono">http://127.0.0.1:11434</code>{' '}
                      so <code className="font-mono">gemma4:12b</code> loads on demand. If the macOS Ollama menu-bar app
                      ever blocks requests with a CORS/403 error, run this once in Terminal and reopen Ollama:
                    </p>
                    <CommandBlock
                      label="macOS Ollama App — Allow Local Origins (if needed)"
                      command={`launchctl setenv OLLAMA_ORIGINS "*"\nkillall Ollama 2>/dev/null || true\nopen -a Ollama`}
                    />
                  </div>
                </div>
              ) : (
                <div
                  className="space-y-3 p-4 rounded border"
                  style={{
                    backgroundColor: 'var(--bg-sheet)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <label className="block space-y-1">
                    <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Cloud Model
                    </span>
                    <select
                      value={settings.cloudModel}
                      onChange={(e) =>
                        onUpdateSettings({ ...settings, cloudModel: e.target.value })
                      }
                      className="w-full sm:w-72 h-9 px-3 rounded border font-mono text-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <option value="gemini-helium">gemini-helium (Recommended — Fast &amp; Accurate)</option>
                      <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Ultra-Low Latency)</option>
                      <option value="gemini-4-hydrogen">gemini-4-hydrogen (Balanced Reasoning)</option>
                    </select>
                  </label>
                  <p style={{ color: 'var(--text-muted)' }}>
                    Requests route through the secure server endpoint with zero server-side prompt retention.
                    Switch back to Local Ollama anytime for 100% offline desktop privacy.
                  </p>
                </div>
              )}

              {/* Novel & Short-Context Rolling Window Settings */}
              <div
                className="space-y-3 p-4 rounded border"
                style={{
                  backgroundColor: 'var(--bg-sheet)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div>
                  <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Long-Document &amp; Novel Context Window
                  </p>
                  <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    Instead of sending a 300-page manuscript all at once, PhosphorWrite checks only a small
                    rolling window of paragraphs — ideal for fast, lightweight Gemma models.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block space-y-1">
                    <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Writing Look-Back
                    </span>
                    <select
                      value={settings.lookbackParagraphs}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          lookbackParagraphs: Number(e.target.value),
                        })
                      }
                      className="w-full h-9 px-2.5 rounded border text-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <option value={2}>Last 2 ¶ (fast)</option>
                      <option value={3}>Last 3 ¶ (balanced)</option>
                      <option value={4}>Last 4 ¶</option>
                      <option value={6}>Last 6 ¶</option>
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Edit Pass Look-Ahead
                    </span>
                    <select
                      value={settings.editPassAheadParagraphs}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          editPassAheadParagraphs: Number(e.target.value),
                        })
                      }
                      className="w-full h-9 px-2.5 rounded border text-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <option value={2}>+2 ¶ ahead</option>
                      <option value={3}>+3 ¶ ahead</option>
                      <option value={4}>+4 ¶ ahead (bal.)</option>
                      <option value={6}>+6 ¶ ahead</option>
                      <option value={8}>+8 ¶ ahead</option>
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Max Chunk Budget
                    </span>
                    <select
                      value={settings.maxWindowChars}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          maxWindowChars: Number(e.target.value),
                        })
                      }
                      className="w-full h-9 px-2.5 rounded border text-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <option value={1800}>1,800 chars (1B–4B)</option>
                      <option value={3000}>3,000 chars (bal.)</option>
                      <option value={5000}>5,000 chars (12B+)</option>
                    </select>
                  </label>
                </div>
              </div>

              {/* Display & Proofread Cadence */}
              <div className="space-y-3 pt-1">
                <label className="block space-y-1">
                  <span className="block font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Background Check Pause Delay
                  </span>
                  <select
                    value={settings.autoCheckDelayMs}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        autoCheckDelayMs: Number(e.target.value),
                      })
                    }
                    className="w-full sm:w-80 h-9 px-3 rounded border text-xs"
                    style={{
                      backgroundColor: 'var(--bg-sheet)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value={1400}>1.4 seconds after typing stops</option>
                    <option value={2500}>2.5 seconds (balanced)</option>
                    <option value={4500}>4.5 seconds (battery friendly)</option>
                    <option value={0}>Manual only (click Check in status bar)</option>
                  </select>
                </label>

                <div
                  className="p-4 rounded border space-y-3"
                  style={{ backgroundColor: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}
                >
                  <div>
                    <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      Amber &amp; CRT 84 Display Comfort
                    </p>
                    <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      Tune authentic 1980s P3 phosphor CRT effects for long novel-writing sessions.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(
                      [
                        {
                          key: 'crtScanlines',
                          label: 'CRT Scanlines',
                          description: 'Fine horizontal phosphor raster lines',
                        },
                        {
                          key: 'crtBloom',
                          label: 'Phosphor Glow',
                          description: 'Warm P3 amber halation around text',
                        },
                        {
                          key: 'crtVignette',
                          label: 'Glass Vignette',
                          description: 'Smoked-glass CRT tube corner shading',
                        },
                        {
                          key: 'crtKeyclicks',
                          label: 'Terminal Keyclicks',
                          description: 'Soft synthesized 1980s keyswitch clicks',
                        },
                      ] as const
                    ).map((opt) => {
                      const enabled = Boolean(settings[opt.key]);
                      return (
                        <div
                          key={opt.key}
                          className="flex items-center justify-between gap-2.5 p-2.5 rounded border"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          <div className="min-w-0">
                            <p className="font-medium" style={{ color: 'var(--text-primary)' }}>
                              {opt.label}
                            </p>
                            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {opt.description}
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-label={opt.label}
                            aria-checked={enabled}
                            onClick={() =>
                              onUpdateSettings({ ...settings, [opt.key]: !enabled })
                            }
                            className="px-2.5 py-1 rounded text-xs font-medium border cursor-pointer shrink-0"
                            style={{
                              backgroundColor: enabled ? 'var(--accent)' : 'transparent',
                              color: enabled ? 'var(--accent-fg)' : 'var(--text-secondary)',
                              borderColor: enabled ? 'var(--accent)' : 'var(--border-strong)',
                            }}
                          >
                            {enabled ? 'On' : 'Off'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </>
          )}

          {activeTab === 'shortcuts' && (
            <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {SHORTCUTS.map((item) => (
                <div
                  key={item.keys}
                  className="flex items-center justify-between py-2.5 gap-4"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <span style={{ color: 'var(--text-primary)' }}>{item.action}</span>
                  <kbd
                    className="font-mono text-[11px] px-2 py-0.5 rounded border shrink-0"
                    style={{
                      backgroundColor: 'var(--bg-sheet)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--accent)',
                    }}
                  >
                    {item.keys}
                  </kbd>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'desktop' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>
                  3 Turnkey Ways to Install PhosphorWrite
                </h3>
                <p style={{ color: 'var(--text-secondary)' }}>
                  Choose the level of simplicity you want — from a zero-terminal standalone app install to a
                  one-command native macOS <code className="font-mono">.dmg</code> or cloud-compiled installer.
                </p>
              </div>

              {/* Turnkey Option 1: Zero-Terminal Standalone App (PWA) */}
              <div
                className="p-4 rounded border space-y-2.5"
                style={{ backgroundColor: 'var(--bg-sheet)', borderColor: 'var(--accent)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-sm" style={{ color: 'var(--accent)' }}>
                    Option 1 · Instant Standalone App (Zero Terminal — Easiest)
                  </p>
                  <PWAInstallButton variant="panel" />
                </div>
                <p style={{ color: 'var(--text-secondary)' }}>
                  PhosphorWrite is a full offline-capable Progressive Web App. Install it straight to your{' '}
                  <strong>macOS Dock/Applications</strong>, <strong>Fedora app launcher</strong>, or{' '}
                  <strong>Samsung DeX</strong> in two clicks—no Xcode, Rust, or compiling required:
                </p>
                <ul className="list-disc pl-4 space-y-1" style={{ color: 'var(--text-secondary)' }}>
                  <li>
                    <strong>macOS Safari (Sonoma+):</strong> Open the published app URL in Safari →{' '}
                    <strong>File → Add to Dock…</strong>
                  </li>
                  <li>
                    <strong>Chrome / Brave / Edge (macOS, Fedora, Android DeX):</strong> Click{' '}
                    <strong>Install App</strong> above or the install icon in the address bar.
                  </li>
                  <li>
                    <strong>With Local Ollama:</strong> Start Ollama once with{' '}
                    <code className="font-mono">OLLAMA_ORIGINS=&quot;*&quot; ollama serve</code> and switch{' '}
                    <strong>AI Engine</strong> to <strong>Local Ollama</strong>.
                  </li>
                </ul>
              </div>

              {/* Turnkey Option 2: Single-Command Script */}
              <div
                className="p-4 rounded border space-y-2.5"
                style={{ backgroundColor: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}
              >
                <p className="font-semibold text-sm" style={{ color: 'var(--accent)' }}>
                  Option 2 · One-Command Native Build Script (macOS .dmg &amp; Fedora .rpm)
                </p>
                <p style={{ color: 'var(--text-secondary)' }}>
                  The downloaded project includes a turnkey <code className="font-mono">build-desktop.sh</code>{' '}
                  script that automatically detects your OS, checks/installs Rust &amp; Node.js, configures Tauri v2,
                  compiles the native installer, and opens it in Finder. After unzipping the project, type{' '}
                  <code className="font-mono">bash </code> (with a space), <strong>drag{' '}
                  <code className="font-mono">build-desktop.sh</code> from Finder into Terminal</strong>, and press Enter:
                </p>
                <CommandBlock
                  label="One-Command Native Build (macOS & Fedora Linux)"
                  command="bash build-desktop.sh"
                />
              </div>

              {/* Turnkey Option 3: Cloud-Built Native Installers via GitHub Actions */}
              <div
                className="p-4 rounded border space-y-2"
                style={{ backgroundColor: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}
              >
                <p className="font-semibold text-sm" style={{ color: 'var(--accent)' }}>
                  Option 3 · Zero-Local-Compile Cloud Builds (GitHub Actions)
                </p>
                <p style={{ color: 'var(--text-secondary)' }}>
                  A ready-to-run workflow (<code className="font-mono">.github/workflows/build-installers.yml</code>)
                  is already included in this project. Sync this app to GitHub, open your repository&apos;s{' '}
                  <strong>Actions</strong> tab, and click <strong>Run workflow</strong> — GitHub&apos;s servers
                  compile both the native <strong>macOS .dmg</strong> and <strong>Linux .rpm / .AppImage</strong>{' '}
                  installers for you to download with zero developer tools on your computer.
                </p>
              </div>

              {/* Local Ollama Quick Reference */}
              <div
                className="p-4 rounded border space-y-2"
                style={{ backgroundColor: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}
              >
                <p className="font-semibold text-sm" style={{ color: 'var(--accent)' }}>
                  Running Gemma 4 12B Locally in Ollama
                </p>
                <CommandBlock
                  label="Pull Model & Keep Ollama Ready"
                  command={`ollama pull gemma4:12b\nOLLAMA_ORIGINS="*" ollama serve`}
                />
              </div>

              {/* Collapsible Manual Advanced Reference */}
              <details
                className="p-3.5 rounded border"
                style={{ backgroundColor: 'var(--bg-sheet)', borderColor: 'var(--border-subtle)' }}
              >
                <summary className="cursor-pointer font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Advanced: Manual step-by-step Tauri &amp; Android APK commands
                </summary>
                <div className="mt-3 space-y-3" style={{ color: 'var(--text-secondary)' }}>
                  <div>
                    <p className="font-medium mb-1" style={{ color: 'var(--text-primary)' }}>
                      Manual macOS Build (inside your unzipped project folder):
                    </p>
                    <CommandBlock
                      label="Manual macOS Commands"
                      command={`xcode-select --install\ncurl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y\nsource "$HOME/.cargo/env"\nbrew install node\nnpm install && npm install -D @tauri-apps/cli\nnpx tauri init --app-name "PhosphorWrite" --window-title "PhosphorWrite" --frontend-dist "../dist" --dev-url "http://localhost:3000" --before-dev-command "npm run dev" --before-build-command "npm run build"\nnpx tauri build && open src-tauri/target/release/bundle/dmg/`}
                    />
                  </div>
                  <div>
                    <p className="font-medium mb-1" style={{ color: 'var(--text-primary)' }}>
                      Manual Android / Samsung DeX APK Build:
                    </p>
                    <CommandBlock
                      label="Android & Samsung DeX APK"
                      command={`export ANDROID_HOME="$HOME/Library/Android/sdk"\nexport NDK_HOME="$ANDROID_HOME/ndk/$(ls -1 "$ANDROID_HOME/ndk" | tail -n 1)"\nrustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android\nnpx tauri android init\nnpx tauri android build --apk`}
                    />
                  </div>
                </div>
              </details>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-end px-5 py-3 border-t shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold rounded cursor-pointer"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
            }}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
