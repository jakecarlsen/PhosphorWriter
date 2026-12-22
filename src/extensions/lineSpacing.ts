import { Extension } from '@tiptap/core';
import type { LineSpacingConfig } from '../types/editor';
import {
  DEFAULT_LINE_SPACING,
  buildSpacingInlineStyle,
  clampLineHeight,
  clampSpacingPt,
  normalizeLineSpacing,
} from '../utils/spacingLogic';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    lineSpacing: {
      /** Applies line-height and optional before/after paragraph spacing to the active block(s) */
      setLineSpacing: (config: LineSpacingConfig) => ReturnType;
      /** Applies line spacing across all paragraphs (and optionally headings) in the document */
      applyLineSpacingToAll: (config: LineSpacingConfig, includeHeadings?: boolean) => ReturnType;
      /** Resets line and paragraph spacing back to theme defaults */
      resetLineSpacing: (scope?: 'selection' | 'all') => ReturnType;
    };
  }
}

export const LineSpacing = Extension.create({
  name: 'lineSpacing',

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          lineHeight: {
            default: null,
            keepOnSplit: true,
            parseHTML: (element) => {
              const dataVal = element.getAttribute('data-line-height');
              if (dataVal !== null) return clampLineHeight(dataVal);
              const styleLh = element.style?.lineHeight;
              if (!styleLh) return null;
              const num = Number.parseFloat(styleLh);
              if (Number.isFinite(num) && num >= 0.8 && num <= 4.0) {
                return clampLineHeight(num);
              }
              return null;
            },
            renderHTML: () => ({}),
          },
          spaceBeforePt: {
            default: null,
            keepOnSplit: true,
            parseHTML: (element) => {
              const dataVal = element.getAttribute('data-space-before');
              if (dataVal !== null) return clampSpacingPt(dataVal);
              const mt = element.style?.marginTop;
              if (mt && /pt$/i.test(mt.trim())) {
                return clampSpacingPt(mt);
              }
              return null;
            },
            renderHTML: () => ({}),
          },
          spaceAfterPt: {
            default: null,
            keepOnSplit: true,
            parseHTML: (element) => {
              const dataVal = element.getAttribute('data-space-after');
              if (dataVal !== null) return clampSpacingPt(dataVal);
              const mb = element.style?.marginBottom;
              if (mb && /pt$/i.test(mb.trim())) {
                return clampSpacingPt(mb);
              }
              return null;
            },
            renderHTML: (attributes) => {
              const norm = normalizeLineSpacing({
                lineHeight: attributes.lineHeight,
                spaceBeforePt: attributes.spaceBeforePt,
                spaceAfterPt: attributes.spaceAfterPt,
              });
              const style = buildSpacingInlineStyle(norm);
              if (!style) return {};
              const out: Record<string, string> = { style };
              if (norm.lineHeight !== null) {
                out['data-line-height'] = String(norm.lineHeight);
              }
              if (norm.spaceBeforePt !== null) {
                out['data-space-before'] = String(norm.spaceBeforePt);
              }
              if (norm.spaceAfterPt !== null) {
                out['data-space-after'] = String(norm.spaceAfterPt);
              }
              return out;
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setLineSpacing:
        (config: LineSpacingConfig) =>
        ({ tr, state, dispatch }) => {
          const norm = normalizeLineSpacing(config);
          const { from, to } = state.selection;
          let updated = false;

          state.doc.nodesBetween(from, to, (node, pos) => {
            if (node.type.name === 'paragraph' || node.type.name === 'heading') {
              tr.setNodeMarkup(pos, undefined, {
                ...node.attrs,
                lineHeight: norm.lineHeight,
                spaceBeforePt: norm.spaceBeforePt,
                spaceAfterPt: norm.spaceAfterPt,
              });
              updated = true;
            }
            return true;
          });

          if (updated && dispatch) {
            dispatch(tr);
          }
          return updated;
        },

      applyLineSpacingToAll:
        (config: LineSpacingConfig, includeHeadings = false) =>
        ({ tr, state, dispatch }) => {
          const norm = normalizeLineSpacing(config);
          let updated = false;

          state.doc.descendants((node, pos) => {
            const isTarget =
              node.type.name === 'paragraph' ||
              (includeHeadings && node.type.name === 'heading');
            if (isTarget) {
              tr.setNodeMarkup(pos, undefined, {
                ...node.attrs,
                lineHeight: norm.lineHeight,
                spaceBeforePt: norm.spaceBeforePt,
                spaceAfterPt: norm.spaceAfterPt,
              });
              updated = true;
            }
            return true;
          });

          if (updated && dispatch) {
            dispatch(tr);
          }
          return updated;
        },

      resetLineSpacing:
        (scope: 'selection' | 'all' = 'selection') =>
        ({ commands }) => {
          if (scope === 'all') {
            return commands.applyLineSpacingToAll(DEFAULT_LINE_SPACING, true);
          }
          return commands.setLineSpacing(DEFAULT_LINE_SPACING);
        },
    };
  },
});
