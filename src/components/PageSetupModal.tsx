import React, { useEffect, useState } from 'react';
import { FileSpreadsheet, RotateCcw, X } from 'lucide-react';
import type { PageOrientation, PagePaperSize, PageSetupConfig } from '../types/editor';
import {
  DEFAULT_PAGE_SETUP,
  MARGIN_PRESETS,
  PAGE_SIZE_SPECS,
  getPaperDimensionsIn,
  normalizePageSetup,
} from '../utils/pageSetupLogic';

interface PageSetupModalProps {
  isOpen: boolean;
  initialSetup: PageSetupConfig;
  printLayoutEnabled: boolean;
  onApply: (next: PageSetupConfig, enablePageView: boolean) => void;
  onClose: () => void;
}

export const PageSetupModal: React.FC<PageSetupModalProps> = ({
  isOpen,
  initialSetup,
  printLayoutEnabled,
  onApply,
  onClose,
}) => {
  const [paperSize, setPaperSize] = useState<PagePaperSize>('letter');
  const [orientation, setOrientation] = useState<PageOrientation>('portrait');
  const [topStr, setTopStr] = useState('1');
  const [rightStr, setRightStr] = useState('1');
  const [bottomStr, setBottomStr] = useState('1');
  const [leftStr, setLeftStr] = useState('1');
  const [widowOrphanControl, setWidowOrphanControl] = useState(true);
  const [switchToPageView, setSwitchToPageView] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    const norm = normalizePageSetup(initialSetup);
    setPaperSize(norm.paperSize);
    setOrientation(norm.orientation);
    setTopStr(String(norm.marginTop));
    setRightStr(String(norm.marginRight));
    setBottomStr(String(norm.marginBottom));
    setLeftStr(String(norm.marginLeft));
    setWidowOrphanControl(norm.widowOrphanControl !== false);
    setSwitchToPageView(true);
  }, [isOpen, initialSetup]);

  if (!isOpen) return null;

  const liveSetup = normalizePageSetup({
    paperSize,
    orientation,
    marginTop: parseFloat(topStr) || 0.25,
    marginRight: parseFloat(rightStr) || 0.25,
    marginBottom: parseFloat(bottomStr) || 0.25,
    marginLeft: parseFloat(leftStr) || 0.25,
    widowOrphanControl,
  });

  const dims = getPaperDimensionsIn(liveSetup.paperSize, liveSetup.orientation);
  const previewMaxW = liveSetup.orientation === 'landscape' ? 164 : 118;
  const previewScale = previewMaxW / dims.widthIn;
  const previewW = Math.round(dims.widthIn * previewScale);
  const previewH = Math.round(dims.heightIn * previewScale);

  const applyPreset = (
    margins: Pick<PageSetupConfig, 'marginTop' | 'marginRight' | 'marginBottom' | 'marginLeft'>
  ) => {
    setTopStr(String(margins.marginTop));
    setRightStr(String(margins.marginRight));
    setBottomStr(String(margins.marginBottom));
    setLeftStr(String(margins.marginLeft));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onApply(liveSetup, switchToPageView || printLayoutEnabled);
    onClose();
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Page setup and margins"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-md border overflow-hidden shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-strong)',
          color: 'var(--text-primary)',
        }}
      >
        <div
          className="flex items-center justify-between px-5 py-3.5 border-b shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-base font-bold" style={{ fontFamily: 'var(--font-display)' }}>
              Page Setup &amp; Margins
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close page setup"
            className="inline-flex items-center justify-center w-8 h-8 rounded cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form noValidate onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Paper Size & Orientation */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="block font-medium" style={{ color: 'var(--text-secondary)' }}>
                Paper Size
              </span>
              <select
                aria-label="Paper size"
                value={paperSize}
                onChange={(e) => setPaperSize(e.target.value as PagePaperSize)}
                className="w-full h-9 px-2.5 rounded border text-xs cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-sheet)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                {(Object.keys(PAGE_SIZE_SPECS) as PagePaperSize[]).map((key) => (
                  <option key={key} value={key}>
                    {PAGE_SIZE_SPECS[key].label}
                  </option>
                ))}
              </select>
            </label>

            <div className="space-y-1">
              <span className="block font-medium" style={{ color: 'var(--text-secondary)' }}>
                Orientation
              </span>
              <div
                className="grid grid-cols-2 gap-1.5"
                role="radiogroup"
                aria-label="Page orientation"
              >
                {(
                  [
                    { id: 'portrait', label: 'Portrait' },
                    { id: 'landscape', label: 'Landscape' },
                  ] as const
                ).map((item) => {
                  const active = orientation === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setOrientation(item.id)}
                      className="h-9 rounded border font-medium transition-colors cursor-pointer"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-sheet)',
                        borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                        color: active ? 'var(--accent)' : 'var(--text-secondary)',
                      }}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Quick Margin Presets */}
          <div className="space-y-1.5">
            <span className="block font-medium" style={{ color: 'var(--text-secondary)' }}>
              Margin Presets
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {MARGIN_PRESETS.map((preset) => {
                const active =
                  liveSetup.marginTop === preset.margins.marginTop &&
                  liveSetup.marginRight === preset.margins.marginRight &&
                  liveSetup.marginBottom === preset.margins.marginBottom &&
                  liveSetup.marginLeft === preset.margins.marginLeft;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset.margins)}
                    className="px-2.5 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--accent)' : 'var(--bg-sheet)',
                      color: active ? 'var(--accent-fg)' : 'var(--text-secondary)',
                      borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                    }}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Exact Margins (inches) + Live Miniature Sheet Preview */}
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-4 items-center">
            <div className="space-y-1.5">
              <span className="block font-medium" style={{ color: 'var(--text-secondary)' }}>
                Margins (inches)
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                {(
                  [
                    { label: 'Top', aria: 'Top margin in inches', value: topStr, set: setTopStr },
                    {
                      label: 'Bottom',
                      aria: 'Bottom margin in inches',
                      value: bottomStr,
                      set: setBottomStr,
                    },
                    { label: 'Left', aria: 'Left margin in inches', value: leftStr, set: setLeftStr },
                    {
                      label: 'Right',
                      aria: 'Right margin in inches',
                      value: rightStr,
                      set: setRightStr,
                    },
                  ] as const
                ).map((field) => (
                  <label key={field.label} className="block space-y-1">
                    <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {field.label}
                    </span>
                    <div className="relative">
                      <input
                        type="number"
                        aria-label={field.aria}
                        min={0.25}
                        max={3.5}
                        step={0.05}
                        value={field.value}
                        onChange={(e) => field.set(e.target.value)}
                        className="w-full h-9 pl-3 pr-8 rounded border font-mono text-xs"
                        style={{
                          backgroundColor: 'var(--bg-sheet)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)',
                        }}
                      />
                      <span
                        className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-[10px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        in
                      </span>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            {/* Live Scaled Page Preview */}
            <div
              className="flex flex-col items-center justify-center gap-1.5 p-3 rounded border"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div
                aria-hidden="true"
                className="relative border transition-all"
                style={{
                  width: `${previewW}px`,
                  height: `${previewH}px`,
                  backgroundColor: 'var(--bg-sheet)',
                  borderColor: 'var(--border-strong)',
                  paddingTop: `${Math.round(liveSetup.marginTop * previewScale)}px`,
                  paddingRight: `${Math.round(liveSetup.marginRight * previewScale)}px`,
                  paddingBottom: `${Math.round(liveSetup.marginBottom * previewScale)}px`,
                  paddingLeft: `${Math.round(liveSetup.marginLeft * previewScale)}px`,
                }}
              >
                <div
                  className="w-full h-full border border-dashed flex flex-col gap-1 p-1 overflow-hidden"
                  style={{ borderColor: 'var(--accent)' }}
                >
                  <span
                    className="block h-1 w-3/4 opacity-70"
                    style={{ backgroundColor: 'var(--text-primary)' }}
                  />
                  <span
                    className="block h-0.5 w-full opacity-40"
                    style={{ backgroundColor: 'var(--text-secondary)' }}
                  />
                  <span
                    className="block h-0.5 w-11/12 opacity-40"
                    style={{ backgroundColor: 'var(--text-secondary)' }}
                  />
                  <span
                    className="block h-0.5 w-4/5 opacity-40"
                    style={{ backgroundColor: 'var(--text-secondary)' }}
                  />
                </div>
              </div>
              <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                {dims.widthIn}&quot; × {dims.heightIn}&quot;
              </span>
            </div>
          </div>

          {/* Paragraph Flow Across Page Breaks */}
          <label
            className="flex items-start gap-2.5 p-2.5 rounded border cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-sheet)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <input
              type="checkbox"
              checked={widowOrphanControl}
              onChange={(e) => setWidowOrphanControl(e.target.checked)}
              className="mt-0.5 accent-[var(--accent)]"
            />
            <span className="space-y-0.5">
              <span className="block font-medium" style={{ color: 'var(--text-primary)' }}>
                Widow &amp; orphan protection
              </span>
              <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Paragraphs split naturally across pages while keeping at least 2 lines together.
                Uncheck to allow single-line splits at page boundaries.
              </span>
            </span>
          </label>

          {!printLayoutEnabled && (
            <label
              className="flex items-center gap-2 p-2.5 rounded border cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-sheet)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <input
                type="checkbox"
                checked={switchToPageView}
                onChange={(e) => setSwitchToPageView(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span style={{ color: 'var(--text-secondary)' }}>
                Switch to Page View immediately to see live margins &amp; ruler
              </span>
            </label>
          )}

          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            Margins and paper size apply to Page View, direct printing (macOS / Linux / Web), and
            Word (.docx), LibreOffice (.odt), and PDF exports.
          </p>

          <div
            className="flex items-center justify-between gap-2 pt-3 border-t"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <button
              type="button"
              onClick={() => {
                setPaperSize(DEFAULT_PAGE_SETUP.paperSize);
                setOrientation(DEFAULT_PAGE_SETUP.orientation);
                setWidowOrphanControl(DEFAULT_PAGE_SETUP.widowOrphanControl !== false);
                applyPreset(DEFAULT_PAGE_SETUP);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded border cursor-pointer"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Defaults</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 text-xs rounded border cursor-pointer"
                style={{
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-semibold rounded cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                Apply Page Setup
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
