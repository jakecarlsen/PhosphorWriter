import type { DetachablePanelId, InstalledLocalModel } from '../types/editor';
import {
  CURATED_GEMMA_CATALOG,
  isSafeGgufFileName,
  isTrustedDownloadUrl,
  parseGemmaGeneration,
  parseHuggingFaceGemmaRepos,
  parseParameterSize,
  pickLatestLlamaBinaryRelease,
  type EngineReleaseInfo,
  type GemmaCatalogEntry,
  type GemmaCatalogResponse,
  type GitHubReleaseLike,
  type HuggingFaceRepoLike,
} from '../utils/localModelCatalog';
import { isTauriRuntime } from './aiService';

export interface EmbeddedAiStatus {
  available: boolean;
  engineInstalled: boolean;
  enginePath: string | null;
  engineVersion: string | null;
  modelsDir: string | null;
  running: boolean;
  activeModelPath: string | null;
  port: number;
  installedModels: InstalledLocalModel[];
}

export interface ModelDownloadProgressEvent {
  fileName: string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  status: 'connecting' | 'downloading' | 'completed' | 'error' | 'cancelled';
  message?: string;
}

interface TauriInvokeApi {
  invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  listen?: <T>(
    event: string,
    handler: (payload: { payload: T }) => void
  ) => Promise<() => void>;
}

function getTauriBridge(): TauriInvokeApi | null {
  if (typeof window === 'undefined' || !isTauriRuntime()) return null;
  const w = window as unknown as {
    __TAURI_INTERNALS__?: { invoke?: TauriInvokeApi['invoke'] };
    __TAURI__?: {
      core?: { invoke?: TauriInvokeApi['invoke'] };
      event?: { listen?: TauriInvokeApi['listen'] };
    };
  };
  const invoke = w.__TAURI__?.core?.invoke ?? w.__TAURI_INTERNALS__?.invoke;
  if (!invoke) return null;
  return {
    invoke,
    listen: w.__TAURI__?.event?.listen,
  };
}

export async function getEmbeddedAiStatus(defaultPort = 11435): Promise<EmbeddedAiStatus> {
  const bridge = getTauriBridge();
  if (!bridge) {
    return {
      available: false,
      engineInstalled: false,
      enginePath: null,
      engineVersion: null,
      modelsDir: null,
      running: false,
      activeModelPath: null,
      port: defaultPort,
      installedModels: [],
    };
  }

  try {
    const raw = await bridge.invoke<{
      engineInstalled: boolean;
      enginePath?: string | null;
      engineVersion?: string | null;
      modelsDir?: string | null;
      running: boolean;
      activeModelPath?: string | null;
      port?: number;
      installedModels?: Array<{
        fileName: string;
        filePath: string;
        sizeBytes: number;
        modifiedAtMs?: number;
      }>;
    }>('get_embedded_ai_status');

    const installedModels: InstalledLocalModel[] = (raw.installedModels ?? []).map((item) => {
      const gen = parseGemmaGeneration(item.fileName) ?? undefined;
      const param = parseParameterSize(item.fileName);
      const qMatch = item.fileName.match(/(I?Q\d(?:_[A-Z0-9]+)*)/i);
      return {
        id: item.filePath,
        name: item.fileName.replace(/\.gguf$/i, ''),
        fileName: item.fileName,
        filePath: item.filePath,
        sizeBytes: item.sizeBytes,
        family: gen ? 'gemma' : undefined,
        generation: gen,
        parameterLabel: param?.label,
        quantization: qMatch ? qMatch[1].toUpperCase() : undefined,
        downloadedAt: item.modifiedAtMs ?? Date.now(),
      };
    });

    return {
      available: true,
      engineInstalled: Boolean(raw.engineInstalled),
      enginePath: raw.enginePath ?? null,
      engineVersion: raw.engineVersion ?? null,
      modelsDir: raw.modelsDir ?? null,
      running: Boolean(raw.running),
      activeModelPath: raw.activeModelPath ?? null,
      port: raw.port || defaultPort,
      installedModels,
    };
  } catch {
    return {
      available: false,
      engineInstalled: false,
      enginePath: null,
      engineVersion: null,
      modelsDir: null,
      running: false,
      activeModelPath: null,
      port: defaultPort,
      installedModels: [],
    };
  }
}

export async function pickLocalGgufModel(): Promise<InstalledLocalModel | null> {
  const bridge = getTauriBridge();
  if (!bridge) return null;
  const picked = await bridge.invoke<{
    fileName: string;
    filePath: string;
    sizeBytes: number;
  } | null>('pick_local_gguf_model');
  if (!picked) return null;
  const gen = parseGemmaGeneration(picked.fileName) ?? undefined;
  const param = parseParameterSize(picked.fileName);
  const qMatch = picked.fileName.match(/(I?Q\d(?:_[A-Z0-9]+)*)/i);
  return {
    id: picked.filePath,
    name: picked.fileName.replace(/\.gguf$/i, ''),
    fileName: picked.fileName,
    filePath: picked.filePath,
    sizeBytes: picked.sizeBytes,
    family: gen ? 'gemma' : undefined,
    generation: gen,
    parameterLabel: param?.label,
    quantization: qMatch ? qMatch[1].toUpperCase() : undefined,
    downloadedAt: Date.now(),
    isExternal: true,
  };
}

export async function downloadLocalModel(
  entry: GemmaCatalogEntry,
  onProgress?: (ev: ModelDownloadProgressEvent) => void
): Promise<InstalledLocalModel> {
  if (!isTrustedDownloadUrl(entry.downloadUrl)) {
    throw new Error('Blocked untrusted model download URL.');
  }
  if (!isSafeGgufFileName(entry.fileName)) {
    throw new Error('Invalid GGUF model filename.');
  }

  const bridge = getTauriBridge();
  if (!bridge) {
    throw new Error(
      'In-app GGUF downloads run inside the native macOS or Linux desktop app. In browser preview, use Local Ollama or Cloud API.'
    );
  }

  let unlisten: (() => void) | undefined;
  let lastEventAt = 0;

  if (bridge.listen && onProgress) {
    try {
      unlisten = await bridge.listen<ModelDownloadProgressEvent>(
        'embedded-model-download-progress',
        (event) => {
          if (event.payload?.fileName === entry.fileName) {
            lastEventAt = Date.now();
            onProgress(event.payload);
          }
        }
      );
    } catch {
      // fallback polling below covers progress if event bridge is unavailable
    }
  }

  // Belt-and-suspenders progress poller: guarantees live MB/%, speed, and ETA updates
  // even if Tauri's global event listener is delayed or unavailable.
  const pollTimer =
    onProgress && typeof window !== 'undefined'
      ? window.setInterval(() => {
          if (Date.now() - lastEventAt < 750) return;
          void bridge
            .invoke<ModelDownloadProgressEvent | null>('get_local_download_progress', {
              fileName: entry.fileName,
            })
            .then((progress) => {
              if (progress && progress.fileName === entry.fileName) {
                onProgress(progress);
              }
            })
            .catch(() => null);
        }, 500)
      : null;

  try {
    const res = await bridge.invoke<{
      fileName: string;
      filePath: string;
      sizeBytes: number;
    }>('download_local_model', {
      url: entry.downloadUrl,
      fileName: entry.fileName,
      expectedBytes: entry.sizeBytes,
    });

    return {
      id: res.filePath,
      name: entry.displayName,
      fileName: res.fileName,
      filePath: res.filePath,
      sizeBytes: res.sizeBytes,
      family: entry.family,
      generation: entry.generation,
      parameterLabel: entry.parameterLabel,
      quantization: entry.quantization,
      repoId: entry.repoId,
      revision: entry.revision,
      downloadedAt: Date.now(),
    };
  } finally {
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
    }
    unlisten?.();
  }
}

export async function cancelLocalModelDownload(fileName: string): Promise<void> {
  if (!isSafeGgufFileName(fileName)) return;
  const bridge = getTauriBridge();
  if (!bridge) return;
  await bridge.invoke('cancel_local_model_download', { fileName }).catch(() => null);
}

export async function deleteLocalModel(fileName: string): Promise<void> {
  if (!isSafeGgufFileName(fileName)) {
    throw new Error('Invalid model filename.');
  }
  const bridge = getTauriBridge();
  if (!bridge) return;
  await bridge.invoke('delete_local_model', { fileName });
}

export async function updateLlamaEngine(release: EngineReleaseInfo): Promise<{
  enginePath: string;
  engineVersion: string;
}> {
  const bridge = getTauriBridge();
  if (!bridge) {
    throw new Error('Engine binary updates run inside the native macOS or Linux desktop app.');
  }
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent);
  const url = isMac ? release.macArm64DownloadUrl : release.linuxX64DownloadUrl;
  if (!url || !isTrustedDownloadUrl(url)) {
    throw new Error(
      `No compatible prebuilt llama-server archive found for this platform in release ${release.tag}.`
    );
  }
  return bridge.invoke<{ enginePath: string; engineVersion: string }>('update_llama_engine', {
    url,
    versionTag: release.tag,
  });
}

export async function ensureEmbeddedModelRunning(
  modelPath: string,
  port = 11435,
  onStatus?: (message: string) => void
): Promise<string> {
  const cleanPath = (modelPath || '').trim();
  if (!cleanPath) {
    throw new Error(
      'No local .gguf model is selected for the Built-in Local Engine. Open AI & Setup to download Gemma 4 or select a .gguf file.'
    );
  }

  const bridge = getTauriBridge();
  if (!bridge) {
    throw new Error(
      'The Built-in Local Engine runs inside the native macOS/Linux desktop app. In web preview, use Local Ollama or Cloud API.'
    );
  }

  onStatus?.(`Loading built-in local model...`);
  const result = await bridge.invoke<{ baseUrl: string; modelPath: string }>(
    'start_embedded_model',
    {
      modelPath: cleanPath,
      port,
    }
  );
  return result.baseUrl || `http://127.0.0.1:${port}`;
}

export async function stopEmbeddedServer(): Promise<void> {
  const bridge = getTauriBridge();
  if (!bridge) return;
  await bridge.invoke('stop_embedded_server').catch(() => null);
}

export async function callEmbeddedLlamaChat(
  modelPath: string,
  port: number,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  options?: { temperature?: number; jsonMode?: boolean },
  onStatus?: (message: string) => void
): Promise<string> {
  const baseUrl = await ensureEmbeddedModelRunning(modelPath, port, onStatus);
  const resp = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'local-gguf',
      messages,
      temperature: options?.temperature ?? 0.2,
      stream: false,
      ...(options?.jsonMode ? { response_format: { type: 'json_object' } } : {}),
    }),
  });

  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    throw new Error(`Built-in engine error (${resp.status}): ${body || 'Request failed'}`);
  }

  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content ?? '';
}

/**
 * Checks for updated Gemma 4 revisions AND future major generations (Gemma 5, 6, 7+)
 * plus the latest official llama.cpp engine build for future architecture compatibility.
 */
export async function checkGemmaAndEngineUpdates(): Promise<GemmaCatalogResponse> {
  if (!isTauriRuntime()) {
    try {
      const resp = await fetch('/api/models/gemma-catalog');
      if (resp.ok) {
        const data = (await resp.json()) as GemmaCatalogResponse;
        if (Array.isArray(data.models) && data.models.length > 0) {
          return data;
        }
      }
    } catch {
      // fallback below
    }
  }

  // Direct client-side check for native Tauri desktop app (no Express server needed)
  try {
    const [hf4Resp, hfFutureResp, ghResp] = await Promise.all([
      fetch(
        'https://huggingface.co/api/models?search=gemma-4&filter=gguf&sort=downloads&direction=-1&limit=25&full=true',
        { signal: AbortSignal.timeout(7000) }
      ).catch(() => null),
      fetch(
        'https://huggingface.co/api/models?search=gemma-&filter=gguf&sort=lastModified&direction=-1&limit=35&full=true',
        { signal: AbortSignal.timeout(7000) }
      ).catch(() => null),
      fetch('https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=10', {
        signal: AbortSignal.timeout(7000),
      }).catch(() => null),
    ]);

    const rawRepos: HuggingFaceRepoLike[] = [];
    if (hf4Resp?.ok) {
      const json = await hf4Resp.json().catch(() => []);
      if (Array.isArray(json)) rawRepos.push(...json);
    }
    if (hfFutureResp?.ok) {
      const json = await hfFutureResp.json().catch(() => []);
      if (Array.isArray(json)) rawRepos.push(...json);
    }

    const discovered = parseHuggingFaceGemmaRepos(rawRepos);
    const mergedMap = new Map<string, GemmaCatalogEntry>();
    for (const c of CURATED_GEMMA_CATALOG) {
      mergedMap.set(`gemma-${c.generation}-${c.parameterLabel.toLowerCase()}`, c);
    }
    for (const d of discovered) {
      mergedMap.set(`gemma-${d.generation}-${d.parameterLabel.toLowerCase()}`, d);
    }

    const models = Array.from(mergedMap.values()).sort((a, b) => {
      if (b.generation !== a.generation) return b.generation - a.generation;
      return a.parameterBillions - b.parameterBillions;
    });

    let engineRelease: EngineReleaseInfo | null = null;
    if (ghResp?.ok) {
      const rels = (await ghResp.json().catch(() => null)) as
        | GitHubReleaseLike[]
        | GitHubReleaseLike
        | null;
      engineRelease = pickLatestLlamaBinaryRelease(rels);
    }

    const latestGenerationFound = models.reduce((m, item) => Math.max(m, item.generation), 4);
    return {
      checkedAt: Date.now(),
      source: discovered.length > 0 ? 'live' : 'curated-fallback',
      models,
      latestGenerationFound,
      engineRelease,
      warning:
        discovered.length === 0
          ? 'Could not reach Hugging Face right now; showing curated Gemma 4 catalog.'
          : undefined,
    };
  } catch {
    return {
      checkedAt: Date.now(),
      source: 'curated-fallback',
      models: CURATED_GEMMA_CATALOG,
      latestGenerationFound: 4,
      engineRelease: null,
      warning: 'Offline — showing curated Gemma 4 baseline catalog.',
    };
  }
}

/**
 * Opens a real native secondary OS window in Tauri (draggable onto a second monitor!)
 * Returns true if native window was opened; false in web browser where UI falls back to floating inspector.
 */
export async function openNativeDetachedPanel(
  panel: DetachablePanelId,
  title: string,
  width = 380,
  height = 760
): Promise<boolean> {
  const bridge = getTauriBridge();
  if (!bridge) return false;
  try {
    await bridge.invoke('open_detached_panel', {
      panel,
      title,
      width,
      height,
    });
    return true;
  } catch {
    return false;
  }
}

export async function closeNativeDetachedPanel(panel: DetachablePanelId): Promise<boolean> {
  const bridge = getTauriBridge();
  if (!bridge) return false;
  try {
    await bridge.invoke('close_detached_panel', { panel });
    return true;
  } catch {
    return false;
  }
}
