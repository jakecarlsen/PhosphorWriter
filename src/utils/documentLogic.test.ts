import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOutlineTree,
  computeEditPassNextStart,
  computeMetrics,
  findActiveHeadingId,
  findBlockIndexAtPos,
  htmlToMarkdown,
  markdownToHtml,
  mergeWindowIssues,
  normalizeOllamaBaseUrl,
  resolveIssueRanges,
  sanitizeHtmlForEditor,
  selectEditPassWindow,
  selectLookbackWindow,
} from './documentLogic';

test('computeMetrics handles empty text cleanly', () => {
  const m = computeMetrics('   \n  ');
  assert.deepEqual(m, {
    words: 0,
    lines: 0,
    characters: 0,
    charactersNoSpaces: 0,
    paragraphs: 0,
    readingTimeMinutes: 0,
  });
});

test('computeMetrics counts words, lines, characters, paragraphs, and reading time accurately', () => {
  const sample = 'Hello world\nThis is line two.\n\nThird paragraph here.';
  const m = computeMetrics(sample);
  assert.equal(m.words, 9);
  assert.equal(m.lines, 4);
  assert.equal(m.characters, sample.length);
  assert.equal(m.charactersNoSpaces, sample.replace(/\s/g, '').length);
  assert.equal(m.paragraphs, 3);
  assert.equal(m.readingTimeMinutes, 1);
});

test('buildOutlineTree nests H1 -> H2 -> H3 logically', () => {
  const tree = buildOutlineTree([
    { id: 'h1', level: 1, text: 'Executive Summary', pos: 0 },
    { id: 'h2a', level: 2, text: 'Timeline', pos: 40 },
    { id: 'h3a', level: 3, text: 'Phase 1', pos: 80 },
    { id: 'h3b', level: 3, text: 'Phase 2', pos: 120 },
    { id: 'h2b', level: 2, text: 'Budget', pos: 160 },
    { id: 'h1b', level: 1, text: 'Appendix', pos: 220 },
  ]);

  assert.equal(tree.length, 2);
  assert.equal(tree[0].id, 'h1');
  assert.equal(tree[0].children.length, 2);
  assert.equal(tree[0].children[0].id, 'h2a');
  assert.equal(tree[0].children[0].children.length, 2);
  assert.equal(tree[0].children[0].children[1].id, 'h3b');
  assert.equal(tree[0].children[1].id, 'h2b');
  assert.equal(tree[1].id, 'h1b');
});

test('buildOutlineTree handles skipped heading levels gracefully (H1 -> H3)', () => {
  const tree = buildOutlineTree([
    { id: 'h1', level: 1, text: 'Top', pos: 0 },
    { id: 'h3', level: 3, text: 'Direct Deep Child', pos: 20 },
    { id: 'h2', level: 2, text: 'Second Section', pos: 50 },
  ]);

  assert.equal(tree.length, 1);
  assert.equal(tree[0].children.length, 2);
  assert.equal(tree[0].children[0].id, 'h3');
  assert.equal(tree[0].children[1].id, 'h2');
});

test('findActiveHeadingId tracks the active section for cursor position', () => {
  const headings = [
    { id: 'h1', level: 1 as const, text: 'Intro', pos: 10 },
    { id: 'h2', level: 2 as const, text: 'Details', pos: 100 },
    { id: 'h3', level: 3 as const, text: 'Wrap-up', pos: 250 },
  ];
  assert.equal(findActiveHeadingId(headings, 5), 'h1');
  assert.equal(findActiveHeadingId(headings, 120), 'h2');
  assert.equal(findActiveHeadingId(headings, 300), 'h3');
});

test('resolveIssueRanges anchors repeated words using context and avoids overlaps', () => {
  const text = 'Their team said their report has a teh typo and their deadline is Friday.';
  const resolved = resolveIssueRanges(text, [
    {
      original: 'teh',
      suggestion: 'the',
      category: 'spelling',
      explanation: 'Spelling typo.',
      context: 'has a teh typo',
    },
    {
      original: 'their',
      suggestion: "they're",
      category: 'grammar',
      explanation: 'Context check.',
      context: 'and their deadline',
    },
    {
      original: 'same',
      suggestion: 'same',
      category: 'spelling',
      explanation: 'No-op should be ignored.',
      context: '',
    },
  ]);

  assert.equal(resolved.length, 2);
  assert.equal(text.slice(resolved[0].from, resolved[0].to), 'teh');
  assert.equal(text.slice(resolved[1].from, resolved[1].to), 'their');
  assert.ok(resolved[1].from > resolved[0].to);
});

test('htmlToMarkdown and markdownToHtml preserve headings, bold, and lists', () => {
  const md = '# Project Plan\n\n## Actions\n\n- **Ship** build\n- *Review* notes';
  const html = markdownToHtml(md);
  assert.ok(html.includes('<h1>Project Plan</h1>'));
  assert.ok(html.includes('<h2>Actions</h2>'));
  assert.ok(html.includes('<strong>Ship</strong>'));
  assert.ok(html.includes('<ul>'));

  const backToMd = htmlToMarkdown(html);
  assert.ok(backToMd.includes('# Project Plan'));
  assert.ok(backToMd.includes('## Actions'));
  assert.ok(backToMd.includes('- **Ship** build'));
});

test('sanitizeHtmlForEditor strips script tags and inline event handlers', () => {
  const dirty = '<p onclick="alert(1)">Safe</p><script>evil()</script><a href="javascript:void(0)">Link</a>';
  const clean = sanitizeHtmlForEditor(dirty);
  assert.ok(!clean.includes('<script'));
  assert.ok(!clean.includes('onclick'));
  assert.ok(!clean.includes('javascript:'));
  assert.ok(clean.includes('<p>Safe</p>'));
});

test('normalizeOllamaBaseUrl cleans whitespace, missing scheme, trailing slashes, and rejects bad URLs', () => {
  assert.equal(normalizeOllamaBaseUrl(''), 'http://127.0.0.1:11434');
  assert.equal(normalizeOllamaBaseUrl('  127.0.0.1:11434/  '), 'http://127.0.0.1:11434');
  assert.equal(normalizeOllamaBaseUrl('localhost:11434///'), 'http://localhost:11434');
  assert.equal(normalizeOllamaBaseUrl('https://ollama.local:11434/api/'), 'https://ollama.local:11434/api');
  assert.throws(() => normalizeOllamaBaseUrl('http://[invalid'), /Invalid Ollama Server URL/);
});

test('selectLookbackWindow scans only the last N paragraphs behind cursor and respects maxChars', () => {
  const blocks = Array.from({ length: 10 }, (_, i) => ({
    index: i,
    nodePos: i * 100,
    nodeEnd: i * 100 + 80,
    text: `Paragraph ${i + 1}: ` + 'x'.repeat(200),
  }));

  assert.equal(findBlockIndexAtPos(blocks, 650), 6);

  // Look back 3 paragraphs from paragraph index 6 -> covers indices 4, 5, 6
  const win = selectLookbackWindow(blocks, 650, 3, 3000);
  assert.ok(win);
  assert.equal(win.mode, 'writing-lookback');
  assert.equal(win.startIndex, 4);
  assert.equal(win.endIndex, 6);
  assert.equal(win.pmFrom, 400);
  assert.equal(win.pmTo, 680);

  // Tight char cap for short-context models (each block is ~214 chars -> max 500 chars fits 2 blocks)
  const tightWin = selectLookbackWindow(blocks, 650, 5, 500);
  assert.ok(tightWin);
  assert.equal(tightWin.startIndex, 5);
  assert.equal(tightWin.endIndex, 6);
});

test('selectEditPassWindow looks forward from cursor paragraph without reading the whole novel', () => {
  const blocks = Array.from({ length: 20 }, (_, i) => ({
    index: i,
    nodePos: i * 50,
    nodeEnd: i * 50 + 40,
    text: `Novel paragraph ${i + 1} content.`,
  }));

  const pass = selectEditPassWindow(blocks, 10, 4, 3000);
  assert.ok(pass);
  assert.equal(pass.mode, 'edit-pass');
  assert.equal(pass.startIndex, 10);
  assert.equal(pass.endIndex, 13);
  assert.equal(pass.blockRanges.length, 4);
  assert.equal(pass.totalBlocks, 20);
});

test('computeEditPassNextStart rolls window forward smoothly as cursor advances', () => {
  // Window covers paragraphs 10..13 of 20
  assert.equal(computeEditPassNextStart(10, 13, 10, 20), null);
  assert.equal(computeEditPassNextStart(10, 13, 12, 20), null);
  // Reaching final checked paragraph (13) triggers smooth forward slide starting at 13
  assert.equal(computeEditPassNextStart(10, 13, 13, 20), 13);
  // Jumping ahead to paragraph 17 re-anchors at 17
  assert.equal(computeEditPassNextStart(10, 13, 17, 20), 17);
  // Already at end of novel (16..19 of 20) -> does not loop
  assert.equal(computeEditPassNextStart(16, 19, 19, 20), null);
});

test('mergeWindowIssues replaces issues inside window while preserving earlier/later issues', () => {
  const existing = [
    { id: 'old-1', original: 'a', suggestion: 'an', category: 'grammar' as const, explanation: '', from: 0, to: 1, pmFrom: 10, pmTo: 11 },
    { id: 'old-in-win', original: 'teh', suggestion: 'the', category: 'spelling' as const, explanation: '', from: 0, to: 3, pmFrom: 220, pmTo: 223 },
    { id: 'old-after', original: 'recieve', suggestion: 'receive', category: 'spelling' as const, explanation: '', from: 0, to: 7, pmFrom: 900, pmTo: 907 },
  ];
  const fresh = [
    { id: 'new-in-win', original: 'definately', suggestion: 'definitely', category: 'spelling' as const, explanation: '', from: 0, to: 10, pmFrom: 250, pmTo: 260 },
  ];
  const merged = mergeWindowIssues(existing, fresh, 200, 400);
  assert.deepEqual(
    merged.map((m) => m.id),
    ['old-1', 'new-in-win', 'old-after']
  );
});


