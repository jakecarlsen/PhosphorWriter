import type { PageSetupConfig } from '../types/editor';
import { DPI, getPaperDimensionsIn, normalizePageSetup } from './pageSetupLogic';

export interface MeasuredBlock {
  top: number;
  height: number;
  isManualBreak: boolean;
}

export interface AutoPageBreakMarker {
  yPx: number;
  pageNumber: number;
}

export interface PaginationSummary {
  totalPages: number;
  contentHeightPx: number;
  autoBreaks: AutoPageBreakMarker[];
  manualBreakPages: number[];
  manualBreakCount: number;
}

/**
 * Computes live Paged View pagination from measured top-level ProseMirror block geometry
 * and the active Page Setup (paper height minus top/bottom margins).
 * Manual page breaks always start a new page and reset the page-height accumulator.
 */
export function computePaginationLayout(
  blocks: MeasuredBlock[],
  pageSetup: PageSetupConfig
): PaginationSummary {
  const norm = normalizePageSetup(pageSetup);
  const { heightIn } = getPaperDimensionsIn(norm.paperSize, norm.orientation);
  const contentHeightPx = Math.max(
    180,
    Math.round((heightIn - norm.marginTop - norm.marginBottom) * DPI)
  );

  let pageNumber = 1;
  let pageStartY: number | null = null;
  const autoBreaks: AutoPageBreakMarker[] = [];
  const manualBreakPages: number[] = [];

  for (const block of blocks) {
    if (block.isManualBreak) {
      pageNumber += 1;
      manualBreakPages.push(pageNumber);
      pageStartY = null;
      continue;
    }

    const blockTop = Math.max(0, block.top);
    const blockHeight = Math.max(0, block.height);
    const blockBottom = blockTop + blockHeight;

    if (pageStartY === null) {
      pageStartY = blockTop;
    } else if (blockBottom - pageStartY > contentHeightPx) {
      pageNumber += 1;
      const breakY = Math.min(blockTop, pageStartY + contentHeightPx);
      autoBreaks.push({
        yPx: Math.max(0, Math.round(breakY)),
        pageNumber,
      });
      pageStartY = blockTop;
    }

    // Handle a single very tall block (e.g., long table or wall of prose) spanning multiple pages
    while (pageStartY !== null && blockBottom - pageStartY > contentHeightPx) {
      pageNumber += 1;
      const nextBreakY: number = pageStartY + contentHeightPx;
      autoBreaks.push({
        yPx: Math.max(0, Math.round(nextBreakY)),
        pageNumber,
      });
      pageStartY = nextBreakY;
    }
  }

  return {
    totalPages: pageNumber,
    contentHeightPx,
    autoBreaks,
    manualBreakPages,
    manualBreakCount: manualBreakPages.length,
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
