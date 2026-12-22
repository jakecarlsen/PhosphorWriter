import React, { useEffect, useState } from 'react';
import { IndentIncrease, RotateCcw, X } from 'lucide-react';
import type { ParagraphIndentConfig, SpecialIndentType } from '../types/editor';
import {
  DEFAULT_PARAGRAPH_INDENT,
  buildIndentInlineStyle,
  normalizeParagraphIndent,
} from '../utils/indentLogic';

export type IndentApplyScope = 'selection' | 'all';

interface IndentationModalProps {
  isOpen: boolean;
  initialConfig: ParagraphIndentConfig;
  hasTextSelection: boolean;
  onApply: (config: ParagraphIndentConfig, scope: IndentApplyScope) => void;
  onClose: () => void;
}

const PRESETS: Array<{ label: string; config: ParagraphIndentConfig }> = [
  {
    label: 'Novel First-Line (0.5")',
    config: { leftIndent: 0, rightIndent: 0, specialType: 'first-line', specialIndent: 0.5 },
  },
  {
    label: 'Hanging (0.5")',
    config: { leftIndent: 0, rightIndent: 0, specialType: 'hanging', specialIndent: 0.5 },
  },
  {
    label: 'Block Indent (0.5" L/R)',
    config: { leftIndent: 0.5, rightIndent: 0.5, specialType: 'none', specialIndent: 0 },
  },
  {
    label: 'None (Reset)',
    config: DEFAULT_PARAGRAPH_INDENT,
  },
];

export const IndentationModal: React.FC<IndentationModalProps> = ({
  isOpen,
  initialConfig,
  hasTextSelection,
  onApply,
  onClose,
}) => {
  const [leftStr, setLeftStr] = useState<string>('0');
  const [rightStr, setRightStr] = useState<string>('0');
  const [specialType, setSpecialType] = useState<SpecialIndentType>('none');
  const [specialStr, setSpecialStr] = useState<string>('0.5');
  const [scope, setScope] = useState<IndentApplyScope>('selection');

  useEffect(() => {
    if (!isOpen) return;
    const norm = normalizeParagraphIndent(initialConfig);
    setLeftStr(String(norm.leftIndent));
    setRightStr(String(norm.rightIndent));
    setSpecialType(norm.specialType);
    setSpecialStr(norm.specialType === 'none' ? '0.5' : String(norm.specialIndent));
    setScope(hasTextSelection ? 'selection' : 'all');
  }, [isOpen, initialConfig, hasTextSelection]);

  if (!isOpen) return null;

  const liveConfig = normalizeParagraphIndent({
    leftIndent: parseFloat(leftStr) || 0,
    rightIndent: parseFloat(rightStr) || 0,
    specialType,
    specialIndent: specialType === 'none' ? 0 : parseFloat(specialStr) || 0,
  });

  const handleSelectSpecialType = (next: SpecialIndentType) => {
    setSpecialType(next);
    if (next !== 'none' && (!parseFloat(specialStr) || parseFloat(specialStr) <= 0)) {
      setSpecialStr('0.5');
    }
  };

  const handlePreset = (cfg: ParagraphIndentConfig) => {
    setLeftStr(String(cfg.leftIndent));
    setRightStr(String(cfg.rightIndent));
    setSpecialType(cfg.specialType);
    setSpecialStr(cfg.specialType === 'none' ? '0.5' : String(cfg.specialIndent));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onApply(liveConfig, scope);
    onClose();
  };

  // Scale preview inches to pixels (1in = 48px inside compact preview box)
  const previewScale = 48;
  const previewLeftPx =
    liveConfig.specialType === 'hanging'
      ? (liveConfig.leftIndent + liveConfig.specialIndent) * previewScale
      : liveConfig.leftIndent * previewScale;
  const previewRightPx = liveConfig.rightIndent * previewScale;
  const previewTextIndentPx =
    liveConfig.specialType === 'first-line'
      ? liveConfig.specialIndent * previewScale
      : liveConfig.specialType === 'hanging'
        ? -liveConfig.specialIndent * previewScale
        : 0;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Indentation options"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-md border overflow-hidden shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-strong)',
          color: 'var(--text-primary)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-3.5 border-b shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <IndentIncrease className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2
              className="text-base font-bold"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Indentation Options
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close indentation options"
            className="inline-flex items-center justify-center w-8 h-8 rounded cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Quick Presets */}
          <div className="space-y-1.5">
            <span className="block font-medium" style={{ color: 'var(--text-secondary)' }}>
              Quick Presets
            </span>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((preset) => {
                const isActive =
                  liveConfig.leftIndent === preset.config.leftIndent &&
                  liveConfig.rightIndent === preset.config.rightIndent &&
                  liveConfig.specialType === preset.config.specialType &&
                  liveConfig.specialIndent === preset.config.specialIndent;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => handlePreset(preset.config)}
                    className="px-2.5 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer"
                    style={{
                      backgroundColor: isActive ? 'var(--accent)' : 'var(--bg-sheet)',
                      color: isActive ? 'var(--accent-fg)' : 'var(--text-secondary)',
                      borderColor: isActive ? 'var(--accent)' : 'var(--border-subtle)',
                    }}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Left & Right Indentation (inches) */}
          <div className="space-y-1.5">
            <span className="block font-medium" style={{ color: 'var(--text-secondary)' }}>
              Indentation (inches)
            </span>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Left
                </span>
                <input
                  type="number"
                  aria-label="Left indent in inches"
                  min={0}
                  max={4}
                  step={0.1}
                  value={leftStr}
                  onChange={(e) => setLeftStr(e.target.value)}
                  className="w-full h-9 px-3 rounded border font-mono text-xs"
                  style={{
                    backgroundColor: 'var(--bg-sheet)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>

              <label className="block space-y-1">
                <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Right
                </span>
                <input
                  type="number"
                  aria-label="Right indent in inches"
                  min={0}
                  max={4}
                  step={0.1}
                  value={rightStr}
                  onChange={(e) => setRightStr(e.target.value)}
                  className="w-full h-9 px-3 rounded border font-mono text-xs"
                  style={{
                    backgroundColor: 'var(--bg-sheet)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>
            </div>
          </div>

          {/* Special Indent (None | First line | Hanging) + Amount */}
          <div className="space-y-1.5">
            <span className="block font-medium" style={{ color: 'var(--text-secondary)' }}>
              Special indent
            </span>
            <div className="grid grid-cols-2 gap-3">
              <select
                aria-label="Special indent type"
                value={specialType}
                onChange={(e) => handleSelectSpecialType(e.target.value as SpecialIndentType)}
                className="w-full h-9 px-3 rounded border text-xs cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-sheet)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="none">None</option>
                <option value="first-line">First line</option>
                <option value="hanging">Hanging</option>
              </select>

              <div className="relative">
                <input
                  type="number"
                  aria-label="Special indent amount in inches"
                  min={0}
                  max={3}
                  step={0.1}
                  disabled={specialType === 'none'}
                  value={specialType === 'none' ? '' : specialStr}
                  placeholder={specialType === 'none' ? '—' : '0.5'}
                  onChange={(e) => setSpecialStr(e.target.value)}
                  className="w-full h-9 pl-3 pr-9 rounded border font-mono text-xs disabled:opacity-45"
                  style={{
                    backgroundColor: 'var(--bg-sheet)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
                <span
                  className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  in
                </span>
              </div>
            </div>
          </div>

          {/* Live Ruler & Paragraph Preview */}
          <div
            className="rounded border overflow-hidden"
            style={{
              backgroundColor: 'var(--bg-sheet)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div
              className="flex items-center justify-between px-3 py-1 border-b font-mono text-[10px]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              <span>Preview</span>
              <span>{buildIndentInlineStyle(liveConfig) || 'Flush left (no indent)'}</span>
            </div>
            <div className="px-4 py-3 space-y-2 text-[11px] leading-relaxed">
              {/* Miniature inch ruler ticks */}
              <div
                className="flex items-center gap-0 pb-1 border-b font-mono text-[9px] select-none"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
              >
                <span className="inline-block w-[24px]">0&quot;</span>
                <span className="inline-block w-[24px]">.5&quot;</span>
                <span className="inline-block w-[24px]">1&quot;</span>
                <span className="inline-block w-[24px]">1.5&quot;</span>
                <span className="inline-block">2&quot;</span>
              </div>
              <p
                className="m-0 transition-all"
                style={{
                  color: 'var(--text-primary)',
                  marginLeft: `${previewLeftPx}px`,
                  marginRight: `${previewRightPx}px`,
                  textIndent: `${previewTextIndentPx}px`,
                }}
              >
                The rain hammered against the station windows as Elena checked her pocket watch one
                last time before stepping onto the platform.
              </p>
              <p
                className="m-0 transition-all"
                style={{
                  color: 'var(--text-secondary)',
                  marginLeft: `${previewLeftPx}px`,
                  marginRight: `${previewRightPx}px`,
                  textIndent: `${previewTextIndentPx}px`,
                }}
              >
                Pressing Enter automatically carries this indentation onto every new paragraph, and
                Word, LibreOffice, PDF, and EPUB exports preserve it.
              </p>
            </div>
          </div>

          {/* Scope Selector */}
          <div className="space-y-1.5">
            <span className="block font-medium" style={{ color: 'var(--text-secondary)' }}>
              Apply to
            </span>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Indentation apply scope">
              <button
                type="button"
                role="radio"
                aria-checked={scope === 'selection'}
                onClick={() => setScope('selection')}
                className="p-2.5 rounded border text-left transition-colors cursor-pointer"
                style={{
                  backgroundColor: scope === 'selection' ? 'var(--accent-soft)' : 'var(--bg-sheet)',
                  borderColor: scope === 'selection' ? 'var(--accent)' : 'var(--border-subtle)',
                }}
              >
                <p
                  className="font-semibold"
                  style={{ color: scope === 'selection' ? 'var(--accent)' : 'var(--text-primary)' }}
                >
                  Current / Selected
                </p>
                <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Only the active or highlighted paragraph(s)
                </p>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={scope === 'all'}
                onClick={() => setScope('all')}
                className="p-2.5 rounded border text-left transition-colors cursor-pointer"
                style={{
                  backgroundColor: scope === 'all' ? 'var(--accent-soft)' : 'var(--bg-sheet)',
                  borderColor: scope === 'all' ? 'var(--accent)' : 'var(--border-subtle)',
                }}
              >
                <p
                  className="font-semibold"
                  style={{ color: scope === 'all' ? 'var(--accent)' : 'var(--text-primary)' }}
                >
                  All Paragraphs
                </p>
                <p className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Every body paragraph in this manuscript
                </p>
              </button>
            </div>
          </div>

          {/* Footer Actions */}
          <div
            className="flex items-center justify-between gap-2 pt-3 border-t"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <button
              type="button"
              onClick={() => handlePreset(DEFAULT_PARAGRAPH_INDENT)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded border cursor-pointer"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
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
                Apply
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
