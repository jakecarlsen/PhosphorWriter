import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyDownloadError,
  classifyOllamaStage,
  computeTransferMetrics,
  formatDownloadSpeed,
  formatEta,
  mapGemmaCatalogEntryToOllamaTag,
  parseOllamaPullChunk,
  selectPrimaryDownloadJob,
  splitNdjsonBuffer,
  type ModelDownloadJob,
} from './modelDownloadLogic';
import { CURATED_GEMMA_CATALOG } from './localModelCatalog';

test('parseOllamaPullChunk parses valid progress and error chunks cleanly', () => {
  const progress = parseOllamaPullChunk(
    '{"status":"downloading","digest":"sha256:abc","total":3000000000,"completed":1500000000}'
  );
  assert.deepEqual(progress, {
    status: 'downloading',
    digest: 'sha256:abc',
    total: 3000000000,
    completed: 1500000000,
    error: undefined,
  });

  const errChunk = parseOllamaPullChunk('{"error":"pull model manifest: file does not exist"}');
  assert.equal(errChunk?.error, 'pull model manifest: file does not exist');

  assert.equal(parseOllamaPullChunk(''), null);
  assert.equal(parseOllamaPullChunk('{incomplete json'), null);
});

test('splitNdjsonBuffer extracts complete lines and preserves trailing partial chunk', () => {
  const { lines, remainder } = splitNdjsonBuffer(
    '{"status":"pulling manifest"}\n{"status":"downloading","completed":10,"total":100}\n{"status":"down'
  );
  assert.equal(lines.length, 2);
  assert.equal(lines[0], '{"status":"pulling manifest"}');
  assert.equal(remainder, '{"status":"down');
});

test('computeTransferMetrics calculates smoothed MB/s and remaining ETA', () => {
  // Downloaded 10 MB in 1000 ms out of 100 MB total -> 10 MB/s, ~9s left
  const first = computeTransferMetrics(0, 10_000_000, 1000, 100_000_000, null);
  assert.equal(first.speedBytesPerSec, 10_000_000);
  assert.equal(first.etaSeconds, 9);

  // Next second downloaded 20 MB -> smoothed 0.65*10 + 0.35*20 = 13.5 MB/s, 70 MB left -> ~6s
  const second = computeTransferMetrics(
    10_000_000,
    30_000_000,
    1000,
    100_000_000,
    first.speedBytesPerSec
  );
  assert.equal(second.speedBytesPerSec, 13_500_000);
  assert.equal(second.etaSeconds, 6);
});

test('classifyOllamaStage maps manifest, downloading, verifying, and success states', () => {
  assert.deepEqual(classifyOllamaStage('pulling manifest', 0, 0), {
    status: 'connecting',
    stageLabel: 'Pulling manifest…',
    percent: 0,
  });

  assert.deepEqual(classifyOllamaStage('pulling abc123', 500, 1000), {
    status: 'downloading',
    stageLabel: 'Downloading weights…',
    percent: 50,
  });

  assert.deepEqual(classifyOllamaStage('verifying sha256 digest', 1000, 1000), {
    status: 'verifying',
    stageLabel: 'Verifying checksum…',
    percent: 99,
  });

  assert.deepEqual(classifyOllamaStage('success', 1000, 1000), {
    status: 'completed',
    stageLabel: 'Ready to use',
    percent: 100,
  });
});

test('formatDownloadSpeed and formatEta produce clean compact strings', () => {
  assert.equal(formatDownloadSpeed(18_400_000), '18.4 MB/s');
  assert.equal(formatDownloadSpeed(512_000), '512 KB/s');
  assert.equal(formatDownloadSpeed(null), '');

  assert.equal(formatEta(42), '~42s left');
  assert.equal(formatEta(135), '~2m 15s left');
  assert.equal(formatEta(3660), '~1h 1m left');
  assert.equal(formatEta(0), '');
});

test('mapGemmaCatalogEntryToOllamaTag maps curated Gemma 4 entries to valid Ollama tags', () => {
  const e4b = CURATED_GEMMA_CATALOG.find((m) => m.parameterLabel === 'E4B')!;
  const m12b = CURATED_GEMMA_CATALOG.find((m) => m.parameterLabel === '12B')!;
  const e2b = CURATED_GEMMA_CATALOG.find((m) => m.parameterLabel === 'E2B')!;

  assert.equal(mapGemmaCatalogEntryToOllamaTag(e4b), 'gemma4:e4b');
  assert.equal(mapGemmaCatalogEntryToOllamaTag(m12b), 'gemma4:12b');
  assert.equal(mapGemmaCatalogEntryToOllamaTag(e2b), 'gemma4:e2b');
});

test('classifyDownloadError generates actionable guidance for web gguf, offline Ollama, CORS, and 404', () => {
  const webGguf = classifyDownloadError('requires desktop', {
    kind: 'embedded-gguf',
    isTauri: false,
    targetName: 'gemma-4-E4B-it-Q4_K_M.gguf',
  });
  assert.match(webGguf.message, /native macOS or Linux desktop app/i);
  assert.match(webGguf.helpHint, /Local Ollama/i);

  const notFound = classifyDownloadError('pull model manifest: file does not exist', {
    kind: 'ollama-pull',
    isTauri: false,
    targetName: 'gemma4:99b',
  });
  assert.match(notFound.message, /not found/i);

  const offline = classifyDownloadError('fetch failed: ECONNREFUSED', {
    kind: 'ollama-pull',
    isTauri: false,
    baseUrl: 'http://127.0.0.1:11434',
  });
  assert.match(offline.message, /Could not reach Local Ollama/i);
  assert.match(offline.helpHint, /OLLAMA_ORIGINS/i);

  const cors = classifyDownloadError('HTTP 403 Forbidden CORS', {
    kind: 'ollama-pull',
    isTauri: false,
  });
  assert.match(cors.message, /CORS/i);
});

test('selectPrimaryDownloadJob prioritizes active downloads over errors over completed jobs', () => {
  const base: Omit<ModelDownloadJob, 'id' | 'status'> = {
    kind: 'ollama-pull',
    title: 'gemma4:e4b',
    targetName: 'gemma4:e4b',
    stageLabel: 'Downloading…',
    downloadedBytes: 100,
    totalBytes: 200,
    percent: 50,
    speedBytesPerSec: 1000,
    etaSeconds: 10,
    startedAt: 1,
    updatedAt: 2,
  };

  const completed: ModelDownloadJob = { ...base, id: '1', status: 'completed' };
  const errored: ModelDownloadJob = { ...base, id: '2', status: 'error', error: 'fail' };
  const active: ModelDownloadJob = { ...base, id: '3', status: 'downloading' };

  assert.equal(selectPrimaryDownloadJob([completed, errored, active])?.id, '3');
  assert.equal(selectPrimaryDownloadJob([completed, errored])?.id, '2');
  assert.equal(selectPrimaryDownloadJob([completed])?.id, '1');
  assert.equal(selectPrimaryDownloadJob([]), null);
});
