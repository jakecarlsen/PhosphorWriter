import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOutlineTree,
  computeMetrics,
  findActiveHeadingId,
  htmlToMarkdown,
  markdownToHtml,
  normalizeOllamaBaseUrl,
  resolveIssueRanges,
  sanitizeHtmlForEditor,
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

