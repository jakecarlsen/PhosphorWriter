import type {
  StoryNote,
  StoryNoteCategory,
  StoryNoteSortMode,
} from '../types/editor';

export interface StoryNoteCategoryMeta {
  id: StoryNoteCategory;
  label: string;
  shortLabel: string;
  crtCode: string;
  crtGlyph: string;
  colorVar: string;
  softVar: string;
  placeholder: string;
}

export const STORY_NOTE_CATEGORIES: StoryNoteCategoryMeta[] = [
  {
    id: 'general',
    label: 'General Notes',
    shortLabel: 'General',
    crtCode: 'GEN',
    crtGlyph: '▪',
    colorVar: 'var(--accent)',
    softVar: 'var(--accent-soft)',
    placeholder: 'Scratchpad thoughts, chapter reminders, or project-wide ideas...',
  },
  {
    id: 'plot',
    label: 'Plot & Arcs',
    shortLabel: 'Plot',
    crtCode: 'PLT',
    crtGlyph: '▸',
    colorVar: 'var(--comment-revision)',
    softVar: 'var(--comment-revision-soft)',
    placeholder: 'Act beats, turning points, foreshadowing threads, and pacing goals...',
  },
  {
    id: 'character',
    label: 'Characters',
    shortLabel: 'Character',
    crtCode: 'CHR',
    crtGlyph: '◈',
    colorVar: 'var(--comment-idea)',
    softVar: 'var(--comment-idea-soft)',
    placeholder: 'Motives, voice quirks, relationships, backstory, and physical details...',
  },
  {
    id: 'setting',
    label: 'Settings',
    shortLabel: 'Setting',
    crtCode: 'SET',
    crtGlyph: '⌂',
    colorVar: 'var(--comment-research)',
    softVar: 'var(--comment-research-soft)',
    placeholder: 'Locations, architecture, weather, sensory atmosphere, and travel times...',
  },
  {
    id: 'world',
    label: 'World & Lore',
    shortLabel: 'World',
    crtCode: 'WRL',
    crtGlyph: '◎',
    colorVar: 'var(--comment-continuity)',
    softVar: 'var(--comment-continuity-soft)',
    placeholder: 'History, factions, rules, politics, economy, or cosmology...',
  },
  {
    id: 'technical',
    label: 'Technical & Research',
    shortLabel: 'Technical',
    crtCode: 'TEC',
    crtGlyph: '⌘',
    colorVar: 'var(--comment-question)',
    softVar: 'var(--comment-question-soft)',
    placeholder: 'Specs, timelines, equations, terminology, citations, or factual reference...',
  },
];

const CATEGORY_ORDER: Record<StoryNoteCategory, number> = {
  general: 0,
  plot: 1,
  character: 2,
  setting: 3,
  world: 4,
  technical: 5,
};

export function getStoryNoteCategoryMeta(category: StoryNoteCategory): StoryNoteCategoryMeta {
  return (
    STORY_NOTE_CATEGORIES.find((item) => item.id === category) ?? STORY_NOTE_CATEGORIES[0]
  );
}

export function parseNoteTags(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,\n]/)) {
    const clean = part.trim().replace(/^#+/, '').slice(0, 28);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out.slice(0, 8);
}

export interface StoryNoteFilterOptions {
  searchQuery: string;
  category: StoryNoteCategory | 'all';
  scope: 'all' | 'document';
  activeDocumentId?: string;
  sort: StoryNoteSortMode;
}

export function filterAndSortStoryNotes(
  notes: StoryNote[],
  options: StoryNoteFilterOptions
): StoryNote[] {
  const query = options.searchQuery.trim().toLowerCase();

  const filtered = notes.filter((note) => {
    if (options.scope === 'document' && options.activeDocumentId) {
      if (note.documentId && note.documentId !== options.activeDocumentId) {
        return false;
      }
    }

    if (options.category !== 'all' && note.category !== options.category) {
      return false;
    }

    if (query) {
      const meta = getStoryNoteCategoryMeta(note.category);
      const haystack = [
        note.title,
        note.body,
        meta.label,
        meta.crtCode,
        ...note.tags,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    if (options.sort === 'pinned-recent') {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    }
    if (options.sort === 'newest') {
      return b.updatedAt - a.updatedAt;
    }
    if (options.sort === 'title') {
      return a.title.localeCompare(b.title);
    }
    if (options.sort === 'category') {
      const catDiff = CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category];
      if (catDiff !== 0) return catDiff;
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    }
    return b.updatedAt - a.updatedAt;
  });
}

export function summarizeStoryNoteCounts(notes: StoryNote[]): {
  total: number;
  pinned: number;
  byCategory: Record<StoryNoteCategory, number>;
} {
  const byCategory: Record<StoryNoteCategory, number> = {
    general: 0,
    plot: 0,
    setting: 0,
    character: 0,
    world: 0,
    technical: 0,
  };
  let pinned = 0;

  for (const note of notes) {
    byCategory[note.category] = (byCategory[note.category] ?? 0) + 1;
    if (note.pinned) pinned++;
  }

  return {
    total: notes.length,
    pinned,
    byCategory,
  };
}

export const DEFAULT_STORY_NOTES: StoryNote[] = [
  {
    id: 'sn-plot-arc',
    title: 'Act II Turning Point — Signal Blackout',
    category: 'plot',
    body: 'By Chapter 7, the relay array drops offline for 14 hours. Mara must decide whether to burn the reserve capacitors to reach Station 4 or preserve power for life support.',
    tags: ['act-2', 'pacing', 'stakes'],
    pinned: true,
    createdAt: 1735000000000,
    updatedAt: 1735000005000,
  },
  {
    id: 'sn-char-mara',
    title: 'Dr. Mara Vance — Chief Archivist',
    category: 'character',
    body: 'Age 41. Methodical, allergic to hand-waving, keeps analog notebooks in her coat lining. Habit: taps twice on any terminal bezel before reading a diagnostic.',
    tags: ['protagonist', 'voice'],
    pinned: true,
    createdAt: 1735000001000,
    updatedAt: 1735000004000,
  },
  {
    id: 'sn-setting-station',
    title: 'Helios Relay Outpost (Sub-Level B)',
    category: 'setting',
    body: 'Cold basalt walls lined with amber P3 monitors and braided copper conduits. Constant 58 Hz hum from the cryo-coolant pumps; air smells faintly of ozone and cedar.',
    tags: ['outpost', 'sensory'],
    pinned: false,
    createdAt: 1735000002000,
    updatedAt: 1735000003000,
  },
  {
    id: 'sn-world-accord',
    title: 'The Quiet-Band Charter',
    category: 'world',
    body: 'All long-haul transmissions between orbital depots are audited unless sent over local short-burst optical links. Paper drafts remain the only legally unlogged records.',
    tags: ['lore', 'law'],
    pinned: false,
    createdAt: 1735000002500,
    updatedAt: 1735000002800,
  },
  {
    id: 'sn-tech-comms',
    title: 'Optical Tightbeam Latency Specs',
    category: 'technical',
    body: 'Relay hop distance: 1.42 AU (~11.8 light-minutes one way). Buffer window supports 128 KB encrypted packets before thermal throttling kicks in.',
    tags: ['comms', 'science'],
    pinned: false,
    createdAt: 1735000002600,
    updatedAt: 1735000002700,
  },
];
