import type {
  CommentCategory,
  CommentSortMode,
  CommentStatusFilter,
  DocumentComment,
} from '../types/editor';

export interface CommentCategoryMeta {
  id: CommentCategory;
  label: string;
  shortLabel: string;
  /** Distinct geometric sigil for monochrome CRT 84 & color-blind legibility */
  crtGlyph: string;
  /** Compact terminal tag rendered in CRT 84 inline superscripts & print callouts */
  crtCode: string;
  /** Plain-English description of how this category signals in CRT 84 monochrome mode */
  crtPatternHint: string;
  /** CSS underline pattern used in CRT 84 monochrome mode */
  crtUnderlineStyle: 'solid' | 'double' | 'dotted' | 'dashed' | 'reverse';
  /** Ordering weight when sorting by category */
  sortOrder: number;
  /** CSS custom property reference for category color */
  colorVar: string;
  /** CSS custom property reference for category soft highlight background */
  softVar: string;
}

export const COMMENT_CATEGORIES: CommentCategoryMeta[] = [
  {
    id: 'idea',
    label: 'Note / Idea',
    shortLabel: 'Note',
    crtGlyph: '◈',
    crtCode: 'NOTE',
    crtPatternHint: 'Solid underline',
    crtUnderlineStyle: 'solid',
    sortOrder: 0,
    colorVar: 'var(--comment-idea)',
    softVar: 'var(--comment-idea-soft)',
  },
  {
    id: 'revision',
    label: 'Revision',
    shortLabel: 'Revision',
    crtGlyph: '▲',
    crtCode: 'REV',
    crtPatternHint: 'Double underline',
    crtUnderlineStyle: 'double',
    sortOrder: 1,
    colorVar: 'var(--comment-revision)',
    softVar: 'var(--comment-revision-soft)',
  },
  {
    id: 'research',
    label: 'Fact Check',
    shortLabel: 'Fact Check',
    crtGlyph: '◉',
    crtCode: 'CHK',
    crtPatternHint: 'Dotted underline',
    crtUnderlineStyle: 'dotted',
    sortOrder: 2,
    colorVar: 'var(--comment-research)',
    softVar: 'var(--comment-research-soft)',
  },
  {
    id: 'continuity',
    label: 'Plot / Continuity',
    shortLabel: 'Continuity',
    crtGlyph: '◆',
    crtCode: 'PLOT',
    crtPatternHint: 'Dashed underline',
    crtUnderlineStyle: 'dashed',
    sortOrder: 3,
    colorVar: 'var(--comment-continuity)',
    softVar: 'var(--comment-continuity-soft)',
  },
  {
    id: 'question',
    label: 'Cut / Question',
    shortLabel: 'Question',
    crtGlyph: '?',
    crtCode: '?',
    crtPatternHint: 'Reverse phosphor block',
    crtUnderlineStyle: 'reverse',
    sortOrder: 4,
    colorVar: 'var(--comment-question)',
    softVar: 'var(--comment-question-soft)',
  },
];

export const COMMENT_CATEGORY_MAP: Record<CommentCategory, CommentCategoryMeta> =
  COMMENT_CATEGORIES.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<CommentCategory, CommentCategoryMeta>
  );

export function getCommentCategoryMeta(category: CommentCategory): CommentCategoryMeta {
  return COMMENT_CATEGORY_MAP[category] ?? COMMENT_CATEGORIES[0];
}

export interface CommentAnchorPosition {
  commentId: string;
  /** First ProseMirror position where this comment's mark starts */
  from: number;
  /** End ProseMirror position of this comment's mark */
  to: number;
  /** Position immediately after the containing top-level block (for inline print callouts) */
  blockEndPos: number;
  /** Live text currently inside the anchor span */
  anchorText: string;
}

export interface EnrichedDocumentComment extends DocumentComment {
  /** 1-based reading-order number in the document (used in CRT 84 tags & printed callouts) */
  docNumber: number;
  /** ProseMirror position if anchored in the document, or null for unanchored/general notes */
  anchorFrom: number | null;
  anchorTo: number | null;
  blockEndPos: number | null;
  /** 1-based page number derived from active pagination plan (when available) */
  pageNumber: number | null;
}

export interface CommentFilterOptions {
  searchQuery: string;
  status: CommentStatusFilter;
  category: CommentCategory | 'all';
  sort: CommentSortMode;
}

/**
 * Normalizes a quoted passage excerpt to a clean, readable length without breaking words harshly.
 */
export function truncateQuotedExcerpt(text: string, maxChars = 110): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars - 1).trimEnd()}…`;
}

/**
 * Formats the compact terminal / print reference tag for a numbered comment (e.g. "1·REV").
 */
export function formatCommentReferenceTag(docNumber: number, category: CommentCategory): string {
  const meta = getCommentCategoryMeta(category);
  return `${docNumber}·${meta.crtCode}`;
}

/**
 * Assigns stable 1-based reading-order numbers and anchor positions to all document comments.
 * Anchored comments are numbered top-to-bottom in manuscript order; general/unanchored notes follow by creation time.
 */
export function enrichCommentsWithPositions(
  comments: DocumentComment[],
  anchors: CommentAnchorPosition[],
  resolvePageNumber?: (pos: number) => number
): EnrichedDocumentComment[] {
  const anchorById = new Map<string, CommentAnchorPosition>();
  for (const anchor of anchors) {
    if (!anchorById.has(anchor.commentId)) {
      anchorById.set(anchor.commentId, anchor);
    }
  }

  const withPos = comments.map((comment) => {
    const anchor = anchorById.get(comment.id) ?? null;
    const anchorFrom = anchor ? anchor.from : null;
    const anchorTo = anchor ? anchor.to : null;
    const blockEndPos = anchor ? anchor.blockEndPos : null;
    const pageNumber =
      anchorFrom !== null && resolvePageNumber ? Math.max(1, resolvePageNumber(anchorFrom)) : null;

    return {
      ...comment,
      quotedText: anchor?.anchorText
        ? truncateQuotedExcerpt(anchor.anchorText)
        : comment.quotedText,
      anchorFrom,
      anchorTo,
      blockEndPos,
      pageNumber,
      docNumber: 0,
    };
  });

  // Assign 1-based docNumber strictly in reading order (anchored top-to-bottom, then unanchored by createdAt)
  const readingOrder = [...withPos].sort((a, b) => {
    if (a.anchorFrom !== null && b.anchorFrom !== null) {
      if (a.anchorFrom !== b.anchorFrom) return a.anchorFrom - b.anchorFrom;
      return a.createdAt - b.createdAt;
    }
    if (a.anchorFrom !== null) return -1;
    if (b.anchorFrom !== null) return 1;
    return a.createdAt - b.createdAt;
  });

  const numberById = new Map<string, number>();
  readingOrder.forEach((item, idx) => {
    numberById.set(item.id, idx + 1);
  });

  return withPos.map((item) => ({
    ...item,
    docNumber: numberById.get(item.id) ?? 1,
  }));
}

/**
 * Filters and sorts enriched comments for the Notes sidebar and Print Options dialog.
 */
export function filterAndSortComments(
  comments: EnrichedDocumentComment[],
  options: CommentFilterOptions
): EnrichedDocumentComment[] {
  const query = options.searchQuery.trim().toLowerCase();

  const filtered = comments.filter((c) => {
    if (options.status === 'open' && c.resolved) return false;
    if (options.status === 'resolved' && !c.resolved) return false;
    if (options.category !== 'all' && c.category !== options.category) return false;

    if (query) {
      const catMeta = getCommentCategoryMeta(c.category);
      const haystack = [
        c.body,
        c.quotedText,
        c.sectionTitle ?? '',
        catMeta.label,
        catMeta.crtCode,
        `#${c.docNumber}`,
        c.pageNumber ? `page ${c.pageNumber}` : '',
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (options.sort) {
      case 'newest':
        return b.createdAt - a.createdAt;
      case 'oldest':
        return a.createdAt - b.createdAt;
      case 'category': {
        const diff =
          getCommentCategoryMeta(a.category).sortOrder -
          getCommentCategoryMeta(b.category).sortOrder;
        return diff !== 0 ? diff : a.docNumber - b.docNumber;
      }
      case 'status': {
        if (a.resolved !== b.resolved) return a.resolved ? 1 : -1;
        return a.docNumber - b.docNumber;
      }
      case 'doc-order':
      default:
        return a.docNumber - b.docNumber;
    }
  });
}

/**
 * Selects comments eligible for print output given status and optional category filter,
 * always ordered in clean manuscript reading order (#1, #2, #3...).
 */
export function selectCommentsForPrint(
  comments: EnrichedDocumentComment[],
  options: {
    includeResolved: boolean;
    categoryFilter: CommentCategory | 'all';
  }
): EnrichedDocumentComment[] {
  return filterAndSortComments(comments, {
    searchQuery: '',
    status: options.includeResolved ? 'all' : 'open',
    category: options.categoryFilter,
    sort: 'doc-order',
  });
}

/**
 * Counts comments per status and per category for instant filter feedback.
 */
export function summarizeCommentCounts(comments: DocumentComment[]): {
  total: number;
  open: number;
  resolved: number;
  byCategory: Record<CommentCategory, number>;
} {
  const byCategory: Record<CommentCategory, number> = {
    idea: 0,
    revision: 0,
    research: 0,
    continuity: 0,
    question: 0,
  };
  let open = 0;
  let resolved = 0;

  for (const c of comments) {
    if (c.resolved) resolved++;
    else open++;
    if (byCategory[c.category] !== undefined) {
      byCategory[c.category]++;
    }
  }

  return {
    total: comments.length,
    open,
    resolved,
    byCategory,
  };
}

/**
 * Formats a compact relative timestamp (e.g. "Just now", "14m ago", "2h ago", "Dec 21").
 */
export function formatCommentTimestamp(timestamp: number, now = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
