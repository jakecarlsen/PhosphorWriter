import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import type { ParagraphIndentConfig } from '../types/editor';
import { htmlToMarkdown, sanitizeHtmlForEditor } from './documentLogic';
import {
  buildIndentInlineStyle,
  hasNonZeroIndent,
  normalizeParagraphIndent,
  parseIndentFromHtmlAttrs,
} from './indentLogic';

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

export type DocBlock =
  | { type: 'heading'; level: 1 | 2 | 3; runs: DocInlineRun[] }
  | { type: 'paragraph'; runs: DocInlineRun[]; indent?: ParagraphIndentConfig }
  | { type: 'blockquote'; runs: DocInlineRun[] }
  | { type: 'list-item'; ordered: boolean; index: number; runs: DocInlineRun[] }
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

/**
 * Pure HTML -> structured blocks parser (works identically in browser & Node tests).
 */
export function parseHtmlToBlocks(html: string): DocBlock[] {
  const blocks: DocBlock[] = [];
  const clean = html.replace(/\r\n/g, '\n');
  const blockRegex =
    /<(h1|h2|h3|p|blockquote|ul|ol)((?:\s[^>]*)?)>([\s\S]*?)<\/\1>|<hr\s*\/?>/gi;

  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(clean)) !== null) {
    const full = match[0];
    if (/^<hr/i.test(full)) {
      blocks.push({ type: 'hr' });
      continue;
    }

    const tag = (match[1] || '').toLowerCase();
    const attrs = match[2] || '';
    const inner = match[3] || '';

    if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
      const level = Number(tag.slice(1)) as 1 | 2 | 3;
      const runs = parseInlineRuns(inner);
      if (runs.some((r) => r.text.trim())) {
        blocks.push({ type: 'heading', level, runs });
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
      const runs = parseInlineRuns(inner);
      if (runs.some((r) => r.text.trim())) {
        const indent = parseIndentFromHtmlAttrs(attrs);
        blocks.push(indent ? { type: 'paragraph', runs, indent } : { type: 'paragraph', runs });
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

export async function buildDocxBytes(title: string, contentHtml: string): Promise<Uint8Array> {
  const blocks = parseHtmlToBlocks(contentHtml);
  const zip = new JSZip();

  const bodyXml = blocks
    .map((block) => {
      if (block.type === 'hr') {
        return `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="A0A0A0"/></w:pBdr><w:spacing w:before="160" w:after="160"/></w:pPr></w:p>`;
      }
      if (block.type === 'heading') {
        return `<w:p><w:pPr><w:pStyle w:val="Heading${block.level}"/></w:pPr>${renderDocxRuns(block.runs)}</w:p>`;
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
      return `<w:p><w:pPr>${indXml}<w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr>${renderDocxRuns(block.runs)}</w:p>`;
    })
    .join('\n');

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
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

  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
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
    <w:rPr><w:b/><w:sz w:val="26"/></w:rPr>
  </w:style>
</w:styles>`
  );

  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
${bodyXml}
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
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

export async function buildOdtBytes(title: string, contentHtml: string): Promise<Uint8Array> {
  const blocks = parseHtmlToBlocks(contentHtml);
  const zip = new JSZip();

  // ODF spec requires mimetype to be the FIRST entry and UNCOMPRESSED (STORE)
  zip.file('mimetype', 'application/vnd.oasis.opendocument.text', { compression: 'STORE' });

  const autoStylesMap = new Map<string, { name: string; propsXml: string }>();
  const getOdtIndentStyleName = (indent?: ParagraphIndentConfig): string => {
    if (!indent || !hasNonZeroIndent(indent)) return 'Text_20_body';
    const norm = normalizeParagraphIndent(indent);
    const key = `${norm.leftIndent}|${norm.rightIndent}|${norm.specialType}|${norm.specialIndent}`;
    const existing = autoStylesMap.get(key);
    if (existing) return existing.name;

    const name = `P_Indent_${autoStylesMap.size + 1}`;
    const attrs: string[] = [];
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

    const propsXml = `    <style:style style:name="${name}" style:family="paragraph" style:parent-style-name="Text_20_body">\n      <style:paragraph-properties ${attrs.join(' ')}/>\n    </style:style>`;
    autoStylesMap.set(key, { name, propsXml });
    return name;
  };

  const bodyParts: string[] = [];
  for (const block of blocks) {
    if (block.type === 'hr') {
      bodyParts.push('<text:p text:style-name="P_Rule"/>');
    } else if (block.type === 'heading') {
      bodyParts.push(
        `<text:h text:style-name="Heading_20_${block.level}" text:outline-level="${block.level}">${renderOdtRuns(block.runs)}</text:h>`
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
    } else {
      const pStyle = getOdtIndentStyleName(block.indent);
      bodyParts.push(
        `<text:p text:style-name="${pStyle}">${renderOdtRuns(block.runs)}</text:p>`
      );
    }
  }

  zip.file(
    'META-INF/manifest.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">
  <manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="application/vnd.oasis.opendocument.text"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`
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
      <style:text-properties fo:font-size="13pt" fo:font-weight="bold"/>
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
    <style:style style:name="T_Bold" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>
    <style:style style:name="T_Italic" style:family="text"><style:text-properties fo:font-style="italic"/></style:style>
    <style:style style:name="T_BoldItalic" style:family="text"><style:text-properties fo:font-weight="bold" fo:font-style="italic"/></style:style>
    <style:style style:name="T_Underline" style:family="text"><style:text-properties style:text-underline-style="solid"/></style:style>
    <style:style style:name="T_Strike" style:family="text"><style:text-properties style:text-line-through-style="solid"/></style:style>
    <style:style style:name="T_Code" style:family="text"><style:text-properties fo:font-family="Courier New" fo:font-size="10.5pt"/></style:style>
  </office:styles>
</office:document-styles>`
  );

  const autoStylesBlock =
    autoStylesMap.size > 0
      ? `  <office:automatic-styles>\n${Array.from(autoStylesMap.values())
          .map((s) => s.propsXml)
          .join('\n')}\n  </office:automatic-styles>\n`
      : '';

  zip.file(
    'content.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.2">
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
h2 { font-size: 1.35em; line-height: 1.3; margin: 1.2em 0 0.5em; page-break-after: avoid; }
h3 { font-size: 1.12em; line-height: 1.35; margin: 1em 0 0.4em; page-break-after: avoid; }
p { margin: 0 0 0.85em; }
blockquote { margin: 1em 1.5em; padding-left: 0.9em; border-left: 2px solid #888; font-style: italic; }
ul, ol { margin: 0.6em 0 0.9em; padding-left: 1.5em; }
li { margin-bottom: 0.3em; }
code { font-family: monospace; font-size: 0.9em; }
.u { text-decoration: underline; }
hr { border: none; border-top: 1px solid #aaa; margin: 1.5em 0; }`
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

  for (const block of blocks) {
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
      if (block.type === 'hr') {
        htmlParts.push('<hr/>');
      } else if (block.type === 'heading') {
        htmlParts.push(`<h${block.level}>${renderXhtmlRuns(block.runs)}</h${block.level}>`);
      } else if (block.type === 'blockquote') {
        htmlParts.push(`<blockquote><p>${renderXhtmlRuns(block.runs)}</p></blockquote>`);
      } else {
        const inlineStyle = block.indent ? buildIndentInlineStyle(block.indent) : '';
        const styleAttr = inlineStyle ? ` style="${escapeXml(inlineStyle)}"` : '';
        htmlParts.push(`<p${styleAttr}>${renderXhtmlRuns(block.runs)}</p>`);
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

  const manifestItems = chapters
    .map((c) => `    <item id="${c.id}" href="${c.file}" media-type="application/xhtml+xml"/>`)
    .join('\n');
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

export function buildPdfBytes(title: string, contentHtml: string): Uint8Array {
  const blocks = parseHtmlToBlocks(contentHtml);
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'letter',
    compress: true,
  });

  doc.setProperties({
    title: title || 'Untitled Document',
    creator: 'PhosphorWrite',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 612pt
  const pageHeight = doc.internal.pageSize.getHeight(); // 792pt
  const marginX = 72; // 1 inch
  const marginTop = 72;
  const marginBottom = 72;
  const contentWidth = pageWidth - marginX * 2;
  const maxY = pageHeight - marginBottom;

  let y = marginTop;

  const ensureSpace = (neededPt: number) => {
    if (y + neededPt > maxY) {
      doc.addPage();
      y = marginTop;
    }
  };

  for (const block of blocks) {
    if (block.type === 'hr') {
      ensureSpace(24);
      y += 8;
      doc.setDrawColor(160, 160, 160);
      doc.setLineWidth(0.75);
      doc.line(marginX, y, pageWidth - marginX, y);
      y += 16;
      continue;
    }

    const plain = runsPlainText(block.runs).trim();
    if (!plain) continue;

    if (block.type === 'heading') {
      const fontSize = block.level === 1 ? 20 : block.level === 2 ? 15 : 12.5;
      const lineHeight = fontSize * 1.35;
      const spaceBefore = block.level === 1 ? 18 : 14;
      doc.setFont('times', 'bold');
      doc.setFontSize(fontSize);
      const lines = doc.splitTextToSize(plain, contentWidth) as string[];
      ensureSpace(spaceBefore + lines.length * lineHeight + 10);
      if (y > marginTop) y += spaceBefore;
      for (const line of lines) {
        doc.text(line, marginX, y);
        y += lineHeight;
      }
      y += 6;
      continue;
    }

    if (block.type === 'blockquote') {
      const fontSize = 11.5;
      const lineHeight = 16.5;
      doc.setFont('times', 'italic');
      doc.setFontSize(fontSize);
      const indent = 24;
      const lines = doc.splitTextToSize(plain, contentWidth - indent) as string[];
      ensureSpace(lines.length * lineHeight + 14);
      const startY = y - 10;
      for (const line of lines) {
        ensureSpace(lineHeight);
        doc.text(line, marginX + indent, y);
        y += lineHeight;
      }
      doc.setDrawColor(140, 140, 140);
      doc.setLineWidth(1.5);
      doc.line(marginX + 10, startY, marginX + 10, y - 6);
      y += 10;
      continue;
    }

    if (block.type === 'list-item') {
      const fontSize = 11.5;
      const lineHeight = 16.5;
      const prefix = block.ordered ? `${block.index}. ` : '•  ';
      doc.setFont('times', 'normal');
      doc.setFontSize(fontSize);
      const indent = 20;
      const lines = doc.splitTextToSize(prefix + plain, contentWidth - indent) as string[];
      for (const line of lines) {
        ensureSpace(lineHeight);
        doc.text(line, marginX + indent, y);
        y += lineHeight;
      }
      y += 4;
      continue;
    }

    // Standard body paragraph (supports custom Left/Right/First-Line/Hanging indentation)
    const allBold = block.runs.length > 0 && block.runs.every((r) => !r.text.trim() || r.bold);
    const allItalic = block.runs.length > 0 && block.runs.every((r) => !r.text.trim() || r.italic);
    const fontStyle = allBold && allItalic ? 'bolditalic' : allBold ? 'bold' : allItalic ? 'italic' : 'normal';

    const fontSize = 12;
    const lineHeight = 17.5;
    doc.setFont('times', fontStyle);
    doc.setFontSize(fontSize);

    const normIndent = normalizeParagraphIndent(block.indent);
    const leftPt = normIndent.leftIndent * 72;
    const rightPt = normIndent.rightIndent * 72;
    const specialPt = normIndent.specialIndent * 72;

    let firstLineX = marginX + leftPt;
    let bodyLineX = marginX + leftPt;
    if (normIndent.specialType === 'first-line' && specialPt > 0) {
      firstLineX = marginX + leftPt + specialPt;
    } else if (normIndent.specialType === 'hanging' && specialPt > 0) {
      bodyLineX = marginX + leftPt + specialPt;
    }

    const firstLineWidth = Math.max(120, contentWidth - (firstLineX - marginX) - rightPt);
    const bodyLineWidth = Math.max(120, contentWidth - (bodyLineX - marginX) - rightPt);

    if (firstLineX !== bodyLineX) {
      // Split first line at its distinct width, then wrap remaining words at bodyLineWidth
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
        doc.text(line, bodyLineX, y);
        y += lineHeight;
      }
    }
    y += 10;
  }

  // Add subtle page numbers on every page footer
  const totalPages = doc.getNumberOfPages();
  doc.setFont('times', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(120, 120, 120);
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.text(`${p}`, pageWidth / 2, pageHeight - 36, { align: 'center' });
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
  contentHtml: string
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
    const bytes = await buildDocxBytes(title, contentHtml);
    return {
      blob: new Blob([bytes.buffer as ArrayBuffer], { type: meta.mimeType }),
      bytes,
      filename: `${safeBase}.docx`,
      mimeType: meta.mimeType,
    };
  }
  if (format === 'odt') {
    const bytes = await buildOdtBytes(title, contentHtml);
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
  const pdfBytes = buildPdfBytes(title, contentHtml);
  return {
    blob: new Blob([pdfBytes.buffer as ArrayBuffer], { type: meta.mimeType }),
    bytes: pdfBytes,
    filename: `${safeBase}.pdf`,
    mimeType: meta.mimeType,
  };
}

/**
 * Imports a Microsoft Word (.docx) file directly into PhosphorWrite HTML offline.
 */
export async function parseDocxBytesToHtml(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) {
    throw new Error('Could not find word/document.xml inside this .docx file.');
  }

  const htmlParts: string[] = [];
  const pRegex = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/gi;
  let pMatch: RegExpExecArray | null;

  while ((pMatch = pRegex.exec(docXml)) !== null) {
    const pInner = pMatch[1] || '';
    const styleMatch = pInner.match(/<w:pStyle\s+w:val="([^"]+)"/i);
    const styleVal = (styleMatch?.[1] || '').toLowerCase();
    let tag: 'h1' | 'h2' | 'h3' | 'p' = 'p';
    if (styleVal === 'heading1' || styleVal === 'heading 1' || styleVal === 'title') tag = 'h1';
    else if (styleVal === 'heading2' || styleVal === 'heading 2') tag = 'h2';
    else if (styleVal === 'heading3' || styleVal === 'heading 3') tag = 'h3';

    const runParts: string[] = [];
    const rRegex = /<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/gi;
    let rMatch: RegExpExecArray | null;
    while ((rMatch = rRegex.exec(pInner)) !== null) {
      const rInner = rMatch[1] || '';
      const bold = /<w:b(?:\s+w:val="(?:true|1)")?\s*\/?>/i.test(rInner) && !/<w:b\s+w:val="(?:false|0)"/i.test(rInner);
      const italic = /<w:i(?:\s+w:val="(?:true|1)")?\s*\/?>/i.test(rInner) && !/<w:i\s+w:val="(?:false|0)"/i.test(rInner);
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

    const joined = runParts.join('').trim();
    if (joined) {
      if (tag === 'p') {
        const indTag = pInner.match(/<w:ind\s+([^/>]+)\/?\s*>/i)?.[1] || '';
        const twipToIn = (val?: string) => (val ? Math.round((Number(val) / 1440) * 100) / 100 : 0);
        const wLeft = twipToIn(indTag.match(/w:left="(\d+)"/i)?.[1]);
        const wRight = twipToIn(indTag.match(/w:right="(\d+)"/i)?.[1]);
        const wFirst = twipToIn(indTag.match(/w:firstLine="(\d+)"/i)?.[1]);
        const wHanging = twipToIn(indTag.match(/w:hanging="(\d+)"/i)?.[1]);

        const importedIndent = normalizeParagraphIndent(
          wHanging > 0
            ? { leftIndent: Math.max(0, wLeft - wHanging), rightIndent: wRight, specialType: 'hanging', specialIndent: wHanging }
            : { leftIndent: wLeft, rightIndent: wRight, specialType: wFirst > 0 ? 'first-line' : 'none', specialIndent: wFirst }
        );
        if (hasNonZeroIndent(importedIndent)) {
          const style = buildIndentInlineStyle(importedIndent);
          const dataParts: string[] = [`style="${style}"`];
          if (importedIndent.leftIndent > 0) dataParts.push(`data-left-indent="${importedIndent.leftIndent}"`);
          if (importedIndent.rightIndent > 0) dataParts.push(`data-right-indent="${importedIndent.rightIndent}"`);
          if (importedIndent.specialType !== 'none' && importedIndent.specialIndent > 0) {
            dataParts.push(`data-special-indent-type="${importedIndent.specialType}"`);
            dataParts.push(`data-special-indent="${importedIndent.specialIndent}"`);
          }
          htmlParts.push(`<p ${dataParts.join(' ')}>${joined}</p>`);
          continue;
        }
      }
      htmlParts.push(`<${tag}>${joined}</${tag}>`);
    }
  }

  return sanitizeHtmlForEditor(htmlParts.join('') || '<p></p>');
}

/**
 * Imports a LibreOffice Writer (.odt) file directly into PhosphorWrite HTML offline.
 */
export async function parseOdtBytesToHtml(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const contentXml = await zip.file('content.xml')?.async('string');
  if (!contentXml) {
    throw new Error('Could not find content.xml inside this .odt file.');
  }

  const htmlParts: string[] = [];
  const blockRegex = /<text:(h|p)([^>]*)>([\s\S]*?)<\/text:\1>/gi;
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(contentXml)) !== null) {
    const kind = match[1];
    const attrs = match[2] || '';
    const inner = match[3] || '';
    const plain = decodeXmlEntities(
      inner
        .replace(/<text:line-break\s*\/>/gi, '\n')
        .replace(/<text:tab\s*\/>/gi, ' ')
        .replace(/<text:s(?:\s+text:c="(\d+)")?\s*\/>/gi, (_, c: string) => ' '.repeat(Number(c) || 1))
        .replace(/<[^>]+>/g, '')
    ).trim();

    if (!plain) continue;
    const escaped = escapeXml(plain).replace(/\n/g, '<br />');

    if (kind === 'h') {
      const levelMatch = attrs.match(/text:outline-level="(\d+)"/i);
      const level = Math.min(3, Math.max(1, Number(levelMatch?.[1]) || 1));
      htmlParts.push(`<h${level}>${escaped}</h${level}>`);
    } else {
      htmlParts.push(`<p>${escaped}</p>`);
    }
  }

  return sanitizeHtmlForEditor(htmlParts.join('') || '<p></p>');
}
