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
