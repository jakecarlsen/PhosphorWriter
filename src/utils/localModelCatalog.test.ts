import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURATED_GEMMA_CATALOG,
  assessModelUpdates,
  isNewerLlamaEngineTag,
  isSafeGgufFileName,
  isTrustedDownloadUrl,
  parseGemmaGeneration,
  parseHuggingFaceGemmaRepos,
  parseParameterSize,
  pickLatestLlamaBinaryRelease,
  recommendModelSlot,
} from './localModelCatalog';
import type { InstalledLocalModel } from '../types/editor';

test('parseGemmaGeneration detects Gemma 4 and future Gemma 5, 6, 7+ generations', () => {
  assert.equal(parseGemmaGeneration('unsloth/gemma-4-E4B-it-GGUF'), 4);
  assert.equal(parseGemmaGeneration('google/gemma-5-12b-it-GGUF'), 5);
  assert.equal(parseGemmaGeneration('ggml-org/gemma-6-4b-it-GGUF'), 6);
  assert.equal(parseGemmaGeneration('unsloth/gemma-7-12b-it-GGUF'), 7);
  assert.equal(parseGemmaGeneration('google/gemma-3-4b-it-GGUF'), null);
  assert.equal(parseGemmaGeneration('qwen2.5-14b-GGUF'), null);
});

test('parseParameterSize & recommendModelSlot separate fast proofreaders from deep rewriters', () => {
  const small = parseParameterSize('unsloth/gemma-4-E4B-it-GGUF');
  assert.deepEqual(small, { label: 'E4B', billions: 4 });
  assert.equal(recommendModelSlot(small!.billions), 'proofread');

  const large = parseParameterSize('google/gemma-5-12b-it-GGUF');
  assert.deepEqual(large, { label: '12B', billions: 12 });
  assert.equal(recommendModelSlot(large!.billions), 'rewrite');
});

test('parseHuggingFaceGemmaRepos discovers Gemma 4 and future Gemma 5/6 models and prefers trusted owners', () => {
  const entries = parseHuggingFaceGemmaRepos([
    {
      id: 'randomuser/gemma-5-12b-it-GGUF',
      sha: 'aaa111',
      siblings: [{ rfilename: 'gemma-5-12b-it-Q4_K_M.gguf', size: 7_800_000_000 }],
    },
    {
      id: 'google/gemma-5-12b-it-GGUF',
      sha: 'bbb222',
      siblings: [
        { rfilename: 'gemma-5-12b-it-Q8_0.gguf', size: 13_000_000_000 },
        { rfilename: 'gemma-5-12b-it-Q4_K_M.gguf', size: 7_900_000_000 },
      ],
    },
    {
      id: 'unsloth/gemma-4-E4B-it-GGUF',
      sha: 'ccc333',
      siblings: [{ rfilename: 'gemma-4-E4B-it-Q4_K_M.gguf', size: 3_150_000_000 }],
    },
  ]);

  assert.equal(entries.length, 2);
  // Sorted newest generation first
  assert.equal(entries[0].generation, 5);
  assert.equal(entries[0].repoId, 'google/gemma-5-12b-it-GGUF');
  assert.equal(entries[0].quantization, 'Q4_K_M');
  assert.equal(entries[0].slot, 'rewrite');
  assert.equal(entries[1].generation, 4);
  assert.equal(entries[1].slot, 'proofread');
});

test('assessModelUpdates flags both revision updates and newer major generations (Gemma 5/6/7)', () => {
  const installed: InstalledLocalModel[] = [
    {
      id: 'local-1',
      name: 'Gemma 4 E4B',
      fileName: 'gemma-4-E4B-it-Q4_K_M.gguf',
      filePath: '/Users/jake/Library/Application Support/PhosphorWrite/models/gemma-4-E4B-it-Q4_K_M.gguf',
      sizeBytes: 3_150_000_000,
      generation: 4,
      parameterLabel: 'E4B',
      revision: 'old-sha-0001',
      downloadedAt: 1735000000000,
    },
  ];

  const catalog = [
    {
      ...CURATED_GEMMA_CATALOG[0],
      revision: 'new-sha-9999',
      isLiveDiscovered: true,
    },
    {
      ...CURATED_GEMMA_CATALOG[1],
      id: 'gemma-5-12b-q4_k_m',
      displayName: 'Gemma 5 12B (Q4_K_M)',
      generation: 5,
      fileName: 'gemma-5-12b-it-Q4_K_M.gguf',
      isLiveDiscovered: true,
    },
  ];

  const assessments = assessModelUpdates(catalog, installed);
  assert.equal(assessments[0].status, 'revision-update');
  assert.equal(assessments[1].status, 'new-generation');
});

test('security validators allow trusted HTTPS GGUF URLs and block traversal or untrusted hosts', () => {
  assert.equal(
    isTrustedDownloadUrl('https://huggingface.co/unsloth/gemma-4-E4B-it-GGUF/resolve/main/gemma-4-E4B-it-Q4_K_M.gguf'),
    true
  );
  assert.equal(isTrustedDownloadUrl('http://huggingface.co/test.gguf'), false);
  assert.equal(isTrustedDownloadUrl('https://evil.example.com/gemma-4.gguf'), false);

  assert.equal(isSafeGgufFileName('gemma-4-E4B-it-Q4_K_M.gguf'), true);
  assert.equal(isSafeGgufFileName('../escape.gguf'), false);
  assert.equal(isSafeGgufFileName('script.sh'), false);
});

test('isNewerLlamaEngineTag compares bXXXX build numbers accurately', () => {
  assert.equal(isNewerLlamaEngineTag('b5120', 'b5488'), true);
  assert.equal(isNewerLlamaEngineTag('b5488', 'b5488'), false);
  assert.equal(isNewerLlamaEngineTag('b5488', 'b5120'), false);
  assert.equal(isNewerLlamaEngineTag(null, 'b5488'), true);
});

test('pickLatestLlamaBinaryRelease skips non-binary tags and selects macOS/Linux binary build', () => {
  const picked = pickLatestLlamaBinaryRelease([
    { tag_name: 'v1.2.0', assets: [] },
    {
      tag_name: 'b13636',
      published_at: '2026-12-20T00:00:00Z',
      html_url: 'https://github.com/ggml-org/llama.cpp/releases/tag/b13636',
      assets: [
        {
          name: 'llama-b13636-bin-macos-arm64.tar.gz',
          browser_download_url: 'https://github.com/ggml-org/llama.cpp/releases/download/b13636/llama-b13636-bin-macos-arm64.tar.gz',
        },
        {
          name: 'llama-b13636-bin-ubuntu-x64.tar.gz',
          browser_download_url: 'https://github.com/ggml-org/llama.cpp/releases/download/b13636/llama-b13636-bin-ubuntu-x64.tar.gz',
        },
      ],
    },
  ]);

  assert.ok(picked);
  assert.equal(picked.tag, 'b13636');
  assert.match(picked.macArm64DownloadUrl ?? '', /macos-arm64\.tar\.gz$/);
  assert.match(picked.linuxX64DownloadUrl ?? '', /ubuntu-x64\.tar\.gz$/);
});
