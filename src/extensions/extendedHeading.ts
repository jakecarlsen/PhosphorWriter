import { Node, mergeAttributes, textblockTypeInputRule } from '@tiptap/core';
import type { HeadingLevel } from '../types/editor';
import { ALL_HEADING_LEVELS, clampHeadingLevel } from '../utils/spacingLogic';

export interface ExtendedHeadingOptions {
  levels: HeadingLevel[];
  HTMLAttributes: Record<string, unknown>;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    extendedHeading: {
      /** Sets the current textblock to Heading level 1 through 8 */
      setExtendedHeading: (attributes: { level: HeadingLevel }) => ReturnType;
      /** Toggles the current textblock between Heading level 1–8 and Body paragraph */
      toggleExtendedHeading: (attributes: { level: HeadingLevel }) => ReturnType;
    };
  }
}

export const ExtendedHeading = Node.create<ExtendedHeadingOptions>({
  name: 'heading',

  addOptions() {
    return {
      levels: ALL_HEADING_LEVELS,
      HTMLAttributes: {},
    };
  },

  content: 'inline*',

  group: 'block',

  defining: true,

  addAttributes() {
    return {
      level: {
        default: 1,
        rendered: false,
      },
    };
  },

  parseHTML() {
    return [
      ...([1, 2, 3, 4, 5, 6] as const).map((level) => ({
        tag: `h${level}`,
        attrs: { level },
      })),
      {
        tag: 'h7',
        attrs: { level: 7 },
      },
      {
        tag: 'h8',
        attrs: { level: 8 },
      },
      {
        tag: 'div[data-heading-level]',
        getAttrs: (element) => {
          if (typeof element === 'string') return false;
          const raw =
            element.getAttribute('data-heading-level') || element.getAttribute('aria-level');
          const parsed = Number.parseInt(raw || '', 10);
          if (!Number.isFinite(parsed) || parsed < 1 || parsed > 8) return false;
          return { level: clampHeadingLevel(parsed) };
        },
      },
      {
        tag: 'div[role="heading"][aria-level]',
        getAttrs: (element) => {
          if (typeof element === 'string') return false;
          const raw = element.getAttribute('aria-level');
          const parsed = Number.parseInt(raw || '', 10);
          if (!Number.isFinite(parsed) || parsed < 1 || parsed > 8) return false;
          return { level: clampHeadingLevel(parsed) };
        },
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const level = clampHeadingLevel(node.attrs.level);
    if (level <= 6) {
      return [
        `h${level}`,
        mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
          'data-heading-level': String(level),
        }),
        0,
      ];
    }

    // Levels 7 & 8 render as semantic ARIA heading blocks (HTML spec only defines h1..h6)
    return [
      'div',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        role: 'heading',
        'aria-level': String(level),
        'data-heading-level': String(level),
        class: `pw-heading pw-h${level}`,
      }),
      0,
    ];
  },

  addCommands() {
    return {
      setExtendedHeading:
        ({ level }) =>
        ({ commands }) => {
          const safeLevel = clampHeadingLevel(level);
          return commands.setNode(this.name, { level: safeLevel });
        },
      toggleExtendedHeading:
        ({ level }) =>
        ({ commands }) => {
          const safeLevel = clampHeadingLevel(level);
          return commands.toggleNode(this.name, 'paragraph', { level: safeLevel });
        },
    };
  },

  addKeyboardShortcuts() {
    return this.options.levels.reduce(
      (items, level) => ({
        ...items,
        [`Mod-Shift-${level}`]: () => this.editor.commands.toggleExtendedHeading({ level }),
      }),
      {} as Record<string, () => boolean>
    );
  },

  addInputRules() {
    return this.options.levels.map((level) =>
      textblockTypeInputRule({
        find: new RegExp(`^(#{1,${level}})\\s$`),
        type: this.type,
        getAttributes: (match) => ({
          level: clampHeadingLevel(match[1].length),
        }),
      })
    );
  },
});
