import type { GemmaCatalogEntry } from './localModelCatalog';

export type DownloadJobKind =
  | 'ollama-pull'
  | 'embedded-gguf'
  | 'embedded-engine';

export type DownloadJobStatus =
  | 'connecting'
  | 'downloading'
  | 'verifying'
  | 'completed'
  | 'error'
  | 'cancelled';

export interface ModelDownloadJob {
  id: string;
  kind: DownloadJobKind;
  title: string;
  targetName: string;
  status: DownloadJobStatus;
  stageLabel: string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  speedBytesPerSec: number | null;
  etaSeconds: number | null;
  startedAt: number;
  updatedAt: number;
  error?: string;
  helpHint?: string;
  /** Direct HTTPS .gguf download URL when browser fallback download is helpful */
  fallbackDownloadUrl?: string;
  /** Equivalent Ollama tag (e.g. gemma4:e4b) if user clicked Built-in Engine inside browser */
  fallbackOllamaTag?: string;
  /** Metadata used for one-click Retry */
  retryMeta?: {
    ollamaBaseUrl?: string;
    ollamaModelTag?: string;
    catalogEntry?: GemmaCatalogEntry;
  };
}

export interface OllamaPullChunk {
  status?: string;
  digest?: string;
  total?: number;
  completed?: number;
  error?: string;
}

export interface TransferMetrics {
  speedBytesPerSec: number | null;
  etaSeconds: number | null;
}

export interface ClassifiedDownloadError {
  message: string;
  helpHint: string;
}

/**
 * Safely parses one NDJSON line emitted by Ollama's POST /api/pull stream.
 */
export function parseOllamaPullChunk(rawLine: string): OllamaPullChunk | null {
  const trimmed = rawLine.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      status: typeof parsed.status === 'string' ? parsed.status : undefined,
      digest: typeof parsed.digest === 'string' ? parsed.digest : undefined,
      total: typeof parsed.total === 'number' && Number.isFinite(parsed.total) ? parsed.total : undefined,
      completed:
        typeof parsed.completed === 'number' && Number.isFinite(parsed.completed)
          ? parsed.completed
          : undefined,
      error: typeof parsed.error === 'string' ? parsed.error : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Splits a streaming text buffer into complete newline-delimited lines plus any trailing partial line.
 */
export function splitNdjsonBuffer(buffer: string): { lines: string[]; remainder: string } {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const lastNewline = normalized.lastIndexOf('\n');
  if (lastNewline === -1) {
    return { lines: [], remainder: normalized };
  }
  const head = normalized.slice(0, lastNewline);
  const remainder = normalized.slice(lastNewline + 1);
  const lines = head.split('\n').filter((line) => line.trim().length > 0);
  return { lines, remainder };
}

/**
 * Computes exponentially-smoothed download speed (bytes/sec) and remaining ETA (seconds).
 */
export function computeTransferMetrics(
  prevBytes: number,
  nextBytes: number,
  elapsedMs: number,
  totalBytes: number,
  prevSpeedBytesPerSec: number | null = null
): TransferMetrics {
  const deltaBytes = nextBytes - prevBytes;
  if (elapsedMs <= 50 || deltaBytes <= 0) {
    const fallbackEta =
      prevSpeedBytesPerSec && prevSpeedBytesPerSec > 0 && totalBytes > nextBytes
        ? Math.ceil((totalBytes - nextBytes) / prevSpeedBytesPerSec)
        : null;
    return {
      speedBytesPerSec: prevSpeedBytesPerSec,
      etaSeconds: fallbackEta,
    };
  }

  const instantSpeed = (deltaBytes * 1000) / elapsedMs;
  const smoothedSpeed =
    prevSpeedBytesPerSec && prevSpeedBytesPerSec > 0
      ? prevSpeedBytesPerSec * 0.65 + instantSpeed * 0.35
      : instantSpeed;

  const remainingBytes = Math.max(0, totalBytes - nextBytes);
  const etaSeconds =
    totalBytes > 0 && smoothedSpeed > 1
      ? Math.ceil(remainingBytes / smoothedSpeed)
      : null;

  return {
    speedBytesPerSec: Math.round(smoothedSpeed),
    etaSeconds,
  };
}

/**
 * Maps an Ollama pull status string into user-facing stage status + label.
 */
export function classifyOllamaStage(
  rawStatus: string | undefined,
  downloadedBytes: number,
  totalBytes: number
): { status: DownloadJobStatus; stageLabel: string; percent: number } {
  const lower = (rawStatus || '').trim().toLowerCase();

  if (lower === 'success') {
    return { status: 'completed', stageLabel: 'Ready to use', percent: 100 };
  }
  if (lower.includes('verifying')) {
    return { status: 'verifying', stageLabel: 'Verifying checksum…', percent: 99 };
  }
  if (lower.includes('writing manifest')) {
    return { status: 'verifying', stageLabel: 'Finalizing model…', percent: 99 };
  }
  if (lower.includes('pulling manifest')) {
    return { status: 'connecting', stageLabel: 'Pulling manifest…', percent: 0 };
  }
  if (totalBytes > 0) {
    const pct = Math.min(99, Math.max(0, Math.round((downloadedBytes / totalBytes) * 100)));
    return {
      status: 'downloading',
      stageLabel: 'Downloading weights…',
      percent: pct,
    };
  }
  if (lower.startsWith('pulling')) {
    return {
      status: 'downloading',
      stageLabel: 'Downloading layer…',
      percent: 0,
    };
  }
  return {
    status: 'connecting',
    stageLabel: rawStatus?.trim() ? `${rawStatus.trim()}…` : 'Connecting to Ollama…',
    percent: 0,
  };
}

/**
 * Formats bytes/sec into a concise human-readable transfer rate (e.g. "18.4 MB/s").
 */
export function formatDownloadSpeed(bytesPerSec: number | null): string {
  if (!bytesPerSec || !Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '';
  if (bytesPerSec >= 1_000_000_000) {
    return `${(bytesPerSec / 1_000_000_000).toFixed(2)} GB/s`;
  }
  if (bytesPerSec >= 1_000_000) {
    return `${(bytesPerSec / 1_000_000).toFixed(1)} MB/s`;
  }
  if (bytesPerSec >= 1_000) {
    return `${Math.round(bytesPerSec / 1_000)} KB/s`;
  }
  return `${Math.round(bytesPerSec)} B/s`;
}

/**
 * Formats an ETA in seconds into compact copy (e.g. "~2m 15s left", "~42s left").
 */
export function formatEta(etaSeconds: number | null): string {
  if (etaSeconds == null || !Number.isFinite(etaSeconds) || etaSeconds <= 0) return '';
  if (etaSeconds < 60) {
    return `~${Math.max(1, Math.round(etaSeconds))}s left`;
  }
  const mins = Math.floor(etaSeconds / 60);
  const secs = Math.round(etaSeconds % 60);
  if (mins < 60) {
    return secs > 0 ? `~${mins}m ${secs}s left` : `~${mins}m left`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `~${hours}h ${remMins}m left` : `~${hours}h left`;
}

/**
 * Maps a Gemma catalog entry (e.g. Gemma 4 E4B, 12B, E2B, Gemma 5 4B) to its equivalent Ollama tag.
 */
export function mapGemmaCatalogEntryToOllamaTag(entry: GemmaCatalogEntry): string {
  const param = entry.parameterLabel.trim().toLowerCase();
  return `gemma${entry.generation}:${param}`;
}

/**
 * Turns raw fetch / curl / Ollama error messages into plain-English user guidance.
 */
export function classifyDownloadError(
  rawMessage: string,
  context: {
    kind: DownloadJobKind;
    isTauri: boolean;
    baseUrl?: string;
    targetName?: string;
  }
): ClassifiedDownloadError {
  const msg = (rawMessage || '').trim();
  const lower = msg.toLowerCase();

  if (context.kind === 'embedded-gguf' && !context.isTauri) {
    return {
      message: `Built-in .gguf engine downloads require the native macOS or Linux desktop app.`,
      helpHint:
        'In the web app, pull this model through Local Ollama, download the .gguf file directly in your browser, or switch to Cloud API.',
    };
  }

  if (context.kind === 'embedded-engine' && !context.isTauri) {
    return {
      message: 'Built-in llama-server installation only runs inside the native macOS or Linux desktop app.',
      helpHint: 'Use Local Ollama or Cloud API while running in a web browser.',
    };
  }

  if (
    lower.includes('404') ||
    lower.includes('file does not exist') ||
    lower.includes('pull model manifest') ||
    lower.includes('not found')
  ) {
    return {
      message: `Model "${context.targetName || 'requested'}" was not found in the registry.`,
      helpHint:
        'Double-check the exact model tag (for example: gemma4:e4b, gemma4:e2b, or gemma4:12b) and try again.',
    };
  }

  if (lower.includes('403') || lower.includes('cors') || lower.includes('origin')) {
    return {
      message: 'Local Ollama rejected the browser request (CORS / 403).',
      helpHint:
        'Run `launchctl setenv OLLAMA_ORIGINS "*"` (macOS) or `OLLAMA_ORIGINS="*" ollama serve`, restart Ollama, then click Retry.',
    };
  }

  if (
    lower.includes('econnrefused') ||
    lower.includes('failed to fetch') ||
    lower.includes('could not reach ollama') ||
    lower.includes('networkerror') ||
    lower.includes('503') ||
    lower.includes('fetch failed')
  ) {
    const endpoint = context.baseUrl || 'http://127.0.0.1:11434';
    return {
      message: `Could not reach Local Ollama at ${endpoint}.`,
      helpHint: context.isTauri
        ? 'Start the Ollama app (or run `ollama serve`), make sure it is listening on port 11434, then click Retry.'
        : 'Make sure Ollama is running locally with `OLLAMA_ORIGINS="*" ollama serve`. If you are using a hosted HTTPS preview, browsers may block localhost connections — use the desktop app or Cloud API.',
    };
  }

  if (lower.includes('no space') || lower.includes('enospc') || lower.includes('disk full')) {
    return {
      message: 'Not enough free disk space to complete this AI model download.',
      helpHint: 'Free up disk space (4–8 GB recommended) and click Retry.',
    };
  }

  return {
    message: msg || 'Model download failed unexpectedly.',
    helpHint: 'Check your internet connection and local AI service status, then click Retry.',
  };
}

/**
 * Picks the highest-priority job to feature in the persistent bottom status bar.
 * Priority: active downloading/verifying/connecting -> error -> most recently completed.
 */
export function selectPrimaryDownloadJob(jobs: ModelDownloadJob[]): ModelDownloadJob | null {
  if (jobs.length === 0) return null;
  const active = jobs.find(
    (j) => j.status === 'downloading' || j.status === 'verifying' || j.status === 'connecting'
  );
  if (active) return active;
  const errored = jobs.find((j) => j.status === 'error');
  if (errored) return errored;
  const completed = jobs.find((j) => j.status === 'completed');
  if (completed) return completed;
  return null;
}
