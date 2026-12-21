import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { ProseMirrorIssueRange, RawProofreadIssue } from '../types/editor';
import { resolveIssueRanges } from '../utils/documentLogic';

export const proofreadPluginKey = new PluginKey<ProofreadPluginState>('proofreadDecorations');

export interface ProofreadPluginState {
  enabled: boolean;
  issues: ProseMirrorIssueRange[];
  activeIssueId: string | null;
}

export interface ProofreadExtensionOptions {
  onSelectIssue?: (issue: ProseMirrorIssueRange, anchorRect: DOMRect) => void;
}

/**
 * Extracts plain text from a ProseMirror document along with a 1:1 character index -> PM position table,
 * then maps AI-flagged spelling/grammar quotes to exact ProseMirror [pmFrom, pmTo] spans.
 */
export function extractTextWithPosMap(doc: PMNode): { text: string; posMap: number[] } {
  const chunks: string[] = [];
  const posMap: number[] = [];
  let isFirstBlock = true;

  doc.descendants((node, pos) => {
    if (node.isBlock && node.isTextblock) {
      if (!isFirstBlock) {
        chunks.push('\n');
        posMap.push(pos);
      }
      isFirstBlock = false;
      return true;
    }
    if (node.isText && node.text) {
      const value = node.text;
      chunks.push(value);
      for (let i = 0; i < value.length; i++) {
        posMap.push(pos + i);
      }
      return false;
    }
    return true;
  });

  return { text: chunks.join(''), posMap };
}

export function mapRawIssuesToProseMirror(
  doc: PMNode,
  rawIssues: RawProofreadIssue[]
): ProseMirrorIssueRange[] {
  const { text, posMap } = extractTextWithPosMap(doc);
  const resolved = resolveIssueRanges(text, rawIssues);
  const mapped: ProseMirrorIssueRange[] = [];

  for (const issue of resolved) {
    if (issue.from < 0 || issue.to <= issue.from || issue.to - 1 >= posMap.length) {
      continue;
    }
    const pmFrom = posMap[issue.from];
    const pmTo = posMap[issue.to - 1] + 1;
    if (pmFrom >= 0 && pmTo > pmFrom && pmTo <= doc.content.size) {
      mapped.push({ ...issue, pmFrom, pmTo });
    }
  }

  return mapped;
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
            return { enabled: true, issues: [], activeIssueId: null };
          },
          apply(tr, prev) {
            const meta = tr.getMeta(proofreadPluginKey) as Partial<ProofreadPluginState> | undefined;
            if (meta) {
              return {
                enabled: meta.enabled ?? prev.enabled,
                issues: meta.issues ?? prev.issues,
                activeIssueId: meta.activeIssueId !== undefined ? meta.activeIssueId : prev.activeIssueId,
              };
            }
            if (tr.docChanged && prev.issues.length > 0) {
              const remapped: ProseMirrorIssueRange[] = [];
              for (const issue of prev.issues) {
                const nextFrom = tr.mapping.map(issue.pmFrom, 1);
                const nextTo = tr.mapping.map(issue.pmTo, -1);
                if (nextTo > nextFrom) {
                  const currentSlice = tr.doc.textBetween(nextFrom, nextTo, '\n');
                  if (currentSlice === issue.original) {
                    remapped.push({ ...issue, pmFrom: nextFrom, pmTo: nextTo });
                  }
                }
              }
              return { ...prev, issues: remapped };
            }
            return prev;
          },
        },
        props: {
          decorations(state) {
            const pluginState = proofreadPluginKey.getState(state);
            if (!pluginState || !pluginState.enabled || pluginState.issues.length === 0) {
              return DecorationSet.empty;
            }
            const decorations = pluginState.issues
              .filter((issue) => issue.pmFrom >= 0 && issue.pmTo <= state.doc.content.size && issue.pmTo > issue.pmFrom)
              .map((issue) =>
                Decoration.inline(issue.pmFrom, issue.pmTo, {
                  class:
                    `pw-issue pw-issue-${issue.category}` +
                    (pluginState.activeIssueId === issue.id ? ' pw-issue-active' : ''),
                  'data-issue-id': issue.id,
                  title: `${issue.category === 'spelling' ? 'Spelling' : 'Grammar'}: ${issue.explanation}`,
                })
              );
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
