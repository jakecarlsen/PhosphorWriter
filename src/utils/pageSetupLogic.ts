import type { PageOrientation, PagePaperSize, PageSetupConfig } from '../types/editor';

export const DPI = 96;

export const PAGE_SIZE_SPECS: Record<
  PagePaperSize,
  { label: string; widthIn: number; heightIn: number; jsPdfFormat: 'letter' | 'a4' | 'legal' }
> = {
  letter: { label: 'US Letter (8.5" × 11")', widthIn: 8.5, heightIn: 11, jsPdfFormat: 'letter' },
  a4: { label: 'A4 (8.27" × 11.69")', widthIn: 8.27, heightIn: 11.69, jsPdfFormat: 'a4' },
  legal: { label: 'US Legal (8.5" × 14")', widthIn: 8.5, heightIn: 14, jsPdfFormat: 'legal' },
};

export const DEFAULT_PAGE_SETUP: PageSetupConfig = {
  paperSize: 'letter',
  orientation: 'portrait',
  marginTop: 1,
  marginRight: 1,
  marginBottom: 1,
  marginLeft: 1,
  widowOrphanControl: true,
};

export const MARGIN_PRESETS: Array<{
  id: string;
  label: string;
  margins: Pick<PageSetupConfig, 'marginTop' | 'marginRight' | 'marginBottom' | 'marginLeft'>;
}> = [
  {
    id: 'standard',
    label: 'Normal (1")',
    margins: { marginTop: 1, marginRight: 1, marginBottom: 1, marginLeft: 1 },
  },
  {
    id: 'narrow',
    label: 'Narrow (0.5")',
    margins: { marginTop: 0.5, marginRight: 0.5, marginBottom: 0.5, marginLeft: 0.5 },
  },
  {
    id: 'moderate',
    label: 'Moderate (0.75" L/R)',
    margins: { marginTop: 1, marginRight: 0.75, marginBottom: 1, marginLeft: 0.75 },
  },
  {
    id: 'wide',
    label: 'Wide (1.25" L/R)',
    margins: { marginTop: 1, marginRight: 1.25, marginBottom: 1, marginLeft: 1.25 },
  },
];

function roundInch(n: number): number {
  return Math.round(n * 100) / 100;
}

export function getPaperDimensionsIn(
  paperSize: PagePaperSize,
  orientation: PageOrientation
): { widthIn: number; heightIn: number } {
  const spec = PAGE_SIZE_SPECS[paperSize] ?? PAGE_SIZE_SPECS.letter;
  if (orientation === 'landscape') {
    return { widthIn: spec.heightIn, heightIn: spec.widthIn };
  }
  return { widthIn: spec.widthIn, heightIn: spec.heightIn };
}

/**
 * Normalizes and safely clamps page setup values so margins never collapse the writable area
 * below 2.5 inches horizontally or vertically.
 */
export function normalizePageSetup(raw?: Partial<PageSetupConfig> | null): PageSetupConfig {
  const paperSize: PagePaperSize =
    raw?.paperSize === 'a4' || raw?.paperSize === 'legal' ? raw.paperSize : 'letter';
  const orientation: PageOrientation =
    raw?.orientation === 'landscape' ? 'landscape' : 'portrait';

  const { widthIn, heightIn } = getPaperDimensionsIn(paperSize, orientation);
  const minContentIn = 2.5;

  const parseMargin = (val: unknown, fallback: number): number => {
    const num = typeof val === 'number' ? val : Number(val);
    if (!Number.isFinite(num)) return fallback;
    return roundInch(Math.max(0.25, Math.min(3.5, num)));
  };

  let marginTop = parseMargin(raw?.marginTop, DEFAULT_PAGE_SETUP.marginTop);
  let marginBottom = parseMargin(raw?.marginBottom, DEFAULT_PAGE_SETUP.marginBottom);
  let marginLeft = parseMargin(raw?.marginLeft, DEFAULT_PAGE_SETUP.marginLeft);
  let marginRight = parseMargin(raw?.marginRight, DEFAULT_PAGE_SETUP.marginRight);

  // Enforce safe horizontal writable width
  const maxHorizSum = roundInch(Math.max(0.5, widthIn - minContentIn));
  if (marginLeft + marginRight > maxHorizSum) {
    const scale = maxHorizSum / (marginLeft + marginRight);
    marginLeft = roundInch(Math.max(0.25, marginLeft * scale));
    marginRight = roundInch(Math.max(0.25, maxHorizSum - marginLeft));
  }

  // Enforce safe vertical writable height
  const maxVertSum = roundInch(Math.max(0.5, heightIn - minContentIn));
  if (marginTop + marginBottom > maxVertSum) {
    const scale = maxVertSum / (marginTop + marginBottom);
    marginTop = roundInch(Math.max(0.25, marginTop * scale));
    marginBottom = roundInch(Math.max(0.25, maxVertSum - marginTop));
  }

  const widowOrphanControl = raw?.widowOrphanControl !== false;

  return {
    paperSize,
    orientation,
    marginTop,
    marginRight,
    marginBottom,
    marginLeft,
    widowOrphanControl,
  };
}

export interface PageLayoutPx {
  widthPx: number;
  minHeightPx: number;
  paddingTopPx: number;
  paddingRightPx: number;
  paddingBottomPx: number;
  paddingLeftPx: number;
  widthIn: number;
  heightIn: number;
  contentWidthIn: number;
}

export function getPageLayoutPx(setup: PageSetupConfig): PageLayoutPx {
  const norm = normalizePageSetup(setup);
  const { widthIn, heightIn } = getPaperDimensionsIn(norm.paperSize, norm.orientation);
  return {
    widthPx: Math.round(widthIn * DPI),
    minHeightPx: Math.round(heightIn * DPI),
    paddingTopPx: Math.round(norm.marginTop * DPI),
    paddingRightPx: Math.round(norm.marginRight * DPI),
    paddingBottomPx: Math.round(norm.marginBottom * DPI),
    paddingLeftPx: Math.round(norm.marginLeft * DPI),
    widthIn,
    heightIn,
    contentWidthIn: roundInch(widthIn - norm.marginLeft - norm.marginRight),
  };
}

/**
 * Generates an exact @media print @page rule matching the document's active Page Setup
 * so macOS Print / Save as PDF preserves chosen paper size, orientation, and margins.
 */
export function buildDynamicPrintCss(setup: PageSetupConfig): string {
  const norm = normalizePageSetup(setup);
  const { widthIn, heightIn } = getPaperDimensionsIn(norm.paperSize, norm.orientation);
  const minLines = norm.widowOrphanControl === false ? 1 : 2;
  return `@media print { @page { size: ${widthIn}in ${heightIn}in; margin: ${norm.marginTop}in ${norm.marginRight}in ${norm.marginBottom}in ${norm.marginLeft}in; } .pw-editor-content p, .pw-editor-content li, .pw-editor-content blockquote { orphans: ${minLines}; widows: ${minLines}; break-inside: auto; page-break-inside: auto; } .pw-editor-content h1, .pw-editor-content h2, .pw-editor-content h3, .pw-editor-content h4, .pw-editor-content h5, .pw-editor-content h6, .pw-editor-content .pw-heading { break-after: avoid; page-break-after: avoid; } }`;
}

export function formatMarginSummary(setup: PageSetupConfig): string {
  const norm = normalizePageSetup(setup);
  if (
    norm.marginTop === norm.marginBottom &&
    norm.marginTop === norm.marginLeft &&
    norm.marginTop === norm.marginRight
  ) {
    return `${norm.marginTop}" margins`;
  }
  if (norm.marginTop === norm.marginBottom && norm.marginLeft === norm.marginRight) {
    return `${norm.marginTop}" T/B · ${norm.marginLeft}" L/R`;
  }
  return `${norm.marginTop}"/${norm.marginRight}"/${norm.marginBottom}"/${norm.marginLeft}"`;
}
