import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  buildDocxBytes,
  buildEpubBytes,
  buildOdtBytes,
  buildPdfBytes,
  parseDocxBytesToHtml,
  parseHtmlToBlocks,
  parseOdtBytesToHtml,
  sanitizeFilename,
} from './documentExport';
import {
  buildIndentInlineStyle,
  parseIndentFromHtmlAttrs,
} from './indentLogic';

const SAMPLE_HTML = `
<h1>Chapter One: The Signal</h1>
<p>She checked the <strong>amber terminal</strong> twice before <em>stepping outside</em>.</p>
<h2>Station Log</h2>
<ul>
  <li>Verify <strong>generator</strong> power</li>
  <li>Pack backup drives</li>
</ul>
<blockquote><p>Silence is just data waiting for a receiver.</p></blockquote>
<hr />
<h1>Chapter Two: Orbit</h1>
<p>The snow fell steadily across the runway.</p>
`;

const INDENTED_HTML = `
<h1>Chapter One</h1>
<p data-special-indent-type="first-line" data-special-indent="0.5" style="text-indent: 0.5in">The rain drummed steadily against the amber skylight as she opened the ledger and began the final chapter of the manuscript.</p>
<p data-left-indent="0.25" data-right-indent="0.25" data-special-indent-type="hanging" data-special-indent="0.5" style="margin-left: 0.75in; margin-right: 0.25in; text-indent: -0.5in">Carlsen, J. (2026). Notes on Deep-Space Continuity and Manuscript Formatting. Orbital Press.</p>
`;

test('parseHtmlToBlocks preserves headings, bold/italic runs, lists, quotes, and rules', () => {
  const blocks = parseHtmlToBlocks(SAMPLE_HTML);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[0].type === 'heading' ? blocks[0].level : 0, 1);
  assert.equal(blocks[1].type, 'paragraph');
  assert.ok(blocks[1].type === 'paragraph' && blocks[1].runs.some((r) => r.bold && r.text === 'amber terminal'));
  assert.ok(blocks.some((b) => b.type === 'list-item'));
  assert.ok(blocks.some((b) => b.type === 'blockquote'));
  assert.ok(blocks.some((b) => b.type === 'hr'));
});

test('buildIndentInlineStyle and parseIndentFromHtmlAttrs handle first-line, hanging, and left/right indents', () => {
  const firstLineStyle = buildIndentInlineStyle({
    leftIndent: 0,
    rightIndent: 0,
    specialType: 'first-line',
    specialIndent: 0.5,
  });
  assert.equal(firstLineStyle, 'text-indent: 0.5in');

  const hangingStyle = buildIndentInlineStyle({
    leftIndent: 0.25,
    rightIndent: 0.5,
    specialType: 'hanging',
    specialIndent: 0.5,
  });
  assert.equal(hangingStyle, 'margin-left: 0.75in; margin-right: 0.5in; text-indent: -0.5in');

  const parsedFromCss = parseIndentFromHtmlAttrs(`style="${hangingStyle}"`);
  assert.deepEqual(parsedFromCss, {
    leftIndent: 0.25,
    rightIndent: 0.5,
    specialType: 'hanging',
    specialIndent: 0.5,
  });
});

test('buildDocxBytes creates a valid Word OOXML archive that round-trips via parseDocxBytesToHtml', async () => {
  const bytes = await buildDocxBytes('My Novel', SAMPLE_HTML);
  assert.ok(bytes.byteLength > 500);

  const zip = await JSZip.loadAsync(bytes);
  assert.ok(zip.file('[Content_Types].xml'));
  assert.ok(zip.file('word/document.xml'));
  assert.ok(zip.file('word/styles.xml'));

  const docXml = await zip.file('word/document.xml')!.async('string');
  assert.ok(docXml.includes('Chapter One: The Signal'));
  assert.ok(docXml.includes('Heading1'));

  const restoredHtml = await parseDocxBytesToHtml(bytes);
  assert.ok(restoredHtml.includes('<h1>Chapter One: The Signal</h1>'));
  assert.ok(restoredHtml.includes('<strong>amber terminal</strong>'));
});

test('custom paragraph indentation exports to DOCX, ODT, EPUB, and PDF and round-trips in DOCX', async () => {
  // 1. Word DOCX (0.5 in = 720 twips)
  const docxBytes = await buildDocxBytes('Indented Novel', INDENTED_HTML);
  const docxZip = await JSZip.loadAsync(docxBytes);
  const docxXml = await docxZip.file('word/document.xml')!.async('string');
  assert.ok(docxXml.includes('w:firstLine="720"'), 'Expected 0.5in first-line indent (720 twips) in DOCX');
  assert.ok(docxXml.includes('w:hanging="720"'), 'Expected 0.5in hanging indent (720 twips) in DOCX');

  const roundTripped = await parseDocxBytesToHtml(docxBytes);
  assert.ok(roundTripped.includes('data-special-indent-type="first-line"'));
  assert.ok(roundTripped.includes('data-special-indent="0.5"'));
  assert.ok(roundTripped.includes('data-special-indent-type="hanging"'));

  // 2. LibreOffice ODT
  const odtBytes = await buildOdtBytes('Indented Novel', INDENTED_HTML);
  const odtZip = await JSZip.loadAsync(odtBytes);
  const odtXml = await odtZip.file('content.xml')!.async('string');
  assert.ok(odtXml.includes('fo:text-indent="0.5in"'), 'Expected 0.5in text-indent in ODT');
  assert.ok(odtXml.includes('fo:text-indent="-0.5in"'), 'Expected -0.5in hanging text-indent in ODT');

  // 3. EPUB 3.0
  const epubBytes = await buildEpubBytes('Indented Novel', INDENTED_HTML);
  const epubZip = await JSZip.loadAsync(epubBytes);
  const chapterXhtml = await epubZip.file('OEBPS/chapter-1.xhtml')!.async('string');
  assert.ok(chapterXhtml.includes('text-indent: 0.5in'), 'Expected 0.5in text-indent in EPUB');

  // 4. PDF
  const pdfBytes = buildPdfBytes('Indented Novel', INDENTED_HTML);
  assert.equal(new TextDecoder().decode(pdfBytes.slice(0, 5)), '%PDF-');
  assert.ok(pdfBytes.byteLength > 800);
});

test('buildOdtBytes creates a valid LibreOffice OpenDocument archive that round-trips via parseOdtBytesToHtml', async () => {
  const bytes = await buildOdtBytes('My Novel', SAMPLE_HTML);
  assert.ok(bytes.byteLength > 500);

  const zip = await JSZip.loadAsync(bytes);
  const mimetype = await zip.file('mimetype')!.async('string');
  assert.equal(mimetype, 'application/vnd.oasis.opendocument.text');
  assert.ok(zip.file('META-INF/manifest.xml'));
  assert.ok(zip.file('content.xml'));

  const restoredHtml = await parseOdtBytesToHtml(bytes);
  assert.ok(restoredHtml.includes('<h1>Chapter One: The Signal</h1>'));
  assert.ok(restoredHtml.includes('<h2>Station Log</h2>'));
});

test('buildEpubBytes creates a valid EPUB 3.0 archive split into H1 chapters with TOC', async () => {
  const bytes = await buildEpubBytes('My Novel', SAMPLE_HTML);
  assert.ok(bytes.byteLength > 500);

  const zip = await JSZip.loadAsync(bytes);
  const mimetype = await zip.file('mimetype')!.async('string');
  assert.equal(mimetype, 'application/epub+zip');
  assert.ok(zip.file('META-INF/container.xml'));
  assert.ok(zip.file('OEBPS/content.opf'));
  assert.ok(zip.file('OEBPS/nav.xhtml'));
  assert.ok(zip.file('OEBPS/chapter-1.xhtml'));
  assert.ok(zip.file('OEBPS/chapter-2.xhtml'));

  const nav = await zip.file('OEBPS/nav.xhtml')!.async('string');
  assert.ok(nav.includes('Chapter One: The Signal'));
  assert.ok(nav.includes('Chapter Two: Orbit'));
});

test('buildPdfBytes generates a real PDF binary starting with %PDF-', () => {
  const bytes = buildPdfBytes('My Novel', SAMPLE_HTML);
  assert.ok(bytes.byteLength > 800);
  const header = new TextDecoder().decode(bytes.slice(0, 5));
  assert.equal(header, '%PDF-');
});

test('sanitizeFilename strips unsafe OS characters cleanly', () => {
  assert.equal(sanitizeFilename('Chapter 1: The/End?*'), 'Chapter 1 TheEnd');
  assert.equal(sanitizeFilename('   '), 'document');
});

// Valid 1x1 amber PNG pixel data URL
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const WORK_DOC_HTML = `
<h1>Q3 Project Status</h1>
<p>Summary of deliverables and milestones.</p>
<table>
  <tbody>
    <tr><th><p>Workstream</p></th><th><p>Owner</p></th><th><p>Status</p></th></tr>
    <tr><td><p>Mac Print Bridge</p></td><td><p>Jake</p></td><td><p>Ready</p></td></tr>
    <tr><td><p>Tables &amp; Images</p></td><td><p>Core</p></td><td><p>Verified</p></td></tr>
  </tbody>
</table>
<img src="${TINY_PNG_DATA_URL}" alt="System Diagram" data-width="50" data-align="center" />
`;

test('parseHtmlToBlocks extracts tables and images cleanly without duplicating cell paragraphs', () => {
  const blocks = parseHtmlToBlocks(WORK_DOC_HTML);
  const tableBlocks = blocks.filter((b) => b.type === 'table');
  const imageBlocks = blocks.filter((b) => b.type === 'image');
  assert.equal(tableBlocks.length, 1);
  assert.equal(tableBlocks[0].type === 'table' ? tableBlocks[0].rows.length : 0, 3);
  assert.equal(imageBlocks.length, 1);
  assert.equal(imageBlocks[0].type === 'image' ? imageBlocks[0].widthPercent : 0, 50);
  // Ensure cell text wasn't duplicated as loose paragraphs
  const looseParagraphs = blocks.filter((b) => b.type === 'paragraph');
  assert.equal(looseParagraphs.length, 1);
});

test('custom page setup margins, tables, and embedded images export to DOCX, ODT, EPUB, and PDF and round-trip in DOCX', async () => {
  const customPage = {
    paperSize: 'letter' as const,
    orientation: 'landscape' as const,
    marginTop: 0.5,
    marginRight: 0.75,
    marginBottom: 0.5,
    marginLeft: 0.75,
  };

  // 1. DOCX
  const docxBytes = await buildDocxBytes('Q3 Work Doc', WORK_DOC_HTML, customPage);
  const docxZip = await JSZip.loadAsync(docxBytes);
  const docxXml = await docxZip.file('word/document.xml')!.async('string');
  assert.ok(docxXml.includes('w:orient="landscape"'));
  assert.ok(docxXml.includes('w:top="720"'));
  assert.ok(docxXml.includes('w:left="1080"'));
  assert.ok(docxXml.includes('<w:tbl>'));
  assert.ok(docxXml.includes('Mac Print Bridge'));
  assert.ok(docxXml.includes('r:embed="rIdImg1"'));
  assert.ok(docxZip.file('word/media/image1.png'));

  const restoredDocxHtml = await parseDocxBytesToHtml(docxBytes);
  assert.ok(restoredDocxHtml.includes('<table>'));
  assert.ok(restoredDocxHtml.includes('<th><p><strong>Workstream</strong></p></th>'));
  assert.ok(restoredDocxHtml.includes('Mac Print Bridge'));
  assert.ok(restoredDocxHtml.includes('data:image/png;base64,'));

  // 2. ODT
  const odtBytes = await buildOdtBytes('Q3 Work Doc', WORK_DOC_HTML, customPage);
  const odtZip = await JSZip.loadAsync(odtBytes);
  const odtStyles = await odtZip.file('styles.xml')!.async('string');
  const odtContent = await odtZip.file('content.xml')!.async('string');
  assert.ok(odtStyles.includes('fo:margin-left="0.75in"'));
  assert.ok(odtStyles.includes('style:print-orientation="landscape"'));
  assert.ok(odtContent.includes('<table:table'));
  assert.ok(odtContent.includes('Pictures/img1.png'));
  assert.ok(odtZip.file('Pictures/img1.png'));

  // 3. EPUB
  const epubBytes = await buildEpubBytes('Q3 Work Doc', WORK_DOC_HTML);
  const epubZip = await JSZip.loadAsync(epubBytes);
  const epubChap = await epubZip.file('OEBPS/chapter-1.xhtml')!.async('string');
  assert.ok(epubChap.includes('<table>'));
  assert.ok(epubChap.includes('images/img-1.png'));
  assert.ok(epubZip.file('OEBPS/images/img-1.png'));

  // 4. PDF
  const pdfBytes = buildPdfBytes('Q3 Work Doc', WORK_DOC_HTML, customPage);
  assert.equal(new TextDecoder().decode(pdfBytes.slice(0, 5)), '%PDF-');
  assert.ok(pdfBytes.byteLength > 1000);
});

test('htmlToMarkdown and markdownToHtml round-trip GFM tables and images', async () => {
  const { htmlToMarkdown, markdownToHtml } = await import('./documentLogic');
  const md = htmlToMarkdown(WORK_DOC_HTML);
  assert.ok(md.includes('| Workstream | Owner | Status |'));
  assert.ok(md.includes('| --- | --- | --- |'));
  assert.ok(md.includes('| Mac Print Bridge | Jake | Ready |'));
  assert.ok(md.includes(`![System Diagram](${TINY_PNG_DATA_URL})`));

  const htmlBack = markdownToHtml(md);
  assert.ok(htmlBack.includes('<table><tbody>'));
  assert.ok(htmlBack.includes('<th><p>Workstream</p></th>'));
  assert.ok(htmlBack.includes('<td><p>Mac Print Bridge</p></td>'));
  assert.ok(htmlBack.includes(`src="${TINY_PNG_DATA_URL}"`));
});

const CHAPTER_BREAK_HTML = `
<h1>Chapter One</h1>
<p>The snow fell softly over the ridge.</p>
<div data-type="page-break" class="pw-page-break"><span class="pw-page-break-label">Page Break</span></div>
<h1>Chapter Two</h1>
<p>Morning arrived with a pale amber glow.</p>
<div data-type="page-break" class="pw-page-break"><span class="pw-page-break-label">Page Break</span></div>
<p>Epilogue scene on a fresh page.</p>
`;

test('manual page breaks export and round-trip cleanly in DOCX, ODT, PDF, EPUB, and Markdown', async () => {
  const { htmlToMarkdown, markdownToHtml } = await import('./documentLogic');

  // 1. parseHtmlToBlocks
  const blocks = parseHtmlToBlocks(CHAPTER_BREAK_HTML);
  const pbBlocks = blocks.filter((b) => b.type === 'page-break');
  assert.equal(pbBlocks.length, 2);

  // 2. DOCX export + import round-trip
  const docxBytes = await buildDocxBytes('Chapters', CHAPTER_BREAK_HTML);
  const docxZip = await JSZip.loadAsync(docxBytes);
  const docxXml = await docxZip.file('word/document.xml')!.async('string');
  assert.ok(docxXml.includes('<w:br w:type="page"/>'));

  const docxRestored = await parseDocxBytesToHtml(docxBytes);
  const docxBreakCount = (docxRestored.match(/data-type="page-break"/g) || []).length;
  assert.equal(docxBreakCount, 2);
  assert.ok(docxRestored.includes('<h1>Chapter Two</h1>'));

  // 3. ODT export + import round-trip
  const odtBytes = await buildOdtBytes('Chapters', CHAPTER_BREAK_HTML);
  const odtZip = await JSZip.loadAsync(odtBytes);
  const odtStyles = await odtZip.file('styles.xml')!.async('string');
  const odtContent = await odtZip.file('content.xml')!.async('string');
  assert.ok(odtStyles.includes('fo:break-before="page"'));
  assert.ok(odtContent.includes('text:style-name="P_PageBreak"'));

  const odtRestored = await parseOdtBytesToHtml(odtBytes);
  const odtBreakCount = (odtRestored.match(/data-type="page-break"/g) || []).length;
  assert.equal(odtBreakCount, 2);
  assert.ok(odtRestored.includes('<h1>Chapter Two</h1>'));

  // 4. PDF creates 3 pages for 2 manual page breaks
  const pdfBytes = buildPdfBytes('Chapters', CHAPTER_BREAK_HTML);
  const pdfText = new TextDecoder('latin1').decode(pdfBytes);
  assert.ok(pdfText.includes('/Count 3'), 'Expected 3-page PDF when document has 2 manual page breaks');

  // 5. EPUB omits redundant break before H1 (which starts a new chapter file) and keeps mid-chapter break
  const epubBytes = await buildEpubBytes('Chapters', CHAPTER_BREAK_HTML);
  const epubZip = await JSZip.loadAsync(epubBytes);
  const chap2Xhtml = await epubZip.file('OEBPS/chapter-2.xhtml')!.async('string');
  assert.ok(chap2Xhtml.includes('<div class="page-break"/>'));

  // 6. Markdown round-trip + external Markdown page break conventions
  const md = htmlToMarkdown(CHAPTER_BREAK_HTML);
  assert.equal((md.match(/<!-- pagebreak -->/g) || []).length, 2);
  const mdBack = markdownToHtml(
    '# Ch 1\n\n<!-- pagebreak -->\n\n# Ch 2\n\n\\pagebreak\n\n\\newpage\n\n<div style="page-break-after: always;"></div>\n\nEnd.'
  );
  assert.equal((mdBack.match(/data-type="page-break"/g) || []).length, 4);
});

test('recognizes external Word/Scrivener/Google Docs pageBreakBefore & LibreOffice ODT chapter breaks while ignoring soft lastRenderedPageBreak', async () => {
  // Build a synthetic external Word DOCX with style-level Heading1 pageBreakBefore,
  // paragraph-level pageBreakBefore, inline w:br w:type="page", and soft w:lastRenderedPageBreak
  const extDocxZip = new JSZip();
  extDocxZip.file(
    'word/styles.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
    <w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:style w:type="paragraph" w:styleId="Heading1">
        <w:pPr><w:pageBreakBefore/></w:pPr>
      </w:style>
    </w:styles>`
  );
  extDocxZip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body>
        <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Chapter 1</w:t></w:r></w:p>
        <w:p><w:r><w:lastRenderedPageBreak/><w:t>Soft break must be ignored.</w:t></w:r></w:p>
        <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Chapter 2</w:t></w:r></w:p>
        <w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Chapter 3 via paragraph property</w:t></w:r></w:p>
      </w:body>
    </w:document>`
  );
  const extDocxBytes = await extDocxZip.generateAsync({ type: 'uint8array' });
  const importedDocxHtml = await parseDocxBytesToHtml(extDocxBytes);
  // Chapter 1 (first block) gets NO leading break; soft break ignored; Chapter 2 + Chapter 3 get 2 breaks total
  assert.equal((importedDocxHtml.match(/data-type="page-break"/g) || []).length, 2);
  assert.ok(importedDocxHtml.startsWith('<h1>Chapter 1</h1>'));
  assert.ok(importedDocxHtml.includes('<div data-type="page-break"></div><h1>Chapter 2</h1>'));
  assert.ok(importedDocxHtml.includes('<div data-type="page-break"></div><p>Chapter 3 via paragraph property</p>'));

  // Build a synthetic external LibreOffice ODT using content.xml automatic style with fo:break-before="page"
  const extOdtZip = new JSZip();
  extOdtZip.file(
    'content.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
    <office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0">
      <office:automatic-styles>
        <style:style style:name="P_ChapBreak" style:family="paragraph">
          <style:paragraph-properties fo:break-before="page"/>
        </style:style>
      </office:automatic-styles>
      <office:body><office:text>
        <text:h text:outline-level="1">Chapter One</text:h>
        <text:p>Opening prose.</text:p>
        <text:h text:style-name="P_ChapBreak" text:outline-level="1">Chapter Two</text:h>
      </office:text></office:body>
    </office:document-content>`
  );
  const extOdtBytes = await extOdtZip.generateAsync({ type: 'uint8array' });
  const importedOdtHtml = await parseOdtBytesToHtml(extOdtBytes);
  assert.equal((importedOdtHtml.match(/data-type="page-break"/g) || []).length, 1);
  assert.ok(importedOdtHtml.includes('<div data-type="page-break"></div><h1>Chapter Two</h1>'));
});

