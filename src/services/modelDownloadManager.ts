import type { InstalledLocalModel } from '../types/editor';
import type { EngineReleaseInfo, GemmaCatalogEntry } from '../utils/localModelCatalog';
import {
  classifyDownloadError,
  classifyOllamaStage,
  computeTransferMetrics,
  mapGemmaCatalogEntryToOllamaTag,
  parseOllamaPullChunk,
  splitNdjsonBuffer,
  type ModelDownloadJob,
} from '../utils/modelDownloadLogic';
import { isTauriRuntime } from './aiService';
import {
  cancelLocalModelDownload,
  downloadLocalModel,
  updateLlamaEngine,
} from './embeddedAiService';

type SnapshotListener = () => void;
type EmbeddedInstalledListener = (installed: InstalledLocalModel, entry: GemmaCatalogEntry) => void;
type OllamaPulledListener = (modelTag: string, baseUrl: string) => void;
type EngineUpdatedListener = (engineVersion: string) => void;

const listeners = new Set<SnapshotListener>();
const embeddedInstalledListeners = new Set<EmbeddedInstalledListener>();
const ollamaPulledListeners = new Set<OllamaPulledListener>();
const engineUpdatedListeners = new Set<EngineUpdatedListener>();
const abortControllers = new Map<string, AbortController>();

let jobsSnapshot: ModelDownloadJob[] = [];

function emitChange() {
  jobsSnapshot = [...jobsSnapshot];
  for (const listener of listeners) {
    listener();
  }
}

function upsertJob(nextJob: ModelDownloadJob) {
  const idx = jobsSnapshot.findIndex((j) => j.id === nextJob.id);
  if (idx >= 0) {
    jobsSnapshot = [
      ...jobsSnapshot.slice(0, idx),
      nextJob,
      ...jobsSnapshot.slice(idx + 1),
    ];
  } else {
    jobsSnapshot = [nextJob, ...jobsSnapshot];
  }
  emitChange();
}

function patchJob(jobId: string, updater: (prev: ModelDownloadJob) => ModelDownloadJob) {
  const idx = jobsSnapshot.findIndex((j) => j.id === jobId);
  if (idx < 0) return;
  const updated = updater(jobsSnapshot[idx]);
  jobsSnapshot = [
    ...jobsSnapshot.slice(0, idx),
    updated,
    ...jobsSnapshot.slice(idx + 1),
  ];
  emitChange();
}

function removeJob(jobId: string) {
  const next = jobsSnapshot.filter((j) => j.id !== jobId);
  if (next.length !== jobsSnapshot.length) {
    jobsSnapshot = next;
    emitChange();
  }
}

export function subscribeModelDownloads(listener: SnapshotListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getModelDownloadJobsSnapshot(): ModelDownloadJob[] {
  return jobsSnapshot;
}

export function onEmbeddedModelInstalled(listener: EmbeddedInstalledListener): () => void {
  embeddedInstalledListeners.add(listener);
  return () => {
    embeddedInstalledListeners.delete(listener);
  };
}

export function onOllamaModelPulled(listener: OllamaPulledListener): () => void {
  ollamaPulledListeners.add(listener);
  return () => {
    ollamaPulledListeners.delete(listener);
  };
}

export function onEmbeddedEngineUpdated(listener: EngineUpdatedListener): () => void {
  engineUpdatedListeners.add(listener);
  return () => {
    engineUpdatedListeners.delete(listener);
  };
}

const cancelledJobIds = new Set<string>();

export function dismissModelDownloadJob(jobId: string): void {
  const existing = jobsSnapshot.find((j) => j.id === jobId);
  const controller = abortControllers.get(jobId);
  if (controller) {
    controller.abort();
    abortControllers.delete(jobId);
  }
  if (existing?.kind === 'embedded-gguf' && isTauriRuntime()) {
    cancelledJobIds.add(jobId);
    void cancelLocalModelDownload(existing.targetName);
  }
  removeJob(jobId);
}

export function cancelModelDownloadJob(jobId: string): void {
  const existing = jobsSnapshot.find((j) => j.id === jobId);
  const controller = abortControllers.get(jobId);
  if (controller) {
    controller.abort();
    abortControllers.delete(jobId);
  }
  if (existing?.kind === 'embedded-gguf' && isTauriRuntime()) {
    cancelledJobIds.add(jobId);
    void cancelLocalModelDownload(existing.targetName);
  }
  removeJob(jobId);
}

async function openOllamaPullStream(
  baseUrl: string,
  modelTag: string,
  signal: AbortSignal
): Promise<Response> {
  const cleanBaseUrl = (baseUrl || 'http://127.0.0.1:11434').trim().replace(/\/+$/, '');

  // In native Tauri desktop app, talk directly to local Ollama
  if (isTauriRuntime()) {
    const direct = await fetch(`${cleanBaseUrl}/api/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: modelTag, stream: true }),
      signal,
    });
    if (!direct.ok) {
      const errText = await direct.text().catch(() => '');
      throw new Error(errText.trim() || `Ollama returned HTTP ${direct.status}.`);
    }
    return direct;
  }

  // In Web App: try Express local bridge first (/api/ollama/pull)
  let proxyError: Error | null = null;
  try {
    const viaProxy = await fetch('/api/ollama/pull', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: cleanBaseUrl, model: modelTag }),
      signal,
    });

    if (viaProxy.ok) {
      return viaProxy;
    }

    const errJson = await viaProxy.json().catch(() => ({})) as { error?: string };
    proxyError = new Error(errJson.error || `Ollama bridge returned HTTP ${viaProxy.status}.`);

    // Only fall back to direct browser localhost fetch when the server proxy couldn't reach localhost (503/502)
    if (viaProxy.status !== 503 && viaProxy.status !== 502 && viaProxy.status !== 404) {
      throw proxyError;
    }
  } catch (err) {
    if (signal.aborted) throw err;
    proxyError = err instanceof Error ? err : new Error('Could not reach Ollama proxy.');
  }

  // Fallback: direct browser -> user's local Ollama (works when user runs OLLAMA_ORIGINS="*" locally)
  try {
    const direct = await fetch(`${cleanBaseUrl}/api/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: modelTag, stream: true }),
      signal,
    });
    if (!direct.ok) {
      const errText = await direct.text().catch(() => '');
      throw new Error(errText.trim() || `Ollama returned HTTP ${direct.status}.`);
    }
    return direct;
  } catch (directErr) {
    if (signal.aborted) throw directErr;
    throw proxyError || (directErr instanceof Error ? directErr : new Error('Could not reach Local Ollama.'));
  }
}

/**
 * Starts (or focuses) a background Ollama model pull that continues running
 * even if the user closes SettingsModal and returns to writing.
 */
export function startOllamaModelPull(baseUrl: string, modelTag: string): string {
  const cleanTag = modelTag.trim();
  const cleanBaseUrl = (baseUrl || 'http://127.0.0.1:11434').trim().replace(/\/+$/, '');
  const now = Date.now();
  const jobId = `ollama:${cleanTag}`;

  if (!cleanTag) {
    const errId = `ollama:empty:${now}`;
    upsertJob({
      id: errId,
      kind: 'ollama-pull',
      title: 'Ollama Model Download',
      targetName: '',
      status: 'error',
      stageLabel: 'Invalid model tag',
      downloadedBytes: 0,
      totalBytes: 0,
      percent: 0,
      speedBytesPerSec: null,
      etaSeconds: null,
      startedAt: now,
      updatedAt: now,
      error: 'Enter an Ollama model tag before downloading.',
      helpHint: 'Try gemma4:e4b (fast proofreader), gemma4:e2b (ultra-light), or gemma4:12b (deep rewriter).',
    });
    return errId;
  }

  const existing = jobsSnapshot.find(
    (j) =>
      j.id === jobId &&
      (j.status === 'connecting' || j.status === 'downloading' || j.status === 'verifying')
  );
  if (existing) {
    return existing.id;
  }

  // Abort any prior stale controller for this ID
  abortControllers.get(jobId)?.abort();
  const controller = new AbortController();
  abortControllers.set(jobId, controller);

  upsertJob({
    id: jobId,
    kind: 'ollama-pull',
    title: cleanTag,
    targetName: cleanTag,
    status: 'connecting',
    stageLabel: 'Connecting to Ollama…',
    downloadedBytes: 0,
    totalBytes: 0,
    percent: 0,
    speedBytesPerSec: null,
    etaSeconds: null,
    startedAt: now,
    updatedAt: now,
    retryMeta: {
      ollamaBaseUrl: cleanBaseUrl,
      ollamaModelTag: cleanTag,
    },
  });

  void (async () => {
    try {
      const response = await openOllamaPullStream(cleanBaseUrl, cleanTag, controller.signal);

      if (!response.body) {
        // Non-streaming fallback response
        const text = await response.text().catch(() => '');
        const lines = text.split('\n').filter((l) => l.trim().length > 0);
        for (const line of lines) {
          const chunk = parseOllamaPullChunk(line);
          if (chunk?.error) {
            throw new Error(chunk.error);
          }
        }
        patchJob(jobId, (prev) => ({
          ...prev,
          status: 'completed',
          stageLabel: 'Ready to use',
          percent: 100,
          speedBytesPerSec: null,
          etaSeconds: null,
          updatedAt: Date.now(),
        }));
        for (const cb of ollamaPulledListeners) cb(cleanTag, cleanBaseUrl);
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentDigest: string | undefined;
      let prevSampleBytes = 0;
      let prevSampleTime = Date.now();
      let prevSpeed: number | null = null;
      let sawSuccess = false;

      const processLine = (line: string) => {
        const chunk = parseOllamaPullChunk(line);
        if (!chunk) return;
        if (chunk.error) {
          throw new Error(chunk.error);
        }

        const ts = Date.now();
        if (chunk.digest && chunk.digest !== currentDigest) {
          currentDigest = chunk.digest;
          prevSampleBytes = chunk.completed ?? 0;
          prevSampleTime = ts;
        }

        const downloaded = chunk.completed ?? 0;
        const total = chunk.total ?? 0;
        const stage = classifyOllamaStage(chunk.status, downloaded, total);
        if (stage.status === 'completed') {
          sawSuccess = true;
        }

        let speedBytesPerSec = prevSpeed;
        let etaSeconds: number | null = null;
        if (total > 0 && downloaded > 0) {
          const elapsed = ts - prevSampleTime;
          const metrics = computeTransferMetrics(
            prevSampleBytes,
            downloaded,
            elapsed,
            total,
            prevSpeed
          );
          speedBytesPerSec = metrics.speedBytesPerSec;
          etaSeconds = metrics.etaSeconds;
          if (elapsed >= 250 && downloaded > prevSampleBytes) {
            prevSampleBytes = downloaded;
            prevSampleTime = ts;
            prevSpeed = speedBytesPerSec;
          }
        }

        patchJob(jobId, (prev) => {
          const nextDownloaded = total > 0 ? downloaded : prev.downloadedBytes;
          const nextTotal = total > 0 ? total : prev.totalBytes;
          const nextPercent =
            stage.status === 'completed'
              ? 100
              : stage.status === 'verifying'
                ? 99
                : total > 0
                  ? stage.percent
                  : prev.percent;
          return {
            ...prev,
            status: stage.status,
            stageLabel: stage.stageLabel,
            downloadedBytes: nextDownloaded,
            totalBytes: nextTotal,
            percent: nextPercent,
            speedBytesPerSec: stage.status === 'downloading' ? speedBytesPerSec : null,
            etaSeconds: stage.status === 'downloading' ? etaSeconds : null,
            updatedAt: ts,
          };
        });
      };

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const { lines, remainder } = splitNdjsonBuffer(buffer);
          buffer = remainder;
          for (const line of lines) {
            processLine(line);
          }
        }
        if (buffer.trim().length > 0) {
          processLine(buffer);
        }
      } finally {
        reader.releaseLock();
      }

      if (controller.signal.aborted) return;

      if (!sawSuccess) {
        throw new Error('Ollama download stream ended unexpectedly before finishing.');
      }

      patchJob(jobId, (prev) => ({
        ...prev,
        status: 'completed',
        stageLabel: 'Ready to use',
        percent: 100,
        speedBytesPerSec: null,
        etaSeconds: null,
        updatedAt: Date.now(),
      }));
      for (const cb of ollamaPulledListeners) cb(cleanTag, cleanBaseUrl);
    } catch (err) {
      if (controller.signal.aborted) return;
      const rawMsg = err instanceof Error ? err.message : 'Model download failed.';
      const classified = classifyDownloadError(rawMsg, {
        kind: 'ollama-pull',
        isTauri: isTauriRuntime(),
        baseUrl: cleanBaseUrl,
        targetName: cleanTag,
      });
      patchJob(jobId, (prev) => ({
        ...prev,
        status: 'error',
        stageLabel: 'Download failed',
        speedBytesPerSec: null,
        etaSeconds: null,
        error: classified.message,
        helpHint: classified.helpHint,
        updatedAt: Date.now(),
      }));
    } finally {
      abortControllers.delete(jobId);
    }
  })();

  return jobId;
}

/**
 * Starts a background Built-in Engine (.gguf) download.
 * - Inside native Tauri desktop app: streams live progress from Rust curl download into the persistent bar,
 *   continues if SettingsModal closes, and auto-registers the model upon completion.
 * - Inside Web App: immediately posts a clear, actionable alert to the persistent status bar with one-click
 *   Local Ollama pull and direct .gguf browser download fallbacks.
 */
export function startEmbeddedModelDownload(entry: GemmaCatalogEntry): string {
  const now = Date.now();
  const jobId = `gguf:${entry.fileName}`;
  const fallbackOllamaTag = mapGemmaCatalogEntryToOllamaTag(entry);

  if (!isTauriRuntime()) {
    const classified = classifyDownloadError('In-app GGUF downloads require desktop app.', {
      kind: 'embedded-gguf',
      isTauri: false,
      targetName: entry.displayName,
    });
    upsertJob({
      id: jobId,
      kind: 'embedded-gguf',
      title: entry.displayName,
      targetName: entry.fileName,
      status: 'error',
      stageLabel: 'Desktop app required for built-in .gguf engine',
      downloadedBytes: 0,
      totalBytes: entry.sizeBytes,
      percent: 0,
      speedBytesPerSec: null,
      etaSeconds: null,
      startedAt: now,
      updatedAt: now,
      error: classified.message,
      helpHint: classified.helpHint,
      fallbackDownloadUrl: entry.downloadUrl,
      fallbackOllamaTag,
      retryMeta: { catalogEntry: entry },
    });
    return jobId;
  }

  const existing = jobsSnapshot.find(
    (j) =>
      j.id === jobId &&
      (j.status === 'connecting' || j.status === 'downloading' || j.status === 'verifying')
  );
  if (existing) {
    return existing.id;
  }

  cancelledJobIds.delete(jobId);

  upsertJob({
    id: jobId,
    kind: 'embedded-gguf',
    title: entry.displayName,
    targetName: entry.fileName,
    status: 'connecting',
    stageLabel: 'Connecting to Hugging Face…',
    downloadedBytes: 0,
    totalBytes: entry.sizeBytes,
    percent: 0,
    speedBytesPerSec: null,
    etaSeconds: null,
    startedAt: now,
    updatedAt: now,
    fallbackDownloadUrl: entry.downloadUrl,
    fallbackOllamaTag,
    retryMeta: { catalogEntry: entry },
  });

  void (async () => {
    let prevBytes = 0;
    let prevTime = Date.now();
    let prevSpeed: number | null = null;

    try {
      const installed = await downloadLocalModel(entry, (ev) => {
        if (cancelledJobIds.has(jobId) || ev.status === 'cancelled') return;
        const ts = Date.now();
        const total = ev.totalBytes || entry.sizeBytes;
        const downloaded = ev.downloadedBytes || 0;
        const elapsed = ts - prevTime;
        const metrics = computeTransferMetrics(prevBytes, downloaded, elapsed, total, prevSpeed);
        if (elapsed >= 350 && downloaded > prevBytes) {
          prevBytes = downloaded;
          prevTime = ts;
          prevSpeed = metrics.speedBytesPerSec;
        }

        const nextStatus =
          ev.status === 'error'
            ? 'error'
            : ev.status === 'completed'
              ? 'completed'
              : ev.status === 'connecting' && downloaded === 0
                ? 'connecting'
                : 'downloading';

        patchJob(jobId, (prev) => ({
          ...prev,
          status: nextStatus,
          stageLabel:
            nextStatus === 'completed'
              ? 'Ready to use'
              : nextStatus === 'error'
                ? 'Download failed'
                : nextStatus === 'connecting'
                  ? 'Connecting to Hugging Face…'
                  : 'Downloading weights…',
          downloadedBytes: downloaded,
          totalBytes: total,
          percent: ev.percent,
          speedBytesPerSec: nextStatus === 'downloading' ? metrics.speedBytesPerSec : null,
          etaSeconds: nextStatus === 'downloading' ? metrics.etaSeconds : null,
          error: nextStatus === 'error' ? ev.message || prev.error : undefined,
          updatedAt: ts,
        }));
      });

      if (cancelledJobIds.has(jobId)) {
        cancelledJobIds.delete(jobId);
        return;
      }

      patchJob(jobId, (prev) => ({
        ...prev,
        status: 'completed',
        stageLabel: 'Installed in local library',
        downloadedBytes: installed.sizeBytes || prev.totalBytes,
        totalBytes: installed.sizeBytes || prev.totalBytes,
        percent: 100,
        speedBytesPerSec: null,
        etaSeconds: null,
        error: undefined,
        helpHint: undefined,
        updatedAt: Date.now(),
      }));

      for (const cb of embeddedInstalledListeners) {
        cb(installed, entry);
      }
    } catch (err) {
      if (cancelledJobIds.has(jobId)) {
        cancelledJobIds.delete(jobId);
        removeJob(jobId);
        return;
      }
      const rawMsg = err instanceof Error ? err.message : 'Download failed.';
      if (/cancelled/i.test(rawMsg)) {
        removeJob(jobId);
        return;
      }
      const classified = classifyDownloadError(rawMsg, {
        kind: 'embedded-gguf',
        isTauri: isTauriRuntime(),
        targetName: entry.displayName,
      });
      patchJob(jobId, (prev) => ({
        ...prev,
        status: 'error',
        stageLabel: 'Download failed',
        speedBytesPerSec: null,
        etaSeconds: null,
        error: classified.message,
        helpHint: classified.helpHint,
        updatedAt: Date.now(),
      }));
    }
  })();

  return jobId;
}

/**
 * Starts a background llama-server engine update/install in the persistent status bar.
 */
export function startEmbeddedEngineUpdate(release: EngineReleaseInfo): string {
  const now = Date.now();
  const jobId = `engine:${release.tag}`;

  if (!isTauriRuntime()) {
    const classified = classifyDownloadError('Engine updates require desktop app.', {
      kind: 'embedded-engine',
      isTauri: false,
      targetName: release.tag,
    });
    upsertJob({
      id: jobId,
      kind: 'embedded-engine',
      title: `llama-server (${release.tag})`,
      targetName: release.tag,
      status: 'error',
      stageLabel: 'Desktop app required',
      downloadedBytes: 0,
      totalBytes: 0,
      percent: 0,
      speedBytesPerSec: null,
      etaSeconds: null,
      startedAt: now,
      updatedAt: now,
      error: classified.message,
      helpHint: classified.helpHint,
    });
    return jobId;
  }

  upsertJob({
    id: jobId,
    kind: 'embedded-engine',
    title: `llama-server (${release.tag})`,
    targetName: release.tag,
    status: 'downloading',
    stageLabel: 'Downloading & installing engine binary…',
    downloadedBytes: 0,
    totalBytes: 0,
    percent: 25,
    speedBytesPerSec: null,
    etaSeconds: null,
    startedAt: now,
    updatedAt: now,
  });

  void (async () => {
    try {
      const res = await updateLlamaEngine(release);
      patchJob(jobId, (prev) => ({
        ...prev,
        status: 'completed',
        stageLabel: `Updated to ${res.engineVersion}`,
        percent: 100,
        updatedAt: Date.now(),
      }));
      for (const cb of engineUpdatedListeners) {
        cb(res.engineVersion);
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Engine update failed.';
      const classified = classifyDownloadError(rawMsg, {
        kind: 'embedded-engine',
        isTauri: true,
        targetName: release.tag,
      });
      patchJob(jobId, (prev) => ({
        ...prev,
        status: 'error',
        stageLabel: 'Engine update failed',
        error: classified.message,
        helpHint: classified.helpHint,
        updatedAt: Date.now(),
      }));
    }
  })();

  return jobId;
}

export function retryModelDownloadJob(jobId: string): void {
  const job = jobsSnapshot.find((j) => j.id === jobId);
  if (!job?.retryMeta) return;
  if (job.kind === 'ollama-pull' && job.retryMeta.ollamaModelTag) {
    startOllamaModelPull(
      job.retryMeta.ollamaBaseUrl || 'http://127.0.0.1:11434',
      job.retryMeta.ollamaModelTag
    );
  } else if (job.kind === 'embedded-gguf' && job.retryMeta.catalogEntry) {
    startEmbeddedModelDownload(job.retryMeta.catalogEntry);
  }
}
