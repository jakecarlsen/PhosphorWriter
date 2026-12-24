import type { InstalledLocalModel } from '../types/editor';

export type ModelSlotRecommendation = 'proofread' | 'rewrite';

export interface GemmaCatalogEntry {
  id: string;
  displayName: string;
  family: 'gemma';
  /** Major generation number, e.g. 4, 5, 6, 7 */
  generation: number;
  /** Parameter size tag, e.g. 'e4b', '4b', '12b', '26b' */
  parameterLabel: string;
  /** Numeric approximate parameter billions for RAM estimation */
  parameterBillions: number;
  quantization: string;
  slot: ModelSlotRecommendation;
  repoId: string;
  fileName: string;
  downloadUrl: string;
  sizeBytes: number;
  revision: string;
  lastModified: string;
  notes: string;
  isLiveDiscovered?: boolean;
}

export interface EngineReleaseInfo {
  tag: string;
  publishedAt: string;
  releaseUrl: string;
  macArm64DownloadUrl?: string;
  linuxX64DownloadUrl?: string;
}

export interface GemmaCatalogResponse {
  checkedAt: number;
  source: 'live' | 'curated-fallback';
  models: GemmaCatalogEntry[];
  latestGenerationFound: number;
  engineRelease: EngineReleaseInfo | null;
  warning?: string;
}

export interface ModelUpdateAssessment {
  entry: GemmaCatalogEntry;
  status: 'up-to-date' | 'revision-update' | 'new-generation' | 'not-installed';
  installedMatch?: InstalledLocalModel;
  reason: string;
}

const TRUSTED_DOWNLOAD_HOSTS = new Set([
  'huggingface.co',
  'cdn-lfs.hf.co',
  'cdn-lfs-us-1.hf.co',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

/**
 * Curated reliable baseline catalog for Gemma 4 (fast 4B proofreader + deep 12B rewriter)
 * used both as immediate recommendations and as offline fallback if Hugging Face is unreachable.
 */
export const CURATED_GEMMA_CATALOG: GemmaCatalogEntry[] = [
  {
    id: 'gemma-4-e4b-q4_k_m',
    displayName: 'Gemma 4 E4B (Q4_K_M)',
    family: 'gemma',
    generation: 4,
    parameterLabel: 'E4B',
    parameterBillions: 4,
    quantization: 'Q4_K_M',
    slot: 'proofread',
    repoId: 'unsloth/gemma-4-E4B-it-GGUF',
    fileName: 'gemma-4-E4B-it-Q4_K_M.gguf',
    downloadUrl:
      'https://huggingface.co/unsloth/gemma-4-E4B-it-GGUF/resolve/main/gemma-4-E4B-it-Q4_K_M.gguf',
    sizeBytes: 4_977_171_584,
    revision: 'main-2026-04',
    lastModified: '2026-04-02T00:00:00Z',
    notes: 'Fast real-time spelling & grammar proofreader (~5.0 GB on disk, ideal for 16–18 GB Macs).',
  },
  {
    id: 'gemma-4-12b-q4_k_m',
    displayName: 'Gemma 4 12B (Q4_K_M)',
    family: 'gemma',
    generation: 4,
    parameterLabel: '12B',
    parameterBillions: 12,
    quantization: 'Q4_K_M',
    slot: 'rewrite',
    repoId: 'unsloth/gemma-4-12b-it-GGUF',
    fileName: 'gemma-4-12b-it-Q4_K_M.gguf',
    downloadUrl:
      'https://huggingface.co/unsloth/gemma-4-12b-it-GGUF/resolve/main/gemma-4-12b-it-Q4_K_M.gguf',
    sizeBytes: 7_121_861_440,
    revision: 'main-2026-04',
    lastModified: '2026-04-02T00:00:00Z',
    notes: 'High-craft prose rewriting & editorial feedback (~7.1 GB on disk, auto-swaps cleanly on 16–18 GB Macs).',
  },
  {
    id: 'gemma-4-e2b-q4_k_m',
    displayName: 'Gemma 4 E2B (Q4_K_M)',
    family: 'gemma',
    generation: 4,
    parameterLabel: 'E2B',
    parameterBillions: 2,
    quantization: 'Q4_K_M',
    slot: 'proofread',
    repoId: 'unsloth/gemma-4-E2B-it-GGUF',
    fileName: 'gemma-4-E2B-it-Q4_K_M.gguf',
    downloadUrl:
      'https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF/resolve/main/gemma-4-E2B-it-Q4_K_M.gguf',
    sizeBytes: 3_106_738_272,
    revision: 'main-2026-04',
    lastModified: '2026-04-02T00:00:00Z',
    notes: 'Ultra-light battery-friendly proofreader (~3.1 GB on disk).',
  },
];

/**
 * Extracts Gemma major generation (4, 5, 6, 7, ...) from a repo id or filename.
 * Returns null if the identifier is not a Gemma 4+ model.
 */
export function parseGemmaGeneration(identifier: string): number | null {
  const match = identifier.match(/gemma[-_\s]?(\d+)(?:\b|[-_.\s])/i);
  if (!match) return null;
  const gen = Number.parseInt(match[1], 10);
  if (!Number.isFinite(gen) || gen < 4 || gen > 99) return null;
  return gen;
}

/**
 * Extracts parameter size label (e.g. "E4B", "4B", "12B", "27B") and numeric billions.
 */
export function parseParameterSize(
  identifier: string
): { label: string; billions: number } | null {
  const match = identifier.match(/(?:^|[-_\s/])(e?\d+(?:\.\d+)?b)(?:$|[-_.\s])/i);
  if (!match) return null;
  const rawLabel = match[1].toUpperCase();
  const numMatch = rawLabel.match(/(\d+(?:\.\d+)?)/);
  if (!numMatch) return null;
  const billions = Number.parseFloat(numMatch[1]);
  if (!Number.isFinite(billions) || billions <= 0) return null;
  return { label: rawLabel, billions };
}

/**
 * Recommends whether a local Gemma model belongs in the fast Proofread slot (<= 6B)
 * or the deep Rewrite slot (> 6B).
 */
export function recommendModelSlot(parameterBillions: number): ModelSlotRecommendation {
  return parameterBillions <= 6 ? 'proofread' : 'rewrite';
}

/**
 * Validates that a model or engine download URL uses HTTPS on a trusted host
 * (Hugging Face or GitHub Releases) to prevent SSRF or untrusted binary downloads.
 */
export function isTrustedDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return TRUSTED_DOWNLOAD_HOSTS.has(host) || host.endsWith('.huggingface.co');
  } catch {
    return false;
  }
}

/**
 * Validates a GGUF filename to block directory traversal or non-GGUF writes.
 */
export function isSafeGgufFileName(fileName: string): boolean {
  if (!fileName || fileName.length > 180) return false;
  if (fileName.includes('/') || fileName.includes('\\') || fileName.includes('..')) {
    return false;
  }
  return /^[A-Za-z0-9._-]+\.gguf$/i.test(fileName);
}

export interface HuggingFaceRepoLike {
  id?: string;
  sha?: string;
  lastModified?: string;
  downloads?: number;
  siblings?: Array<{ rfilename?: string; size?: number }>;
}

/**
 * Parses raw Hugging Face model search items into clean Gemma 4, 5, 6, 7+ GGUF catalog entries,
 * preferring Q4_K_M instruct/it quantizations for 16-18GB Apple Silicon & Linux laptops.
 */
export function parseHuggingFaceGemmaRepos(
  repos: HuggingFaceRepoLike[]
): GemmaCatalogEntry[] {
  const preferredQuants = ['Q4_K_M', 'IQ4_XS', 'Q5_K_M', 'Q4_K_S', 'Q8_0'];
  const byKey = new Map<string, GemmaCatalogEntry>();

  for (const repo of repos) {
    const repoId = (repo.id ?? '').trim();
    if (!repoId || !/gguf/i.test(repoId)) continue;
    // Skip vision-only / embedding / base-only non-instruct variants when obvious
    if (/embed|rerank|mmproj/i.test(repoId)) continue;

    const generation = parseGemmaGeneration(repoId);
    if (!generation) continue;

    const paramInfo = parseParameterSize(repoId);
    if (!paramInfo) continue;
    // Skip huge > 32B models that exceed typical laptop unified memory
    if (paramInfo.billions > 32) continue;

    const siblings = Array.isArray(repo.siblings) ? repo.siblings : [];
    const ggufFiles = siblings
      .map((s) => ({
        name: (s.rfilename ?? '').trim(),
        size: typeof s.size === 'number' ? s.size : 0,
      }))
      .filter((f) => isSafeGgufFileName(f.name) && !/mmproj/i.test(f.name));

    let chosenFile: { name: string; size: number } | undefined;
    let chosenQuant = 'Q4_K_M';

    for (const q of preferredQuants) {
      const match = ggufFiles.find((f) => f.name.toUpperCase().includes(q));
      if (match) {
        chosenFile = match;
        chosenQuant = q;
        break;
      }
    }

    if (!chosenFile && ggufFiles.length > 0) {
      chosenFile = ggufFiles[0];
      const qMatch = chosenFile.name.match(/(I?Q\d(?:_[A-Z0-9]+)*)/i);
      chosenQuant = qMatch ? qMatch[1].toUpperCase() : 'GGUF';
    }

    if (!chosenFile) {
      // Synthesize canonical Q4_K_M filename if siblings list wasn't returned in lightweight search
      const baseSlug = repoId.split('/').pop()?.replace(/-GGUF$/i, '') ?? `gemma-${generation}-${paramInfo.label}-it`;
      const synthName = `${baseSlug}-Q4_K_M.gguf`;
      if (!isSafeGgufFileName(synthName)) continue;
      chosenFile = {
        name: synthName,
        size: Math.round(paramInfo.billions * 640_000_000),
      };
      chosenQuant = 'Q4_K_M';
    }

    const slot = recommendModelSlot(paramInfo.billions);
    const dedupeKey = `gemma-${generation}-${paramInfo.label.toLowerCase()}`;
    const downloadUrl = `https://huggingface.co/${repoId}/resolve/main/${chosenFile.name}`;
    if (!isTrustedDownloadUrl(downloadUrl)) continue;

    const candidate: GemmaCatalogEntry = {
      id: `${dedupeKey}-${chosenQuant.toLowerCase()}`,
      displayName: `Gemma ${generation} ${paramInfo.label} (${chosenQuant})`,
      family: 'gemma',
      generation,
      parameterLabel: paramInfo.label,
      parameterBillions: paramInfo.billions,
      quantization: chosenQuant,
      slot,
      repoId,
      fileName: chosenFile.name,
      downloadUrl,
      sizeBytes: chosenFile.size > 0 ? chosenFile.size : Math.round(paramInfo.billions * 640_000_000),
      revision: (repo.sha || repo.lastModified || 'main').slice(0, 16),
      lastModified: repo.lastModified || new Date().toISOString(),
      notes:
        slot === 'proofread'
          ? `Fast Gemma ${generation} proofreader (${paramInfo.label} · ${chosenQuant}).`
          : `Deep Gemma ${generation} rewriter (${paramInfo.label} · ${chosenQuant}).`,
      isLiveDiscovered: true,
    };

    // Prefer official / unsloth / ggml-org / bartowski repos over random mirrors
    const existing = byKey.get(dedupeKey);
    const trustRank = (id: string) => {
      const owner = id.split('/')[0]?.toLowerCase() ?? '';
      if (owner === 'google') return 4;
      if (owner === 'ggml-org') return 3;
      if (owner === 'unsloth') return 2;
      if (owner === 'bartowski') return 1;
      return 0;
    };

    if (!existing || trustRank(candidate.repoId) > trustRank(existing.repoId)) {
      byKey.set(dedupeKey, candidate);
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    if (b.generation !== a.generation) return b.generation - a.generation;
    return a.parameterBillions - b.parameterBillions;
  });
}

/**
 * Compares discovered catalog entries against currently installed local models to identify:
 * - 'new-generation': e.g. Gemma 5 / 6 / 7 available when user currently runs Gemma 4
 * - 'revision-update': same Gemma generation & size, but newer weights/quant revision on Hugging Face
 * - 'up-to-date': already installed at the latest revision
 * - 'not-installed': available to download
 */
export function assessModelUpdates(
  catalog: GemmaCatalogEntry[],
  installed: InstalledLocalModel[]
): ModelUpdateAssessment[] {
  const highestInstalledGen = installed.reduce((max, item) => {
    const gen = item.generation ?? parseGemmaGeneration(item.fileName) ?? 0;
    return Math.max(max, gen);
  }, 0);

  return catalog.map((entry) => {
    const exactMatch = installed.find((m) => {
      if (m.fileName.toLowerCase() === entry.fileName.toLowerCase()) return true;
      const mGen = m.generation ?? parseGemmaGeneration(m.fileName);
      const mParam = m.parameterLabel ?? parseParameterSize(m.fileName)?.label;
      return (
        mGen === entry.generation &&
        Boolean(mParam) &&
        mParam?.toLowerCase() === entry.parameterLabel.toLowerCase()
      );
    });

    if (exactMatch) {
      if (
        exactMatch.revision &&
        entry.revision &&
        exactMatch.revision !== entry.revision &&
        entry.isLiveDiscovered
      ) {
        return {
          entry,
          status: 'revision-update',
          installedMatch: exactMatch,
          reason: `Updated Gemma ${entry.generation} weights available (${entry.revision})`,
        };
      }
      return {
        entry,
        status: 'up-to-date',
        installedMatch: exactMatch,
        reason: 'Installed & up to date',
      };
    }

    if (highestInstalledGen > 0 && entry.generation > highestInstalledGen) {
      return {
        entry,
        status: 'new-generation',
        reason: `New major generation: Gemma ${entry.generation} (newer than your Gemma ${highestInstalledGen})`,
      };
    }

    return {
      entry,
      status: 'not-installed',
      reason: `Ready to download (${formatModelSize(entry.sizeBytes)})`,
    };
  });
}

/**
 * Compares llama.cpp build tags (e.g. "b5120" vs "b5488") to check whether
 * a newer embedded llama-server binary is available for future Gemma architectures.
 */
export function isNewerLlamaEngineTag(
  installedTag: string | null | undefined,
  remoteTag: string | null | undefined
): boolean {
  if (!remoteTag) return false;
  if (!installedTag) return true;
  const parseBuildNum = (tag: string): number | null => {
    const m = tag.trim().match(/^b(\d+)$/i);
    return m ? Number.parseInt(m[1], 10) : null;
  };
  const localNum = parseBuildNum(installedTag);
  const remoteNum = parseBuildNum(remoteTag);
  if (localNum !== null && remoteNum !== null) {
    return remoteNum > localNum;
  }
  return installedTag.trim() !== remoteTag.trim();
}

export interface GitHubReleaseLike {
  tag_name?: string;
  published_at?: string;
  html_url?: string;
  assets?: Array<{ name?: string; browser_download_url?: string }>;
}

/**
 * Selects the newest ggml-org/llama.cpp release that actually contains prebuilt
 * macOS Apple Silicon or Linux x64 binaries (skipping non-binary tags like v1.2.0).
 */
export function pickLatestLlamaBinaryRelease(
  releases: GitHubReleaseLike[] | GitHubReleaseLike | null | undefined
): EngineReleaseInfo | null {
  const list = Array.isArray(releases) ? releases : releases ? [releases] : [];
  for (const rel of list) {
    if (!rel?.tag_name) continue;
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const macAsset = assets.find((a) => /macos-arm64\.(zip|tar\.gz)$/i.test(a.name ?? ''));
    const linuxAsset = assets.find((a) => /ubuntu-x64\.(zip|tar\.gz)$/i.test(a.name ?? ''));
    if (macAsset || linuxAsset) {
      return {
        tag: rel.tag_name,
        publishedAt: rel.published_at ?? '',
        releaseUrl: rel.html_url ?? 'https://github.com/ggml-org/llama.cpp/releases',
        macArm64DownloadUrl: macAsset?.browser_download_url,
        linuxX64DownloadUrl: linuxAsset?.browser_download_url,
      };
    }
  }
  return null;
}

export function formatModelSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'Unknown size';
  const gb = bytes / 1_000_000_000;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / 1_000_000;
  return `${Math.round(mb)} MB`;
}

export function extractModelDisplayNameFromPath(filePath: string): string {
  const clean = (filePath || '').trim();
  if (!clean) return 'No model selected';
  const parts = clean.split(/[\\/]/);
  return parts[parts.length - 1] || clean;
}
