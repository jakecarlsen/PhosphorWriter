import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpDown, Check, RotateCcw } from 'lucide-react';
import type { LineSpacingConfig } from '../types/editor';
import {
  LINE_SPACING_PRESETS,
  clampLineHeight,
  clampSpacingPt,
  formatSpacingSummary,
  getLineSpacingBadgeText,
  hasCustomSpacing,
  normalizeLineSpacing,
} from '../utils/spacingLogic';

export type SpacingApplyScope = 'selection' | 'all';

interface LineSpacingMenuProps {
  activeSpacing: LineSpacingConfig;
  onApplySpacing: (config: LineSpacingConfig, scope: SpacingApplyScope) => void;
  onResetSpacing: (scope: SpacingApplyScope) => void;
}

export const LineSpacingMenu: React.FC<LineSpacingMenuProps> = ({
  activeSpacing,
  onApplySpacing,
  onResetSpacing,
}) => {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<SpacingApplyScope>('selection');
  const [customLineHeight, setCustomLineHeight] = useState<string>('');
  const [spaceBeforeStr, setSpaceBeforeStr] = useState<string>('');
  const [spaceAfterStr, setSpaceAfterStr] = useState<string>('');
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 88, left: 240 });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const normalized = normalizeLineSpacing(activeSpacing);
  const badgeText = getLineSpacingBadgeText(normalized);
  const isCustomActive = hasCustomSpacing(normalized);

  useEffect(() => {
    if (!open) return;
    setCustomLineHeight(normalized.lineHeight !== null ? String(normalized.lineHeight) : '');
    setSpaceBeforeStr(normalized.spaceBeforePt !== null ? String(normalized.spaceBeforePt) : '');
    setSpaceAfterStr(normalized.spaceAfterPt !== null ? String(normalized.spaceAfterPt) : '');

    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const panelWidth = 264;
      const maxLeft = Math.max(8, window.innerWidth - panelWidth - 8);
      setMenuPos({
        top: Math.round(rect.bottom + 4),
        left: Math.round(Math.min(rect.left, maxLeft)),
      });
    };
    updatePosition();

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, normalized.lineHeight, normalized.spaceBeforePt, normalized.spaceAfterPt]);

  const handleQuickPreset = (lineHeight: number) => {
    onApplySpacing(
      {
        lineHeight,
        spaceBeforePt: normalized.spaceBeforePt,
        spaceAfterPt: normalized.spaceAfterPt,
      },
      scope
    );
    setCustomLineHeight(String(lineHeight));
    setOpen(false);
  };

  const handleApplyCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const nextConfig: LineSpacingConfig = {
      lineHeight: clampLineHeight(customLineHeight),
      spaceBeforePt: clampSpacingPt(spaceBeforeStr),
      spaceAfterPt: clampSpacingPt(spaceAfterStr),
    };
    onApplySpacing(nextConfig, scope);
    setOpen(false);
  };

  const handleReset = () => {
    onResetSpacing(scope);
    setCustomLineHeight('');
    setSpaceBeforeStr('');
    setSpaceAfterStr('');
    setOpen(false);
  };

  return (
    <div className="relative inline-flex items-center shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-label="Line and paragraph spacing"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`Line & Paragraph Spacing (${formatSpacingSummary(normalized)})`}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center justify-center gap-0.5 h-7 px-1 rounded transition-colors shrink-0 cursor-pointer whitespace-nowrap focus-visible:outline-2"
        style={{
          backgroundColor: open || isCustomActive ? 'var(--accent-soft)' : 'transparent',
          color: open || isCustomActive ? 'var(--accent)' : 'var(--text-secondary)',
          outlineColor: 'var(--accent)',
        }}
      >
        <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
        {badgeText && (
          <span className="font-mono text-[10px] leading-none tabular-nums">{badgeText}</span>
        )}
      </button>

      {open && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Line and paragraph spacing"
          className="fixed z-50 w-[288px] rounded-md border shadow-2xl p-3 space-y-3 text-xs"
          style={{
            top: `${menuPos.top}px`,
            left: `${menuPos.left}px`,
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          {/* Scope Selector: Selection vs Whole Document */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-[11px] font-semibold whitespace-nowrap"
                style={{ color: 'var(--text-primary)' }}
              >
                Line &amp; Paragraph
              </span>
              <span
                className="text-[10px] font-mono whitespace-nowrap shrink-0"
                style={{ color: 'var(--text-muted)' }}
              >
                {formatSpacingSummary(normalized)}
              </span>
            </div>

            <div
              role="group"
              aria-label="Spacing apply scope"
              className="grid grid-cols-2 p-0.5 rounded border"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <button
                type="button"
                aria-pressed={scope === 'selection'}
                onClick={() => setScope('selection')}
                className="py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: scope === 'selection' ? 'var(--accent)' : 'transparent',
                  color: scope === 'selection' ? 'var(--accent-fg)' : 'var(--text-secondary)',
                }}
              >
                Selection
              </button>
              <button
                type="button"
                aria-pressed={scope === 'all'}
                onClick={() => setScope('all')}
                className="py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: scope === 'all' ? 'var(--accent)' : 'transparent',
                  color: scope === 'all' ? 'var(--accent-fg)' : 'var(--text-secondary)',
                }}
              >
                Whole Doc
              </button>
            </div>
          </div>

          {/* Standard Presets: Single, 1.15, 1.5, Double */}
          <div className="space-y-1">
            <span className="block text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
              Line Spacing Presets
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {LINE_SPACING_PRESETS.map((preset) => {
                const isSelected =
                  normalized.lineHeight !== null &&
                  Math.abs(normalized.lineHeight - preset.value) < 0.005;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleQuickPreset(preset.value)}
                    className="flex items-center justify-between px-2.5 py-1.5 rounded border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                    style={{
                      backgroundColor: isSelected ? 'var(--accent-soft)' : 'var(--bg-sheet)',
                      borderColor: isSelected ? 'var(--accent)' : 'var(--border-subtle)',
                      color: isSelected ? 'var(--accent)' : 'var(--text-primary)',
                    }}
                  >
                    <span className="flex items-center gap-1">
                      {isSelected && <Check className="w-3 h-3 shrink-0" />}
                      <span>{preset.label}</span>
                    </span>
                    <span
                      className="font-mono text-[10px] tabular-nums"
                      style={{ color: isSelected ? 'var(--accent)' : 'var(--text-muted)' }}
                    >
                      {preset.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Line Spacing & Paragraph Spacing Before/After */}
          <form
            onSubmit={handleApplyCustom}
            className="pt-2.5 border-t space-y-2.5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <span className="block text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
              Custom Spacing
            </span>

            <label className="block space-y-1">
              <span className="block text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                Line spacing (0.8 – 4.0)
              </span>
              <input
                type="number"
                aria-label="Custom line spacing"
                min={0.8}
                max={4.0}
                step={0.05}
                placeholder="e.g. 1.75"
                value={customLineHeight}
                onChange={(e) => setCustomLineHeight(e.target.value)}
                className="w-full h-8 px-2.5 rounded border font-mono text-xs tabular-nums"
                style={{
                  backgroundColor: 'var(--bg-sheet)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="block text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Before (pt)
                </span>
                <input
                  type="number"
                  aria-label="Space before paragraph in points"
                  min={0}
                  max={72}
                  step={1}
                  placeholder="Default"
                  value={spaceBeforeStr}
                  onChange={(e) => setSpaceBeforeStr(e.target.value)}
                  className="w-full h-8 px-2.5 rounded border font-mono text-xs tabular-nums"
                  style={{
                    backgroundColor: 'var(--bg-sheet)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>

              <label className="block space-y-1">
                <span className="block text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  After (pt)
                </span>
                <input
                  type="number"
                  aria-label="Space after paragraph in points"
                  min={0}
                  max={72}
                  step={1}
                  placeholder="Default"
                  value={spaceAfterStr}
                  onChange={(e) => setSpaceAfterStr(e.target.value)}
                  className="w-full h-8 px-2.5 rounded border font-mono text-xs tabular-nums"
                  style={{
                    backgroundColor: 'var(--bg-sheet)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] rounded border cursor-pointer whitespace-nowrap"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>

              <button
                type="submit"
                className="px-3 py-1.5 text-[11px] font-semibold rounded cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                Apply Custom
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
