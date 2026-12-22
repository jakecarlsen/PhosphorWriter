import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSpacingInlineStyle,
  clampHeadingLevel,
  clampLineHeight,
  clampSpacingPt,
  formatSpacingSummary,
  getLineSpacingBadgeText,
  getLineSpacingLabel,
  hasCustomSpacing,
  normalizeParagraphTextStyle,
  parseSpacingFromHtmlAttrs,
} from './spacingLogic';

test('clampLineHeight supports single, 1.5, double, and custom multipliers within safe bounds', () => {
  assert.equal(clampLineHeight(1), 1);
  assert.equal(clampLineHeight(1.5), 1.5);
  assert.equal(clampLineHeight(2), 2);
  assert.equal(clampLineHeight(1.75), 1.75);
  assert.equal(clampLineHeight(0.2), 0.8);
  assert.equal(clampLineHeight(9.5), 4.0);
  assert.equal(clampLineHeight(null), null);
  assert.equal(clampLineHeight(''), null);
});

test('clampSpacingPt clamps paragraph before/after pt cleanly', () => {
  assert.equal(clampSpacingPt(0), 0);
  assert.equal(clampSpacingPt(12), 12);
  assert.equal(clampSpacingPt(6.35), 6.4);
  assert.equal(clampSpacingPt(120), 72);
  assert.equal(clampSpacingPt(-5), null);
});

test('buildSpacingInlineStyle and parseSpacingFromHtmlAttrs round-trip cleanly', () => {
  const style = buildSpacingInlineStyle({
    lineHeight: 2,
    spaceBeforePt: 6,
    spaceAfterPt: 12,
  });
  assert.equal(style, 'line-height: 2; margin-top: 6pt; margin-bottom: 12pt');

  const parsed = parseSpacingFromHtmlAttrs(
    `data-line-height="1.75" data-space-before="4" data-space-after="10" style="${style}"`
  );
  assert.deepEqual(parsed, {
    lineHeight: 1.75,
    spaceBeforePt: 4,
    spaceAfterPt: 10,
  });

  const parsedStyleOnly = parseSpacingFromHtmlAttrs(`style="line-height: 1.5; margin-bottom: 8pt;"`);
  assert.deepEqual(parsedStyleOnly, {
    lineHeight: 1.5,
    spaceBeforePt: null,
    spaceAfterPt: 8,
  });
});

test('preset labels, badge text, and summaries reflect Single, 1.5, Double, and Custom values', () => {
  assert.equal(getLineSpacingLabel(1.0), 'Single');
  assert.equal(getLineSpacingLabel(1.5), '1.5');
  assert.equal(getLineSpacingLabel(2.0), 'Double');
  assert.equal(getLineSpacingLabel(1.85), '1.85×');

  assert.equal(
    getLineSpacingBadgeText({ lineHeight: 2, spaceBeforePt: null, spaceAfterPt: null }),
    '2.0'
  );
  assert.equal(
    getLineSpacingBadgeText({ lineHeight: null, spaceBeforePt: 6, spaceAfterPt: null }),
    'pt'
  );
  assert.equal(
    hasCustomSpacing({ lineHeight: null, spaceBeforePt: null, spaceAfterPt: null }),
    false
  );
  assert.equal(
    formatSpacingSummary({ lineHeight: 1.5, spaceBeforePt: null, spaceAfterPt: 12 }),
    '1.5× · +12pt after'
  );
});

test('clampHeadingLevel supports H1 through H8 and normalizeParagraphTextStyle validates text types', () => {
  assert.equal(clampHeadingLevel(1), 1);
  assert.equal(clampHeadingLevel(4), 4);
  assert.equal(clampHeadingLevel(7), 7);
  assert.equal(clampHeadingLevel(8), 8);
  assert.equal(clampHeadingLevel(12), 8);
  assert.equal(clampHeadingLevel(0), 1);

  assert.equal(normalizeParagraphTextStyle('title'), 'title');
  assert.equal(normalizeParagraphTextStyle('callout'), 'callout');
  assert.equal(normalizeParagraphTextStyle('epigraph'), 'epigraph');
  assert.equal(normalizeParagraphTextStyle('unknown-style'), 'body');
});

test('H4-H8 headings, line spacing, and text styles round-trip across Markdown and DOCX', async () => {
  const { buildDocxBytes, parseDocxBytesToHtml, parseHtmlToBlocks } = await import('./documentExport');
  const { htmlToMarkdown, markdownToHtml } = await import('./documentLogic');

  const sampleHtml = [
    '<p data-text-style="title" class="pw-text-style-title">Novel Title</p>',
    '<h4>Section Four</h4>',
    '<div role="heading" aria-level="7" data-heading-level="7" class="pw-heading pw-h7">Deep Beat Seven</div>',
    '<div role="heading" aria-level="8" data-heading-level="8" class="pw-heading pw-h8">Micro Heading Eight</div>',
    '<p data-line-height="2" data-space-after="12" style="line-height: 2; margin-bottom: 12pt">Double spaced paragraph.</p>',
  ].join('');

  const parsedBlocks = parseHtmlToBlocks(sampleHtml);
  assert.equal(parsedBlocks.length, 5);
  assert.equal(parsedBlocks[0].type, 'paragraph');
  if (parsedBlocks[0].type === 'paragraph') {
    assert.equal(parsedBlocks[0].textStyle, 'title');
  }
  assert.equal(parsedBlocks[2].type, 'heading');
  if (parsedBlocks[2].type === 'heading') {
    assert.equal(parsedBlocks[2].level, 7);
  }
  assert.equal(parsedBlocks[3].type, 'heading');
  if (parsedBlocks[3].type === 'heading') {
    assert.equal(parsedBlocks[3].level, 8);
  }
  assert.equal(parsedBlocks[4].type, 'paragraph');
  if (parsedBlocks[4].type === 'paragraph') {
    assert.equal(parsedBlocks[4].spacing?.lineHeight, 2);
    assert.equal(parsedBlocks[4].spacing?.spaceAfterPt, 12);
  }

  const md = htmlToMarkdown(sampleHtml);
  assert.ok(md.includes('#### Section Four'));
  assert.ok(md.includes('####### Deep Beat Seven'));
  assert.ok(md.includes('######## Micro Heading Eight'));

  const backHtml = markdownToHtml(md);
  assert.ok(backHtml.includes('<h4>Section Four</h4>'));
  assert.ok(backHtml.includes('data-heading-level="7"'));
  assert.ok(backHtml.includes('data-heading-level="8"'));

  const docxBytes = await buildDocxBytes('Spacing Test', sampleHtml);
  const reimported = await parseDocxBytesToHtml(docxBytes);
  assert.ok(reimported.includes('data-text-style="title"'));
  assert.ok(reimported.includes('<h4>Section Four</h4>'));
  assert.ok(reimported.includes('data-heading-level="7"'));
  assert.ok(reimported.includes('data-heading-level="8"'));
  assert.ok(reimported.includes('data-line-height="2"'));
});

