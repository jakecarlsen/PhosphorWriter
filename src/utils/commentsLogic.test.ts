import test from 'node:test';
import assert from 'node:assert/strict';
import type { DocumentComment } from '../types/editor';
import {
  COMMENT_CATEGORIES,
  enrichCommentsWithPositions,
  filterAndSortComments,
  formatCommentReferenceTag,
  formatCommentTimestamp,
  selectCommentsForPrint,
  summarizeCommentCounts,
  truncateQuotedExcerpt,
} from './commentsLogic';

const SAMPLE_COMMENTS: DocumentComment[] = [
  {
    id: 'c-1',
    category: 'revision',
    body: 'Tighten this opening sentence and lead with the launch date.',
    quotedText: 'Hi team, I wanted to write a quick note',
    sectionTitle: 'Q3 Platform Rollout Update',
    createdAt: 1000,
    updatedAt: 1000,
    resolved: false,
  },
  {
    id: 'c-2',
    category: 'research',
    body: 'Verify Thursday 5:00 PM Pacific cutoff with Release Engineering.',
    quotedText: 'Thursday at 5:00 PM Pacific',
    sectionTitle: 'Desktop Build Freeze',
    createdAt: 3000,
    updatedAt: 3000,
    resolved: false,
  },
  {
    id: 'c-3',
    category: 'continuity',
    body: 'Make sure this aligns with the Q2 migration timeline mentioned in the spec.',
    quotedText: 'keeping them aligned is definately',
    sectionTitle: 'Q3 Platform Rollout Update',
    createdAt: 2000,
    updatedAt: 2000,
    resolved: true,
  },
  {
    id: 'c-4',
    category: 'question',
    body: 'Should we cut the Wednesday noon deadline or push it to Thursday?',
    quotedText: 'reply to this letter by Wednesday noon',
    sectionTitle: 'Documentation & Support Handoff',
    createdAt: 4000,
    updatedAt: 4000,
    resolved: false,
  },
];

test('all 5 comment categories have unique CRT 84 glyphs, codes, and underline styles', () => {
  assert.equal(COMMENT_CATEGORIES.length, 5);
  const glyphs = new Set(COMMENT_CATEGORIES.map((c) => c.crtGlyph));
  const codes = new Set(COMMENT_CATEGORIES.map((c) => c.crtCode));
  const styles = new Set(COMMENT_CATEGORIES.map((c) => c.crtUnderlineStyle));
  assert.equal(glyphs.size, 5);
  assert.equal(codes.size, 5);
  assert.equal(styles.size, 5);
  assert.equal(formatCommentReferenceTag(2, 'revision'), '2·REV');
  assert.equal(formatCommentReferenceTag(3, 'research'), '3·CHK');
});

test('enrichCommentsWithPositions numbers comments strictly in manuscript reading order', () => {
  const enriched = enrichCommentsWithPositions(
    SAMPLE_COMMENTS,
    [
      { commentId: 'c-4', from: 520, to: 558, blockEndPos: 600, anchorText: 'reply to this letter by Wednesday noon' },
      { commentId: 'c-1', from: 25, to: 65, blockEndPos: 120, anchorText: 'Hi team, I wanted to write a quick note' },
      { commentId: 'c-2', from: 320, to: 348, blockEndPos: 390, anchorText: 'Thursday at 5:00 PM Pacific' },
      { commentId: 'c-3', from: 110, to: 145, blockEndPos: 180, anchorText: 'keeping them aligned is definately' },
    ],
    (pos) => (pos > 300 ? 2 : 1)
  );

  const byId = new Map(enriched.map((c) => [c.id, c]));
  assert.equal(byId.get('c-1')?.docNumber, 1);
  assert.equal(byId.get('c-1')?.pageNumber, 1);
  assert.equal(byId.get('c-3')?.docNumber, 2);
  assert.equal(byId.get('c-3')?.pageNumber, 1);
  assert.equal(byId.get('c-2')?.docNumber, 3);
  assert.equal(byId.get('c-2')?.pageNumber, 2);
  assert.equal(byId.get('c-4')?.docNumber, 4);
  assert.equal(byId.get('c-4')?.pageNumber, 2);
});

test('filterAndSortComments filters by status, category, and free-text search', () => {
  const enriched = enrichCommentsWithPositions(SAMPLE_COMMENTS, [
    { commentId: 'c-1', from: 10, to: 40, blockEndPos: 60, anchorText: 'Hi team' },
    { commentId: 'c-2', from: 200, to: 230, blockEndPos: 260, anchorText: 'Thursday' },
    { commentId: 'c-3', from: 90, to: 120, blockEndPos: 150, anchorText: 'keeping them aligned' },
    { commentId: 'c-4', from: 400, to: 440, blockEndPos: 470, anchorText: 'Wednesday noon' },
  ]);

  const openOnly = filterAndSortComments(enriched, {
    searchQuery: '',
    status: 'open',
    category: 'all',
    sort: 'doc-order',
  });
  assert.deepEqual(
    openOnly.map((c) => c.id),
    ['c-1', 'c-2', 'c-4']
  );

  const resolvedOnly = filterAndSortComments(enriched, {
    searchQuery: '',
    status: 'resolved',
    category: 'all',
    sort: 'doc-order',
  });
  assert.deepEqual(
    resolvedOnly.map((c) => c.id),
    ['c-3']
  );

  const researchSearch = filterAndSortComments(enriched, {
    searchQuery: 'release engineering',
    status: 'all',
    category: 'research',
    sort: 'doc-order',
  });
  assert.deepEqual(
    researchSearch.map((c) => c.id),
    ['c-2']
  );

  const searchByCrtCode = filterAndSortComments(enriched, {
    searchQuery: 'plot',
    status: 'all',
    category: 'all',
    sort: 'doc-order',
  });
  assert.deepEqual(
    searchByCrtCode.map((c) => c.id),
    ['c-3']
  );
});

test('filterAndSortComments supports newest, oldest, category, and status sorting', () => {
  const enriched = enrichCommentsWithPositions(SAMPLE_COMMENTS, [
    { commentId: 'c-1', from: 10, to: 40, blockEndPos: 60, anchorText: 'a' },
    { commentId: 'c-2', from: 200, to: 230, blockEndPos: 260, anchorText: 'b' },
    { commentId: 'c-3', from: 90, to: 120, blockEndPos: 150, anchorText: 'c' },
    { commentId: 'c-4', from: 400, to: 440, blockEndPos: 470, anchorText: 'd' },
  ]);

  const newest = filterAndSortComments(enriched, {
    searchQuery: '',
    status: 'all',
    category: 'all',
    sort: 'newest',
  });
  assert.deepEqual(
    newest.map((c) => c.id),
    ['c-4', 'c-2', 'c-3', 'c-1']
  );

  const byCategory = filterAndSortComments(enriched, {
    searchQuery: '',
    status: 'all',
    category: 'all',
    sort: 'category',
  });
  assert.deepEqual(
    byCategory.map((c) => c.category),
    ['revision', 'research', 'continuity', 'question']
  );

  const unresolvedFirst = filterAndSortComments(enriched, {
    searchQuery: '',
    status: 'all',
    category: 'all',
    sort: 'status',
  });
  assert.equal(unresolvedFirst[unresolvedFirst.length - 1].id, 'c-3');
});

test('selectCommentsForPrint honors includeResolved and categoryFilter in reading order', () => {
  const enriched = enrichCommentsWithPositions(SAMPLE_COMMENTS, [
    { commentId: 'c-1', from: 10, to: 40, blockEndPos: 60, anchorText: 'a' },
    { commentId: 'c-2', from: 200, to: 230, blockEndPos: 260, anchorText: 'b' },
    { commentId: 'c-3', from: 90, to: 120, blockEndPos: 150, anchorText: 'c' },
    { commentId: 'c-4', from: 400, to: 440, blockEndPos: 470, anchorText: 'd' },
  ]);

  const openPrint = selectCommentsForPrint(enriched, {
    includeResolved: false,
    categoryFilter: 'all',
  });
  assert.deepEqual(
    openPrint.map((c) => c.id),
    ['c-1', 'c-2', 'c-4']
  );

  const allPrint = selectCommentsForPrint(enriched, {
    includeResolved: true,
    categoryFilter: 'all',
  });
  assert.deepEqual(
    allPrint.map((c) => c.id),
    ['c-1', 'c-3', 'c-2', 'c-4']
  );
});

test('summarizeCommentCounts and helpers format cleanly', () => {
  const summary = summarizeCommentCounts(SAMPLE_COMMENTS);
  assert.equal(summary.total, 4);
  assert.equal(summary.open, 3);
  assert.equal(summary.resolved, 1);
  assert.equal(summary.byCategory.revision, 1);
  assert.equal(summary.byCategory.research, 1);
  assert.equal(summary.byCategory.idea, 0);

  assert.equal(truncateQuotedExcerpt('  Hello   world  ', 20), 'Hello world');
  assert.equal(truncateQuotedExcerpt('abcdefghij', 6), 'abcde…');
  assert.equal(formatCommentTimestamp(10_000, 20_000), 'Just now');
  assert.equal(formatCommentTimestamp(0, 5 * 60 * 1000), '5m ago');
});
