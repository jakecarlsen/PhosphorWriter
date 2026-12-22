import { Node, mergeAttributes } from '@tiptap/core';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    pageBreak: {
      /** Inserts a manual page break and places the cursor in a new paragraph right after it */
      insertPageBreak: () => ReturnType;
    };
  }
}

const CSS_PAGE_BREAK_PATTERN = /(?:page-)?break-(?:before|after)\s*:\s*(?:always|page)\b/i;

export const PageBreak = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  parseHTML() {
    return [
      { tag: 'div[data-type="page-break"]' },
      { tag: 'hr[data-type="page-break"]' },
      {
        tag: 'div',
        getAttrs: (el) => {
          if (typeof el === 'string') return false;
          const cls = (el.getAttribute('class') || '').toLowerCase();
          if (cls.includes('pw-page-break') || cls.includes('page-break') || cls.includes('pagebreak')) {
            return {};
          }
          const style = el.getAttribute('style') || '';
          if (CSS_PAGE_BREAK_PATTERN.test(style)) {
            const text = (el.textContent || '').trim();
            if (!text || /^page\s*break$/i.test(text)) {
              return {};
            }
          }
          return false;
        },
      },
      {
        tag: 'hr',
        getAttrs: (el) => {
          if (typeof el === 'string') return false;
          const style = el.getAttribute('style') || '';
          return CSS_PAGE_BREAK_PATTERN.test(style) ? {} : false;
        },
      },
      {
        tag: 'br',
        getAttrs: (el) => {
          if (typeof el === 'string') return false;
          const style = el.getAttribute('style') || '';
          return CSS_PAGE_BREAK_PATTERN.test(style) ? {} : false;
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'page-break',
        class: 'pw-page-break',
        contenteditable: 'false',
        role: 'separator',
        'aria-label': 'Manual page break',
      }),
      [
        'span',
        { class: 'pw-page-break-bar' },
        ['span', { class: 'pw-page-break-label' }, 'Page Break'],
      ],
    ];
  },

  addCommands() {
    return {
      insertPageBreak:
        () =>
        ({ state, chain }) => {
          const { $to } = state.selection;
          const isAtDocEnd = $to.pos >= state.doc.content.size - 1;
          if (isAtDocEnd) {
            return chain()
              .insertContent([{ type: this.name }, { type: 'paragraph' }])
              .focus()
              .run();
          }
          return chain().insertContent({ type: this.name }).focus().run();
        },
    };
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Enter': () => this.editor.commands.insertPageBreak(),
    };
  },
});
