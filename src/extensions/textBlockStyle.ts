import { Extension } from '@tiptap/core';
import type { ParagraphTextStyle } from '../types/editor';
import { normalizeParagraphTextStyle } from '../utils/spacingLogic';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    textBlockStyle: {
      /** Applies a semantic paragraph text type (Title, Subtitle, Lead, Caption, Footnote, Callout, Epigraph, or Body) */
      setParagraphTextStyle: (style: ParagraphTextStyle) => ReturnType;
    };
  }
}

export const TextBlockStyle = Extension.create({
  name: 'textBlockStyle',

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph'],
        attributes: {
          textStyle: {
            default: 'body',
            // Pressing Enter after a Title, Subtitle, Caption, or Callout naturally returns to Body text
            keepOnSplit: false,
            parseHTML: (element) => {
              const raw = element.getAttribute('data-text-style');
              return normalizeParagraphTextStyle(raw);
            },
            renderHTML: (attributes) => {
              const style = normalizeParagraphTextStyle(attributes.textStyle);
              if (style === 'body') return {};
              return {
                'data-text-style': style,
                class: `pw-text-style-${style}`,
              };
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setParagraphTextStyle:
        (style: ParagraphTextStyle) =>
        ({ chain, editor }) => {
          const safeStyle = normalizeParagraphTextStyle(style);
          const c = chain().focus();
          if (editor.isActive('blockquote')) {
            c.lift('blockquote');
          }
          if (editor.isActive('codeBlock')) {
            c.setParagraph();
          }
          return c.setParagraph().updateAttributes('paragraph', { textStyle: safeStyle }).run();
        },
    };
  },
});
