import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  Check,
  Download,
  ExternalLink,
  FolderOpen,
  HardDrive,
  Loader2,
  RefreshCw,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { AiSettings, InstalledLocalModel } from '../types/editor';
import {
  CURATED_GEMMA_CATALOG,
  assessModelUpdates,
  extractModelDisplayNameFromPath,
  formatModelSize,
  isNewerLlamaEngineTag,
  type GemmaCatalogEntry,
  type GemmaCatalogResponse,
} from '../utils/localModelCatalog';
import {
  formatDownloadSpeed,
  formatEta,
} from '../utils/modelDownloadLogic';
import {
  checkGemmaAndEngineUpdates,
  deleteLocalModel,
  getEmbeddedAiStatus,
  pickLocalGgufModel,
  stopEmbeddedServer,
  type EmbeddedAiStatus,
} from '../services/embeddedAiService';
import {
  cancelModelDownloadJob,
  dismissModelDownloadJob,
  getModelDownloadJobsSnapshot,
  onEmbeddedEngineUpdated,
  onEmbeddedModelInstalled,
  startEmbeddedEngineUpdate,
  startEmbeddedModelDownload,
  subscribeModelDownloads,
} from '../services/modelDownloadManager';
import { isTauriRuntime } from '../services/aiService';

interface EmbeddedModelManagerProps {
  settings: AiSettings;
  onUpdateSettings: (next: AiSettings) => void;
  onPullViaOllama?: (ollamaTag: string, dismissJobId?: string) => void;
}

export const EmbeddedModelManager: React.FC<EmbeddedModelManagerProps> = ({
  settings,
  onUpdateSettings,
  onPullViaOllama,
}) => {
  const inTauri = isTauriRuntime();
  const downloadJobs = useSyncExternalStore(
    subscribeModelDownloads,
    getModelDownloadJobsSnapshot,
    getModelDownloadJobsSnapshot
  );
  const [status, setStatus] = useState<EmbeddedAiStatus | null>(null);
  const [catalogResponse, setCatalogResponse] = useState<GemmaCatalogResponse>({
    checkedAt: 0,
    source: 'curated-fallback',
    models: CURATED_GEMMA_CATALOG,
    latestGenerationFound: 4,
    engineRelease: null,
  });
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const embeddedJobs = useMemo(
    () => downloadJobs.filter((j) => j.kind === 'embedded-gguf' || j.kind === 'embedded-engine'),
    [downloadJobs]
  );

  const activeGgufJob = useMemo(
    () =>
      embeddedJobs.find(
        (j) =>
          j.kind === 'embedded-gguf' &&
          (j.status === 'connecting' || j.status === 'downloading' || j.status === 'verifying')
      ) ?? null,
    [embeddedJobs]
  );

  const activeEngineJob = useMemo(
    () =>
      embeddedJobs.find(
        (j) =>
          j.kind === 'embedded-engine' &&
          (j.status === 'connecting' || j.status === 'downloading' || j.status === 'verifying')
      ) ?? null,
    [embeddedJobs]
  );

  const latestEmbeddedErrorJob = useMemo(
    () => embeddedJobs.find((j) => j.status === 'error') ?? null,
    [embeddedJobs]
  );

  const updatingEngine = Boolean(activeEngineJob);

  const refreshStatus = async () => {
    const next = await getEmbeddedAiStatus(settings.embeddedServerPort || 11435);
    setStatus(next);
  };

  useEffect(() => {
    void refreshStatus();
    const unsubModel = onEmbeddedModelInstalled((installed) => {
      void refreshStatus();
      setNotice(`Downloaded ${installed.name || installed.fileName} into PhosphorWrite local storage.`);
    });
    const unsubEngine = onEmbeddedEngineUpdated((version) => {
      void refreshStatus();
      setNotice(`Built-in llama-server updated to ${version}. Ready for latest Gemma releases.`);
    });
    return () => {
      unsubModel();
      unsubEngine();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Merge disk-scanned models (Tauri) with tracked external/downloaded metadata
  const installedModels = useMemo<InstalledLocalModel[]>(() => {
    const map = new Map<string, InstalledLocalModel>();
    for (const m of settings.embeddedModelsMetadata ?? []) {
      map.set(m.filePath, m);
    }
    for (const diskModel of status?.installedModels ?? []) {
      const existing = map.get(diskModel.filePath);
      map.set(diskModel.filePath, {
        ...diskModel,
        ...(existing ? { name: existing.name, repoId: existing.repoId, revision: existing.revision } : {}),
        sizeBytes: diskModel.sizeBytes || existing?.sizeBytes || 0,
      });
    }
    return Array.from(map.values()).sort((a, b) => b.downloadedAt - a.downloadedAt);
  }, [settings.embeddedModelsMetadata, status?.installedModels]);

  const assessments = useMemo(
    () => assessModelUpdates(catalogResponse.models, installedModels),
    [catalogResponse.models, installedModels]
  );

  const engineUpdateAvailable = isNewerLlamaEngineTag(
    status?.engineVersion,
    catalogResponse.engineRelease?.tag
  );

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true);
    setError(null);
    setNotice(null);
    try {
      const res = await checkGemmaAndEngineUpdates();
      setCatalogResponse(res);
      await refreshStatus();
      const maxGen = res.latestGenerationFound;
      const genNote =
        maxGen > 4
          ? `Found Gemma generations up to Gemma ${maxGen}!`
          : `Checked Hugging Face — Gemma 4 is the latest available generation (automatically watches for Gemma 5, 6, 7+).`;
      const engineNote = res.engineRelease?.tag
        ? ` Latest llama.cpp engine: ${res.engineRelease.tag}.`
        : '';
      setNotice(`${genNote}${engineNote}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check for model updates.');
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handlePickLocalFile = async (slot: 'proofread' | 'rewrite') => {
    setError(null);
    setNotice(null);
    if (!inTauri) {
      setNotice(
        'Native .gguf file picking runs inside the macOS / Linux desktop app. You can also paste an absolute .gguf path below.'
      );
      return;
    }
    try {
      const picked = await pickLocalGgufModel();
      if (!picked) return;
      const prevMeta = (settings.embeddedModelsMetadata ?? []).filter(
        (m) => m.filePath !== picked.filePath
      );
      onUpdateSettings({
        ...settings,
        ...(slot === 'proofread'
          ? { embeddedProofreadModelPath: picked.filePath }
          : { embeddedRewriteModelPath: picked.filePath }),
        embeddedModelsMetadata: [picked, ...prevMeta],
      });
      setNotice(`Linked ${picked.fileName} for ${slot === 'proofread' ? 'Proofreading' : 'AI Rewrite'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not select local .gguf file.');
    }
  };

  const handleDownloadModel = (entry: GemmaCatalogEntry) => {
    setError(null);
    setNotice(null);
    startEmbeddedModelDownload(entry);
    if (inTauri) {
      setNotice(
        `Downloading ${entry.displayName} in the background — you can close this window and keep writing.`
      );
    }
  };

  const handleDeleteModel = async (model: InstalledLocalModel) => {
    setError(null);
    setNotice(null);
    try {
      if (!model.isExternal) {
        await deleteLocalModel(model.fileName);
      }
      const nextMeta = (settings.embeddedModelsMetadata ?? []).filter(
        (m) => m.filePath !== model.filePath
      );
      onUpdateSettings({
        ...settings,
        embeddedModelsMetadata: nextMeta,
        embeddedProofreadModelPath:
          settings.embeddedProofreadModelPath === model.filePath
            ? ''
            : settings.embeddedProofreadModelPath,
        embeddedRewriteModelPath:
          settings.embeddedRewriteModelPath === model.filePath
            ? ''
            : settings.embeddedRewriteModelPath,
      });
      await refreshStatus();
      setNotice(`Removed ${model.fileName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove model.');
    }
  };

  const handleUpdateEngine = () => {
    if (!catalogResponse.engineRelease) return;
    setError(null);
    setNotice(null);
    startEmbeddedEngineUpdate(catalogResponse.engineRelease);
    if (inTauri) {
      setNotice(
        `Updating llama-server (${catalogResponse.engineRelease.tag}) in the background — you can close this window and keep writing.`
      );
    }
  };

  const handleStopEngine = async () => {
    await stopEmbeddedServer();
    await refreshStatus();
    setNotice('Stopped built-in local AI engine and freed RAM.');
  };

  return (
    <div
      className="space-y-4 p-4 rounded border"
      style={{
        backgroundColor: 'var(--bg-sheet)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Header & Engine Binary Status */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--text-primary)' }}>
            <HardDrive className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <span>Built-in Local Engine (Zero-Ollama · Metal GPU)</span>
          </div>
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Runs GGUF models directly inside PhosphorWrite using a managed{' '}
            <code className="font-mono">llama-server</code> process — no separate Ollama install
            needed. Auto-swaps cleanly between your 4B proofreader and 12B rewriter to protect
            16–18 GB Macs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleCheckUpdates}
            disabled={checkingUpdates}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border text-xs font-medium cursor-pointer disabled:opacity-50"
            style={{
              borderColor: 'var(--accent)',
              color: 'var(--accent)',
              backgroundColor: 'var(--accent-soft)',
            }}
          >
            {checkingUpdates ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>Check for Gemma Updates</span>
          </button>

          {status?.running && (
            <button
              type="button"
              onClick={handleStopEngine}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border text-xs cursor-pointer"
              style={{
                borderColor: 'var(--border-strong)',
                color: 'var(--text-secondary)',
                backgroundColor: 'var(--bg-surface)',
              }}
            >
              <Square className="w-3 h-3" />
              <span>Unload RAM</span>
            </button>
          )}
        </div>
      </div>

      {/* Engine Binary & Compatibility Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded border text-[11px]"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="space-y-0.5 min-w-0">
          <div className="font-mono" style={{ color: 'var(--text-primary)' }}>
            Engine:{' '}
            {inTauri
              ? status?.engineInstalled
                ? `llama-server (${status.engineVersion || 'installed'})`
                : 'Not installed yet — click Install Engine'
              : 'Desktop app runtime (macOS Apple Silicon / Fedora Linux)'}
          </div>
          <div style={{ color: 'var(--text-muted)' }}>
            Updating the built-in engine lets PhosphorWrite run future Gemma 5, 6, and 7+
            architectures without reinstalling the app.
          </div>
        </div>

        {catalogResponse.engineRelease && (
          <button
            type="button"
            onClick={handleUpdateEngine}
            disabled={updatingEngine || !inTauri}
            title={
              inTauri
                ? `Install official llama.cpp ${catalogResponse.engineRelease.tag}`
                : 'Run inside the macOS or Linux desktop app to install engine binaries'
            }
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs font-medium cursor-pointer disabled:opacity-50 shrink-0"
            style={{
              borderColor: engineUpdateAvailable ? 'var(--accent)' : 'var(--border-strong)',
              color: engineUpdateAvailable ? 'var(--accent-fg)' : 'var(--text-secondary)',
              backgroundColor: engineUpdateAvailable ? 'var(--accent)' : 'var(--bg-elevated)',
            }}
          >
            {updatingEngine ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ArrowUpCircle className="w-3.5 h-3.5" />
            )}
            <span>
              {status?.engineInstalled
                ? `Update Engine (${catalogResponse.engineRelease.tag})`
                : `Install Engine (${catalogResponse.engineRelease.tag})`}
            </span>
          </button>
        )}
      </div>

      {/* Active Model Slot Assignments (Pick Existing Disk File OR Installed Model) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div
          className="p-3 rounded border space-y-2"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold whitespace-nowrap truncate" style={{ color: 'var(--text-primary)' }}>
              1. Proofread (.gguf)
            </span>
            <button
              type="button"
              aria-label="Browse local .gguf file for Proofread"
              onClick={() => handlePickLocalFile('proofread')}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium cursor-pointer whitespace-nowrap shrink-0"
              style={{
                borderColor: 'var(--border-strong)',
                color: 'var(--text-secondary)',
                backgroundColor: 'var(--bg-elevated)',
              }}
            >
              <FolderOpen className="w-3 h-3 shrink-0" />
              <span>Browse…</span>
            </button>
          </div>
          <input
            type="text"
            aria-label="Built-in proofread model path"
            value={settings.embeddedProofreadModelPath}
            onChange={(e) =>
              onUpdateSettings({ ...settings, embeddedProofreadModelPath: e.target.value })
            }
            placeholder="/path/to/gemma-4-E4B-it-Q4_K_M.gguf"
            className="w-full h-8 px-2.5 rounded border font-mono text-[11px]"
            style={{
              backgroundColor: 'var(--bg-sheet)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          />
          <p className="text-[10px] font-mono truncate" style={{ color: 'var(--text-muted)' }}>
            Active: {extractModelDisplayNameFromPath(settings.embeddedProofreadModelPath)}
          </p>
        </div>

        <div
          className="p-3 rounded border space-y-2"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold whitespace-nowrap truncate" style={{ color: 'var(--text-primary)' }}>
              2. Rewrite (.gguf)
            </span>
            <button
              type="button"
              aria-label="Browse local .gguf file for Rewrite"
              onClick={() => handlePickLocalFile('rewrite')}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium cursor-pointer whitespace-nowrap shrink-0"
              style={{
                borderColor: 'var(--border-strong)',
                color: 'var(--text-secondary)',
                backgroundColor: 'var(--bg-elevated)',
              }}
            >
              <FolderOpen className="w-3 h-3 shrink-0" />
              <span>Browse…</span>
            </button>
          </div>
          <input
            type="text"
            aria-label="Built-in rewrite model path"
            value={settings.embeddedRewriteModelPath}
            onChange={(e) =>
              onUpdateSettings({ ...settings, embeddedRewriteModelPath: e.target.value })
            }
            placeholder="/path/to/gemma-4-12b-it-Q4_K_M.gguf"
            className="w-full h-8 px-2.5 rounded border font-mono text-[11px]"
            style={{
              backgroundColor: 'var(--bg-sheet)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          />
          <p className="text-[10px] font-mono truncate" style={{ color: 'var(--text-muted)' }}>
            Active: {extractModelDisplayNameFromPath(settings.embeddedRewriteModelPath)}
          </p>
        </div>
      </div>

      {/* Live Feedback & Background Download Progress */}
      {notice && (
        <p role="status" className="text-xs" style={{ color: 'var(--accent)' }}>
          {notice}
        </p>
      )}
      {catalogResponse.warning && !notice && (
        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {catalogResponse.warning}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs" style={{ color: 'var(--danger)' }}>
          {error}
        </p>
      )}

      {activeGgufJob && (
        <div
          className="p-3 rounded border space-y-1.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--accent)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
            <span className="truncate font-semibold" style={{ color: 'var(--text-primary)' }}>
              {activeGgufJob.title} · {activeGgufJob.stageLabel}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <span>
                {formatModelSize(activeGgufJob.downloadedBytes)} /{' '}
                {formatModelSize(activeGgufJob.totalBytes)} ({activeGgufJob.percent}%)
              </span>
              {formatDownloadSpeed(activeGgufJob.speedBytesPerSec) && (
                <span style={{ color: 'var(--text-muted)' }}>
                  · {formatDownloadSpeed(activeGgufJob.speedBytesPerSec)}
                </span>
              )}
              {formatEta(activeGgufJob.etaSeconds) && (
                <span style={{ color: 'var(--text-muted)' }}>
                  · {formatEta(activeGgufJob.etaSeconds)}
                </span>
              )}
              <button
                type="button"
                onClick={() => cancelModelDownloadJob(activeGgufJob.id)}
                className="px-1.5 py-0.5 rounded border text-[10px] cursor-pointer"
                style={{
                  borderColor: 'var(--border-strong)',
                  color: 'var(--danger)',
                  backgroundColor: 'var(--bg-elevated)',
                }}
              >
                Cancel
              </button>
            </div>
          </div>
          <div
            className="h-1.5 w-full rounded overflow-hidden"
            style={{ backgroundColor: 'var(--bg-canvas)' }}
          >
            <div
              className="h-full transition-all"
              style={{
                width: `${Math.max(4, activeGgufJob.percent)}%`,
                backgroundColor: 'var(--accent)',
              }}
            />
          </div>
          <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
            Running in background — closing this window will not stop the download.
          </p>
        </div>
      )}

      {/* Installed Local .gguf Models List */}
      {installedModels.length > 0 && (
        <div className="space-y-1.5">
          <p className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
            Installed &amp; Linked Local GGUF Models ({installedModels.length})
          </p>
          <div className="space-y-1.5">
            {installedModels.map((model) => {
              const isProofread = settings.embeddedProofreadModelPath === model.filePath;
              const isRewrite = settings.embeddedRewriteModelPath === model.filePath;
              return (
                <div
                  key={model.filePath}
                  className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded border"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-elevated)',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-[11px] truncate" style={{ color: 'var(--text-primary)' }}>
                      {model.fileName}
                    </div>
                    <div className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
                      {formatModelSize(model.sizeBytes)}
                      {model.isExternal ? ' · External disk file' : ' · App model library'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({ ...settings, embeddedProofreadModelPath: model.filePath })
                      }
                      className="px-2 py-0.5 rounded border text-[10px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: isProofread ? 'var(--accent)' : 'var(--bg-surface)',
                        color: isProofread ? 'var(--accent-fg)' : 'var(--text-secondary)',
                        borderColor: isProofread ? 'var(--accent)' : 'var(--border-strong)',
                      }}
                    >
                      {isProofread ? '✓ Proofread' : 'Proofread'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({ ...settings, embeddedRewriteModelPath: model.filePath })
                      }
                      className="px-2 py-0.5 rounded border text-[10px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: isRewrite ? 'var(--accent)' : 'var(--bg-surface)',
                        color: isRewrite ? 'var(--accent-fg)' : 'var(--text-secondary)',
                        borderColor: isRewrite ? 'var(--accent)' : 'var(--border-strong)',
                      }}
                    >
                      {isRewrite ? '✓ Rewrite' : 'Rewrite'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteModel(model)}
                      aria-label={`Remove ${model.fileName}`}
                      title={model.isExternal ? 'Unlink model path' : 'Delete downloaded file'}
                      className="inline-flex items-center justify-center w-6 h-6 rounded cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Gemma 4, 5, 6, 7+ Downloadable Catalog & Update Discovery */}
      <div className="space-y-2 pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>
            Gemma Release Catalog (Gemma 4 &amp; Future Gemma 5, 6, 7+)
          </p>
          <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
            {catalogResponse.source === 'live'
              ? `Live Hugging Face scan · up to Gemma ${catalogResponse.latestGenerationFound}`
              : 'Curated Gemma 4 baseline'}
          </span>
        </div>

        {latestEmbeddedErrorJob && (
          <div
            role="alert"
            className="p-3 rounded border space-y-2"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--danger)',
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <AlertTriangle
                  className="w-4 h-4 shrink-0 mt-0.5"
                  style={{ color: 'var(--danger)' }}
                />
                <div className="space-y-0.5 min-w-0">
                  <p className="font-semibold text-xs" style={{ color: 'var(--danger)' }}>
                    {latestEmbeddedErrorJob.error || 'Download failed.'}
                  </p>
                  {latestEmbeddedErrorJob.helpHint && (
                    <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {latestEmbeddedErrorJob.helpHint}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => dismissModelDownloadJob(latestEmbeddedErrorJob.id)}
                aria-label="Dismiss download error"
                className="inline-flex items-center justify-center w-6 h-6 rounded cursor-pointer shrink-0"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {latestEmbeddedErrorJob.fallbackOllamaTag && onPullViaOllama && (
                <button
                  type="button"
                  onClick={() =>
                    onPullViaOllama(
                      latestEmbeddedErrorJob.fallbackOllamaTag!,
                      latestEmbeddedErrorJob.id
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-fg)',
                    borderColor: 'var(--accent)',
                  }}
                >
                  <Download className="w-3 h-3" />
                  <span>Pull {latestEmbeddedErrorJob.fallbackOllamaTag} via Local Ollama</span>
                </button>
              )}
              {latestEmbeddedErrorJob.fallbackDownloadUrl && (
                <a
                  href={latestEmbeddedErrorJob.fallbackDownloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={latestEmbeddedErrorJob.targetName}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-[11px] font-medium"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    color: 'var(--text-primary)',
                    borderColor: 'var(--border-strong)',
                  }}
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Download .gguf in Browser</span>
                </a>
              )}
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          {assessments.map(({ entry, status: updateState, reason }) => {
            const isDownloadingThis = activeGgufJob?.targetName === entry.fileName;
            const isInstalled = updateState === 'up-to-date';
            const isUpgrade =
              updateState === 'revision-update' || updateState === 'new-generation';

            return (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 rounded border"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: isUpgrade ? 'var(--accent)' : 'var(--border-subtle)',
                }}
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-xs" style={{ color: 'var(--text-primary)' }}>
                      {entry.displayName}
                    </span>
                    <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {entry.slot === 'proofread' ? 'Fast Proofread' : 'Deep Rewrite'} ·{' '}
                      {formatModelSize(entry.sizeBytes)}
                    </span>
                  </div>
                  <p className="text-[11px]" style={{ color: isUpgrade ? 'var(--accent)' : 'var(--text-muted)' }}>
                    {isUpgrade ? reason : entry.notes}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {isInstalled ? (
                    <span
                      className="inline-flex items-center gap-1 text-[11px] font-mono"
                      style={{ color: 'var(--accent)' }}
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Installed</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={Boolean(activeGgufJob)}
                      onClick={() => handleDownloadModel(entry)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs font-medium cursor-pointer disabled:opacity-50"
                      style={{
                        backgroundColor: isUpgrade ? 'var(--accent)' : 'var(--bg-elevated)',
                        color: isUpgrade ? 'var(--accent-fg)' : 'var(--text-primary)',
                        borderColor: isUpgrade ? 'var(--accent)' : 'var(--border-strong)',
                      }}
                    >
                      {isDownloadingThis ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isDownloadingThis
                          ? `Downloading (${activeGgufJob?.percent ?? 0}%)`
                          : updateState === 'new-generation'
                            ? `Upgrade to Gemma ${entry.generation}`
                            : updateState === 'revision-update'
                              ? 'Update Weights'
                              : 'Download'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
