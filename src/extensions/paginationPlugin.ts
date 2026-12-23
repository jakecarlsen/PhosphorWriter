import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { AutoPageBreakSpec, PaginationPlan } from '../utils/paginationLogic';

export interface PaginationPluginState {
  enabled: boolean;
  plan: PaginationPlan | null;
}

export const paginationPluginKey = new PluginKey<PaginationPluginState>('paginationDecorations');

function createAutoPageBreakWidget(spec: AutoPageBreakSpec): HTMLElement {
  // Use <span> with display: block so widgets placed inside <p> (inline paragraph splits)
  // are 100% valid HTML5 phrasing content while still rendering full-width sheet gaps.
  const wrapper = document.createElement('span');
  wrapper.className = spec.isInlineSplit
    ? 'pw-auto-page-break-spacer pw-auto-page-break-inline no-print'
    : 'pw-auto-page-break-spacer no-print';
  wrapper.setAttribute('contenteditable', 'false');
  wrapper.setAttribute('aria-hidden', 'true');
  wrapper.setAttribute('data-prev-page', String(spec.prevPage));
  wrapper.setAttribute('data-next-page', String(spec.nextPage));
  if (spec.isInlineSplit) {
    wrapper.setAttribute('data-inline-split', 'true');
    if (spec.inlineExtraLeftPx) {
      wrapper.style.setProperty('--pw-inline-extra-left', `${Math.round(spec.inlineExtraLeftPx)}px`);
    }
    if (spec.inlineExtraRightPx) {
      wrapper.style.setProperty('--pw-inline-extra-right', `${Math.round(spec.inlineExtraRightPx)}px`);
    }
  }
  wrapper.style.paddingTop = `${spec.beforeSpacerPx}px`;
  wrapper.style.paddingBottom = `${spec.afterSpacerPx}px`;

  const bar = document.createElement('span');
  bar.className = 'pw-page-gap-bar';

  const label = document.createElement('span');
  label.className = 'pw-page-gap-label';
  label.textContent = `Page ${spec.nextPage}`;

  bar.appendChild(label);
  wrapper.appendChild(bar);
  return wrapper;
}

/**
 * ProseMirror Decoration plugin that renders true margin-respecting physical page breaks
 * in Paged View:
 * - Injects non-editable widget spacers (remaining page whitespace + bottom margin + desk gap + top margin)
 *   before overflowing blocks OR inline between visual lines of a splitting paragraph without mutating
 *   document HTML or undo history.
 * - Attaches exact margin-aware spacing CSS custom properties onto every manual PageBreak node.
 */
export const PaginationDecorations = Extension.create({
  name: 'paginationDecorations',

  addProseMirrorPlugins() {
    return [
      new Plugin<PaginationPluginState>({
        key: paginationPluginKey,
        state: {
          init: () => ({ enabled: false, plan: null }),
          apply: (tr, value) => {
            const meta = tr.getMeta(paginationPluginKey) as Partial<PaginationPluginState> | undefined;
            if (meta) {
              return {
                enabled: meta.enabled ?? value.enabled,
                plan: meta.plan !== undefined ? meta.plan : value.plan,
              };
            }
            // If document changed before next measurement frame, keep existing decorations safely mapped
            if (tr.docChanged && value.plan) {
              return {
                ...value,
                plan: {
                  ...value.plan,
                  autoBreaks: value.plan.autoBreaks.map((ab) => ({
                    ...ab,
                    pos: tr.mapping.map(ab.pos, -1),
                  })),
                  manualBreaks: value.plan.manualBreaks.map((mb) => ({
                    ...mb,
                    pos: tr.mapping.map(mb.pos, -1),
                  })),
                },
              };
            }
            return value;
          },
        },
        props: {
          decorations(state) {
            const pluginState = paginationPluginKey.getState(state);
            if (!pluginState || !pluginState.enabled || !pluginState.plan) {
              return DecorationSet.empty;
            }

            const { plan } = pluginState;
            const docSize = state.doc.content.size;
            const decorations: Decoration[] = [];

            for (const mb of plan.manualBreaks) {
              if (mb.pos < 0 || mb.pos + mb.nodeSize > docSize) continue;
              const node = state.doc.nodeAt(mb.pos);
              if (!node || node.type.name !== 'pageBreak') continue;
              decorations.push(
                Decoration.node(mb.pos, mb.pos + mb.nodeSize, {
                  style: `--pw-pb-before: ${mb.beforeSpacerPx}px; --pw-pb-after: ${mb.afterSpacerPx}px;`,
                  'data-prev-page': String(mb.prevPage),
                  'data-next-page': String(mb.nextPage),
                })
              );
            }

            for (const ab of plan.autoBreaks) {
              if (ab.pos < 0 || ab.pos > docSize) continue;
              decorations.push(
                Decoration.widget(ab.pos, () => createAutoPageBreakWidget(ab), {
                  side: -1,
                  ignoreSelection: true,
                  key: `auto-pb-${ab.nextPage}-${ab.pos}-${ab.beforeSpacerPx}-${ab.afterSpacerPx}-${ab.isInlineSplit ? 'in' : 'blk'}-${Math.round(ab.inlineExtraLeftPx ?? 0)}-${Math.round(ab.inlineExtraRightPx ?? 0)}`,
                })
              );
            }

            return DecorationSet.create(state.doc, decorations);
          },
        },
      }),
    ];
  },
});
