import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import type {
  HeadingLevel,
  LineSpacingConfig,
  PageSetupConfig,
  ParagraphIndentConfig,
  ParagraphTextStyle,
} from '../types/editor';
import { htmlToMarkdown, sanitizeHtmlForEditor } from './documentLogic';
import {
  buildIndentInlineStyle,
  hasNonZeroIndent,
  normalizeParagraphIndent,
  parseIndentFromHtmlAttrs,
} from './indentLogic';
import {
  buildSpacingInlineStyle,
  clampHeadingLevel,
  hasCustomSpacing,
  normalizeLineSpacing,
  normalizeParagraphTextStyle,
  parseSpacingFromHtmlAttrs,
} from './spacingLogic';
import { base64ToUint8Array, uint8ArrayToBase64 } from './nativeFileBridge';
import {
  PAGE_SIZE_SPECS,
  getPaperDimensionsIn,
  normalizePageSetup,
} from './pageSetupLogic';
import { normalizeExternalPageBreaksHtml } from './paginationLogic';

export type ExportFormat = 'docx' | 'odt' | 'pdf' | 'epub' | 'md';

export interface ExportFormatMeta {
  id: ExportFormat;
  label: string;
  extension: string;
  mimeType: string;
  description: string;
}

export const EXPORT_FORMATS: ExportFormatMeta[] = [
  {
    id: 'docx',
    label: 'Microsoft Word (.docx)',
    extension: '.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    description: 'Standard Word document with headings, formatting, and lists',
  },
  {
    id: 'odt',
    label: 'LibreOffice Writer (.odt)',
    extension: '.odt',
    mimeType: 'application/vnd.oasis.opendocument.text',
    description: 'OpenDocument text format for LibreOffice & OpenOffice',
  },
  {
    id: 'pdf',
    label: 'PDF Document (.pdf)',
    extension: '.pdf',
    mimeType: 'application/pdf',
    description: 'Direct paginated vector PDF with selectable book text & page numbers',
  },
  {
    id: 'epub',
    label: 'EPUB E-Book (.epub)',
    extension: '.epub',
    mimeType: 'application/epub+zip',
    description: 'EPUB 3.0 e-book with chapters & table of contents for Apple Books / Kindle',
  },
  {
    id: 'md',
    label: 'Markdown (.md)',
    extension: '.md',
    mimeType: 'text/markdown;charset=utf-8',
    description: 'Plain-text portable Markdown file',
  },
];

export interface DocInlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
}

export interface DocTableCell {
  text: string;
  header: boolean;
}

export type DocBlock =
  | { type: 'heading'; level: HeadingLevel; runs: DocInlineRun[]; spacing?: LineSpacingConfig }
  | {
      type: 'paragraph';
      runs: DocInlineRun[];
      indent?: ParagraphIndentConfig;
      spacing?: LineSpacingConfig;
      textStyle?: ParagraphTextStyle;
    }
  | { type: 'blockquote'; runs: DocInlineRun[] }
  | { type: 'code-block'; text: string }
  | { type: 'list-item'; ordered: boolean; index: number; runs: DocInlineRun[] }
  | { type: 'table'; rows: DocTableCell[][] }
  | {
      type: 'image';
      src: string;
      alt: string;
      widthPercent: number;
      align: 'left' | 'center' | 'right';
    }
  | { type: 'page-break' }
  | { type: 'hr' };

export function sanitizeFilename(rawTitle: string): string {
  const cleaned = (rawTitle || 'document')
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'document';
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, num: string) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function parseInlineRuns(innerHtml: string): DocInlineRun[] {
  const runs: DocInlineRun[] = [];
  const state = { bold: 0, italic: 0, underline: 0, strike: 0, code: 0 };
  const tokenRegex = /(<\/?[a-z0-9]+(?:\s[^>]*)?\/?>)|([^<]+)/gi;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(innerHtml)) !== null) {
    const tag = match[1];
    const textChunk = match[2];

    if (tag) {
      const lower = tag.toLowerCase();
      if (/^<br\s*\/?>$/.test(lower)) {
        runs.push({ text: '\n' });
      } else if (/^<(strong|b)(\s|>)/.test(lower)) {
        state.bold++;
      } else if (/^<\/(strong|b)>/.test(lower)) {
        state.bold = Math.max(0, state.bold - 1);
      } else if (/^<(em|i)(\s|>)/.test(lower)) {
        state.italic++;
      } else if (/^<\/(em|i)>/.test(lower)) {
        state.italic = Math.max(0, state.italic - 1);
      } else if (/^<u(\s|>)/.test(lower)) {
        state.underline++;
      } else if (/^<\/u>/.test(lower)) {
        state.underline = Math.max(0, state.underline - 1);
      } else if (/^<(s|strike|del)(\s|>)/.test(lower)) {
        state.strike++;
      } else if (/^<\/(s|strike|del)>/.test(lower)) {
        state.strike = Math.max(0, state.strike - 1);
      } else if (/^<code(\s|>)/.test(lower)) {
        state.code++;
      } else if (/^<\/code>/.test(lower)) {
        state.code = Math.max(0, state.code - 1);
      }
      continue;
    }

    if (textChunk) {
      const decoded = decodeXmlEntities(textChunk);
      if (decoded.length > 0) {
        runs.push({
          text: decoded,
          ...(state.bold > 0 ? { bold: true } : {}),
          ...(state.italic > 0 ? { italic: true } : {}),
          ...(state.underline > 0 ? { underline: true } : {}),
          ...(state.strike > 0 ? { strike: true } : {}),
          ...(state.code > 0 ? { code: true } : {}),
        });
      }
    }
  }

  return runs;
}

interface DecodedDataImage {
  mimeType: string;
  ext: 'png' | 'jpeg' | 'gif' | 'webp';
  pdfFormat: 'PNG' | 'JPEG' | null;
  bytes: Uint8Array;
  widthPx: number;
  heightPx: number;
}

function readImageDimensions(bytes: Uint8Array, ext: string): { widthPx: number; heightPx: number } {
  // PNG IHDR header: bytes 16..19 width, 20..23 height (big-endian)
  if (
    ext === 'png' &&
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const w = ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
    const h = ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0;
    if (w > 0 && h > 0 && w < 20000 && h < 20000) {
      return { widthPx: w, heightPx: h };
    }
  }
  // JPEG SOF0 / SOF1 / SOF2 markers
  if (ext === 'jpeg' && bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 8 < bytes.length) {
      if (bytes[offset] !== 0xff) break;
      const marker = bytes[offset + 1];
      const len = (bytes[offset + 2] << 8) | bytes[offset + 3];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        const h = (bytes[offset + 5] << 8) | bytes[offset + 6];
        const w = (bytes[offset + 7] << 8) | bytes[offset + 8];
        if (w > 0 && h > 0 && w < 20000 && h < 20000) {
          return { widthPx: w, heightPx: h };
        }
        break;
      }
      if (len < 2) break;
      offset += 2 + len;
    }
  }
  return { widthPx: 800, heightPx: 600 };
}

function decodeDataUrlImage(src: string): DecodedDataImage | null {
  const match = src.trim().match(/^data:image\/(png|jpe?g|gif|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const rawSubtype = match[1].toLowerCase();
  const ext: 'png' | 'jpeg' | 'gif' | 'webp' =
    rawSubtype === 'jpg' || rawSubtype === 'jpeg'
      ? 'jpeg'
      : rawSubtype === 'gif'
      ? 'gif'
      : rawSubtype === 'webp'
      ? 'webp'
      : 'png';
  const mimeType = `image/${ext}`;
  try {
    const bytes = base64ToUint8Array(match[2].replace(/\s+/g, ''));
    if (bytes.byteLength === 0) return null;
    const { widthPx, heightPx } = readImageDimensions(bytes, ext);
    return {
      mimeType,
      ext,
      pdfFormat: ext === 'png' ? 'PNG' : ext === 'jpeg' ? 'JPEG' : null,
      bytes,
      widthPx,
      heightPx,
    };
  } catch {
    return null;
  }
}

function parseImgTagToBlock(
  attrs: string
): Extract<DocBlock, { type: 'image' }> | null {
  const srcMatch =
    attrs.match(/\bsrc\s*=\s*"([^"]+)"/i) || attrs.match(/\bsrc\s*=\s*'([^']+)'/i);
  const src = srcMatch ? decodeXmlEntities(srcMatch[1]).trim() : '';
  if (!src) return null;
  const altMatch =
    attrs.match(/\balt\s*=\s*"([^"]*)"/i) || attrs.match(/\balt\s*=\s*'([^']*)'/i);
  const alt = altMatch ? decodeXmlEntities(altMatch[1]) : '';
  const widthAttr = attrs.match(/\bdata-width\s*=\s*"(\d+)"/i)?.[1];
  const parsedW = widthAttr ? Number(widthAttr) : 75;
  const widthPercent = Number.isFinite(parsedW) ? Math.max(15, Math.min(100, parsedW)) : 75;
  const alignAttr = attrs.match(/\bdata-align\s*=\s*"(left|center|right)"/i)?.[1]?.toLowerCase();
  const align: 'left' | 'center' | 'right' =
    alignAttr === 'left' || alignAttr === 'right' ? alignAttr : 'center';
  return { type: 'image', src, alt, widthPercent, align };
}

function parseHtmlTableRows(tableInner: string): DocTableCell[][] {
  const rows: DocTableCell[][] = [];
  const trRegex = /<tr(?:\s[^>]*)?>([\s\S]*?)<\/tr>/gi;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRegex.exec(tableInner)) !== null) {
    const cells: DocTableCell[] = [];
    const cellRegex = /<(th|td)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(trMatch[1] || '')) !== null) {
      const isHeader = cellMatch[1].toLowerCase() === 'th';
      const rawCell = (cellMatch[2] || '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>\s*<p[^>]*>/gi, '\n')
        .replace(/<[^>]+>/g, '');
      cells.push({ text: decodeXmlEntities(rawCell).trim(), header: isHeader });
    }
    if (cells.length > 0) {
      rows.push(cells);
    }
  }
  return rows;
}

/**
 * Pure HTML -> structured blocks parser (works identically in browser & Node tests).
 */
export function parseHtmlToBlocks(html: string): DocBlock[] {
  const blocks: DocBlock[] = [];
  const clean = normalizeExternalPageBreaksHtml(html.replace(/\r\n/g, '\n'));
  const blockRegex =
    /<div\b[^>]*data-type="page-break"[^>]*>[\s\S]*?<\/div>|<hr\b[^>]*data-type="page-break"[^>]*\/?>|<div\b([^>]*data-heading-level="[1-8]"[^>]*)>([\s\S]*?)<\/div>|<pre(?:\s[^>]*)?>([\s\S]*?)<\/pre>|<(table)((?:\s[^>]*)?)>([\s\S]*?)<\/table>|<(h[1-8]|p|blockquote|ul|ol)((?:\s[^>]*)?)>([\s\S]*?)<\/\7>|<img\b([^>]*?)\/?>|<hr\s*\/?>/gi;

  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(clean)) !== null) {
    const full = match[0];
    if (/data-type="page-break"/i.test(full)) {
      blocks.push({ type: 'page-break' });
      continue;
    }

    if (/^<hr/i.test(full)) {
      blocks.push({ type: 'hr' });
      continue;
    }

    if (typeof match[1] === 'string' && typeof match[2] === 'string') {
      const attrs = match[1];
      const inner = match[2];
      const lvlRaw = attrs.match(/\bdata-heading-level\s*=\s*"([1-8])"/i)?.[1];
      const level = clampHeadingLevel(lvlRaw ? Number(lvlRaw) : 7);
      const runs = parseInlineRuns(inner);
      if (runs.some((r) => r.text.trim())) {
        const spacing = parseSpacingFromHtmlAttrs(attrs);
        blocks.push(spacing ? { type: 'heading', level, runs, spacing } : { type: 'heading', level, runs });
      }
      continue;
    }

    if (typeof match[3] === 'string') {
      const codeInner = match[3]
        .replace(/^<code(?:\s[^>]*)?>/i, '')
        .replace(/<\/code>$/i, '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, '');
      const decoded = decodeXmlEntities(codeInner).replace(/\n$/, '');
      if (decoded.trim()) {
        blocks.push({ type: 'code-block', text: decoded });
      }
      continue;
    }

    if (match[4] && match[4].toLowerCase() === 'table') {
      const rows = parseHtmlTableRows(match[6] || '');
      if (rows.length > 0) {
        blocks.push({ type: 'table', rows });
      }
      continue;
    }

    if (typeof match[10] === 'string' && /^<img/i.test(full)) {
      const imgBlock = parseImgTagToBlock(match[10]);
      if (imgBlock) blocks.push(imgBlock);
      continue;
    }

    const tag = (match[7] || '').toLowerCase();
    const attrs = match[8] || '';
    const inner = match[9] || '';

    if (/^h[1-8]$/.test(tag)) {
      const level = clampHeadingLevel(Number(tag.slice(1)));
      const runs = parseInlineRuns(inner);
      if (runs.some((r) => r.text.trim())) {
        const spacing = parseSpacingFromHtmlAttrs(attrs);
        blocks.push(spacing ? { type: 'heading', level, runs, spacing } : { type: 'heading', level, runs });
      }
    } else if (tag === 'blockquote') {
      const stripped = inner.replace(/<\/?p[^>]*>/gi, ' ');
      const runs = parseInlineRuns(stripped);
      if (runs.some((r) => r.text.trim())) {
        blocks.push({ type: 'blockquote', runs });
      }
    } else if (tag === 'ul' || tag === 'ol') {
      const ordered = tag === 'ol';
      const liRegex = /<li(?:\s[^>]*)?>([\s\S]*?)<\/li>/gi;
      let liMatch: RegExpExecArray | null;
      let idx = 1;
      while ((liMatch = liRegex.exec(inner)) !== null) {
        const liInner = (liMatch[1] || '').replace(/<\/?p[^>]*>/gi, '');
        const runs = parseInlineRuns(liInner);
        if (runs.some((r) => r.text.trim())) {
          blocks.push({ type: 'list-item', ordered, index: idx++, runs });
        }
      }
    } else if (tag === 'p') {
      // Extract any inline <img> tags inside paragraphs cleanly
      const imgRegex = /<img\b([^>]*?)\/?>/gi;
      let imgMatch: RegExpExecArray | null;
      while ((imgMatch = imgRegex.exec(inner)) !== null) {
        const imgBlock = parseImgTagToBlock(imgMatch[1] || '');
        if (imgBlock) blocks.push(imgBlock);
      }
      const withoutImgs = inner.replace(/<img\b[^>]*?\/?>/gi, '');
      const runs = parseInlineRuns(withoutImgs);
      if (runs.some((r) => r.text.trim())) {
        const indent = parseIndentFromHtmlAttrs(attrs);
        const spacing = parseSpacingFromHtmlAttrs(attrs);
        const rawTextStyle = attrs.match(/\bdata-text-style\s*=\s*"([^"]+)"/i)?.[1];
        const textStyle = rawTextStyle ? normalizeParagraphTextStyle(rawTextStyle) : undefined;
        blocks.push({
          type: 'paragraph',
          runs,
          ...(indent ? { indent } : {}),
          ...(spacing ? { spacing } : {}),
          ...(textStyle && textStyle !== 'body' ? { textStyle } : {}),
        });
      }
    }
  }

  if (blocks.length === 0) {
    const fallback = decodeXmlEntities(clean.replace(/<[^>]+>/g, '')).trim();
    if (fallback) {
      blocks.push({ type: 'paragraph', runs: [{ text: fallback }] });
    }
  }

  return blocks;
}

function runsPlainText(runs: DocInlineRun[]): string {
  return runs.map((r) => r.text).join('');
}

// ============================================================================
// 1. MICROSOFT WORD (.docx) — Standard OOXML Archive
// ============================================================================

function renderDocxRuns(runs: DocInlineRun[]): string {
  return runs
    .map((run) => {
      const rPrParts: string[] = [];
      if (run.bold) rPrParts.push('<w:b/>');
      if (run.italic) rPrParts.push('<w:i/>');
      if (run.underline) rPrParts.push('<w:u w:val="single"/>');
      if (run.strike) rPrParts.push('<w:strike/>');
      if (run.code) rPrParts.push('<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>');
      const rPr = rPrParts.length > 0 ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : '';

      const lines = run.text.split('\n');
      const inner = lines
        .map((line, i) => {
          const textXml = `<w:t xml:space="preserve">${escapeXml(line)}</w:t>`;
          return i > 0 ? `<w:br/>${textXml}` : textXml;
        })
        .join('');
      return `<w:r>${rPr}${inner}</w:r>`;
    })
    .join('');
}

export async function buildDocxBytes(
  title: string,
  contentHtml: string,
  pageSetup?: PageSetupConfig
): Promise<Uint8Array> {
  const blocks = parseHtmlToBlocks(contentHtml);
  const normPage = normalizePageSetup(pageSetup);
  const { widthIn, heightIn } = getPaperDimensionsIn(normPage.paperSize, normPage.orientation);
  const pageWTwips = Math.round(widthIn * 1440);
  const pageHTwips = Math.round(heightIn * 1440);
  const topTwips = Math.round(normPage.marginTop * 1440);
  const rightTwips = Math.round(normPage.marginRight * 1440);
  const bottomTwips = Math.round(normPage.marginBottom * 1440);
  const leftTwips = Math.round(normPage.marginLeft * 1440);
  const contentWidthIn = Math.max(2.5, widthIn - normPage.marginLeft - normPage.marginRight);
  const orientAttr = normPage.orientation === 'landscape' ? ' w:orient="landscape"' : '';

  const zip = new JSZip();
  const embeddedImages: Array<{
    rId: string;
    fileName: string;
    ext: string;
    mimeType: string;
    bytes: Uint8Array;
  }> = [];
  const usedImageExts = new Map<string, string>();
  let nextImageId = 1;

  const bodyXml = blocks
    .map((block) => {
      if (block.type === 'page-break') {
        return `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;
      }
      if (block.type === 'hr') {
        return `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="A0A0A0"/></w:pBdr><w:spacing w:before="160" w:after="160"/></w:pPr></w:p>`;
      }
      if (block.type === 'heading') {
        const sp = block.spacing && hasCustomSpacing(block.spacing) ? normalizeLineSpacing(block.spacing) : null;
        const spParts: string[] = [];
        if (sp?.spaceBeforePt !== null && sp?.spaceBeforePt !== undefined) {
          spParts.push(`w:before="${Math.round(sp.spaceBeforePt * 20)}"`);
        }
        if (sp?.spaceAfterPt !== null && sp?.spaceAfterPt !== undefined) {
          spParts.push(`w:after="${Math.round(sp.spaceAfterPt * 20)}"`);
        }
        if (sp?.lineHeight !== null && sp?.lineHeight !== undefined) {
          spParts.push(`w:line="${Math.round(sp.lineHeight * 240)}" w:lineRule="auto"`);
        }
        const spXml = spParts.length > 0 ? `<w:spacing ${spParts.join(' ')}/>` : '';
        return `<w:p><w:pPr><w:pStyle w:val="Heading${block.level}"/>${spXml}</w:pPr>${renderDocxRuns(block.runs)}</w:p>`;
      }
      if (block.type === 'code-block') {
        return `<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F4F4F4"/><w:ind w:left="360" w:right="360"/><w:spacing w:before="120" w:after="120" w:line="264" w:lineRule="auto"/></w:pPr>${renderDocxRuns([
          { text: block.text, code: true },
        ])}</w:p>`;
      }
      if (block.type === 'blockquote') {
        return `<w:p><w:pPr><w:ind w:left="720"/><w:pBdr><w:left w:val="single" w:sz="12" w:space="10" w:color="888888"/></w:pBdr><w:spacing w:before="120" w:after="120"/></w:pPr>${renderDocxRuns(
          block.runs.map((r) => ({ ...r, italic: true }))
        )}</w:p>`;
      }
      if (block.type === 'list-item') {
        const prefix = block.ordered ? `${block.index}. ` : '•  ';
        const prefixedRuns: DocInlineRun[] = [{ text: prefix }, ...block.runs];
        return `<w:p><w:pPr><w:ind w:left="540" w:hanging="240"/><w:spacing w:after="80"/></w:pPr>${renderDocxRuns(prefixedRuns)}</w:p>`;
      }
      if (block.type === 'table') {
        const colCount = Math.max(1, ...block.rows.map((r) => r.length));
        const colPct = Math.floor(5000 / colCount);
        const rowsXml = block.rows
          .map((row) => {
            const isHeaderRow = row.every((c) => c.header);
            const trPr = isHeaderRow ? '<w:trPr><w:tblHeader/></w:trPr>' : '';
            const cellsXml = Array.from({ length: colCount }, (_, cIdx) => {
              const cell = row[cIdx] ?? { text: '', header: false };
              const shade = cell.header
                ? '<w:shd w:val="clear" w:color="auto" w:fill="EFEFEF"/>'
                : '';
              const runs: DocInlineRun[] = cell.text
                ? [{ text: cell.text, bold: cell.header }]
                : [{ text: '' }];
              return `<w:tc><w:tcPr><w:tcW w:w="${colPct}" w:type="pct"/>${shade}</w:tcPr><w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>${renderDocxRuns(runs)}</w:p></w:tc>`;
            }).join('');
            return `<w:tr>${trPr}${cellsXml}</w:tr>`;
          })
          .join('\n');
        return `<w:tbl>
  <w:tblPr>
    <w:tblW w:w="5000" w:type="pct"/>
    <w:tblBorders>
      <w:top w:val="single" w:sz="4" w:space="0" w:color="B0B0B0"/>
      <w:left w:val="single" w:sz="4" w:space="0" w:color="B0B0B0"/>
      <w:bottom w:val="single" w:sz="4" w:space="0" w:color="B0B0B0"/>
      <w:right w:val="single" w:sz="4" w:space="0" w:color="B0B0B0"/>
      <w:insideH w:val="single" w:sz="4" w:space="0" w:color="B0B0B0"/>
      <w:insideV w:val="single" w:sz="4" w:space="0" w:color="B0B0B0"/>
    </w:tblBorders>
    <w:tblCellMar>
      <w:top w:w="80" w:type="dxa"/>
      <w:left w:w="110" w:type="dxa"/>
      <w:bottom w:w="80" w:type="dxa"/>
      <w:right w:w="110" w:type="dxa"/>
    </w:tblCellMar>
  </w:tblPr>
${rowsXml}
</w:tbl><w:p/>`;
      }
      if (block.type === 'image') {
        const decoded = decodeDataUrlImage(block.src);
        if (!decoded) {
          const fallbackLabel = block.alt ? `[Image: ${block.alt}]` : `[Image: ${block.src}]`;
          return `<w:p><w:pPr><w:jc w:val="${block.align}"/></w:pPr>${renderDocxRuns([{ text: fallbackLabel, italic: true }])}</w:p>`;
        }
        const imgNum = nextImageId++;
        const rId = `rIdImg${imgNum}`;
        const fileName = `image${imgNum}.${decoded.ext}`;
        embeddedImages.push({
          rId,
          fileName,
          ext: decoded.ext,
          mimeType: decoded.mimeType,
          bytes: decoded.bytes,
        });
        usedImageExts.set(decoded.ext, decoded.mimeType);
        zip.file(`word/media/${fileName}`, decoded.bytes);

        const targetWidthIn = (block.widthPercent / 100) * contentWidthIn;
        const aspect = decoded.heightPx / Math.max(1, decoded.widthPx);
        const maxHeightIn = Math.max(2, heightIn - normPage.marginTop - normPage.marginBottom - 0.5);
        let finalW = targetWidthIn;
        let finalH = finalW * aspect;
        if (finalH > maxHeightIn) {
          finalH = maxHeightIn;
          finalW = finalH / Math.max(0.1, aspect);
        }
        const cx = Math.round(finalW * 914400);
        const cy = Math.round(finalH * 914400);
        const descr = escapeXml(block.alt || `Image ${imgNum}`);
        return `<w:p><w:pPr><w:jc w:val="${block.align}"/><w:spacing w:before="120" w:after="160"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${imgNum}" name="Picture ${imgNum}" descr="${descr}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${imgNum}" name="${fileName}" descr="${descr}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
      }
      let indXml = '';
      if (block.indent && hasNonZeroIndent(block.indent)) {
        const norm = normalizeParagraphIndent(block.indent);
        const indAttrs: string[] = [];
        if (norm.specialType === 'hanging' && norm.specialIndent > 0) {
          indAttrs.push(`w:left="${Math.round((norm.leftIndent + norm.specialIndent) * 1440)}"`);
          indAttrs.push(`w:hanging="${Math.round(norm.specialIndent * 1440)}"`);
        } else {
          if (norm.leftIndent > 0) indAttrs.push(`w:left="${Math.round(norm.leftIndent * 1440)}"`);
          if (norm.specialType === 'first-line' && norm.specialIndent > 0) {
            indAttrs.push(`w:firstLine="${Math.round(norm.specialIndent * 1440)}"`);
          }
        }
        if (norm.rightIndent > 0) indAttrs.push(`w:right="${Math.round(norm.rightIndent * 1440)}"`);
        if (indAttrs.length > 0) {
          indXml = `<w:ind ${indAttrs.join(' ')}/>`;
        }
      }
      const sp = block.spacing && hasCustomSpacing(block.spacing) ? normalizeLineSpacing(block.spacing) : null;
      const beforeTwips = sp?.spaceBeforePt !== null && sp?.spaceBeforePt !== undefined ? Math.round(sp.spaceBeforePt * 20) : null;
      const afterTwips = sp?.spaceAfterPt !== null && sp?.spaceAfterPt !== undefined ? Math.round(sp.spaceAfterPt * 20) : 160;
      const lineTwips = sp?.lineHeight !== null && sp?.lineHeight !== undefined ? Math.round(sp.lineHeight * 240) : 276;
      const spacingXml = `<w:spacing${beforeTwips !== null ? ` w:before="${beforeTwips}"` : ''} w:after="${afterTwips}" w:line="${lineTwips}" w:lineRule="auto"/>`;

      let pStyleXml = '';
      let extraPPr = '';
      let styledRuns = block.runs;
      if (block.textStyle === 'title') {
        pStyleXml = '<w:pStyle w:val="Title"/>';
      } else if (block.textStyle === 'subtitle') {
        pStyleXml = '<w:pStyle w:val="Subtitle"/>';
      } else if (block.textStyle === 'caption') {
        pStyleXml = '<w:pStyle w:val="Caption"/>';
        styledRuns = block.runs.map((r) => ({ ...r, italic: true }));
      } else if (block.textStyle === 'footnote') {
        pStyleXml = '<w:pStyle w:val="FootnoteText"/>';
      } else if (block.textStyle === 'callout') {
        extraPPr = '<w:shd w:val="clear" w:color="auto" w:fill="F4F4F4"/><w:pBdr><w:top w:val="single" w:sz="4" w:space="6" w:color="CCCCCC"/><w:bottom w:val="single" w:sz="4" w:space="6" w:color="CCCCCC"/><w:left w:val="single" w:sz="4" w:space="8" w:color="CCCCCC"/><w:right w:val="single" w:sz="4" w:space="8" w:color="CCCCCC"/></w:pBdr>';
      } else if (block.textStyle === 'epigraph') {
        extraPPr = '<w:jc w:val="right"/>';
        styledRuns = block.runs.map((r) => ({ ...r, italic: true }));
      }

      return `<w:p><w:pPr>${pStyleXml}${indXml}${extraPPr}${spacingXml}</w:pPr>${renderDocxRuns(styledRuns)}</w:p>`;
    })
    .join('\n');

  const extraContentTypes = Array.from(usedImageExts.entries())
    .map(([ext, mime]) => `  <Default Extension="${ext}" ContentType="${mime}"/>`)
    .join('\n');

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
${extraContentTypes ? `${extraContentTypes}\n` : ''}  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`
  );

  const imageRelsXml = embeddedImages
    .map(
      (img) =>
        `  <Relationship Id="${img.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${img.fileName}"/>`
    )
    .join('\n');

  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
${imageRelsXml ? `${imageRelsXml}\n` : ''}</Relationships>`
  );

  zip.file(
    'docProps/core.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:title>${escapeXml(title || 'Untitled Document')}</dc:title>
  <dc:creator>PhosphorWrite</dc:creator>
</cp:coreProperties>`
  );

  zip.file(
    'word/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:rPr>
      <w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/>
      <w:sz w:val="24"/>
    </w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="120" w:after="180"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="52"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Subtitle">
    <w:name w:val="Subtitle"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:after="200"/></w:pPr>
    <w:rPr><w:sz w:val="30"/><w:color w:val="555555"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Caption">
    <w:name w:val="Caption"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:spacing w:after="140"/></w:pPr>
    <w:rPr><w:i/><w:sz w:val="20"/><w:color w:val="555555"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="FootnoteText">
    <w:name w:val="footnote text"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:spacing w:after="100"/></w:pPr>
    <w:rPr><w:sz w:val="19"/><w:color w:val="555555"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="320" w:after="160"/><w:outlineLvl w:val="0"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="40"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="260" w:after="120"/><w:outlineLvl w:val="1"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="32"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="200" w:after="100"/><w:outlineLvl w:val="2"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="28"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading4">
    <w:name w:val="heading 4"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="180" w:after="80"/><w:outlineLvl w:val="3"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="25"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading5">
    <w:name w:val="heading 5"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="160" w:after="70"/><w:outlineLvl w:val="4"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="23"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading6">
    <w:name w:val="heading 6"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="140" w:after="60"/><w:outlineLvl w:val="5"/></w:pPr>
    <w:rPr><w:b/><w:caps/><w:sz w:val="21"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading7">
    <w:name w:val="heading 7"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="120" w:after="60"/><w:outlineLvl w:val="6"/></w:pPr>
    <w:rPr><w:b/><w:caps/><w:sz w:val="20"/><w:color w:val="444444"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading8">
    <w:name w:val="heading 8"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="120" w:after="50"/><w:outlineLvl w:val="7"/></w:pPr>
    <w:rPr><w:b/><w:caps/><w:sz w:val="18"/><w:color w:val="555555"/></w:rPr>
  </w:style>
</w:styles>`
  );

  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>
${bodyXml}
    <w:sectPr>
      <w:pgSz w:w="${pageWTwips}" w:h="${pageHTwips}"${orientAttr}/>
      <w:pgMar w:top="${topTwips}" w:right="${rightTwips}" w:bottom="${bottomTwips}" w:left="${leftTwips}"/>
    </w:sectPr>
  </w:body>
</w:document>`
  );

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

// ============================================================================
// 2. LIBREOFFICE WRITER (.odt) — Standard OpenDocument Text 1.2 Archive
// ============================================================================

function renderOdtRuns(runs: DocInlineRun[]): string {
  return runs
    .map((run) => {
      const escaped = escapeXml(run.text).replace(/\n/g, '<text:line-break/>');
      let styleName = '';
      if (run.bold && run.italic) styleName = 'T_BoldItalic';
      else if (run.bold) styleName = 'T_Bold';
      else if (run.italic) styleName = 'T_Italic';
      else if (run.underline) styleName = 'T_Underline';
      else if (run.strike) styleName = 'T_Strike';
      else if (run.code) styleName = 'T_Code';

      return styleName ? `<text:span text:style-name="${styleName}">${escaped}</text:span>` : escaped;
    })
    .join('');
}

export async function buildOdtBytes(
  title: string,
  contentHtml: string,
  pageSetup?: PageSetupConfig
): Promise<Uint8Array> {
  const blocks = parseHtmlToBlocks(contentHtml);
  const normPage = normalizePageSetup(pageSetup);
  const { widthIn, heightIn } = getPaperDimensionsIn(normPage.paperSize, normPage.orientation);
  const contentWidthIn = Math.max(2.5, widthIn - normPage.marginLeft - normPage.marginRight);
  const zip = new JSZip();

  // ODF spec requires mimetype to be the FIRST entry and UNCOMPRESSED (STORE)
  zip.file('mimetype', 'application/vnd.oasis.opendocument.text', { compression: 'STORE' });

  const autoStylesMap = new Map<string, { name: string; propsXml: string }>();
  const getOdtParagraphStyleName = (
    indent?: ParagraphIndentConfig,
    spacing?: LineSpacingConfig,
    textStyle?: ParagraphTextStyle
  ): string => {
    const parentStyle =
      textStyle === 'title'
        ? 'Title'
        : textStyle === 'subtitle'
        ? 'Subtitle'
        : textStyle === 'caption'
        ? 'P_Caption'
        : textStyle === 'footnote'
        ? 'P_Footnote'
        : textStyle === 'callout'
        ? 'P_Callout'
        : textStyle === 'epigraph'
        ? 'P_Epigraph'
        : 'Text_20_body';

    const hasInd = Boolean(indent && hasNonZeroIndent(indent));
    const hasSp = Boolean(spacing && hasCustomSpacing(spacing));
    if (!hasInd && !hasSp) return parentStyle;

    const norm = normalizeParagraphIndent(indent);
    const normSp = normalizeLineSpacing(spacing);
    const key = `${parentStyle}|${norm.leftIndent}|${norm.rightIndent}|${norm.specialType}|${norm.specialIndent}|${normSp.lineHeight ?? ''}|${normSp.spaceBeforePt ?? ''}|${normSp.spaceAfterPt ?? ''}`;
    const existing = autoStylesMap.get(key);
    if (existing) return existing.name;

    const name = `P_Auto_${autoStylesMap.size + 1}`;
    const attrs: string[] = [];
    if (hasInd) {
      if (norm.specialType === 'hanging' && norm.specialIndent > 0) {
        const totalLeft = Math.round((norm.leftIndent + norm.specialIndent) * 100) / 100;
        attrs.push(`fo:margin-left="${totalLeft}in"`);
        attrs.push(`fo:text-indent="-${norm.specialIndent}in"`);
      } else {
        if (norm.leftIndent > 0) attrs.push(`fo:margin-left="${norm.leftIndent}in"`);
        if (norm.specialType === 'first-line' && norm.specialIndent > 0) {
          attrs.push(`fo:text-indent="${norm.specialIndent}in"`);
        }
      }
      if (norm.rightIndent > 0) attrs.push(`fo:margin-right="${norm.rightIndent}in"`);
    }
    if (normSp.lineHeight !== null) {
      attrs.push(`fo:line-height="${Math.round(normSp.lineHeight * 100)}%"`);
    }
    if (normSp.spaceBeforePt !== null) {
      attrs.push(`fo:margin-top="${normSp.spaceBeforePt}pt"`);
    }
    if (normSp.spaceAfterPt !== null) {
      attrs.push(`fo:margin-bottom="${normSp.spaceAfterPt}pt"`);
    }

    const propsXml = `    <style:style style:name="${name}" style:family="paragraph" style:parent-style-name="${parentStyle}">\n      <style:paragraph-properties ${attrs.join(' ')}/>\n    </style:style>`;
    autoStylesMap.set(key, { name, propsXml });
    return name;
  };

  const manifestPictures: Array<{ path: string; mimeType: string }> = [];
  let hasTable = false;
  let tableCounter = 0;
  let imgCounter = 0;

  const bodyParts: string[] = [];
  for (const block of blocks) {
    if (block.type === 'page-break') {
      bodyParts.push('<text:p text:style-name="P_PageBreak"/>');
    } else if (block.type === 'hr') {
      bodyParts.push('<text:p text:style-name="P_Rule"/>');
    } else if (block.type === 'heading') {
      bodyParts.push(
        `<text:h text:style-name="Heading_20_${block.level}" text:outline-level="${block.level}">${renderOdtRuns(block.runs)}</text:h>`
      );
    } else if (block.type === 'code-block') {
      bodyParts.push(
        `<text:p text:style-name="P_CodeBlock">${escapeXml(block.text).replace(/\n/g, '<text:line-break/>')}</text:p>`
      );
    } else if (block.type === 'blockquote') {
      bodyParts.push(
        `<text:p text:style-name="Quotations">${renderOdtRuns(block.runs)}</text:p>`
      );
    } else if (block.type === 'list-item') {
      const prefix = block.ordered ? `${block.index}. ` : '•  ';
      bodyParts.push(
        `<text:p text:style-name="P_ListItem">${escapeXml(prefix)}${renderOdtRuns(block.runs)}</text:p>`
      );
    } else if (block.type === 'table') {
      hasTable = true;
      tableCounter += 1;
      const colCount = Math.max(1, ...block.rows.map((r) => r.length));
      const rowsXml = block.rows
        .map((row) => {
          const cellsXml = Array.from({ length: colCount }, (_, idx) => {
            const cell = row[idx] ?? { text: '', header: false };
            const cellStyle = cell.header ? 'Cell_Header' : 'Cell_Body';
            const textInner = cell.header
              ? `<text:span text:style-name="T_Bold">${escapeXml(cell.text)}</text:span>`
              : escapeXml(cell.text);
            return `<table:table-cell table:style-name="${cellStyle}" office:value-type="string"><text:p text:style-name="Text_20_body">${textInner}</text:p></table:table-cell>`;
          }).join('');
          return `<table:table-row>${cellsXml}</table:table-row>`;
        })
        .join('\n');
      bodyParts.push(
        `<table:table table:name="Table${tableCounter}" table:style-name="PW_Table"><table:table-column table:number-columns-repeated="${colCount}"/>\n${rowsXml}\n</table:table>`
      );
    } else if (block.type === 'image') {
      const decoded = decodeDataUrlImage(block.src);
      if (!decoded) {
        const label = block.alt ? `[Image: ${block.alt}]` : `[Image: ${block.src}]`;
        bodyParts.push(`<text:p text:style-name="Text_20_body">${escapeXml(label)}</text:p>`);
        continue;
      }
      imgCounter += 1;
      const picPath = `Pictures/img${imgCounter}.${decoded.ext}`;
      zip.file(picPath, decoded.bytes);
      manifestPictures.push({ path: picPath, mimeType: decoded.mimeType });
      const targetW = Math.round(((block.widthPercent / 100) * contentWidthIn) * 100) / 100;
      const targetH =
        Math.round((targetW * (decoded.heightPx / Math.max(1, decoded.widthPx))) * 100) / 100;
      bodyParts.push(
        `<text:p text:style-name="P_Img_${block.align}"><draw:frame draw:name="Image${imgCounter}" text:anchor-type="as-char" svg:width="${targetW}in" svg:height="${targetH}in"><draw:image xlink:href="${picPath}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame></text:p>`
      );
    } else {
      const pStyle = getOdtParagraphStyleName(block.indent, block.spacing, block.textStyle);
      bodyParts.push(
        `<text:p text:style-name="${pStyle}">${renderOdtRuns(block.runs)}</text:p>`
      );
    }
  }

  const picManifestEntries = manifestPictures
    .map(
      (p) =>
        `  <manifest:file-entry manifest:full-path="${p.path}" manifest:media-type="${p.mimeType}"/>`
    )
    .join('\n');

  zip.file(
    'META-INF/manifest.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">
  <manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="application/vnd.oasis.opendocument.text"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>
${picManifestEntries ? `${picManifestEntries}\n` : ''}</manifest:manifest>`
  );

  zip.file(
    'meta.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" office:version="1.2">
  <office:meta>
    <dc:title>${escapeXml(title || 'Untitled Document')}</dc:title>
  </office:meta>
</office:document-meta>`
  );

  zip.file(
    'styles.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.2">
  <office:styles>
    <style:style style:name="Standard" style:family="paragraph">
      <style:text-properties fo:font-family="Georgia" fo:font-size="12pt"/>
    </style:style>
    <style:style style:name="Text_20_body" style:display-name="Text body" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:margin-bottom="0.14in" fo:line-height="130%"/>
    </style:style>
    <style:style style:name="Title" style:display-name="Title" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:margin-top="0.1in" fo:margin-bottom="0.16in" fo:keep-with-next="always"/>
      <style:text-properties fo:font-size="24pt" fo:font-weight="bold"/>
    </style:style>
    <style:style style:name="Subtitle" style:display-name="Subtitle" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:margin-bottom="0.18in" fo:keep-with-next="always"/>
      <style:text-properties fo:font-size="14.5pt" fo:color="#555555"/>
    </style:style>
    <style:style style:name="Heading_20_1" style:display-name="Heading 1" style:family="paragraph" style:parent-style-name="Standard" style:default-outline-level="1">
      <style:paragraph-properties fo:margin-top="0.25in" fo:margin-bottom="0.14in" fo:keep-with-next="always"/>
      <style:text-properties fo:font-size="20pt" fo:font-weight="bold"/>
    </style:style>
    <style:style style:name="Heading_20_2" style:display-name="Heading 2" style:family="paragraph" style:parent-style-name="Standard" style:default-outline-level="2">
      <style:paragraph-properties fo:margin-top="0.2in" fo:margin-bottom="0.1in" fo:keep-with-next="always"/>
      <style:text-properties fo:font-size="16pt" fo:font-weight="bold"/>
    </style:style>
    <style:style style:name="Heading_20_3" style:display-name="Heading 3" style:family="paragraph" style:parent-style-name="Standard" style:default-outline-level="3">
      <style:paragraph-properties fo:margin-top="0.16in" fo:margin-bottom="0.08in" fo:keep-with-next="always"/>
      <style:text-properties fo:font-size="14pt" fo:font-weight="bold"/>
    </style:style>
    <style:style style:name="Heading_20_4" style:display-name="Heading 4" style:family="paragraph" style:parent-style-name="Standard" style:default-outline-level="4">
      <style:paragraph-properties fo:margin-top="0.14in" fo:margin-bottom="0.07in" fo:keep-with-next="always"/>
      <style:text-properties fo:font-size="12.5pt" fo:font-weight="bold"/>
    </style:style>
    <style:style style:name="Heading_20_5" style:display-name="Heading 5" style:family="paragraph" style:parent-style-name="Standard" style:default-outline-level="5">
      <style:paragraph-properties fo:margin-top="0.12in" fo:margin-bottom="0.06in" fo:keep-with-next="always"/>
      <style:text-properties fo:font-size="11.5pt" fo:font-weight="bold"/>
    </style:style>
    <style:style style:name="Heading_20_6" style:display-name="Heading 6" style:family="paragraph" style:parent-style-name="Standard" style:default-outline-level="6">
      <style:paragraph-properties fo:margin-top="0.1in" fo:margin-bottom="0.05in" fo:keep-with-next="always"/>
      <style:text-properties fo:font-size="10.5pt" fo:font-weight="bold" fo:text-transform="uppercase"/>
    </style:style>
    <style:style style:name="Heading_20_7" style:display-name="Heading 7" style:family="paragraph" style:parent-style-name="Standard" style:default-outline-level="7">
      <style:paragraph-properties fo:margin-top="0.09in" fo:margin-bottom="0.04in" fo:keep-with-next="always"/>
      <style:text-properties fo:font-size="10pt" fo:font-weight="bold" fo:text-transform="uppercase"/>
    </style:style>
    <style:style style:name="Heading_20_8" style:display-name="Heading 8" style:family="paragraph" style:parent-style-name="Standard" style:default-outline-level="8">
      <style:paragraph-properties fo:margin-top="0.08in" fo:margin-bottom="0.04in" fo:keep-with-next="always"/>
      <style:text-properties fo:font-size="9.5pt" fo:font-weight="bold" fo:text-transform="uppercase"/>
    </style:style>
    <style:style style:name="P_Caption" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:margin-bottom="0.12in"/>
      <style:text-properties fo:font-size="10pt" fo:font-style="italic" fo:color="#555555"/>
    </style:style>
    <style:style style:name="P_Footnote" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:margin-bottom="0.08in"/>
      <style:text-properties fo:font-size="9.5pt" fo:color="#555555"/>
    </style:style>
    <style:style style:name="P_Callout" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:background-color="#f4f4f4" fo:border="0.5pt solid #cccccc" fo:padding="0.1in" fo:margin-top="0.1in" fo:margin-bottom="0.1in"/>
    </style:style>
    <style:style style:name="P_Epigraph" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:text-align="end" fo:margin-left="1in" fo:margin-top="0.1in" fo:margin-bottom="0.14in"/>
      <style:text-properties fo:font-style="italic"/>
    </style:style>
    <style:style style:name="P_CodeBlock" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:background-color="#f4f4f4" fo:padding="0.08in" fo:margin-top="0.1in" fo:margin-bottom="0.1in"/>
      <style:text-properties fo:font-family="Courier New" fo:font-size="10pt"/>
    </style:style>
    <style:style style:name="Quotations" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:margin-left="0.5in" fo:margin-right="0.5in" fo:margin-top="0.12in" fo:margin-bottom="0.12in"/>
      <style:text-properties fo:font-style="italic"/>
    </style:style>
    <style:style style:name="P_ListItem" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:margin-left="0.35in" fo:margin-bottom="0.08in"/>
    </style:style>
    <style:style style:name="P_Rule" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:border-bottom="0.75pt solid #999999" fo:margin-top="0.14in" fo:margin-bottom="0.14in"/>
    </style:style>
    <style:style style:name="P_PageBreak" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:break-before="page"/>
    </style:style>
    <style:style style:name="P_Img_left" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:text-align="start" fo:margin-top="0.12in" fo:margin-bottom="0.14in"/>
    </style:style>
    <style:style style:name="P_Img_center" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:text-align="center" fo:margin-top="0.12in" fo:margin-bottom="0.14in"/>
    </style:style>
    <style:style style:name="P_Img_right" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:text-align="end" fo:margin-top="0.12in" fo:margin-bottom="0.14in"/>
    </style:style>
    <style:style style:name="T_Bold" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>
    <style:style style:name="T_Italic" style:family="text"><style:text-properties fo:font-style="italic"/></style:style>
    <style:style style:name="T_BoldItalic" style:family="text"><style:text-properties fo:font-weight="bold" fo:font-style="italic"/></style:style>
    <style:style style:name="T_Underline" style:family="text"><style:text-properties style:text-underline-style="solid"/></style:style>
    <style:style style:name="T_Strike" style:family="text"><style:text-properties style:text-line-through-style="solid"/></style:style>
    <style:style style:name="T_Code" style:family="text"><style:text-properties fo:font-family="Courier New" fo:font-size="10.5pt"/></style:style>
  </office:styles>
  <office:automatic-styles>
    <style:page-layout style:name="PM1">
      <style:page-layout-properties fo:page-width="${widthIn}in" fo:page-height="${heightIn}in" style:print-orientation="${normPage.orientation}" fo:margin-top="${normPage.marginTop}in" fo:margin-right="${normPage.marginRight}in" fo:margin-bottom="${normPage.marginBottom}in" fo:margin-left="${normPage.marginLeft}in"/>
    </style:page-layout>
  </office:automatic-styles>
  <office:master-styles>
    <style:master-page style:name="Standard" style:page-layout-name="PM1"/>
  </office:master-styles>
</office:document-styles>`
  );

  const extraAutoStyles: string[] = Array.from(autoStylesMap.values()).map((s) => s.propsXml);
  if (hasTable) {
    extraAutoStyles.push(
      `    <style:style style:name="PW_Table" style:family="table"><style:table-properties style:width="${contentWidthIn}in" table:align="margins"/></style:style>`,
      `    <style:style style:name="Cell_Header" style:family="table-cell"><style:table-cell-properties fo:background-color="#efefef" fo:padding="0.08in" fo:border="0.5pt solid #999999"/></style:style>`,
      `    <style:style style:name="Cell_Body" style:family="table-cell"><style:table-cell-properties fo:padding="0.08in" fo:border="0.5pt solid #999999"/></style:style>`
    );
  }

  const autoStylesBlock =
    extraAutoStyles.length > 0
      ? `  <office:automatic-styles>\n${extraAutoStyles.join('\n')}\n  </office:automatic-styles>\n`
      : '';

  zip.file(
    'content.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.2">
${autoStylesBlock}  <office:body>
    <office:text>
${bodyParts.join('\n')}
    </office:text>
  </office:body>
</office:document-content>`
  );

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

// ============================================================================
// 3. EPUB 3.0 E-BOOK (.epub) — Apple Books / Kindle / Calibre Ready
// ============================================================================

function renderXhtmlRuns(runs: DocInlineRun[]): string {
  return runs
    .map((run) => {
      let out = escapeXml(run.text).replace(/\n/g, '<br/>');
      if (run.code) out = `<code>${out}</code>`;
      if (run.strike) out = `<del>${out}</del>`;
      if (run.underline) out = `<span class="u">${out}</span>`;
      if (run.italic) out = `<em>${out}</em>`;
      if (run.bold) out = `<strong>${out}</strong>`;
      return out;
    })
    .join('');
}

export async function buildEpubBytes(
  title: string,
  contentHtml: string,
  author = 'Author'
): Promise<Uint8Array> {
  const blocks = parseHtmlToBlocks(contentHtml);
  const zip = new JSZip();
  const bookTitle = title.trim() || 'Untitled Manuscript';
  const uid = `urn:uuid:phosphorwrite-${Date.now()}`;

  // EPUB spec requires mimetype uncompressed and first
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });

  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`
  );

  zip.file(
    'OEBPS/styles.css',
    `body { font-family: Georgia, "Times New Roman", serif; line-height: 1.65; margin: 1.2em; color: #1a1a1a; }
h1 { font-size: 1.75em; line-height: 1.25; margin: 1.2em 0 0.7em; page-break-after: avoid; }
h2 { font-size: 1.38em; line-height: 1.3; margin: 1.15em 0 0.5em; page-break-after: avoid; }
h3 { font-size: 1.16em; line-height: 1.35; margin: 1em 0 0.4em; page-break-after: avoid; }
h4 { font-size: 1.05em; line-height: 1.38; margin: 0.9em 0 0.35em; page-break-after: avoid; }
h5 { font-size: 0.96em; line-height: 1.4; margin: 0.85em 0 0.3em; page-break-after: avoid; }
h6, .h7, .h8 { font-size: 0.88em; line-height: 1.42; font-weight: bold; text-transform: uppercase; letter-spacing: 0.04em; margin: 0.8em 0 0.25em; page-break-after: avoid; }
.h8 { font-size: 0.8em; color: #555; }
p { margin: 0 0 0.85em; }
p.text-title { font-size: 2.1em; font-weight: bold; line-height: 1.2; margin: 0.4em 0 0.5em; }
p.text-subtitle { font-size: 1.25em; color: #555; margin: 0 0 1em; }
p.text-lead { font-size: 1.14em; line-height: 1.7; }
p.text-caption { font-size: 0.85em; font-style: italic; color: #555; }
p.text-footnote { font-size: 0.82em; color: #555; }
p.text-callout { background: #f5f5f5; border: 1px solid #ccc; padding: 0.7em 0.9em; margin: 1em 0; }
p.text-epigraph { font-style: italic; text-align: right; margin: 1em 0 1.2em 2em; color: #444; }
pre { font-family: monospace; font-size: 0.88em; background: #f5f5f5; border: 1px solid #ccc; padding: 0.7em; white-space: pre-wrap; margin: 1em 0; }
blockquote { margin: 1em 1.5em; padding-left: 0.9em; border-left: 2px solid #888; font-style: italic; }
ul, ol { margin: 0.6em 0 0.9em; padding-left: 1.5em; }
li { margin-bottom: 0.3em; }
code { font-family: monospace; font-size: 0.9em; }
.u { text-decoration: underline; }
hr { border: none; border-top: 1px solid #aaa; margin: 1.5em 0; }
.page-break { page-break-before: always; break-before: page; height: 0; margin: 0; }
table { width: 100%; border-collapse: collapse; margin: 1em 0; font-size: 0.92em; }
th, td { border: 1px solid #aaa; padding: 0.45em 0.6em; text-align: left; vertical-align: top; }
th { background: #efefef; font-weight: bold; }
figure { margin: 1.1em 0; }
img { max-width: 100%; height: auto; }`
  );

  // Split novel into chapters on every H1 so e-readers get real page breaks & TOC entries
  interface Chapter {
    id: string;
    file: string;
    title: string;
    blocks: DocBlock[];
  }
  const chapters: Chapter[] = [];
  let current: Chapter | null = null;

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block.type === 'page-break') {
      const nextBlock = blocks[i + 1];
      // If followed immediately by an H1, the H1 already creates a fresh chapter XHTML file
      if (nextBlock && nextBlock.type === 'heading' && nextBlock.level === 1) {
        continue;
      }
      if (!current) {
        current = {
          id: 'chap1',
          file: 'chapter-1.xhtml',
          title: bookTitle,
          blocks: [],
        };
        chapters.push(current);
      }
      current.blocks.push(block);
      continue;
    }

    if (block.type === 'heading' && block.level === 1) {
      const idx = chapters.length + 1;
      current = {
        id: `chap${idx}`,
        file: `chapter-${idx}.xhtml`,
        title: runsPlainText(block.runs).trim() || `Chapter ${idx}`,
        blocks: [block],
      };
      chapters.push(current);
    } else {
      if (!current) {
        current = {
          id: 'chap1',
          file: 'chapter-1.xhtml',
          title: bookTitle,
          blocks: [],
        };
        chapters.push(current);
      }
      current.blocks.push(block);
    }
  }

  if (chapters.length === 0) {
    chapters.push({
      id: 'chap1',
      file: 'chapter-1.xhtml',
      title: bookTitle,
      blocks: [{ type: 'paragraph', runs: [{ text: '' }] }],
    });
  }

  const epubImages: Array<{ id: string; href: string; mimeType: string }> = [];
  let epubImgIdx = 0;

  for (const chapter of chapters) {
    const htmlParts: string[] = [];
    let openList: 'ul' | 'ol' | null = null;
    const closeList = () => {
      if (openList) {
        htmlParts.push(`</${openList}>`);
        openList = null;
      }
    };

    for (const block of chapter.blocks) {
      if (block.type === 'list-item') {
        const wanted = block.ordered ? 'ol' : 'ul';
        if (openList !== wanted) {
          closeList();
          htmlParts.push(`<${wanted}>`);
          openList = wanted;
        }
        htmlParts.push(`<li>${renderXhtmlRuns(block.runs)}</li>`);
        continue;
      }

      closeList();
      if (block.type === 'page-break') {
        htmlParts.push('<div class="page-break"/>');
      } else if (block.type === 'hr') {
        htmlParts.push('<hr/>');
      } else if (block.type === 'heading') {
        const spStyle = block.spacing ? buildSpacingInlineStyle(block.spacing) : '';
        const styleAttr = spStyle ? ` style="${escapeXml(spStyle)}"` : '';
        if (block.level <= 6) {
          htmlParts.push(`<h${block.level}${styleAttr}>${renderXhtmlRuns(block.runs)}</h${block.level}>`);
        } else {
          htmlParts.push(`<p class="h${block.level}"${styleAttr}>${renderXhtmlRuns(block.runs)}</p>`);
        }
      } else if (block.type === 'code-block') {
        htmlParts.push(`<pre><code>${escapeXml(block.text)}</code></pre>`);
      } else if (block.type === 'blockquote') {
        htmlParts.push(`<blockquote><p>${renderXhtmlRuns(block.runs)}</p></blockquote>`);
      } else if (block.type === 'table') {
        const rowsHtml = block.rows
          .map(
            (row) =>
              `<tr>${row
                .map((cell) => {
                  const tag = cell.header ? 'th' : 'td';
                  return `<${tag}>${escapeXml(cell.text).replace(/\n/g, '<br/>')}</${tag}>`;
                })
                .join('')}</tr>`
          )
          .join('\n');
        htmlParts.push(`<table><tbody>\n${rowsHtml}\n</tbody></table>`);
      } else if (block.type === 'image') {
        const decoded = decodeDataUrlImage(block.src);
        if (decoded) {
          epubImgIdx += 1;
          const imgId = `img${epubImgIdx}`;
          const imgHref = `images/img-${epubImgIdx}.${decoded.ext}`;
          zip.file(`OEBPS/${imgHref}`, decoded.bytes);
          epubImages.push({ id: imgId, href: imgHref, mimeType: decoded.mimeType });
          htmlParts.push(
            `<figure style="text-align: ${block.align};"><img src="${imgHref}" alt="${escapeXml(block.alt)}" style="width: ${block.widthPercent}%;"/></figure>`
          );
        } else if (block.alt) {
          htmlParts.push(`<p><em>[Image: ${escapeXml(block.alt)}]</em></p>`);
        }
      } else {
        const styleChunks: string[] = [];
        if (block.indent) {
          const indStyle = buildIndentInlineStyle(block.indent);
          if (indStyle) styleChunks.push(indStyle);
        }
        if (block.spacing) {
          const spStyle = buildSpacingInlineStyle(block.spacing);
          if (spStyle) styleChunks.push(spStyle);
        }
        const styleAttr = styleChunks.length > 0 ? ` style="${escapeXml(styleChunks.join('; '))}"` : '';
        const classAttr = block.textStyle && block.textStyle !== 'body' ? ` class="text-${block.textStyle}"` : '';
        htmlParts.push(`<p${classAttr}${styleAttr}>${renderXhtmlRuns(block.runs)}</p>`);
      }
    }
    closeList();

    zip.file(
      `OEBPS/${chapter.file}`,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="en">
<head>
  <meta charset="UTF-8"/>
  <title>${escapeXml(chapter.title)}</title>
  <link rel="stylesheet" type="text/css" href="styles.css"/>
</head>
<body>
${htmlParts.join('\n')}
</body>
</html>`
    );
  }

  const navItems = chapters
    .map((c) => `      <li><a href="${c.file}">${escapeXml(c.title)}</a></li>`)
    .join('\n');

  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en">
<head>
  <meta charset="UTF-8"/>
  <title>Table of Contents</title>
  <link rel="stylesheet" type="text/css" href="styles.css"/>
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>Contents</h1>
    <ol>
${navItems}
    </ol>
  </nav>
</body>
</html>`
  );

  const ncxPoints = chapters
    .map(
      (c, i) => `    <navPoint id="navPoint-${i + 1}" playOrder="${i + 1}">
      <navLabel><text>${escapeXml(c.title)}</text></navLabel>
      <content src="${c.file}"/>
    </navPoint>`
    )
    .join('\n');

  zip.file(
    'OEBPS/toc.ncx',
    `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${escapeXml(uid)}"/>
  </head>
  <docTitle><text>${escapeXml(bookTitle)}</text></docTitle>
  <navMap>
${ncxPoints}
  </navMap>
</ncx>`
  );

  const manifestItems = [
    ...chapters.map(
      (c) => `    <item id="${c.id}" href="${c.file}" media-type="application/xhtml+xml"/>`
    ),
    ...epubImages.map(
      (img) => `    <item id="${img.id}" href="${img.href}" media-type="${img.mimeType}"/>`
    ),
  ].join('\n');
  const spineItems = chapters.map((c) => `    <itemref idref="${c.id}"/>`).join('\n');

  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${escapeXml(uid)}</dc:identifier>
    <dc:title>${escapeXml(bookTitle)}</dc:title>
    <dc:creator>${escapeXml(author)}</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="css" href="styles.css" media-type="text/css"/>
${manifestItems}
  </manifest>
  <spine toc="ncx">
${spineItems}
  </spine>
</package>`
  );

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

// ============================================================================
// 4. DIRECT PDF (.pdf) — Fast Vector Pagination for 300+ Page Novels
// ============================================================================

export function buildPdfBytes(
  title: string,
  contentHtml: string,
  pageSetup?: PageSetupConfig
): Uint8Array {
  const blocks = parseHtmlToBlocks(contentHtml);
  const normPage = normalizePageSetup(pageSetup);
  const spec = PAGE_SIZE_SPECS[normPage.paperSize] ?? PAGE_SIZE_SPECS.letter;

  const doc = new jsPDF({
    orientation: normPage.orientation,
    unit: 'pt',
    format: spec.jsPdfFormat,
    compress: true,
  });

  doc.setProperties({
    title: title || 'Untitled Document',
    creator: 'PhosphorWrite',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginLeft = normPage.marginLeft * 72;
  const marginRight = normPage.marginRight * 72;
  const marginTop = normPage.marginTop * 72;
  const marginBottom = normPage.marginBottom * 72;
  const contentWidth = Math.max(180, pageWidth - marginLeft - marginRight);
  const maxY = pageHeight - marginBottom;

  let y = marginTop;

  const ensureSpace = (neededPt: number) => {
    if (y + neededPt > maxY) {
      doc.addPage();
      y = marginTop;
    }
  };

  for (const block of blocks) {
    if (block.type === 'page-break') {
      doc.addPage();
      y = marginTop;
      continue;
    }

    if (block.type === 'hr') {
      ensureSpace(24);
      y += 8;
      doc.setDrawColor(160, 160, 160);
      doc.setLineWidth(0.75);
      doc.line(marginLeft, y, pageWidth - marginRight, y);
      y += 16;
      continue;
    }

    if (block.type === 'table') {
      const colCount = Math.max(1, ...block.rows.map((r) => r.length));
      const colWidth = contentWidth / colCount;
      const cellPadX = 6;
      const cellPadY = 5;
      const lineHeight = 13.5;

      doc.setFontSize(10.5);
      doc.setDrawColor(165, 165, 165);
      doc.setLineWidth(0.6);

      for (const row of block.rows) {
        const wrappedCells = Array.from({ length: colCount }, (_, idx) => {
          const cell = row[idx] ?? { text: '', header: false };
          doc.setFont('times', cell.header ? 'bold' : 'normal');
          const lines = (
            cell.text
              ? (doc.splitTextToSize(cell.text, Math.max(24, colWidth - cellPadX * 2)) as string[])
              : ['']
          );
          return { cell, lines };
        });

        const maxLines = Math.max(1, ...wrappedCells.map((c) => c.lines.length));
        const rowHeight = maxLines * lineHeight + cellPadY * 2;
        ensureSpace(rowHeight + 4);

        for (let c = 0; c < colCount; c++) {
          const cellX = marginLeft + c * colWidth;
          const { cell, lines } = wrappedCells[c];
          if (cell.header) {
            doc.setFillColor(238, 238, 238);
            doc.rect(cellX, y, colWidth, rowHeight, 'FD');
          } else {
            doc.rect(cellX, y, colWidth, rowHeight, 'S');
          }
          doc.setFont('times', cell.header ? 'bold' : 'normal');
          doc.setTextColor(25, 25, 25);
          let textY = y + cellPadY + 9.5;
          for (const line of lines) {
            doc.text(line, cellX + cellPadX, textY);
            textY += lineHeight;
          }
        }
        y += rowHeight;
      }
      y += 12;
      continue;
    }

    if (block.type === 'image') {
      const decoded = decodeDataUrlImage(block.src);
      if (decoded && decoded.pdfFormat) {
        const aspect = decoded.heightPx / Math.max(1, decoded.widthPx);
        let drawW = (block.widthPercent / 100) * contentWidth;
        let drawH = drawW * aspect;
        const maxDrawH = Math.max(120, maxY - marginTop - 24);
        if (drawH > maxDrawH) {
          drawH = maxDrawH;
          drawW = drawH / Math.max(0.1, aspect);
        }
        ensureSpace(drawH + 14);
        let drawX = marginLeft;
        if (block.align === 'center') {
          drawX = marginLeft + (contentWidth - drawW) / 2;
        } else if (block.align === 'right') {
          drawX = pageWidth - marginRight - drawW;
        }
        try {
          doc.addImage(block.src, decoded.pdfFormat, drawX, y, drawW, drawH);
          y += drawH + 14;
          continue;
        } catch {
          // Fall through to caption placeholder if image decoding fails in jsPDF
        }
      }
      if (block.alt) {
        doc.setFont('times', 'italic');
        doc.setFontSize(10.5);
        ensureSpace(18);
        doc.text(`[Image: ${block.alt}]`, marginLeft, y);
        y += 18;
      }
      continue;
    }

    if (block.type === 'code-block') {
      const fontSize = 9.5;
      const lineHeight = 13.5;
      doc.setFont('courier', 'normal');
      doc.setFontSize(fontSize);
      doc.setTextColor(30, 30, 30);
      const rawLines = block.text.split('\n');
      const wrapped: string[] = [];
      for (const rl of rawLines) {
        const parts = rl ? (doc.splitTextToSize(rl, contentWidth - 20) as string[]) : [''];
        wrapped.push(...parts);
      }
      const boxHeight = wrapped.length * lineHeight + 14;
      ensureSpace(boxHeight + 8);
      doc.setFillColor(246, 246, 246);
      doc.setDrawColor(180, 180, 180);
      doc.rect(marginLeft, y - 8, contentWidth, boxHeight, 'FD');
      for (const line of wrapped) {
        doc.text(line, marginLeft + 10, y + 3);
        y += lineHeight;
      }
      y += 14;
      continue;
    }

    const plain = runsPlainText(block.runs).trim();
    if (!plain) continue;

    if (block.type === 'heading') {
      const headingFontSizes: Record<HeadingLevel, number> = {
        1: 20,
        2: 15.5,
        3: 13.5,
        4: 12.2,
        5: 11.2,
        6: 10.4,
        7: 9.8,
        8: 9.2,
      };
      const fontSize = headingFontSizes[block.level];
      const sp = block.spacing ? normalizeLineSpacing(block.spacing) : null;
      const lineMult = sp?.lineHeight ?? 1.35;
      const lineHeight = fontSize * lineMult;
      const spaceBefore = sp?.spaceBeforePt ?? (block.level === 1 ? 18 : block.level <= 3 ? 13 : 10);
      const spaceAfter = sp?.spaceAfterPt ?? 6;
      doc.setFont('times', 'bold');
      doc.setFontSize(fontSize);
      doc.setTextColor(20, 20, 20);
      const renderedText = block.level >= 6 ? plain.toUpperCase() : plain;
      const lines = doc.splitTextToSize(renderedText, contentWidth) as string[];
      ensureSpace(spaceBefore + lines.length * lineHeight + spaceAfter);
      if (y > marginTop) y += spaceBefore;
      for (const line of lines) {
        doc.text(line, marginLeft, y);
        y += lineHeight;
      }
      y += spaceAfter;
      continue;
    }

    if (block.type === 'blockquote') {
      const fontSize = 11.5;
      const lineHeight = 16.5;
      doc.setFont('times', 'italic');
      doc.setFontSize(fontSize);
      doc.setTextColor(40, 40, 40);
      const indent = 24;
      const lines = doc.splitTextToSize(plain, contentWidth - indent) as string[];
      ensureSpace(lines.length * lineHeight + 14);
      const startY = y - 10;
      for (const line of lines) {
        ensureSpace(lineHeight);
        doc.text(line, marginLeft + indent, y);
        y += lineHeight;
      }
      doc.setDrawColor(140, 140, 140);
      doc.setLineWidth(1.5);
      doc.line(marginLeft + 10, startY, marginLeft + 10, y - 6);
      y += 10;
      continue;
    }

    if (block.type === 'list-item') {
      const fontSize = 11.5;
      const lineHeight = 16.5;
      const prefix = block.ordered ? `${block.index}. ` : '•  ';
      doc.setFont('times', 'normal');
      doc.setFontSize(fontSize);
      doc.setTextColor(20, 20, 20);
      const indent = 20;
      const lines = doc.splitTextToSize(prefix + plain, contentWidth - indent) as string[];
      for (const line of lines) {
        ensureSpace(lineHeight);
        doc.text(line, marginLeft + indent, y);
        y += lineHeight;
      }
      y += 4;
      continue;
    }

    // Standard body paragraph & semantic text styles (supports custom spacing + indents)
    const allBold =
      block.textStyle === 'title' ||
      (block.runs.length > 0 && block.runs.every((r) => !r.text.trim() || r.bold));
    const allItalic =
      block.textStyle === 'caption' ||
      block.textStyle === 'epigraph' ||
      (block.runs.length > 0 && block.runs.every((r) => !r.text.trim() || r.italic));
    const fontStyle = allBold && allItalic ? 'bolditalic' : allBold ? 'bold' : allItalic ? 'italic' : 'normal';

    const fontSize =
      block.textStyle === 'title'
        ? 23
        : block.textStyle === 'subtitle'
        ? 14.5
        : block.textStyle === 'lead'
        ? 13.5
        : block.textStyle === 'caption'
        ? 10
        : block.textStyle === 'footnote'
        ? 9.5
        : 12;
    const sp = block.spacing ? normalizeLineSpacing(block.spacing) : null;
    const lineMult = sp?.lineHeight ?? 1.46;
    const lineHeight = fontSize * lineMult;
    const spaceBefore = sp?.spaceBeforePt ?? (block.textStyle === 'callout' ? 6 : 0);
    const spaceAfter = sp?.spaceAfterPt ?? (block.textStyle === 'title' ? 12 : 10);

    if (spaceBefore > 0 && y > marginTop) {
      y += spaceBefore;
    }

    doc.setFont('times', fontStyle);
    doc.setFontSize(fontSize);
    doc.setTextColor(
      block.textStyle === 'subtitle' || block.textStyle === 'caption' || block.textStyle === 'footnote'
        ? 80
        : 20,
      block.textStyle === 'subtitle' || block.textStyle === 'caption' || block.textStyle === 'footnote'
        ? 80
        : 20,
      block.textStyle === 'subtitle' || block.textStyle === 'caption' || block.textStyle === 'footnote'
        ? 80
        : 20
    );

    const normIndent = normalizeParagraphIndent(block.indent);
    const leftPt = normIndent.leftIndent * 72;
    const rightPt = normIndent.rightIndent * 72;
    const specialPt = normIndent.specialIndent * 72;

    let firstLineX = marginLeft + leftPt;
    let bodyLineX = marginLeft + leftPt;
    if (normIndent.specialType === 'first-line' && specialPt > 0) {
      firstLineX = marginLeft + leftPt + specialPt;
    } else if (normIndent.specialType === 'hanging' && specialPt > 0) {
      bodyLineX = marginLeft + leftPt + specialPt;
    }

    const firstLineWidth = Math.max(120, contentWidth - (firstLineX - marginLeft) - rightPt);
    const bodyLineWidth = Math.max(120, contentWidth - (bodyLineX - marginLeft) - rightPt);

    if (firstLineX !== bodyLineX) {
      const firstPass = doc.splitTextToSize(plain, firstLineWidth) as string[];
      const firstLine = firstPass[0] ?? '';
      const remainder = plain.slice(firstLine.length).trimStart();
      ensureSpace(lineHeight);
      doc.text(firstLine, firstLineX, y);
      y += lineHeight;

      if (remainder) {
        const restLines = doc.splitTextToSize(remainder, bodyLineWidth) as string[];
        for (const line of restLines) {
          ensureSpace(lineHeight);
          doc.text(line, bodyLineX, y);
          y += lineHeight;
        }
      }
    } else {
      const lines = doc.splitTextToSize(plain, bodyLineWidth) as string[];
      for (const line of lines) {
        ensureSpace(lineHeight);
        if (block.textStyle === 'epigraph') {
          doc.text(line, pageWidth - marginRight - rightPt, y, { align: 'right' });
        } else {
          doc.text(line, bodyLineX, y);
        }
        y += lineHeight;
      }
    }
    y += spaceAfter;
  }

  // Add subtle page numbers on every page footer
  const totalPages = doc.getNumberOfPages();
  doc.setFont('times', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(120, 120, 120);
  const footerY = Math.min(pageHeight - 18, pageHeight - marginBottom / 2);
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.text(`${p}`, pageWidth / 2, footerY, { align: 'center' });
  }

  const arrBuf = doc.output('arraybuffer');
  return new Uint8Array(arrBuf);
}

// ============================================================================
// 5. UNIFIED EXPORT DISPATCHER & IMPORT PARSERS (.docx / .odt)
// ============================================================================

export async function buildExportPayload(
  format: ExportFormat,
  title: string,
  contentHtml: string,
  pageSetup?: PageSetupConfig
): Promise<{ blob: Blob; bytes: Uint8Array; filename: string; mimeType: string }> {
  const safeBase = sanitizeFilename(title);
  const meta = EXPORT_FORMATS.find((f) => f.id === format) ?? EXPORT_FORMATS[0];

  if (format === 'md') {
    const md = htmlToMarkdown(contentHtml);
    const bytes = new TextEncoder().encode(md);
    return {
      blob: new Blob([bytes.buffer as ArrayBuffer], { type: meta.mimeType }),
      bytes,
      filename: `${safeBase}.md`,
      mimeType: meta.mimeType,
    };
  }
  if (format === 'docx') {
    const bytes = await buildDocxBytes(title, contentHtml, pageSetup);
    return {
      blob: new Blob([bytes.buffer as ArrayBuffer], { type: meta.mimeType }),
      bytes,
      filename: `${safeBase}.docx`,
      mimeType: meta.mimeType,
    };
  }
  if (format === 'odt') {
    const bytes = await buildOdtBytes(title, contentHtml, pageSetup);
    return {
      blob: new Blob([bytes.buffer as ArrayBuffer], { type: meta.mimeType }),
      bytes,
      filename: `${safeBase}.odt`,
      mimeType: meta.mimeType,
    };
  }
  if (format === 'epub') {
    const bytes = await buildEpubBytes(title, contentHtml);
    return {
      blob: new Blob([bytes.buffer as ArrayBuffer], { type: meta.mimeType }),
      bytes,
      filename: `${safeBase}.epub`,
      mimeType: meta.mimeType,
    };
  }
  const pdfBytes = buildPdfBytes(title, contentHtml, pageSetup);
  return {
    blob: new Blob([pdfBytes.buffer as ArrayBuffer], { type: meta.mimeType }),
    bytes: pdfBytes,
    filename: `${safeBase}.pdf`,
    mimeType: meta.mimeType,
  };
}

function extractDocxParagraphRunsHtml(pInner: string): string {
  const runParts: string[] = [];
  const rRegex = /<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/gi;
  let rMatch: RegExpExecArray | null;
  while ((rMatch = rRegex.exec(pInner)) !== null) {
    const rInner = rMatch[1] || '';
    const bold =
      /<w:b(?:\s+w:val="(?:true|1)")?\s*\/?>/i.test(rInner) &&
      !/<w:b\s+w:val="(?:false|0)"/i.test(rInner);
    const italic =
      /<w:i(?:\s+w:val="(?:true|1)")?\s*\/?>/i.test(rInner) &&
      !/<w:i\s+w:val="(?:false|0)"/i.test(rInner);
    const underline = /<w:u\s+w:val="(?!none)[^"]+"/i.test(rInner);

    const tRegex = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:br\s*\/?>/gi;
    let tMatch: RegExpExecArray | null;
    let chunk = '';
    while ((tMatch = tRegex.exec(rInner)) !== null) {
      if (/^<w:br/i.test(tMatch[0])) {
        chunk += '<br />';
      } else {
        chunk += escapeXml(decodeXmlEntities(tMatch[1] || ''));
      }
    }
    if (!chunk) continue;
    if (underline) chunk = `<u>${chunk}</u>`;
    if (italic) chunk = `<em>${chunk}</em>`;
    if (bold) chunk = `<strong>${chunk}</strong>`;
    runParts.push(chunk);
  }
  return runParts.join('').trim();
}

/**
 * Imports a Microsoft Word (.docx) file directly into PhosphorWrite HTML offline
 * (preserving headings, bold/italic/underline, custom indents, tables, embedded images,
 * and manual page breaks from <w:br w:type="page"/> and <w:pageBreakBefore/>).
 */
export async function parseDocxBytesToHtml(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) {
    throw new Error('Could not find word/document.xml inside this .docx file.');
  }

  // Detect Word paragraph styles that have "Page break before" enabled (e.g., Chapter Heading styles)
  const styleBreakBeforeIds = new Set<string>();
  const stylesXml = await zip.file('word/styles.xml')?.async('string');
  if (stylesXml) {
    const styleRegex = /<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/gi;
    let sMatch: RegExpExecArray | null;
    while ((sMatch = styleRegex.exec(stylesXml)) !== null) {
      const styleId = sMatch[1]?.match(/\bw:styleId="([^"]+)"/i)?.[1]?.toLowerCase();
      const sInner = sMatch[2] || '';
      if (
        styleId &&
        /<w:pageBreakBefore(?:\s+w:val="(?:true|1)")?\s*\/?>/i.test(sInner) &&
        !/<w:pageBreakBefore\s+w:val="(?:false|0)"/i.test(sInner)
      ) {
        styleBreakBeforeIds.add(styleId);
      }
    }
  }

  // Load image relationships so embedded Word pictures restore as inline data URLs
  const imageDataUrlByRel = new Map<string, string>();
  const relsXml = await zip.file('word/_rels/document.xml.rels')?.async('string');
  if (relsXml) {
    const relRegex = /<Relationship\b([^>]+?)\/?>/gi;
    let relMatch: RegExpExecArray | null;
    while ((relMatch = relRegex.exec(relsXml)) !== null) {
      const attrs = relMatch[1] || '';
      const id = attrs.match(/\bId="([^"]+)"/i)?.[1];
      const target = attrs.match(/\bTarget="([^"]+)"/i)?.[1];
      const type = attrs.match(/\bType="([^"]+)"/i)?.[1] || '';
      if (!id || !target || !type.toLowerCase().includes('/image')) continue;
      const normalizedPath = target.startsWith('/')
        ? target.slice(1)
        : target.startsWith('word/')
        ? target
        : `word/${target.replace(/^\.\//, '')}`;
      const mediaFile = zip.file(normalizedPath);
      if (!mediaFile) continue;
      const mediaBytes = await mediaFile.async('uint8array');
      const extMatch = normalizedPath.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() || 'png';
      const mime =
        extMatch === 'jpg' || extMatch === 'jpeg'
          ? 'image/jpeg'
          : extMatch === 'gif'
          ? 'image/gif'
          : extMatch === 'webp'
          ? 'image/webp'
          : 'image/png';
      imageDataUrlByRel.set(id, `data:${mime};base64,${uint8ArrayToBase64(mediaBytes)}`);
    }
  }

  const bodyMatch = docXml.match(/<w:body(?:\s[^>]*)?>([\s\S]*?)<\/w:body>/i);
  const bodyContent = bodyMatch ? bodyMatch[1] : docXml;

  const htmlParts: string[] = [];
  const topBlockRegex =
    /(<w:tbl(?:\s[^>]*)?>[\s\S]*?<\/w:tbl>)|(<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>)/gi;
  let bMatch: RegExpExecArray | null;

  while ((bMatch = topBlockRegex.exec(bodyContent)) !== null) {
    // 1. Word Table
    if (bMatch[1]) {
      const tblXml = bMatch[1];
      const rowHtmlList: string[] = [];
      const trRegex = /<w:tr(?:\s[^>]*)?>([\s\S]*?)<\/w:tr>/gi;
      let trMatch: RegExpExecArray | null;
      let rowIndex = 0;
      while ((trMatch = trRegex.exec(tblXml)) !== null) {
        const trInner = trMatch[1] || '';
        const isHeaderRow =
          /<w:tblHeader\b/i.test(trInner) ||
          (rowIndex === 0 && /<w:shd\b[^>]*w:fill="(?!auto|ffffff)/i.test(trInner));
        const cellTag = isHeaderRow ? 'th' : 'td';
        const cellsHtml: string[] = [];
        const tcRegex = /<w:tc(?:\s[^>]*)?>([\s\S]*?)<\/w:tc>/gi;
        let tcMatch: RegExpExecArray | null;
        while ((tcMatch = tcRegex.exec(trInner)) !== null) {
          const tcInner = tcMatch[1] || '';
          const cellPs: string[] = [];
          const cellPRegex = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/gi;
          let cpMatch: RegExpExecArray | null;
          while ((cpMatch = cellPRegex.exec(tcInner)) !== null) {
            const text = extractDocxParagraphRunsHtml(cpMatch[1] || '');
            if (text) cellPs.push(text);
          }
          cellsHtml.push(`<${cellTag}><p>${cellPs.join('<br />')}</p></${cellTag}>`);
        }
        if (cellsHtml.length > 0) {
          rowHtmlList.push(`<tr>${cellsHtml.join('')}</tr>`);
          rowIndex += 1;
        }
      }
      if (rowHtmlList.length > 0) {
        htmlParts.push(`<table><tbody>${rowHtmlList.join('')}</tbody></table>`);
      }
      continue;
    }

    // 2. Word Paragraph (manual page breaks, embedded DrawingML images, headings, indents)
    const pXml = bMatch[2] || '';
    const pInner = pXml.replace(/^<w:p(?:\s[^>]*)?>/i, '').replace(/<\/w:p>$/i, '');
    const pPrInner = pInner.match(/<w:pPr(?:\s[^>]*)?>([\s\S]*?)<\/w:pPr>/i)?.[1] || '';

    const styleMatch = pInner.match(/<w:pStyle\s+w:val="([^"]+)"/i);
    const styleVal = (styleMatch?.[1] || '').toLowerCase();

    // Detect paragraph-level or style-level "Page break before" (standard chapter breaks in Word/Scrivener)
    const hasExplicitPageBreakBefore =
      /<w:pageBreakBefore(?:\s+w:val="(?:true|1)")?\s*\/?>/i.test(pPrInner) &&
      !/<w:pageBreakBefore\s+w:val="(?:false|0)"/i.test(pPrInner);
    const hasExplicitPageBreakBeforeOff = /<w:pageBreakBefore\s+w:val="(?:false|0)"/i.test(pPrInner);
    const hasStylePageBreakBefore =
      !hasExplicitPageBreakBeforeOff && styleVal.length > 0 && styleBreakBeforeIds.has(styleVal);

    if (hasExplicitPageBreakBefore || (hasStylePageBreakBefore && htmlParts.length > 0)) {
      htmlParts.push('<div data-type="page-break"></div>');
    }

    // Detect inline hard page breaks (<w:br w:type="page"/>) — ignoring soft <w:lastRenderedPageBreak/>
    const pageBrMatches = pInner.match(/<w:br\b[^>]*w:type="page"[^>]*\/?>/gi);
    const hasInlinePageBreak = Boolean(pageBrMatches && pageBrMatches.length > 0);
    const firstBrIndex = hasInlinePageBreak
      ? pInner.search(/<w:br\b[^>]*w:type="page"[^>]*\/?>/i)
      : -1;
    const firstTextIndex = pInner.search(/<w:t(?:\s[^>]*)?>/i);

    const blipRegex = /<a:blip\b[^>]*r:embed="([^"]+)"[^>]*\/?>/gi;
    let blipMatch: RegExpExecArray | null;
    while ((blipMatch = blipRegex.exec(pInner)) !== null) {
      const dataUrl = imageDataUrlByRel.get(blipMatch[1]);
      if (dataUrl) {
        const jcVal = pInner.match(/<w:jc\s+w:val="(left|center|right)"/i)?.[1] || 'center';
        const descrVal =
          pInner.match(/<wp:docPr\b[^>]*descr="([^"]*)"/i)?.[1] ||
          pInner.match(/<pic:cNvPr\b[^>]*descr="([^"]*)"/i)?.[1] ||
          '';
        htmlParts.push(
          `<img src="${dataUrl}" alt="${escapeXml(decodeXmlEntities(descrVal))}" data-width="75" data-align="${jcVal}" />`
        );
      }
    }

    let headingLevel: HeadingLevel | null = null;
    let importedTextStyle: ParagraphTextStyle | null = null;
    const headingMatch = styleVal.match(/^heading\s*([1-8])$/);
    if (headingMatch) {
      headingLevel = clampHeadingLevel(Number(headingMatch[1]));
    } else if (styleVal === 'title') {
      importedTextStyle = 'title';
    } else if (styleVal === 'subtitle') {
      importedTextStyle = 'subtitle';
    } else if (styleVal === 'caption') {
      importedTextStyle = 'caption';
    } else if (styleVal === 'footnotetext' || styleVal === 'footnote text') {
      importedTextStyle = 'footnote';
    }

    const joined = extractDocxParagraphRunsHtml(pInner);

    if (!joined) {
      if (hasInlinePageBreak && pageBrMatches) {
        for (let k = 0; k < pageBrMatches.length; k++) {
          htmlParts.push('<div data-type="page-break"></div>');
        }
      }
      continue;
    }

    // If a hard page break occurs before the text inside the same paragraph, place it before
    if (hasInlinePageBreak && firstTextIndex !== -1 && firstBrIndex < firstTextIndex) {
      htmlParts.push('<div data-type="page-break"></div>');
    }

    // Parse optional Word line/paragraph spacing (<w:spacing w:line="..." w:before="..." w:after="..."/>)
    const spacingTag = pPrInner.match(/<w:spacing\s+([^/>]+)\/?\s*>/i)?.[1] || '';
    const wLineRaw = spacingTag.match(/w:line="(\d+)"/i)?.[1];
    const wLineRule = spacingTag.match(/w:lineRule="([^"]+)"/i)?.[1]?.toLowerCase() || 'auto';
    const wBeforeRaw = spacingTag.match(/w:before="(\d+)"/i)?.[1];
    const wAfterRaw = spacingTag.match(/w:after="(\d+)"/i)?.[1];
    const importedSpacing = normalizeLineSpacing({
      lineHeight:
        wLineRaw && wLineRule === 'auto' && Number(wLineRaw) !== 276
          ? Math.round((Number(wLineRaw) / 240) * 100) / 100
          : null,
      spaceBeforePt: wBeforeRaw ? Math.round((Number(wBeforeRaw) / 20) * 2) / 2 : null,
      spaceAfterPt:
        wAfterRaw && Number(wAfterRaw) !== 160 ? Math.round((Number(wAfterRaw) / 20) * 2) / 2 : null,
    });

    if (headingLevel !== null) {
      const spAttrs: string[] = [];
      if (hasCustomSpacing(importedSpacing)) {
        const spStyle = buildSpacingInlineStyle(importedSpacing);
        if (spStyle) spAttrs.push(`style="${spStyle}"`);
        if (importedSpacing.lineHeight !== null) spAttrs.push(`data-line-height="${importedSpacing.lineHeight}"`);
        if (importedSpacing.spaceBeforePt !== null) spAttrs.push(`data-space-before="${importedSpacing.spaceBeforePt}"`);
        if (importedSpacing.spaceAfterPt !== null) spAttrs.push(`data-space-after="${importedSpacing.spaceAfterPt}"`);
      }
      const attrStr = spAttrs.length > 0 ? ` ${spAttrs.join(' ')}` : '';
      if (headingLevel <= 6) {
        htmlParts.push(`<h${headingLevel}${attrStr}>${joined}</h${headingLevel}>`);
      } else {
        htmlParts.push(
          `<div role="heading" aria-level="${headingLevel}" data-heading-level="${headingLevel}" class="pw-heading pw-h${headingLevel}"${attrStr}>${joined}</div>`
        );
      }
    } else {
      const indTag = pInner.match(/<w:ind\s+([^/>]+)\/?\s*>/i)?.[1] || '';
      const twipToIn = (val?: string) => (val ? Math.round((Number(val) / 1440) * 100) / 100 : 0);
      const wLeft = twipToIn(indTag.match(/w:left="(\d+)"/i)?.[1]);
      const wRight = twipToIn(indTag.match(/w:right="(\d+)"/i)?.[1]);
      const wFirst = twipToIn(indTag.match(/w:firstLine="(\d+)"/i)?.[1]);
      const wHanging = twipToIn(indTag.match(/w:hanging="(\d+)"/i)?.[1]);

      const importedIndent = normalizeParagraphIndent(
        wHanging > 0
          ? {
              leftIndent: Math.max(0, wLeft - wHanging),
              rightIndent: wRight,
              specialType: 'hanging',
              specialIndent: wHanging,
            }
          : {
              leftIndent: wLeft,
              rightIndent: wRight,
              specialType: wFirst > 0 ? 'first-line' : 'none',
              specialIndent: wFirst,
            }
      );

      const dataParts: string[] = [];
      const inlineStyles: string[] = [];
      if (hasNonZeroIndent(importedIndent)) {
        const indStyle = buildIndentInlineStyle(importedIndent);
        if (indStyle) inlineStyles.push(indStyle);
        if (importedIndent.leftIndent > 0) dataParts.push(`data-left-indent="${importedIndent.leftIndent}"`);
        if (importedIndent.rightIndent > 0) dataParts.push(`data-right-indent="${importedIndent.rightIndent}"`);
        if (importedIndent.specialType !== 'none' && importedIndent.specialIndent > 0) {
          dataParts.push(`data-special-indent-type="${importedIndent.specialType}"`);
          dataParts.push(`data-special-indent="${importedIndent.specialIndent}"`);
        }
      }
      if (hasCustomSpacing(importedSpacing)) {
        const spStyle = buildSpacingInlineStyle(importedSpacing);
        if (spStyle) inlineStyles.push(spStyle);
        if (importedSpacing.lineHeight !== null) dataParts.push(`data-line-height="${importedSpacing.lineHeight}"`);
        if (importedSpacing.spaceBeforePt !== null) dataParts.push(`data-space-before="${importedSpacing.spaceBeforePt}"`);
        if (importedSpacing.spaceAfterPt !== null) dataParts.push(`data-space-after="${importedSpacing.spaceAfterPt}"`);
      }
      if (importedTextStyle) {
        dataParts.push(`data-text-style="${importedTextStyle}"`);
        dataParts.push(`class="pw-text-style-${importedTextStyle}"`);
      }
      if (inlineStyles.length > 0) {
        dataParts.unshift(`style="${inlineStyles.join('; ')}"`);
      }
      const attrStr = dataParts.length > 0 ? ` ${dataParts.join(' ')}` : '';
      htmlParts.push(`<p${attrStr}>${joined}</p>`);
    }

    // If a hard page break occurs after the text inside the same paragraph, place it after
    if (hasInlinePageBreak && (firstTextIndex === -1 || firstBrIndex >= firstTextIndex)) {
      htmlParts.push('<div data-type="page-break"></div>');
    }
  }

  return sanitizeHtmlForEditor(htmlParts.join('') || '<p></p>');
}

/**
 * Imports a LibreOffice Writer (.odt) file directly into PhosphorWrite HTML offline,
 * recognizing manual page breaks stored via fo:break-before="page" and fo:break-after="page"
 * in both content.xml automatic styles and styles.xml named styles.
 */
export async function parseOdtBytesToHtml(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const contentXml = await zip.file('content.xml')?.async('string');
  if (!contentXml) {
    throw new Error('Could not find content.xml inside this .odt file.');
  }
  const stylesXml = (await zip.file('styles.xml')?.async('string')) || '';

  // Collect any paragraph/heading styles configured with manual page breaks
  const breakBeforeStyles = new Set<string>();
  const breakAfterStyles = new Set<string>();
  const collectOdtBreakStyles = (xml: string) => {
    const styleRegex = /<style:style\b([^>]*)>([\s\S]*?)<\/style:style>/gi;
    let sMatch: RegExpExecArray | null;
    while ((sMatch = styleRegex.exec(xml)) !== null) {
      const styleName = sMatch[1]?.match(/\bstyle:name="([^"]+)"/i)?.[1];
      const sInner = sMatch[2] || '';
      if (!styleName) continue;
      if (/\bfo:break-before="page"/i.test(sInner)) {
        breakBeforeStyles.add(styleName);
      }
      if (/\bfo:break-after="page"/i.test(sInner)) {
        breakAfterStyles.add(styleName);
      }
    }
  };
  collectOdtBreakStyles(stylesXml);
  collectOdtBreakStyles(contentXml);

  const htmlParts: string[] = [];
  // Match both paired <text:p>...</text:p> and self-closing <text:p .../> break nodes
  const blockRegex = /<text:(h|p)([^>]*?)(?:\/>|>([\s\S]*?)<\/text:\1>)/gi;
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(contentXml)) !== null) {
    const kind = match[1];
    const attrs = match[2] || '';
    const inner = match[3] || '';
    const styleName = attrs.match(/\btext:style-name="([^"]+)"/i)?.[1] || '';
    const hasBreakBefore = styleName.length > 0 && breakBeforeStyles.has(styleName);
    const hasBreakAfter = styleName.length > 0 && breakAfterStyles.has(styleName);

    const plain = decodeXmlEntities(
      inner
        .replace(/<text:line-break\s*\/>/gi, '\n')
        .replace(/<text:tab\s*\/>/gi, ' ')
        .replace(/<text:s(?:\s+text:c="(\d+)")?\s*\/>/gi, (_, c: string) => ' '.repeat(Number(c) || 1))
        .replace(/<[^>]+>/g, '')
    ).trim();

    if (!plain) {
      if (hasBreakBefore || hasBreakAfter) {
        htmlParts.push('<div data-type="page-break"></div>');
      }
      continue;
    }

    if (hasBreakBefore && htmlParts.length > 0) {
      htmlParts.push('<div data-type="page-break"></div>');
    }

    const escaped = escapeXml(plain).replace(/\n/g, '<br />');

    if (kind === 'h') {
      const levelMatch = attrs.match(/text:outline-level="(\d+)"/i);
      const level = clampHeadingLevel(Number(levelMatch?.[1]) || 1);
      if (level <= 6) {
        htmlParts.push(`<h${level}>${escaped}</h${level}>`);
      } else {
        htmlParts.push(
          `<div role="heading" aria-level="${level}" data-heading-level="${level}" class="pw-heading pw-h${level}">${escaped}</div>`
        );
      }
    } else {
      htmlParts.push(`<p>${escaped}</p>`);
    }

    if (hasBreakAfter) {
      htmlParts.push('<div data-type="page-break"></div>');
    }
  }

  return sanitizeHtmlForEditor(htmlParts.join('') || '<p></p>');
}
