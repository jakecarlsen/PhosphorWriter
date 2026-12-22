import type {
  DocumentMetrics,
  FlatHeading,
  OutlineNode,
  ProofreadIssue,
  RawProofreadIssue,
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

export function htmlToMarkdown(html: string): string {
  let out = html
    .replace(/\r\n/g, '\n')
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n# $1\n\n')
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n## $1\n\n')
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n### $1\n\n')
    .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, inner: string) => {
      const cleaned = inner.replace(/<\/?p[^>]*>/gi, '').trim();
      return `\n> ${cleaned}\n\n`;
    })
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
    .replace(/<[^>]+>/g, '');

  out = decodeBasicEntities(out);
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

function formatInlineMarkdown(line: string): string {
  return escapeHtml(line)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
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

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeLists();
      continue;
    }
    if (line === '---' || line === '***') {
      closeLists();
      htmlParts.push('<hr />');
      continue;
    }
    if (line.startsWith('### ')) {
      closeLists();
      htmlParts.push(`<h3>${formatInlineMarkdown(line.slice(4))}</h3>`);
      continue;
    }
    if (line.startsWith('## ')) {
      closeLists();
      htmlParts.push(`<h2>${formatInlineMarkdown(line.slice(3))}</h2>`);
      continue;
    }
    if (line.startsWith('# ')) {
      closeLists();
      htmlParts.push(`<h1>${formatInlineMarkdown(line.slice(2))}</h1>`);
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

