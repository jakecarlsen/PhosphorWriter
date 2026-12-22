import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_STORY_NOTES,
  STORY_NOTE_CATEGORIES,
  filterAndSortStoryNotes,
  getStoryNoteCategoryMeta,
  parseNoteTags,
  summarizeStoryNoteCounts,
} from './storyNotesLogic';
import type { StoryNote } from '../types/editor';

test('defines all 6 Scrivener-style categories with unique CRT codes', () => {
  const ids = STORY_NOTE_CATEGORIES.map((c) => c.id);
  assert.deepEqual(ids, ['general', 'plot', 'character', 'setting', 'world', 'technical']);
  const crtCodes = new Set(STORY_NOTE_CATEGORIES.map((c) => c.crtCode));
  assert.equal(crtCodes.size, 6);
  assert.equal(getStoryNoteCategoryMeta('technical').crtCode, 'TEC');
});

test('parseNoteTags trims, strips hashes, deduplicates case-insensitively, and caps at 8', () => {
  const tags = parseNoteTags(' #Hero, villain, HERO, act-1 , , lore, a, b, c, d, e, f');
  assert.deepEqual(tags, ['Hero', 'villain', 'act-1', 'lore', 'a', 'b', 'c', 'd']);
});

test('filterAndSortStoryNotes filters by category, search text, tags, and document scope', () => {
  const notes: StoryNote[] = [
    ...DEFAULT_STORY_NOTES,
    {
      id: 'doc-only',
      title: 'Chapter 1 Checklist',
      category: 'general',
      body: 'Confirm timeline date on page 2.',
      tags: ['ch1'],
      pinned: false,
      documentId: 'doc-a',
      createdAt: 1735000010000,
      updatedAt: 1735000010000,
    },
    {
      id: 'other-doc',
      title: 'Other Book Note',
      category: 'general',
      body: 'Belongs to another manuscript.',
      tags: ['other'],
      pinned: false,
      documentId: 'doc-b',
      createdAt: 1735000011000,
      updatedAt: 1735000011000,
    },
  ];

  // Category filter
  const technicalOnly = filterAndSortStoryNotes(notes, {
    searchQuery: '',
    category: 'technical',
    scope: 'all',
    sort: 'pinned-recent',
  });
  assert.equal(technicalOnly.length, 1);
  assert.equal(technicalOnly[0].id, 'sn-tech-comms');

  // Search matches tag & CRT code
  const byTag = filterAndSortStoryNotes(notes, {
    searchQuery: 'protagonist',
    category: 'all',
    scope: 'all',
    sort: 'pinned-recent',
  });
  assert.equal(byTag.length, 1);
  assert.equal(byTag[0].id, 'sn-char-mara');

  // Document scope includes project-wide notes + matching documentId, excludes other documentId
  const docAScoped = filterAndSortStoryNotes(notes, {
    searchQuery: '',
    category: 'all',
    scope: 'document',
    activeDocumentId: 'doc-a',
    sort: 'pinned-recent',
  });
  assert.ok(docAScoped.some((n) => n.id === 'doc-only'));
  assert.ok(docAScoped.some((n) => n.id === 'sn-plot-arc'));
  assert.equal(docAScoped.some((n) => n.id === 'other-doc'), false);
});

test('pinned-recent sorting puts pinned notes first then most recently updated', () => {
  const sorted = filterAndSortStoryNotes(DEFAULT_STORY_NOTES, {
    searchQuery: '',
    category: 'all',
    scope: 'all',
    sort: 'pinned-recent',
  });
  assert.equal(sorted[0].pinned, true);
  assert.equal(sorted[1].pinned, true);
  assert.equal(sorted[2].pinned, false);
  assert.ok(sorted[0].updatedAt >= sorted[1].updatedAt);
});

test('summarizeStoryNoteCounts tallies totals, pinned, and per-category counts', () => {
  const summary = summarizeStoryNoteCounts(DEFAULT_STORY_NOTES);
  assert.equal(summary.total, 5);
  assert.equal(summary.pinned, 2);
  assert.equal(summary.byCategory.plot, 1);
  assert.equal(summary.byCategory.character, 1);
  assert.equal(summary.byCategory.setting, 1);
  assert.equal(summary.byCategory.world, 1);
  assert.equal(summary.byCategory.technical, 1);
  assert.equal(summary.byCategory.general, 0);
});
