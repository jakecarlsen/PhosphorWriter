import type { EditorFontChoice, HeadingLevel, PageSetupConfig } from '../types/editor';
import { DPI, getPageLayoutPx, getPaperDimensionsIn, normalizePageSetup } from './pageSetupLogic';

/** Visual desk gap (px) separating consecutive physical pages in Paged View */
export const PAGE_GAP_PX = 28;

export interface FlowMeasuredBlock {
  /** ProseMirror document offset of this top-level block */
  pos: number;
  /** ProseMirror nodeSize of this top-level block */
  nodeSize: number;
  /** Intrinsic rendered border-box height (px), excluding external page-break widgets */
  height: number;
  /** Computed CSS margin-top (px) */
  marginTop: number;
  /** Computed CSS margin-bottom (px) */
  marginBottom: number;
  /** True if this block is a manual PageBreak atom node */
  isManualBreak: boolean;
}

export interface AutoPageBreakSpec {
  /** ProseMirror document position directly before the overflowing block */
  pos: number;
  prevPage: number;
  nextPage: number;
  /** Sheet whitespace above the desk gap: remaining content height on prevPage + marginBottomPx - prevMarginBottom */
  beforeSpacerPx: number;
  /** Sheet whitespace below the desk gap: marginTopPx - nextBlockMarginTop */
  afterSpacerPx: number;
}

export interface ManualPageBreakSpec {
  pos: number;
  nodeSize: number;
  prevPage: number;
  nextPage: number;
  beforeSpacerPx: number;
  afterSpacerPx: number;
}

export interface PaginationPlan {
  totalPages: number;
  pageHeightPx: number;
  contentHeightPx: number;
  marginTopPx: number;
  marginBottomPx: number;
  pageGapPx: number;
  /** Exact min-height in px for the .pw-print-sheet container so the final page ends at a full sheet edge */
  totalSheetHeightPx: number;
  autoBreaks: AutoPageBreakSpec[];
  manualBreaks: ManualPageBreakSpec[];
  manualBreakCount: number;
}

/**
 * Computes deterministic, margin-accurate Paged View pagination from intrinsic block heights
 * and CSS vertical margins. Because intrinsic block heights do not include injected page-break
 * spacer decorations, this calculation is 100% feedback-loop-free and ensures every page respects
 * the exact paper height, top margin, and bottom margin from Page Setup.
 */
export function computeMarginAwarePagination(
  blocks: FlowMeasuredBlock[],
  pageSetup: PageSetupConfig
): PaginationPlan {
  const layout = getPageLayoutPx(pageSetup);
  const pageHeightPx = layout.minHeightPx;
  const marginTopPx = layout.paddingTopPx;
  const marginBottomPx = layout.paddingBottomPx;
  const contentHeightPx = Math.max(180, pageHeightPx - marginTopPx - marginBottomPx);

  let pageNumber = 1;
  let usedHeightPx = 0;
  let prevMarginBottom = 0;
  let hasContentOnPage = false;

  const autoBreaks: AutoPageBreakSpec[] = [];
  const manualBreaks: ManualPageBreakSpec[] = [];

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];

    if (block.isManualBreak) {
      const remainingContentPx = Math.max(0, contentHeightPx - usedHeightPx);
      const beforeSpacerPx = Math.max(
        0,
        Math.round(remainingContentPx + marginBottomPx - prevMarginBottom)
      );
      const nextBlock = blocks[i + 1];
      const nextMarginTop = nextBlock && !nextBlock.isManualBreak ? Math.max(0, nextBlock.marginTop) : 0;
      const afterSpacerPx = Math.max(0, Math.round(marginTopPx - nextMarginTop));

      manualBreaks.push({
        pos: block.pos,
        nodeSize: block.nodeSize,
        prevPage: pageNumber,
        nextPage: pageNumber + 1,
        beforeSpacerPx,
        afterSpacerPx,
      });

      pageNumber += 1;
      usedHeightPx = 0;
      prevMarginBottom = 0;
      hasContentOnPage = false;
      continue;
    }

    const blockHeight = Math.max(0, block.height);
    const blockMarginTop = Math.max(0, block.marginTop);
    const blockMarginBottom = Math.max(0, block.marginBottom);
    const gapFromPrev = hasContentOnPage ? Math.max(prevMarginBottom, blockMarginTop) : 0;
    const projectedUsed = usedHeightPx + gapFromPrev + blockHeight;

    if (hasContentOnPage && projectedUsed > contentHeightPx) {
      const remainingContentPx = Math.max(0, contentHeightPx - usedHeightPx);
      const beforeSpacerPx = Math.max(
        0,
        Math.round(remainingContentPx + marginBottomPx - prevMarginBottom)
      );
      const afterSpacerPx = Math.max(0, Math.round(marginTopPx - blockMarginTop));

      autoBreaks.push({
        pos: block.pos,
        prevPage: pageNumber,
        nextPage: pageNumber + 1,
        beforeSpacerPx,
        afterSpacerPx,
      });

      pageNumber += 1;
      usedHeightPx = blockHeight;
      prevMarginBottom = blockMarginBottom;
      hasContentOnPage = true;
    } else {
      usedHeightPx = projectedUsed;
      prevMarginBottom = blockMarginBottom;
      hasContentOnPage = true;
    }

    // Account for an unusually tall single block (e.g. a multi-page table or giant paragraph)
    while (usedHeightPx > contentHeightPx) {
      pageNumber += 1;
      usedHeightPx -= contentHeightPx;
    }
  }

  const totalSheetHeightPx =
    pageNumber * pageHeightPx + Math.max(0, pageNumber - 1) * PAGE_GAP_PX;

  return {
    totalPages: pageNumber,
    pageHeightPx,
    contentHeightPx,
    marginTopPx,
    marginBottomPx,
    pageGapPx: PAGE_GAP_PX,
    totalSheetHeightPx,
    autoBreaks,
    manualBreaks,
    manualBreakCount: manualBreaks.length,
  };
}

/**
 * Returns the 1-based page number containing `cursorPos` for a computed PaginationPlan.
 */
export function getPageNumberForCursor(plan: PaginationPlan | null, cursorPos: number): number {
  if (!plan || plan.totalPages <= 1) return 1;
  let page = 1;
  for (const ab of plan.autoBreaks) {
    if (ab.pos <= cursorPos) page += 1;
  }
  for (const mb of plan.manualBreaks) {
    if (mb.pos < cursorPos) page += 1;
  }
  return Math.max(1, Math.min(plan.totalPages, page));
}

export interface EstimatedDocBlock {
  type:
    | 'paragraph'
    | 'heading'
    | 'blockquote'
    | 'list'
    | 'table'
    | 'image'
    | 'hr'
    | 'pageBreak';
  textLength?: number;
  headingLevel?: HeadingLevel;
  lineHeight?: number | null;
  spaceBeforePt?: number | null;
  spaceAfterPt?: number | null;
  itemCount?: number;
  rowCount?: number;
  widthPercent?: number;
  pos?: number;
}

/**
 * Estimates page count (and optional cursor page) purely from document structure and active
 * Page Setup (paper size, orientation, left/right/top/bottom margins, font) so Pageless View
 * keeps an accurate, setup-aware page count in the bottom metrics bar.
 */
export function estimatePaginationForSetup(
  blocks: EstimatedDocBlock[],
  pageSetup: PageSetupConfig,
  fontChoice: EditorFontChoice = 'mono',
  cursorPos?: number
): { totalPages: number; currentPage: number; manualBreakCount: number } {
  const norm = normalizePageSetup(pageSetup);
  const { widthIn, heightIn } = getPaperDimensionsIn(norm.paperSize, norm.orientation);
  const contentWidthPx = Math.max(180, (widthIn - norm.marginLeft - norm.marginRight) * DPI);
  const contentHeightPx = Math.max(180, (heightIn - norm.marginTop - norm.marginBottom) * DPI);

  // Calibrated to PhosphorWrite's .pw-editor-content typography (16.5px base, 1.75 line-height)
  const avgCharWidthPx = fontChoice === 'mono' || fontChoice === 'crt' ? 9.9 : 8.2;
  const bodyLineHeightPx = 16.5 * 1.75; // 28.875px

  let pageNumber = 1;
  let currentPage = 1;
  let usedHeightPx = 0;
  let manualBreakCount = 0;

  for (const block of blocks) {
    if (block.type === 'pageBreak') {
      manualBreakCount += 1;
      pageNumber += 1;
      usedHeightPx = 0;
      if (typeof cursorPos === 'number' && typeof block.pos === 'number' && block.pos < cursorPos) {
        currentPage = pageNumber;
      }
      continue;
    }

    const effectiveLineFactor =
      typeof block.lineHeight === 'number' && block.lineHeight >= 0.8 && block.lineHeight <= 4.0
        ? block.lineHeight
        : 1.75;
    const blockLineHeightPx = 16.5 * effectiveLineFactor;
    const extraMarginPx =
      (typeof block.spaceBeforePt === 'number' ? block.spaceBeforePt * (96 / 72) : 0) +
      (typeof block.spaceAfterPt === 'number' ? block.spaceAfterPt * (96 / 72) : 16);

    let blockHeightPx = blockLineHeightPx + extraMarginPx;

    if (block.type === 'heading') {
      const level = block.headingLevel ?? 1;
      const charScale =
        level === 1 ? 1.65 : level === 2 ? 1.3 : level === 3 ? 1.12 : level <= 5 ? 1.02 : 0.92;
      const charW = avgCharWidthPx * charScale;
      const baseLineH =
        level === 1 ? 42 : level === 2 ? 32 : level === 3 ? 27 : level <= 5 ? 24 : 21;
      const lineH =
        typeof block.lineHeight === 'number' ? baseLineH * (block.lineHeight / 1.35) : baseLineH;
      const marginV = level === 1 ? 16 : level === 2 ? 36 : level === 3 ? 28 : 20;
      const charsPerLine = Math.max(10, Math.floor(contentWidthPx / charW));
      const lines = Math.max(1, Math.ceil((block.textLength ?? 1) / charsPerLine));
      blockHeightPx = lines * lineH + marginV;
    } else if (block.type === 'hr') {
      blockHeightPx = 42;
    } else if (block.type === 'image') {
      const pct = Math.max(15, Math.min(100, block.widthPercent ?? 75));
      const estW = (pct / 100) * contentWidthPx;
      blockHeightPx = Math.min(contentHeightPx * 0.75, estW * 0.65) + 32;
    } else if (block.type === 'table') {
      const rows = Math.max(1, block.rowCount ?? 3);
      blockHeightPx = rows * 40 + 28;
    } else if (block.type === 'list') {
      const items = Math.max(1, block.itemCount ?? 1);
      const charsPerLine = Math.max(16, Math.floor((contentWidthPx - 28) / avgCharWidthPx));
      const avgCharsPerItem = Math.max(1, Math.ceil((block.textLength ?? items * 20) / items));
      const linesPerItem = Math.max(1, Math.ceil(avgCharsPerItem / charsPerLine));
      blockHeightPx = items * (linesPerItem * bodyLineHeightPx + 6) + 16;
    } else if (block.type === 'blockquote') {
      const charsPerLine = Math.max(16, Math.floor((contentWidthPx - 36) / avgCharWidthPx));
      const lines = Math.max(1, Math.ceil((block.textLength ?? 1) / charsPerLine));
      blockHeightPx = lines * blockLineHeightPx + 36;
    } else {
      const charsPerLine = Math.max(18, Math.floor(contentWidthPx / avgCharWidthPx));
      const lines = Math.max(1, Math.ceil((block.textLength ?? 0) / charsPerLine));
      blockHeightPx = lines * blockLineHeightPx + extraMarginPx;
    }

    if (usedHeightPx > 0 && usedHeightPx + blockHeightPx > contentHeightPx) {
      pageNumber += 1;
      usedHeightPx = blockHeightPx;
    } else {
      usedHeightPx += blockHeightPx;
    }

    if (typeof cursorPos === 'number' && typeof block.pos === 'number' && block.pos <= cursorPos) {
      currentPage = pageNumber;
    }

    while (usedHeightPx > contentHeightPx) {
      pageNumber += 1;
      usedHeightPx -= contentHeightPx;
    }
  }

  return {
    totalPages: pageNumber,
    currentPage: Math.max(1, Math.min(pageNumber, currentPage)),
    manualBreakCount,
  };
}

/**
 * Normalizes clipboard/external HTML pasted from Microsoft Word, Google Docs, LibreOffice Writer,
 * or Scrivener so inline CSS page-break properties (`page-break-before: always`, `break-before: page`,
 * Word `<br clear="all" style="page-break-before:always">`, etc.) convert cleanly into
 * PhosphorWrite `<div data-type="page-break"></div>` blocks without losing heading or paragraph text.
 */
export function normalizeExternalPageBreaksHtml(html: string): string {
  if (!html) return html;

  let out = html;

  // 1. Word/Google Docs standalone <br> or <hr> page break markers
  out = out.replace(
    /<(?:br|hr)\b[^>]*style\s*=\s*["'][^"']*(?:page-)?break-(?:before|after)\s*:\s*(?:always|page)\b[^"']*["'][^>]*\/?>/gi,
    '<div data-type="page-break"></div>'
  );

  // 2. Headings or paragraphs with inline `page-break-before: always` or `break-before: page`
  //    (how Word, LibreOffice, and Google Docs mark chapter starts when copying/pasting)
  out = out.replace(
    /<(h[1-6]|p)\b([^>]*\bstyle\s*=\s*["'][^"']*(?:page-)?break-before\s*:\s*(?:always|page)\b[^"']*["'][^>]*)>/gi,
    (_full, tag: string, attrs: string) => {
      const cleanedAttrs = attrs.replace(
        /(?:page-)?break-before\s*:\s*(?:always|page)\s*;?/gi,
        ''
      );
      return `<div data-type="page-break"></div><${tag}${cleanedAttrs}>`;
    }
  );

  // 3. Headings or paragraphs with inline `page-break-after: always` or `break-after: page`
  out = out.replace(
    /<(h[1-6]|p)\b([^>]*\bstyle\s*=\s*["'][^"']*(?:page-)?break-after\s*:\s*(?:always|page)\b[^"']*["'][^>]*)>([\s\S]*?)<\/\1>/gi,
    (_full, tag: string, attrs: string, inner: string) => {
      const cleanedAttrs = attrs.replace(
        /(?:page-)?break-after\s*:\s*(?:always|page)\s*;?/gi,
        ''
      );
      return `<${tag}${cleanedAttrs}>${inner}</${tag}><div data-type="page-break"></div>`;
    }
  );

  return out;
}
