import type { HeadingLevel, LineSpacingConfig, ParagraphTextStyle } from '../types/editor';

export const DEFAULT_LINE_SPACING: LineSpacingConfig = {
  lineHeight: null,
  spaceBeforePt: null,
  spaceAfterPt: null,
};

export interface LineSpacingPreset {
  id: string;
  label: string;
  shortLabel: string;
  value: number;
}

export const LINE_SPACING_PRESETS: LineSpacingPreset[] = [
  { id: 'single', label: 'Single', shortLabel: '1.0', value: 1.0 },
  { id: '1.15', label: '1.15', shortLabel: '1.15', value: 1.15 },
  { id: '1.5', label: '1.5', shortLabel: '1.5', value: 1.5 },
  { id: 'double', label: 'Double', shortLabel: '2.0', value: 2.0 },
];

export const ALL_HEADING_LEVELS: HeadingLevel[] = [1, 2, 3, 4, 5, 6, 7, 8];

export const VALID_PARAGRAPH_TEXT_STYLES: ReadonlySet<ParagraphTextStyle> = new Set([
  'body',
  'title',
  'subtitle',
  'lead',
  'caption',
  'footnote',
  'callout',
  'epigraph',
]);

export function clampHeadingLevel(raw: unknown): HeadingLevel {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n) || n < 1) return 1;
  if (n > 8) return 8;
  return n as HeadingLevel;
}

export function normalizeParagraphTextStyle(raw: unknown): ParagraphTextStyle {
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase() as ParagraphTextStyle;
    if (VALID_PARAGRAPH_TEXT_STYLES.has(clean)) {
      return clean;
    }
  }
  return 'body';
}

export function clampLineHeight(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number.parseFloat(String(raw));
  if (!Number.isFinite(n) || n <= 0) return null;
  const clamped = Math.max(0.8, Math.min(4.0, n));
  return Math.round(clamped * 100) / 100;
}

export function clampSpacingPt(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number.parseFloat(String(raw));
  if (!Number.isFinite(n) || n < 0) return null;
  const clamped = Math.max(0, Math.min(72, n));
  return Math.round(clamped * 10) / 10;
}

export function normalizeLineSpacing(
  raw?: Partial<LineSpacingConfig> | null
): LineSpacingConfig {
  return {
    lineHeight: clampLineHeight(raw?.lineHeight),
    spaceBeforePt: clampSpacingPt(raw?.spaceBeforePt),
    spaceAfterPt: clampSpacingPt(raw?.spaceAfterPt),
  };
}

export function hasCustomSpacing(config?: Partial<LineSpacingConfig> | null): boolean {
  const norm = normalizeLineSpacing(config);
  return norm.lineHeight !== null || norm.spaceBeforePt !== null || norm.spaceAfterPt !== null;
}

export function buildSpacingInlineStyle(config?: Partial<LineSpacingConfig> | null): string {
  const norm = normalizeLineSpacing(config);
  const parts: string[] = [];
  if (norm.lineHeight !== null) {
    parts.push(`line-height: ${norm.lineHeight}`);
  }
  if (norm.spaceBeforePt !== null) {
    parts.push(`margin-top: ${norm.spaceBeforePt}pt`);
  }
  if (norm.spaceAfterPt !== null) {
    parts.push(`margin-bottom: ${norm.spaceAfterPt}pt`);
  }
  return parts.join('; ');
}

export function parseSpacingFromHtmlAttrs(attrText: string): LineSpacingConfig {
  const getAttr = (name: string): string | null => {
    const m = attrText.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
    return m ? (m[1] ?? m[2] ?? null) : null;
  };

  let lineHeight = clampLineHeight(getAttr('data-line-height'));
  let spaceBeforePt = clampSpacingPt(getAttr('data-space-before'));
  let spaceAfterPt = clampSpacingPt(getAttr('data-space-after'));

  const styleVal = getAttr('style') || '';
  if (lineHeight === null) {
    const lhMatch = styleVal.match(/line-height\s*:\s*([0-9.]+)/i);
    if (lhMatch) {
      // Only treat unitless multipliers (0.8..4.0) as line-height factors
      const rawVal = Number.parseFloat(lhMatch[1]);
      if (rawVal >= 0.8 && rawVal <= 4.0) {
        lineHeight = clampLineHeight(rawVal);
      }
    }
  }
  if (spaceBeforePt === null) {
    const mtMatch = styleVal.match(/margin-top\s*:\s*([0-9.]+)pt/i);
    if (mtMatch) spaceBeforePt = clampSpacingPt(mtMatch[1]);
  }
  if (spaceAfterPt === null) {
    const mbMatch = styleVal.match(/margin-bottom\s*:\s*([0-9.]+)pt/i);
    if (mbMatch) spaceAfterPt = clampSpacingPt(mbMatch[1]);
  }

  return { lineHeight, spaceBeforePt, spaceAfterPt };
}

export function getLineSpacingLabel(lineHeight: number | null): string {
  if (lineHeight === null) return 'Default';
  const preset = LINE_SPACING_PRESETS.find((p) => Math.abs(p.value - lineHeight) < 0.005);
  if (preset) return preset.label;
  return `${lineHeight}×`;
}

export function getLineSpacingBadgeText(config: LineSpacingConfig): string | null {
  const norm = normalizeLineSpacing(config);
  if (norm.lineHeight !== null) {
    const preset = LINE_SPACING_PRESETS.find((p) => Math.abs(p.value - norm.lineHeight!) < 0.005);
    return preset ? preset.shortLabel : String(norm.lineHeight);
  }
  if (norm.spaceBeforePt !== null || norm.spaceAfterPt !== null) {
    return 'pt';
  }
  return null;
}

export function formatSpacingSummary(config: LineSpacingConfig): string {
  const norm = normalizeLineSpacing(config);
  const parts: string[] = [];
  if (norm.lineHeight !== null) {
    const label = getLineSpacingLabel(norm.lineHeight);
    parts.push(
      label === 'Single' || label === 'Double'
        ? `${label} (${norm.lineHeight.toFixed(1)})`
        : `${norm.lineHeight}×`
    );
  }
  if (norm.spaceBeforePt !== null) {
    parts.push(`+${norm.spaceBeforePt}pt before`);
  }
  if (norm.spaceAfterPt !== null) {
    parts.push(`+${norm.spaceAfterPt}pt after`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'Theme default';
}
