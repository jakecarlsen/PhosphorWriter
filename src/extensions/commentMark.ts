import { Extension, Mark, mergeAttributes } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { PrintCommentsMode } from '../types/editor';
import {
  formatCommentReferenceTag,
  getCommentCategoryMeta,
  type CommentAnchorPosition,
  type EnrichedDocumentComment,
} from '../utils/commentsLogic';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    commentMark: {
      setCommentAnchor: (commentId: string) => ReturnType;
      unsetCommentAnchor: (commentId: string) => ReturnType;
    };
  }
}

export const CommentMark = Mark.create({
  name: 'commentMark',
  inclusive: false,
  excludes: '',

  addAttributes() {
    return {
      commentId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-comment-id'),
        renderHTML: (attributes) => {
          if (!attributes.commentId) return {};
          return { 'data-comment-id': String(attributes.commentId) };
        },
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-comment-id]',
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'pw-comment-anchor' }), 0];
  },

  addCommands() {
    return {
      setCommentAnchor:
        (commentId: string) =>
        ({ commands }) => {
          return commands.setMark(this.name, { commentId });
        },

      unsetCommentAnchor:
        (commentId: string) =>
        ({ tr, state, dispatch }) => {
          const markType = state.schema.marks[this.name];
          if (!markType) return false;

          let removed = false;
          state.doc.descendants((node, pos) => {
            if (!node.isText) return;
            for (const mark of node.marks) {
              if (mark.type === markType && mark.attrs.commentId === commentId) {
                tr.removeMark(pos, pos + node.nodeSize, mark);
                removed = true;
              }
            }
          });

          if (removed && dispatch) {
            dispatch(tr);
          }
          return removed;
        },
    };
  },
});

/**
 * Scans the ProseMirror document to locate every active CommentMark span,
 * its live text, and the end position of its containing top-level block.
 */
export function extractCommentAnchors(doc: PMNode): CommentAnchorPosition[] {
  const map = new Map<
    string,
    { from: number; to: number; blockEndPos: number; chunks: string[] }
  >();

  doc.forEach((topNode, topOffset) => {
    const blockEndPos = topOffset + topNode.nodeSize;

    const visit = (node: PMNode, pos: number) => {
      if (node.isText && node.text) {
        for (const mark of node.marks) {
          if (mark.type.name === 'commentMark' && mark.attrs.commentId) {
            const id = String(mark.attrs.commentId);
            const nodeFrom = pos;
            const nodeTo = pos + node.nodeSize;
            const existing = map.get(id);
            if (!existing) {
              map.set(id, {
                from: nodeFrom,
                to: nodeTo,
                blockEndPos,
                chunks: [node.text],
              });
            } else {
              existing.from = Math.min(existing.from, nodeFrom);
              existing.to = Math.max(existing.to, nodeTo);
              existing.blockEndPos = Math.max(existing.blockEndPos, blockEndPos);
              existing.chunks.push(node.text);
            }
          }
        }
        return;
      }

      if (node.content.size > 0) {
        let childPos = pos + 1;
        node.forEach((child) => {
          visit(child, childPos);
          childPos += child.nodeSize;
        });
      }
    };

    visit(topNode, topOffset);
  });

  return Array.from(map.entries())
    .map(([commentId, info]) => ({
      commentId,
      from: info.from,
      to: info.to,
      blockEndPos: info.blockEndPos,
      anchorText: info.chunks.join(''),
    }))
    .sort((a, b) => a.from - b.from);
}

export interface CommentPluginState {
  comments: EnrichedDocumentComment[];
  activeCommentId: string | null;
  printCommentsMode: PrintCommentsMode;
  printableCommentIds: string[];
}

export const commentPluginKey = new PluginKey<CommentPluginState>('commentDecorations');

export interface CommentDecorationsOptions {
  onSelectComment?: (commentId: string) => void;
}

export const CommentDecorations = Extension.create<CommentDecorationsOptions>({
  name: 'commentDecorations',

  addOptions() {
    return {
      onSelectComment: undefined,
    };
  },

  addProseMirrorPlugins() {
    const extensionOptions = this.options;

    return [
      new Plugin<CommentPluginState>({
        key: commentPluginKey,
        state: {
          init() {
            return {
              comments: [],
              activeCommentId: null,
              printCommentsMode: 'none',
              printableCommentIds: [],
            };
          },
          apply(tr, prev) {
            const meta = tr.getMeta(commentPluginKey) as Partial<CommentPluginState> | undefined;
            if (meta) {
              return {
                comments: meta.comments ?? prev.comments,
                activeCommentId:
                  meta.activeCommentId !== undefined ? meta.activeCommentId : prev.activeCommentId,
                printCommentsMode: meta.printCommentsMode ?? prev.printCommentsMode,
                printableCommentIds: meta.printableCommentIds ?? prev.printableCommentIds,
              };
            }
            return prev;
          },
        },
        props: {
          decorations(state) {
            const pluginState = commentPluginKey.getState(state);
            if (!pluginState || pluginState.comments.length === 0) {
              return DecorationSet.empty;
            }

            const byId = new Map<string, EnrichedDocumentComment>();
            for (const c of pluginState.comments) {
              byId.set(c.id, c);
            }
            const printableSet = new Set(pluginState.printableCommentIds);
            const decorations: Decoration[] = [];

            // 1. Decorate every CommentMark text span with category classes, active highlight,
            //    CRT 84 superscript tags, and print reference callouts.
            const inlineCalloutsByBlockEnd = new Map<number, EnrichedDocumentComment[]>();
            const seenInBlock = new Set<string>();

            state.doc.forEach((topNode, topOffset) => {
              const blockEndPos = topOffset + topNode.nodeSize;

              const visit = (node: PMNode, pos: number) => {
                if (node.isText) {
                  for (const mark of node.marks) {
                    if (mark.type.name === 'commentMark' && mark.attrs.commentId) {
                      const id = String(mark.attrs.commentId);
                      const comment = byId.get(id);
                      if (!comment) continue;

                      const meta = getCommentCategoryMeta(comment.category);
                      const refTag = formatCommentReferenceTag(comment.docNumber, comment.category);
                      const isActive = pluginState.activeCommentId === comment.id;
                      const isPrintable = printableSet.has(comment.id);
                      const from = pos;
                      const to = pos + node.nodeSize;

                      // Attach inline ref tag once at the end of the comment's anchor range
                      const isAnchorTail = comment.anchorTo !== null && to === comment.anchorTo;

                      decorations.push(
                        Decoration.inline(from, to, {
                          class: [
                            'pw-comment-span',
                            `pw-comment-cat-${comment.category}`,
                            comment.resolved ? 'pw-comment-resolved' : '',
                            isActive ? 'pw-comment-active' : '',
                            isPrintable ? 'pw-comment-printable' : '',
                            isAnchorTail ? 'pw-comment-tail' : '',
                          ]
                            .filter(Boolean)
                            .join(' '),
                          'data-comment-id': comment.id,
                          'data-comment-cat': comment.category,
                          'data-comment-ref': `[${refTag}]`,
                          title: `${meta.crtGlyph} ${meta.label} (#${comment.docNumber}): ${comment.body}`,
                        })
                      );

                      if (
                        pluginState.printCommentsMode === 'inline' &&
                        isPrintable &&
                        !seenInBlock.has(comment.id)
                      ) {
                        seenInBlock.add(comment.id);
                        const list = inlineCalloutsByBlockEnd.get(blockEndPos) ?? [];
                        list.push(comment);
                        inlineCalloutsByBlockEnd.set(blockEndPos, list);
                      }
                    }
                  }
                  return;
                }

                if (node.content.size > 0) {
                  let childPos = pos + 1;
                  node.forEach((child) => {
                    visit(child, childPos);
                    childPos += child.nodeSize;
                  });
                }
              };

              visit(topNode, topOffset);
            });

            // 2. When printing with inline comments, attach print-only callout boxes directly
            //    below each commented paragraph so comments land on the exact printed page.
            if (pluginState.printCommentsMode === 'inline') {
              for (const [blockEndPos, blockComments] of inlineCalloutsByBlockEnd.entries()) {
                if (blockEndPos < 0 || blockEndPos > state.doc.content.size) continue;
                const ordered = [...blockComments].sort((a, b) => a.docNumber - b.docNumber);
                decorations.push(
                  Decoration.widget(
                    blockEndPos,
                    () => {
                      const container = document.createElement('aside');
                      container.className = 'pw-print-inline-comment-group';
                      container.setAttribute('aria-hidden', 'true');
                      container.setAttribute('contenteditable', 'false');

                      for (const c of ordered) {
                        const meta = getCommentCategoryMeta(c.category);
                        const card = document.createElement('div');
                        card.className = `pw-print-inline-comment pw-print-comment-cat-${c.category}`;

                        const head = document.createElement('div');
                        head.className = 'pw-print-inline-comment-head';
                        head.textContent = `[${formatCommentReferenceTag(c.docNumber, c.category)}] ${meta.crtGlyph} ${meta.label}${c.resolved ? ' (Resolved)' : ''}`;
                        card.appendChild(head);

                        if (c.quotedText) {
                          const quote = document.createElement('div');
                          quote.className = 'pw-print-inline-comment-quote';
                          quote.textContent = `“${c.quotedText}”`;
                          card.appendChild(quote);
                        }

                        const body = document.createElement('div');
                        body.className = 'pw-print-inline-comment-body';
                        body.textContent = c.body;
                        card.appendChild(body);

                        container.appendChild(card);
                      }
                      return container;
                    },
                    { side: 1, key: `print-inline-comments-${blockEndPos}` }
                  )
                );
              }
            }

            return DecorationSet.create(state.doc, decorations);
          },

          handleDOMEvents: {
            click(view, event) {
              const rawTarget = event.target as Node | null;
              const el =
                rawTarget instanceof HTMLElement
                  ? rawTarget
                  : rawTarget?.parentElement ?? null;
              const span = el?.closest?.('[data-comment-id]') as HTMLElement | null;
              const commentId = span?.getAttribute('data-comment-id');
              if (!commentId) return false;

              if (extensionOptions.onSelectComment) {
                extensionOptions.onSelectComment(commentId);
                return false;
              }
              return false;
            },
          },
        },
      }),
    ];
  },
});
