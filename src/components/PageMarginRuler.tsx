import React, { useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import type { PageSetupConfig } from '../types/editor';
import {
  DPI,
  formatMarginSummary,
  getPageLayoutPx,
  normalizePageSetup,
} from '../utils/pageSetupLogic';

interface PageMarginRulerProps {
  pageSetup: PageSetupConfig;
  totalPages?: number;
  manualBreakCount?: number;
  onChangeMargins: (next: PageSetupConfig) => void;
  onOpenPageSetup: () => void;
}

/**
 * Interactive Google Docs-style horizontal margin ruler rendered above the Page View sheet.
 * Drag either left or right margin handle (or use Left/Right arrow keys when focused)
 * to adjust page margins live in 0.05" increments.
 */
export const PageMarginRuler: React.FC<PageMarginRulerProps> = ({
  pageSetup,
  totalPages = 1,
  manualBreakCount = 0,
  onChangeMargins,
  onOpenPageSetup,
}) => {
  const rulerTrackRef = useRef<HTMLDivElement | null>(null);
  const [draggingSide, setDraggingSide] = useState<'left' | 'right' | null>(null);

  const norm = normalizePageSetup(pageSetup);
  const layout = getPageLayoutPx(norm);
  const totalInches = layout.widthIn;

  const snapQuarterTenth = (inches: number) => Math.round(inches * 20) / 20;

  const startDrag = (side: 'left' | 'right', e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setDraggingSide(side);
    const track = rulerTrackRef.current;
    if (!track) return;

    const updateFromClientX = (clientX: number) => {
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = (clientX - rect.left) / rect.width;
      const inchPos = ratio * totalInches;
      if (side === 'left') {
        const nextLeft = snapQuarterTenth(inchPos);
        onChangeMargins(normalizePageSetup({ ...norm, marginLeft: nextLeft }));
      } else {
        const nextRight = snapQuarterTenth(totalInches - inchPos);
        onChangeMargins(normalizePageSetup({ ...norm, marginRight: nextRight }));
      }
    };

    const onMove = (ev: PointerEvent) => updateFromClientX(ev.clientX);
    const onUp = () => {
      setDraggingSide(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleKeyStep = (side: 'left' | 'right', e: React.KeyboardEvent<HTMLButtonElement>) => {
    const delta = e.key === 'ArrowRight' ? 0.1 : e.key === 'ArrowLeft' ? -0.1 : 0;
    if (!delta) return;
    e.preventDefault();
    if (side === 'left') {
      onChangeMargins(normalizePageSetup({ ...norm, marginLeft: norm.marginLeft + delta }));
    } else {
      onChangeMargins(normalizePageSetup({ ...norm, marginRight: norm.marginRight - delta }));
    }
  };

  const leftPct = (norm.marginLeft / totalInches) * 100;
  const rightPct = (norm.marginRight / totalInches) * 100;

  // Render major (1") and minor (0.25") ticks across the full page width
  const tickCount = Math.floor(totalInches * 4);
  const ticks: Array<{ inch: number; isMajor: boolean; isHalf: boolean }> = [];
  for (let i = 1; i < tickCount; i++) {
    const inch = i / 4;
    ticks.push({
      inch,
      isMajor: i % 4 === 0,
      isHalf: i % 2 === 0 && i % 4 !== 0,
    });
  }

  return (
    <div
      className="no-print mx-auto mb-2.5 select-none"
      style={{ width: '100%', maxWidth: `${layout.widthPx}px` }}
    >
      {/* Top quiet info strip */}
      <div className="flex items-center justify-between gap-2 mb-1 text-[11px]">
        <span className="font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
          Paged View · {layout.widthIn}&quot; × {layout.heightIn}&quot; · {formatMarginSummary(norm)} ·{' '}
          {totalPages} {totalPages === 1 ? 'page' : 'pages'}
          {manualBreakCount > 0 && (
            <>
              {' '}
              · {manualBreakCount} {manualBreakCount === 1 ? 'manual break' : 'manual breaks'}
            </>
          )}
          {draggingSide && (
            <span className="ml-2" style={{ color: 'var(--accent)' }}>
              ({draggingSide === 'left' ? `Left ${norm.marginLeft}"` : `Right ${norm.marginRight}"`})
            </span>
          )}
        </span>
        <button
          type="button"
          onClick={onOpenPageSetup}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium cursor-pointer focus-visible:outline-2"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
            outlineColor: 'var(--accent)',
          }}
        >
          <SlidersHorizontal className="w-3 h-3" />
          <span>Page Setup</span>
        </button>
      </div>

      {/* Horizontal Inch Ruler */}
      <div
        ref={rulerTrackRef}
        aria-label="Horizontal page margin ruler"
        className="relative h-6 border rounded-sm overflow-visible"
        style={{
          backgroundColor: 'var(--bg-sheet)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {/* Shaded Left Margin Zone */}
        <div
          aria-hidden="true"
          className="absolute inset-y-0 left-0 pointer-events-none"
          style={{
            width: `${leftPct}%`,
            backgroundColor: 'var(--bg-hover)',
            borderRight: '1px solid var(--border-strong)',
          }}
        />

        {/* Shaded Right Margin Zone */}
        <div
          aria-hidden="true"
          className="absolute inset-y-0 right-0 pointer-events-none"
          style={{
            width: `${rightPct}%`,
            backgroundColor: 'var(--bg-hover)',
            borderLeft: '1px solid var(--border-strong)',
          }}
        />

        {/* Inch Ticks */}
        {ticks.map((tick) => {
          const leftPosPct = (tick.inch / totalInches) * 100;
          return (
            <div
              key={tick.inch}
              aria-hidden="true"
              className="absolute bottom-0 pointer-events-none flex flex-col items-center"
              style={{ left: `${leftPosPct}%`, transform: 'translateX(-50%)' }}
            >
              {tick.isMajor && (
                <span
                  className="font-mono text-[9px] leading-none mb-0.5"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {tick.inch}
                </span>
              )}
              <span
                className="block w-px"
                style={{
                  height: tick.isMajor ? '7px' : tick.isHalf ? '5px' : '3px',
                  backgroundColor: tick.isMajor ? 'var(--border-strong)' : 'var(--border-subtle)',
                }}
              />
            </div>
          );
        })}

        {/* Draggable Left Margin Handle */}
        <button
          type="button"
          aria-label={`Left margin handle (${norm.marginLeft} inches)`}
          title={`Drag to adjust left margin (${norm.marginLeft}" / ${Math.round(norm.marginLeft * DPI)}px)`}
          onPointerDown={(e) => startDrag('left', e)}
          onKeyDown={(e) => handleKeyStep('left', e)}
          className="absolute top-0 bottom-0 w-3 -ml-1.5 flex items-start justify-center cursor-ew-resize focus-visible:outline-2"
          style={{ left: `${leftPct}%`, outlineColor: 'var(--accent)' }}
        >
          <span
            className="block w-2.5 h-2.5 mt-0.5 border"
            style={{
              backgroundColor: draggingSide === 'left' ? 'var(--accent)' : 'var(--bg-elevated)',
              borderColor: 'var(--accent)',
              clipPath: 'polygon(0 0, 100% 0, 50% 100%)',
            }}
          />
        </button>

        {/* Draggable Right Margin Handle */}
        <button
          type="button"
          aria-label={`Right margin handle (${norm.marginRight} inches)`}
          title={`Drag to adjust right margin (${norm.marginRight}" / ${Math.round(norm.marginRight * DPI)}px)`}
          onPointerDown={(e) => startDrag('right', e)}
          onKeyDown={(e) => handleKeyStep('right', e)}
          className="absolute top-0 bottom-0 w-3 -mr-1.5 flex items-start justify-center cursor-ew-resize focus-visible:outline-2"
          style={{ right: `${rightPct}%`, outlineColor: 'var(--accent)' }}
        >
          <span
            className="block w-2.5 h-2.5 mt-0.5 border"
            style={{
              backgroundColor: draggingSide === 'right' ? 'var(--accent)' : 'var(--bg-elevated)',
              borderColor: 'var(--accent)',
              clipPath: 'polygon(0 0, 100% 0, 50% 100%)',
            }}
          />
        </button>
      </div>
    </div>
  );
};
