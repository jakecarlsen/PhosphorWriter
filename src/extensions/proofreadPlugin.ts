import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type {
  ProseMirrorIssueRange,
  RawProofreadIssue,
  TextBlockSpan,
} from '../types/editor';
import { resolveIssueRanges } from '../utils/documentLogic';

export const proofreadPluginKey = new PluginKey<ProofreadPluginState>('proofreadDecorations');

export interface ProofreadPluginState {
  enabled: boolean;
  issues: ProseMirrorIssueRange[];
  activeIssueId: string | null;
  /** Subtle node highlight spans for Long Editing Pass active window */
  activeWindowRanges: Array<{ from: number; to: number }>;
}

export interface ProofreadExtensionOptions {
  onSelectIssue?: (issue: ProseMirrorIssueRange, anchorRect: DOMRect) => void;
}

/**
 * Collects all non-empty textblocks (paragraphs, headings, list items) with their
 * exact ProseMirror node positions so rolling look-back and Long Edit Pass windows
 * can slice novel-length manuscripts cleanly without scanning the entire book.
 */
export function extractTextBlocks(doc: PMNode): TextBlockSpan[] {
  const blocks: TextBlockSpan[] = [];
  doc.descendants((node, pos) => {
    if (node.isBlock && node.isTextblock) {
      const text = node.textContent;
      if (text.trim().length > 0) {
        blocks.push({
          index: blocks.length,
          nodePos: pos,
          nodeEnd: pos + node.nodeSize,
          text,
        });
      }
      return false;
    }
    return true;
  });
  return blocks;
}

/**
 * Extracts plain text from a ProseMirror document along with a 1:1 character index -> PM position table.
 */
export function extractTextWithPosMap(doc: PMNode): { text: string; posMap: number[] } {
  return extractWindowTextWithPosMap(doc, 0, doc.content.size);
}

/**
 * Extracts plain text and 1:1 PM position map strictly within [pmFrom, pmTo] — O(window size)
 * even on 300+ page novels.
 */
export function extractWindowTextWithPosMap(
  doc: PMNode,
  pmFrom: number,
  pmTo: number
): { text: string; posMap: number[] } {
  const safeFrom = Math.max(0, Math.min(doc.content.size, pmFrom));
  const safeTo = Math.max(safeFrom, Math.min(doc.content.size, pmTo));
  const chunks: string[] = [];
  const posMap: number[] = [];
  let isFirstBlock = true;

  doc.nodesBetween(safeFrom, safeTo, (node, pos) => {
    if (node.isBlock && node.isTextblock) {
      const nodeEnd = pos + node.nodeSize;
      if (nodeEnd <= safeFrom || pos >= safeTo) return false;
      if (!isFirstBlock) {
        chunks.push('\n');
        posMap.push(pos);
      }
      isFirstBlock = false;
      return true;
    }
    if (node.isText && node.text) {
      const value = node.text;
      const startOffset = Math.max(0, safeFrom - pos);
      const endOffset = Math.min(value.length, safeTo - pos);
      if (endOffset > startOffset) {
        const sliced = value.slice(startOffset, endOffset);
        chunks.push(sliced);
        for (let i = startOffset; i < endOffset; i++) {
          posMap.push(pos + i);
        }
      }
      return false;
    }
    return true;
  });

  return { text: chunks.join(''), posMap };
}

export function mapRawIssuesToWindowProseMirror(
  doc: PMNode,
  rawIssues: RawProofreadIssue[],
  pmFrom: number,
  pmTo: number
): ProseMirrorIssueRange[] {
  const { text, posMap } = extractWindowTextWithPosMap(doc, pmFrom, pmTo);
  const resolved = resolveIssueRanges(text, rawIssues);
  const mapped: ProseMirrorIssueRange[] = [];

  for (const issue of resolved) {
    if (issue.from < 0 || issue.to <= issue.from || issue.to - 1 >= posMap.length) {
      continue;
    }
    const mappedFrom = posMap[issue.from];
    const mappedTo = posMap[issue.to - 1] + 1;
    if (mappedFrom >= 0 && mappedTo > mappedFrom && mappedTo <= doc.content.size) {
      mapped.push({
        ...issue,
        id: `issue-${mappedFrom}-${mappedTo}-${issue.original.slice(0, 12)}`,
        pmFrom: mappedFrom,
        pmTo: mappedTo,
      });
    }
  }

  return mapped;
}

export function mapRawIssuesToProseMirror(
  doc: PMNode,
  rawIssues: RawProofreadIssue[]
): ProseMirrorIssueRange[] {
  return mapRawIssuesToWindowProseMirror(doc, rawIssues, 0, doc.content.size);
}

export function areIssueListsEqual(
  a: ProseMirrorIssueRange[],
  b: ProseMirrorIssueRange[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (
      a[i].id !== b[i].id ||
      a[i].pmFrom !== b[i].pmFrom ||
      a[i].pmTo !== b[i].pmTo ||
      a[i].original !== b[i].original ||
      a[i].suggestion !== b[i].suggestion
    ) {
      return false;
    }
  }
  return true;
}

export const ProofreadDecorations = Extension.create<ProofreadExtensionOptions>({
  name: 'proofreadDecorations',

  addOptions() {
    return {
      onSelectIssue: undefined,
    };
  },

  addProseMirrorPlugins() {
    const extensionOptions = this.options;

    return [
      new Plugin<ProofreadPluginState>({
        key: proofreadPluginKey,
        state: {
          init() {
            return { enabled: true, issues: [], activeIssueId: null, activeWindowRanges: [] };
          },
          apply(tr, prev) {
            const meta = tr.getMeta(proofreadPluginKey) as Partial<ProofreadPluginState> | undefined;
            if (meta) {
              return {
                enabled: meta.enabled ?? prev.enabled,
                issues: meta.issues ?? prev.issues,
                activeIssueId: meta.activeIssueId !== undefined ? meta.activeIssueId : prev.activeIssueId,
                activeWindowRanges:
                  meta.activeWindowRanges !== undefined
                    ? meta.activeWindowRanges
                    : prev.activeWindowRanges,
              };
            }
            if (tr.docChanged && (prev.issues.length > 0 || prev.activeWindowRanges.length > 0)) {
              const docSize = tr.doc.content.size;
              const remapped: ProseMirrorIssueRange[] = [];
              for (const issue of prev.issues) {
                const nextFrom = tr.mapping.map(issue.pmFrom, 1);
                const nextTo = tr.mapping.map(issue.pmTo, -1);
                if (nextFrom >= 0 && nextTo > nextFrom && nextTo <= docSize) {
                  const currentSlice = tr.doc.textBetween(nextFrom, nextTo, '\n');
                  if (currentSlice === issue.original) {
                    remapped.push({ ...issue, pmFrom: nextFrom, pmTo: nextTo });
                  }
                }
              }
              const remappedWindows = prev.activeWindowRanges
                .map((r) => ({
                  from: tr.mapping.map(r.from, -1),
                  to: tr.mapping.map(r.to, 1),
                }))
                .filter((r) => r.from >= 0 && r.to > r.from && r.to <= docSize);
              return { ...prev, issues: remapped, activeWindowRanges: remappedWindows };
            }
            return prev;
          },
        },
        props: {
          decorations(state) {
            const pluginState = proofreadPluginKey.getState(state);
            if (!pluginState || !pluginState.enabled) {
              return DecorationSet.empty;
            }
            const decorations: Decoration[] = [];

            for (const range of pluginState.activeWindowRanges) {
              if (range.from >= 0 && range.to <= state.doc.content.size && range.to > range.from) {
                const node = state.doc.nodeAt(range.from);
                if (node && node.isBlock && range.from + node.nodeSize === range.to) {
                  decorations.push(
                    Decoration.node(range.from, range.to, {
                      class: 'pw-edit-pass-block',
                    })
                  );
                }
              }
            }

            for (const issue of pluginState.issues) {
              if (issue.pmFrom >= 0 && issue.pmTo <= state.doc.content.size && issue.pmTo > issue.pmFrom) {
                decorations.push(
                  Decoration.inline(issue.pmFrom, issue.pmTo, {
                    class:
                      `pw-issue pw-issue-${issue.category}` +
                      (pluginState.activeIssueId === issue.id ? ' pw-issue-active' : ''),
                    'data-issue-id': issue.id,
                    title: `${issue.category === 'spelling' ? 'Spelling' : 'Grammar'}: ${issue.explanation}`,
                  })
                );
              }
            }

            if (decorations.length === 0) {
              return DecorationSet.empty;
            }
            return DecorationSet.create(state.doc, decorations);
          },
          handleDOMEvents: {
            click(view, event) {
              const pluginState = proofreadPluginKey.getState(view.state);
              if (!pluginState || !pluginState.enabled) return false;
              const rawTarget = event.target as Node | null;
              const el =
                rawTarget instanceof HTMLElement
                  ? rawTarget
                  : rawTarget?.parentElement ?? null;
              const span = el?.closest?.('[data-issue-id]') as HTMLElement | null;
              const issueId = span?.getAttribute('data-issue-id');
              if (!issueId) return false;

              const found = pluginState.issues.find((i) => i.id === issueId);
              if (found && extensionOptions.onSelectIssue) {
                const rect = span
                  ? span.getBoundingClientRect()
                  : new DOMRect(event.clientX, event.clientY, 1, 20);
                extensionOptions.onSelectIssue(found, rect);
                return true;
              }
              return false;
            },
          },
        },
      }),
    ];
  },
});

