import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { Check, ChevronDown } from 'lucide-react';
import type { HeadingLevel, ParagraphTextStyle } from '../types/editor';
import { ALL_HEADING_LEVELS, normalizeParagraphTextStyle } from '../utils/spacingLogic';

interface TextStylePickerProps {
  editor: Editor | null;
}

type ActiveTextStyleId =
  | `h${HeadingLevel}`
  | ParagraphTextStyle
  | 'blockquote'
  | 'codeBlock';

interface StyleOptionItem {
  id: ActiveTextStyleId;
  label: string;
  shortLabel: string;
  tag: string;
  previewClass: string;
}

const PROSE_OPTIONS: StyleOptionItem[] = [
  { id: 'body', label: 'Body Text', shortLabel: 'Body', tag: 'P', previewClass: 'text-xs font-normal' },
  { id: 'title', label: 'Document Title', shortLabel: 'Title', tag: 'TTL', previewClass: 'text-base font-bold tracking-tight' },
  { id: 'subtitle', label: 'Subtitle', shortLabel: 'Subtitle', tag: 'SUB', previewClass: 'text-[13px] font-medium opacity-80' },
  { id: 'lead', label: 'Lead / Intro', shortLabel: 'Lead', tag: 'LED', previewClass: 'text-[13px] font-normal' },
  { id: 'caption', label: 'Caption', shortLabel: 'Caption', tag: 'CAP', previewClass: 'text-[11px] italic opacity-80' },
  { id: 'footnote', label: 'Footnote / Small', shortLabel: 'Footnote', tag: 'FTN', previewClass: 'text-[10px] opacity-75' },
];

const BLOCK_OPTIONS: StyleOptionItem[] = [
  { id: 'callout', label: 'Callout Note', shortLabel: 'Callout', tag: 'NOTE', previewClass: 'text-xs font-medium' },
  { id: 'epigraph', label: 'Epigraph / Verse', shortLabel: 'Epigraph', tag: 'EPI', previewClass: 'text-xs italic' },
  { id: 'blockquote', label: 'Blockquote', shortLabel: 'Quote', tag: 'BQ', previewClass: 'text-xs italic opacity-85' },
  { id: 'codeBlock', label: 'Code Block', shortLabel: 'Code', tag: 'PRE', previewClass: 'text-[11px] font-mono' },
];

const HEADING_OPTIONS: Array<{ level: HeadingLevel; label: string; previewClass: string }> = [
  { level: 1, label: 'Heading 1', previewClass: 'text-[15px] font-bold' },
  { level: 2, label: 'Heading 2', previewClass: 'text-[14px] font-semibold' },
  { level: 3, label: 'Heading 3', previewClass: 'text-[13px] font-semibold' },
  { level: 4, label: 'Heading 4', previewClass: 'text-[12.5px] font-semibold' },
  { level: 5, label: 'Heading 5', previewClass: 'text-[12px] font-medium' },
  { level: 6, label: 'Heading 6', previewClass: 'text-[11.5px] font-medium italic' },
  { level: 7, label: 'Heading 7', previewClass: 'text-[11px] font-medium tracking-wider uppercase' },
  { level: 8, label: 'Heading 8', previewClass: 'text-[10.5px] font-medium italic opacity-85' },
];

function detectActiveStyle(editor: Editor | null): { id: ActiveTextStyleId; shortLabel: string } {
  if (!editor) return { id: 'body', shortLabel: 'Body' };

  for (const level of ALL_HEADING_LEVELS) {
    if (editor.isActive('heading', { level })) {
      return { id: `h${level}`, shortLabel: `H${level}` };
    }
  }
  if (editor.isActive('codeBlock')) {
    return { id: 'codeBlock', shortLabel: 'Code' };
  }
  if (editor.isActive('blockquote')) {
    return { id: 'blockquote', shortLabel: 'Quote' };
  }

  const pStyle = normalizeParagraphTextStyle(editor.getAttributes('paragraph')?.textStyle);
  const found =
    PROSE_OPTIONS.find((item) => item.id === pStyle) ||
    BLOCK_OPTIONS.find((item) => item.id === pStyle);
  return found ? { id: found.id, shortLabel: found.shortLabel } : { id: 'body', shortLabel: 'Body' };
}

export const TextStylePicker: React.FC<TextStylePickerProps> = ({ editor }) => {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 88, left: 16 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const active = detectActiveStyle(editor);

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const menuWidth = 248;
      const maxLeft = Math.max(8, window.innerWidth - menuWidth - 8);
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
        !menuRef.current?.contains(target)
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
  }, [open]);

  const applyHeading = (level: HeadingLevel) => {
    if (!editor) return;
    const c = editor.chain().focus();
    if (editor.isActive('blockquote')) {
      c.lift('blockquote');
    }
    if (editor.isActive('codeBlock')) {
      c.setParagraph();
    }
    c.setExtendedHeading({ level }).run();
    setOpen(false);
  };

  const applyStyleItem = (id: ActiveTextStyleId) => {
    if (!editor) return;
    if (id.startsWith('h')) {
      const lvl = Number.parseInt(id.slice(1), 10) as HeadingLevel;
      applyHeading(lvl);
      return;
    }
    if (id === 'blockquote') {
      if (editor.isActive('blockquote')) {
        editor.chain().focus().lift('blockquote').run();
      } else {
        editor.chain().focus().setParagraph().updateAttributes('paragraph', { textStyle: 'body' }).toggleBlockquote().run();
      }
      setOpen(false);
      return;
    }
    if (id === 'codeBlock') {
      const c = editor.chain().focus();
      if (editor.isActive('blockquote')) {
        c.lift('blockquote');
      }
      c.toggleCodeBlock().run();
      setOpen(false);
      return;
    }
    editor.chain().focus().setParagraphTextStyle(id as ParagraphTextStyle).run();
    setOpen(false);
  };

  return (
    <div className="relative inline-flex items-center shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-label="Text style and headings"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Text style (Body, Title, Subtitle, Lead, Callout, Epigraph, Code Block, Headings H1–H8)"
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center justify-between gap-1 h-7 min-w-[58px] px-1.5 text-xs font-medium rounded border cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2"
        style={{
          backgroundColor: open ? 'var(--accent-soft)' : 'var(--bg-elevated)',
          borderColor: open ? 'var(--accent)' : 'var(--border-subtle)',
          color: open ? 'var(--accent)' : 'var(--text-primary)',
          outlineColor: 'var(--accent)',
        }}
      >
        <span className="truncate max-w-[56px]">{active.shortLabel}</span>
        <ChevronDown className="w-3 h-3 shrink-0 opacity-75" />
      </button>

      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Text styles and headings"
          className="fixed z-50 w-[248px] max-h-[min(600px,calc(100vh-100px))] overflow-y-auto rounded-md border shadow-2xl py-1"
          style={{
            top: `${menuPos.top}px`,
            left: `${menuPos.left}px`,
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          {/* Section 1: Document & Prose Types */}
          <div className="px-2.5 pt-1 pb-1">
            <span
              className="text-[10px] font-mono tracking-wide"
              style={{ color: 'var(--text-muted)' }}
            >
              Text Types
            </span>
          </div>
          {PROSE_OPTIONS.map((item) => {
            const isSelected = active.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                onClick={() => applyStyleItem(item.id)}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1 text-left transition-colors cursor-pointer"
                style={{
                  backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
                  color: isSelected ? 'var(--accent)' : 'var(--text-primary)',
                }}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <span className="w-3.5 inline-flex items-center justify-center shrink-0">
                    {isSelected && <Check className="w-3 h-3" />}
                  </span>
                  <span className={`truncate ${item.previewClass}`}>{item.label}</span>
                </span>
                <span
                  className="text-[10px] font-mono shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {item.tag}
                </span>
              </button>
            );
          })}

          {/* Section 2: Structured Writing Blocks */}
          <div
            className="mx-2 my-1.5 border-t"
            style={{ borderColor: 'var(--border-subtle)' }}
          />
          <div className="px-2.5 pb-1">
            <span
              className="text-[10px] font-mono tracking-wide"
              style={{ color: 'var(--text-muted)' }}
            >
              Blocks &amp; Callouts
            </span>
          </div>
          {BLOCK_OPTIONS.map((item) => {
            const isSelected = active.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                onClick={() => applyStyleItem(item.id)}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1 text-left transition-colors cursor-pointer"
                style={{
                  backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
                  color: isSelected ? 'var(--accent)' : 'var(--text-primary)',
                }}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <span className="w-3.5 inline-flex items-center justify-center shrink-0">
                    {isSelected && <Check className="w-3 h-3" />}
                  </span>
                  <span className={`truncate ${item.previewClass}`}>{item.label}</span>
                </span>
                <span
                  className="text-[10px] font-mono shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {item.tag}
                </span>
              </button>
            );
          })}

          {/* Section 3: Headings H1 through H8 */}
          <div
            className="mx-2 my-1.5 border-t"
            style={{ borderColor: 'var(--border-subtle)' }}
          />
          <div className="px-2.5 pb-1">
            <span
              className="text-[10px] font-mono tracking-wide"
              style={{ color: 'var(--text-muted)' }}
            >
              Headings (H1–H8)
            </span>
          </div>
          {HEADING_OPTIONS.map((h) => {
            const id: ActiveTextStyleId = `h${h.level}`;
            const isSelected = active.id === id;
            return (
              <button
                key={id}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                onClick={() => applyHeading(h.level)}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1 text-left transition-colors cursor-pointer"
                style={{
                  backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
                  color: isSelected ? 'var(--accent)' : 'var(--text-primary)',
                }}
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <span className="w-3.5 inline-flex items-center justify-center shrink-0">
                    {isSelected && <Check className="w-3 h-3" />}
                  </span>
                  <span className={`truncate ${h.previewClass}`}>{h.label}</span>
                </span>
                <span
                  className="text-[10px] font-mono shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  H{h.level}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
