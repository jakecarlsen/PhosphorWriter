import type {
  DocumentMetrics,
  FlatHeading,
  OutlineNode,
  ProofreadIssue,
  ProofreadWindowSelection,
  ProseMirrorIssueRange,
  RawProofreadIssue,
  TextBlockSpan,
} from '../types/editor';

export const ACTIONABLE_REWRITE_PRESET =
  'Rewrite this to be more direct, brief, understandable, and actionable. ' +
  'Break key takeaways or steps into a clean bulleted list, bold critical actions, owners, and deadlines, ' +
  'and remove filler without losing any factual details.';

export function computeMetrics(plainText: string): DocumentMetrics {
  const normalized = plainText.replace(/\r\n/g, '\n');
  const trimmed = normalized.trim();

  if (!trimmed) {
    return {
      words: 0,
      lines: 0,
      characters: 0,
      charactersNoSpaces: 0,
      paragraphs: 0,
      readingTimeMinutes: 0,
    };
  }

  const words = trimmed.split(/\s+/).filter(Boolean).length;
  const lines = normalized.split('\n').length;
  const characters = normalized.length;
  const charactersNoSpaces = normalized.replace(/\s/g, '').length;
  const paragraphs = normalized
    .split(/\n+/)
    .map((block) => block.trim())
    .filter(Boolean).length;
  const readingTimeMinutes = Math.max(1, Math.ceil(words / 225));

  return {
    words,
    lines,
    characters,
    charactersNoSpaces,
    paragraphs,
    readingTimeMinutes,
  };
}

export function buildOutlineTree(headings: FlatHeading[]): OutlineNode[] {
  const roots: OutlineNode[] = [];
  const stack: OutlineNode[] = [];

  for (const heading of headings) {
    const node: OutlineNode = {
      ...heading,
      text: heading.text.trim() || `Untitled Heading ${heading.level}`,
      children: [],
    };

    while (stack.length > 0 && stack[stack.length - 1].level >= node.level) {
      stack.pop();
    }

    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1].children.push(node);
    }

    stack.push(node);
  }

  return roots;
}

export function findActiveHeadingId(
  headings: FlatHeading[],
  cursorPos: number
): string | null {
  if (headings.length === 0) return null;
  let active: FlatHeading | null = null;
  for (const h of headings) {
    if (h.pos <= cursorPos) {
      active = h;
    } else {
      break;
    }
  }
  return active ? active.id : headings[0].id;
}

export function resolveIssueRanges(
  plainText: string,
  rawIssues: RawProofreadIssue[]
): ProofreadIssue[] {
  if (!plainText || rawIssues.length === 0) return [];

  const resolved: ProofreadIssue[] = [];
  const occupied: Array<{ from: number; to: number }> = [];

  const overlapsExisting = (from: number, to: number): boolean =>
    occupied.some((span) => from < span.to && to > span.from);

  for (let i = 0; i < rawIssues.length; i++) {
    const issue = rawIssues[i];
    const original = (issue.original ?? '').trim();
    const suggestion = (issue.suggestion ?? '').trim();
    if (!original || original === suggestion) continue;

    let matchIndex = -1;

    // 1. Prefer context-anchored match to disambiguate repeated words
    const context = (issue.context ?? '').trim();
    if (context && context.includes(original)) {
      const ctxIdx = plainText.indexOf(context);
      if (ctxIdx !== -1) {
        const innerOffset = context.indexOf(original);
        const candidate = ctxIdx + innerOffset;
        if (!overlapsExisting(candidate, candidate + original.length)) {
          matchIndex = candidate;
        }
      }
    }

    // 2. Fallback: find first non-overlapping exact occurrence in plainText
    if (matchIndex === -1) {
      let searchFrom = 0;
      while (searchFrom < plainText.length) {
        const idx = plainText.indexOf(original, searchFrom);
        if (idx === -1) break;
        if (!overlapsExisting(idx, idx + original.length)) {
          matchIndex = idx;
          break;
        }
        searchFrom = idx + original.length;
      }
    }

    if (matchIndex === -1) continue;

    const from = matchIndex;
    const to = matchIndex + original.length;
    occupied.push({ from, to });
    resolved.push({
      id: `issue-${from}-${to}-${i}`,
      original,
      suggestion,
      category: issue.category === 'spelling' ? 'spelling' : 'grammar',
      explanation: issue.explanation || 'Suggested correction',
      context: issue.context,
      from,
      to,
    });
  }

  return resolved.sort((a, b) => a.from - b.from);
}

export function sanitizeHtmlForEditor(html: string): string {
  return html
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, '')
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/href\s*=\s*(['"])\s*javascript:[^'"]*\1/gi, 'href="#"');
}

function decodeBasicEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function htmlTableToMarkdown(tableHtml: string): string {
  const rows: string[][] = [];
  const trRegex = /<tr(?:\s[^>]*)?>([\s\S]*?)<\/tr>/gi;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRegex.exec(tableHtml)) !== null) {
    const rowCells: string[] = [];
    const cellRegex = /<(th|td)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(trMatch[1] || '')) !== null) {
      const cleaned = decodeBasicEntities(
        (cellMatch[2] || '')
          .replace(/<br\s*\/?>/gi, ' ')
          .replace(/<\/?p[^>]*>/gi, ' ')
          .replace(/<[^>]+>/g, '')
      )
        .replace(/\s+/g, ' ')
        .replace(/\|/g, '\\|')
        .trim();
      rowCells.push(cleaned);
    }
    if (rowCells.length > 0) {
      rows.push(rowCells);
    }
  }
  if (rows.length === 0) return '';
  const colCount = Math.max(...rows.map((r) => r.length));
  const padRow = (r: string[]) => Array.from({ length: colCount }, (_, i) => r[i] ?? '');
  const header = `| ${padRow(rows[0]).join(' | ')} |`;
  const sep = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
  const body = rows.slice(1).map((r) => `| ${padRow(r).join(' | ')} |`);
  return `\n${[header, sep, ...body].join('\n')}\n\n`;
}

export function htmlToMarkdown(html: string): string {
  let out = html
    .replace(/\r\n/g, '\n')
    .replace(/<table(?:\s[^>]*)?>([\s\S]*?)<\/table>/gi, (full) => htmlTableToMarkdown(full))
    .replace(/<img\b([^>]*?)\/?>/gi, (_, attrs: string) => {
      const src = attrs.match(/\bsrc\s*=\s*"([^"]+)"/i)?.[1] || attrs.match(/\bsrc\s*=\s*'([^']+)'/i)?.[1] || '';
      const alt = attrs.match(/\balt\s*=\s*"([^"]*)"/i)?.[1] || attrs.match(/\balt\s*=\s*'([^']*)'/i)?.[1] || '';
      if (!src) return '';
      return `\n![${decodeBasicEntities(alt)}](${decodeBasicEntities(src)})\n\n`;
    })
    .replace(/<pre[^>]*><code[^>]*>([\s\S]*?)<\/code><\/pre>/gi, '\n```\n$1\n```\n\n')
    .replace(/<h([1-8])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lvl: string, inner: string) => {
      return `\n${'#'.repeat(Number(lvl))} ${inner}\n\n`;
    })
    .replace(
      /<div\b[^>]*data-heading-level="([1-8])"[^>]*>([\s\S]*?)<\/div>/gi,
      (_, lvl: string, inner: string) => `\n${'#'.repeat(Number(lvl))} ${inner}\n\n`
    )
    .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, inner: string) => {
      const cleaned = inner.replace(/<\/?p[^>]*>/gi, '').trim();
      return `\n> ${cleaned}\n\n`;
    })
    .replace(/<div\b[^>]*data-type="page-break"[^>]*>[\s\S]*?<\/div>/gi, '\n@@PW_PAGEBREAK@@\n\n')
    .replace(/<hr\b[^>]*data-type="page-break"[^>]*\/?>/gi, '\n@@PW_PAGEBREAK@@\n\n')
    .replace(/<hr\s*\/?>/gi, '\n---\n\n')
    .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, '**$1**')
    .replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, '**$1**')
    .replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, '*$1*')
    .replace(/<i[^>]*>([\s\S]*?)<\/i>/gi, '*$1*')
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, inner: string) => {
      const cleaned = inner.replace(/<\/?p[^>]*>/gi, '').trim();
      return `- ${cleaned}\n`;
    })
    .replace(/<\/(ul|ol)>/gi, '\n')
    .replace(/<(ul|ol)[^>]*>/gi, '\n')
    .replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, '$1\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/@@PW_PAGEBREAK@@/g, '<!-- pagebreak -->');

  out = decodeBasicEntities(out);
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

function formatInlineMarkdown(line: string): string {
  return escapeHtml(line)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function parseMarkdownTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, '|').trim());
}

function isMarkdownTableSeparator(line: string): boolean {
  const cells = parseMarkdownTableRow(line);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

export function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const htmlParts: string[] = [];
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inUl) {
      htmlParts.push('</ul>');
      inUl = false;
    }
    if (inOl) {
      htmlParts.push('</ol>');
      inOl = false;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) {
      closeLists();
      continue;
    }

    // GFM pipe table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      isMarkdownTableSeparator(lines[i + 1].trim())
    ) {
      closeLists();
      const headerCells = parseMarkdownTableRow(line);
      i += 1; // skip separator row
      const bodyRows: string[][] = [];
      while (i + 1 < lines.length && lines[i + 1].trim().includes('|')) {
        i += 1;
        bodyRows.push(parseMarkdownTableRow(lines[i].trim()));
      }
      const colCount = Math.max(headerCells.length, ...bodyRows.map((r) => r.length));
      const thHtml = Array.from({ length: colCount }, (_, idx) =>
        `<th><p>${formatInlineMarkdown(headerCells[idx] ?? '')}</p></th>`
      ).join('');
      const bodyHtml = bodyRows
        .map(
          (row) =>
            `<tr>${Array.from({ length: colCount }, (_, idx) =>
              `<td><p>${formatInlineMarkdown(row[idx] ?? '')}</p></td>`
            ).join('')}</tr>`
        )
        .join('');
      htmlParts.push(`<table><tbody><tr>${thHtml}</tr>${bodyHtml}</tbody></table>`);
      continue;
    }

    // Markdown image: ![alt](url)
    const imgMatch = line.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
    if (imgMatch) {
      const alt = imgMatch[1];
      const src = imgMatch[2];
      if (/^(https?:\/\/|data:image\/)/i.test(src)) {
        closeLists();
        const safeSrc = escapeHtml(src).replace(/"/g, '&quot;');
        const safeAlt = escapeHtml(alt).replace(/"/g, '&quot;');
        htmlParts.push(`<img src="${safeSrc}" alt="${safeAlt}" data-width="75" data-align="center" />`);
        continue;
      }
    }

    if (
      /^<!--\s*page[\s-]*break\s*-->$/i.test(line) ||
      /^\\(?:pagebreak|newpage)\s*$/i.test(line) ||
      /^<div\b[^>]*(?:data-type="page-break"|class="[^"]*page-?break[^"]*"|style="[^"]*(?:page-)?break-(?:before|after)\s*:\s*(?:always|page)[^"]*")[^>]*>\s*(?:page\s*break\s*)?<\/div>$/i.test(
        line
      )
    ) {
      closeLists();
      htmlParts.push('<div data-type="page-break"></div>');
      continue;
    }

    if (line === '---' || line === '***') {
      closeLists();
      htmlParts.push('<hr />');
      continue;
    }
    const headingMatch = line.match(/^(#{1,8})\s+(.+)$/);
    if (headingMatch) {
      closeLists();
      const lvl = headingMatch[1].length;
      const inner = formatInlineMarkdown(headingMatch[2]);
      if (lvl <= 6) {
        htmlParts.push(`<h${lvl}>${inner}</h${lvl}>`);
      } else {
        htmlParts.push(
          `<div role="heading" aria-level="${lvl}" data-heading-level="${lvl}" class="pw-heading pw-h${lvl}">${inner}</div>`
        );
      }
      continue;
    }
    if (line.startsWith('> ')) {
      closeLists();
      htmlParts.push(`<blockquote><p>${formatInlineMarkdown(line.slice(2))}</p></blockquote>`);
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      if (inOl) {
        htmlParts.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        htmlParts.push('<ul>');
        inUl = true;
      }
      htmlParts.push(`<li><p>${formatInlineMarkdown(line.replace(/^[-*]\s+/, ''))}</p></li>`);
      continue;
    }
    if (/^\d+\.\s+/.test(line)) {
      if (inUl) {
        htmlParts.push('</ul>');
        inUl = false;
      }
      if (!inOl) {
        htmlParts.push('<ol>');
        inOl = true;
      }
      htmlParts.push(`<li><p>${formatInlineMarkdown(line.replace(/^\d+\.\s+/, ''))}</p></li>`);
      continue;
    }

    closeLists();
    htmlParts.push(`<p>${formatInlineMarkdown(line)}</p>`);
  }

  closeLists();
  return htmlParts.join('');
}

export function normalizeOllamaBaseUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return 'http://127.0.0.1:11434';
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Invalid Ollama Server URL. Use a format like http://127.0.0.1:11434');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Ollama Server URL must start with http:// or https://');
  }
  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${normalizedPath}`;
}

export function findBlockIndexAtPos(blocks: TextBlockSpan[], cursorPos: number): number {
  if (blocks.length === 0) return -1;
  let lastBefore = 0;
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (cursorPos >= block.nodePos && cursorPos <= block.nodeEnd) {
      return i;
    }
    if (block.nodePos <= cursorPos) {
      lastBefore = i;
    } else {
      break;
    }
  }
  return lastBefore;
}

/**
 * Normal writing mode: looks back only `lookbackParagraphs` blocks ending at the cursor's
 * current paragraph (capped by `maxChars`) so novel-length documents stay fast and
 * lightweight local models never overflow their context window.
 */
export function selectLookbackWindow(
  blocks: TextBlockSpan[],
  cursorPos: number,
  lookbackParagraphs: number,
  maxChars: number
): ProofreadWindowSelection | null {
  if (blocks.length === 0) return null;
  const clampedCount = Math.max(1, Math.min(20, Math.floor(lookbackParagraphs) || 3));
  const charBudget = Math.max(400, Math.floor(maxChars) || 3000);
  const currentIdx = Math.max(0, findBlockIndexAtPos(blocks, cursorPos));

  let startIdx = currentIdx;
  let totalChars = blocks[currentIdx].text.length;

  for (let i = currentIdx - 1; i >= Math.max(0, currentIdx - clampedCount + 1); i--) {
    const candidateLen = blocks[i].text.length + 1;
    if (totalChars + candidateLen > charBudget) {
      break;
    }
    startIdx = i;
    totalChars += candidateLen;
  }

  const slice = blocks.slice(startIdx, currentIdx + 1);
  return {
    mode: 'writing-lookback',
    startIndex: startIdx,
    endIndex: currentIdx,
    totalBlocks: blocks.length,
    pmFrom: slice[0].nodePos,
    pmTo: slice[slice.length - 1].nodeEnd,
    text: slice.map((b) => b.text).join('\n'),
    blockRanges: slice.map((b) => ({ from: b.nodePos, to: b.nodeEnd })),
  };
}

/**
 * Long Editing Pass mode: anchors at `startIndex` (typically the paragraph where the user
 * placed their cursor) and scans ONLY `aheadParagraphs` forward (capped by `maxChars`).
 */
export function selectEditPassWindow(
  blocks: TextBlockSpan[],
  startIndex: number,
  aheadParagraphs: number,
  maxChars: number
): ProofreadWindowSelection | null {
  if (blocks.length === 0) return null;
  const clampedCount = Math.max(1, Math.min(20, Math.floor(aheadParagraphs) || 4));
  const charBudget = Math.max(400, Math.floor(maxChars) || 3000);
  const startIdx = Math.max(0, Math.min(blocks.length - 1, Math.floor(startIndex)));

  let endIdx = startIdx;
  let totalChars = blocks[startIdx].text.length;

  for (let i = startIdx + 1; i <= Math.min(blocks.length - 1, startIdx + clampedCount - 1); i++) {
    const candidateLen = blocks[i].text.length + 1;
    if (totalChars + candidateLen > charBudget) {
      break;
    }
    endIdx = i;
    totalChars += candidateLen;
  }

  const slice = blocks.slice(startIdx, endIdx + 1);
  return {
    mode: 'edit-pass',
    startIndex: startIdx,
    endIndex: endIdx,
    totalBlocks: blocks.length,
    pmFrom: slice[0].nodePos,
    pmTo: slice[slice.length - 1].nodeEnd,
    text: slice.map((b) => b.text).join('\n'),
    blockRanges: slice.map((b) => ({ from: b.nodePos, to: b.nodeEnd })),
  };
}

/**
 * Determines whether moving the cursor forward during Long Editing Pass should
 * roll the look-ahead window forward. Returns the new startIndex, or null to keep
 * the current window without unnecessary re-checks.
 */
export function computeEditPassNextStart(
  currentStart: number,
  currentEnd: number,
  cursorBlockIndex: number,
  totalBlocks: number
): number | null {
  if (totalBlocks <= 0 || cursorBlockIndex < 0) return null;
  // Already at the end of the document and cursor is within or before the final window
  if (currentEnd >= totalBlocks - 1 && cursorBlockIndex <= currentEnd) {
    return null;
  }
  // User jumped ahead past the checked window -> re-anchor right at cursor
  if (cursorBlockIndex > currentEnd) {
    return Math.min(totalBlocks - 1, cursorBlockIndex);
  }
  // User moved into the last paragraph of a multi-paragraph window -> roll forward smoothly
  if (currentEnd > currentStart && cursorBlockIndex === currentEnd && currentEnd < totalBlocks - 1) {
    return currentEnd;
  }
  return null;
}

/**
 * Replaces proofread issues inside [windowPmFrom, windowPmTo] with freshly scanned
 * issues while preserving unfixed issues outside the window (capped for memory hygiene).
 */
export function mergeWindowIssues(
  existingIssues: ProseMirrorIssueRange[],
  newWindowIssues: ProseMirrorIssueRange[],
  windowPmFrom: number,
  windowPmTo: number,
  maxTotalIssues = 80
): ProseMirrorIssueRange[] {
  const outside = existingIssues.filter(
    (issue) => issue.pmTo <= windowPmFrom || issue.pmFrom >= windowPmTo
  );
  const combined = [...outside, ...newWindowIssues].sort((a, b) => a.pmFrom - b.pmFrom);
  if (combined.length <= maxTotalIssues) {
    return combined;
  }
  // Keep issues nearest to the active window center
  const center = (windowPmFrom + windowPmTo) / 2;
  return combined
    .sort((a, b) => Math.abs((a.pmFrom + a.pmTo) / 2 - center) - Math.abs((b.pmFrom + b.pmTo) / 2 - center))
    .slice(0, maxTotalIssues)
    .sort((a, b) => a.pmFrom - b.pmFrom);
}

/**
 * Atomically shifts remaining proofread issue ranges after replacing [editFrom, editTo]
 * with a replacement string of `replacementLength`, dropping the applied issue and any
 * overlapping issues, and optionally verifying each shifted slice still matches `issue.original`.
 */
export function remapIssuesAfterReplacement(
  issues: ProseMirrorIssueRange[],
  appliedIssueId: string,
  editFrom: number,
  editTo: number,
  replacementLength: number,
  getDocSlice?: (from: number, to: number) => string
): ProseMirrorIssueRange[] {
  const delta = replacementLength - (editTo - editFrom);
  const remapped: ProseMirrorIssueRange[] = [];

  for (const issue of issues) {
    if (issue.id === appliedIssueId) continue;

    // Drop any other issue whose span overlaps the edited region
    if (issue.pmFrom < editTo && issue.pmTo > editFrom) {
      continue;
    }

    let nextPmFrom = issue.pmFrom;
    let nextPmTo = issue.pmTo;
    let nextFrom = issue.from;
    let nextTo = issue.to;

    if (issue.pmFrom >= editTo) {
      nextPmFrom += delta;
      nextPmTo += delta;
      nextFrom += delta;
      nextTo += delta;
    }

    if (nextPmFrom < 0 || nextPmTo <= nextPmFrom) continue;

    if (getDocSlice) {
      let liveSlice = '';
      try {
        liveSlice = getDocSlice(nextPmFrom, nextPmTo);
      } catch {
        continue;
      }
      if (liveSlice !== issue.original) {
        continue;
      }
    }

    remapped.push({
      ...issue,
      from: nextFrom,
      to: nextTo,
      pmFrom: nextPmFrom,
      pmTo: nextPmTo,
    });
  }

  return remapped.sort((a, b) => a.pmFrom - b.pmFrom);
}

/**
 * Picks the next logical issue to focus after accepting or dismissing an issue
 * (advancing forward in document order, wrapping to the first remaining issue at the end).
 */
export function pickNextIssueIdAfterResolve(
  resolvedPmFrom: number,
  remainingIssues: ProseMirrorIssueRange[]
): string | null {
  if (remainingIssues.length === 0) return null;
  const nextForward = remainingIssues.find((item) => item.pmFrom >= resolvedPmFrom);
  return (nextForward ?? remainingIssues[0]).id;
}
