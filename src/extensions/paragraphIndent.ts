import { Extension } from '@tiptap/core';
import type { ParagraphIndentConfig } from '../types/editor';
import {
  buildIndentInlineStyle,
  clampIndentInches,
  normalizeParagraphIndent,
} from '../utils/indentLogic';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    paragraphIndent: {
      /** Applies Google Docs-style paragraph indentation to the active paragraph or selection */
      setParagraphIndent: (config: ParagraphIndentConfig) => ReturnType;
      /** Applies paragraph indentation across every top-level body paragraph in the document */
      applyIndentToAllParagraphs: (config: ParagraphIndentConfig) => ReturnType;
    };
  }
}

export const ParagraphIndent = Extension.create({
  name: 'paragraphIndent',

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph'],
        attributes: {
          leftIndent: {
            default: 0,
            keepOnSplit: true,
            parseHTML: (element) => {
              const dataVal = element.getAttribute('data-left-indent');
              if (dataVal !== null) return clampIndentInches(dataVal, 4);
              const ml = element.style?.marginLeft;
              if (!ml) return 0;
              const ti = element.style?.textIndent;
              const mlNum = parseFloat(ml) || 0;
              const tiNum = ti ? parseFloat(ti) || 0 : 0;
              if (tiNum < 0) {
                return clampIndentInches(Math.max(0, mlNum - Math.abs(tiNum)), 4);
              }
              return clampIndentInches(mlNum, 4);
            },
            renderHTML: () => ({}),
          },
          rightIndent: {
            default: 0,
            keepOnSplit: true,
            parseHTML: (element) => {
              const dataVal = element.getAttribute('data-right-indent');
              if (dataVal !== null) return clampIndentInches(dataVal, 4);
              const mr = element.style?.marginRight;
              return mr ? clampIndentInches(parseFloat(mr), 4) : 0;
            },
            renderHTML: () => ({}),
          },
          specialIndentType: {
            default: 'none',
            keepOnSplit: true,
            parseHTML: (element) => {
              const dataVal = element.getAttribute('data-special-indent-type');
              if (dataVal === 'first-line' || dataVal === 'hanging') return dataVal;
              const ti = element.style?.textIndent;
              if (!ti) return 'none';
              const num = parseFloat(ti) || 0;
              if (num > 0) return 'first-line';
              if (num < 0) return 'hanging';
              return 'none';
            },
            renderHTML: () => ({}),
          },
          specialIndent: {
            default: 0,
            keepOnSplit: true,
            parseHTML: (element) => {
              const dataVal = element.getAttribute('data-special-indent');
              if (dataVal !== null) return clampIndentInches(dataVal, 3);
              const ti = element.style?.textIndent;
              return ti ? clampIndentInches(Math.abs(parseFloat(ti) || 0), 3) : 0;
            },
            renderHTML: (attributes) => {
              const norm = normalizeParagraphIndent({
                leftIndent: attributes.leftIndent,
                rightIndent: attributes.rightIndent,
                specialType: attributes.specialIndentType,
                specialIndent: attributes.specialIndent,
              });
              const style = buildIndentInlineStyle(norm);
              if (!style) return {};
              const out: Record<string, string> = { style };
              if (norm.leftIndent > 0) out['data-left-indent'] = String(norm.leftIndent);
              if (norm.rightIndent > 0) out['data-right-indent'] = String(norm.rightIndent);
              if (norm.specialType !== 'none' && norm.specialIndent > 0) {
                out['data-special-indent-type'] = norm.specialType;
                out['data-special-indent'] = String(norm.specialIndent);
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
      setParagraphIndent:
        (config: ParagraphIndentConfig) =>
        ({ tr, state, dispatch }) => {
          const norm = normalizeParagraphIndent(config);
          const { from, to } = state.selection;
          let updated = false;

          state.doc.nodesBetween(from, to, (node, pos) => {
            if (node.type.name === 'paragraph') {
              tr.setNodeMarkup(pos, undefined, {
                ...node.attrs,
                leftIndent: norm.leftIndent,
                rightIndent: norm.rightIndent,
                specialIndentType: norm.specialType,
                specialIndent: norm.specialIndent,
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

      applyIndentToAllParagraphs:
        (config: ParagraphIndentConfig) =>
        ({ tr, state, dispatch }) => {
          const norm = normalizeParagraphIndent(config);
          let updated = false;

          // Apply to every top-level body paragraph (leaving headings, lists, and blockquotes untouched)
          state.doc.forEach((node, offset) => {
            if (node.type.name === 'paragraph') {
              tr.setNodeMarkup(offset, undefined, {
                ...node.attrs,
                leftIndent: norm.leftIndent,
                rightIndent: norm.rightIndent,
                specialIndentType: norm.specialType,
                specialIndent: norm.specialIndent,
              });
              updated = true;
            }
          });

          if (updated && dispatch) {
            dispatch(tr);
          }
          return updated;
        },
    };
  },
});
