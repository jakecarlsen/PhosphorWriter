import React from 'react';
import type { Editor } from '@tiptap/react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Code,
  Image as ImageIcon,
  IndentIncrease,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Maximize2,
  MessageSquarePlus,
  MessageSquareText,
  Minimize2,
  Minus,
  Quote,
  Redo2,
  ScanText,
  Search,
  SeparatorHorizontal,
  SlidersHorizontal,
  SpellCheck,
  Strikethrough,
  Table as TableIcon,
  Underline,
  Undo2,
  Wand2,
} from 'lucide-react';
import type { EditorFontChoice, ThemeMode } from '../types/editor';

interface FormatToolbarProps {
  editor: Editor | null;
  theme: ThemeMode;
  fontChoice: EditorFontChoice;
  printLayout: boolean;
  focusMode: boolean;
  proofreadEnabled: boolean;
  editPassActive: boolean;
  rewriteAllowed: boolean;
  findOpen: boolean;
  commentsOpen: boolean;
  openCommentCount: number;
  hasCustomIndent: boolean;
  onChangeTheme: (theme: ThemeMode) => void;
  onChangeFont: (font: EditorFontChoice) => void;
  onSetPrintLayout: (paged: boolean) => void;
  onOpenPageSetup: () => void;
  onToggleFocusMode: () => void;
  onToggleProofread: () => void;
  onToggleEditPass: () => void;
  onToggleRewriteAllowed: () => void;
  onToggleFind: () => void;
  onAddComment: () => void;
  onToggleComments: () => void;
  onInsertPageBreak: () => void;
  onRequestInsertLink: () => void;
  onOpenInsertImage: () => void;
  onOpenInsertTable: () => void;
  onOpenIndentModal: () => void;
}

interface ToolbarBtnProps {
  active?: boolean;
  disabled?: boolean;
  label: string;
  title?: string;
  onClick: () => void;
  children: React.ReactNode;
}

const ToolbarBtn: React.FC<ToolbarBtnProps> = ({
  active,
  disabled,
  label,
  title,
  onClick,
  children,
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    aria-label={label}
    aria-pressed={active}
    title={title || label}
    className="inline-flex items-center justify-center w-6 h-7 rounded transition-colors shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed focus-visible:outline-2"
    style={{
      backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
      color: active ? 'var(--accent)' : 'var(--text-secondary)',
      outlineColor: 'var(--accent)',
    }}
  >
    {children}
  </button>
);

const Divider: React.FC = () => (
  <span
    aria-hidden="true"
    className="w-px h-4 mx-0.5 shrink-0"
    style={{ backgroundColor: 'var(--border-subtle)' }}
  />
);

export const FormatToolbar: React.FC<FormatToolbarProps> = ({
  editor,
  theme,
  fontChoice,
  printLayout,
  focusMode,
  proofreadEnabled,
  editPassActive,
  rewriteAllowed,
  findOpen,
  commentsOpen,
  openCommentCount,
  hasCustomIndent,
  onChangeTheme,
  onChangeFont,
  onSetPrintLayout,
  onOpenPageSetup,
  onToggleFocusMode,
  onToggleProofread,
  onToggleEditPass,
  onToggleRewriteAllowed,
  onToggleFind,
  onAddComment,
  onToggleComments,
  onInsertPageBreak,
  onRequestInsertLink,
  onOpenInsertImage,
  onOpenInsertTable,
  onOpenIndentModal,
}) => {
  const currentHeading = editor?.isActive('heading', { level: 1 })
    ? 'h1'
    : editor?.isActive('heading', { level: 2 })
      ? 'h2'
      : editor?.isActive('heading', { level: 3 })
        ? 'h3'
        : 'p';

  const handleHeadingChange = (value: string) => {
    if (!editor) return;
    if (value === 'p') {
      editor.chain().focus().setParagraph().run();
    } else if (value === 'h1') {
      editor.chain().focus().setHeading({ level: 1 }).run();
    } else if (value === 'h2') {
      editor.chain().focus().setHeading({ level: 2 }).run();
    } else if (value === 'h3') {
      editor.chain().focus().setHeading({ level: 3 }).run();
    }
  };

  return (
    <div
      role="toolbar"
      aria-label="Document formatting and workspace controls"
      className="no-print flex items-center justify-between gap-1 border-b px-2 py-1.5 overflow-x-auto shrink-0"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Left: Core Document Formatting */}
      <div className="flex items-center gap-0 shrink-0">
        <ToolbarBtn
          label="Undo"
          title="Undo (Ctrl/Cmd+Z)"
          disabled={!editor?.can().undo()}
          onClick={() => editor?.chain().focus().undo().run()}
        >
          <Undo2 className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          label="Redo"
          title="Redo (Ctrl/Cmd+Shift+Z)"
          disabled={!editor?.can().redo()}
          onClick={() => editor?.chain().focus().redo().run()}
        >
          <Redo2 className="w-3.5 h-3.5" />
        </ToolbarBtn>

        <Divider />

        <select
          aria-label="Paragraph style"
          value={currentHeading}
          onChange={(e) => handleHeadingChange(e.target.value)}
          className="h-7 px-1 text-xs rounded border cursor-pointer focus-visible:outline-2"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
            outlineColor: 'var(--accent)',
          }}
        >
          <option value="p">Body</option>
          <option value="h1">H1</option>
          <option value="h2">H2</option>
          <option value="h3">H3</option>
        </select>

        <select
          aria-label="Editor typeface"
          value={fontChoice}
          onChange={(e) => onChangeFont(e.target.value as EditorFontChoice)}
          className="h-7 px-1 ml-1 text-xs rounded border cursor-pointer focus-visible:outline-2"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-primary)',
            outlineColor: 'var(--accent)',
          }}
        >
          <option value="mono">Mono</option>
          <option value="crt">CRT 84</option>
          <option value="sans">Sans</option>
          <option value="serif">Serif</option>
        </select>

        <Divider />

        <ToolbarBtn
          label="Bold"
          title="Bold (Ctrl/Cmd+B)"
          active={editor?.isActive('bold')}
          onClick={() => editor?.chain().focus().toggleBold().run()}
        >
          <Bold className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          label="Italic"
          title="Italic (Ctrl/Cmd+I)"
          active={editor?.isActive('italic')}
          onClick={() => editor?.chain().focus().toggleItalic().run()}
        >
          <Italic className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          label="Underline"
          title="Underline (Ctrl/Cmd+U)"
          active={editor?.isActive('underline')}
          onClick={() => editor?.chain().focus().toggleUnderline().run()}
        >
          <Underline className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          label="Strikethrough"
          title="Strikethrough"
          active={editor?.isActive('strike')}
          onClick={() => editor?.chain().focus().toggleStrike().run()}
        >
          <Strikethrough className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          label="Inline code"
          active={editor?.isActive('code')}
          onClick={() => editor?.chain().focus().toggleCode().run()}
        >
          <Code className="w-3.5 h-3.5" />
        </ToolbarBtn>

        <Divider />

        <ToolbarBtn
          label="Align left"
          active={editor?.isActive({ textAlign: 'left' })}
          onClick={() => editor?.chain().focus().setTextAlign('left').run()}
        >
          <AlignLeft className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          label="Align center"
          active={editor?.isActive({ textAlign: 'center' })}
          onClick={() => editor?.chain().focus().setTextAlign('center').run()}
        >
          <AlignCenter className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          label="Align right"
          active={editor?.isActive({ textAlign: 'right' })}
          onClick={() => editor?.chain().focus().setTextAlign('right').run()}
        >
          <AlignRight className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          label="Justify text"
          active={editor?.isActive({ textAlign: 'justify' })}
          onClick={() => editor?.chain().focus().setTextAlign('justify').run()}
        >
          <AlignJustify className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          label="Indentation options"
          title="Indentation Options (First line, Hanging, Left/Right)"
          active={hasCustomIndent}
          onClick={onOpenIndentModal}
        >
          <IndentIncrease className="w-3.5 h-3.5" />
        </ToolbarBtn>

        <Divider />

        <ToolbarBtn
          label="Bulleted list"
          active={editor?.isActive('bulletList')}
          onClick={() => editor?.chain().focus().toggleBulletList().run()}
        >
          <List className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          label="Numbered list"
          active={editor?.isActive('orderedList')}
          onClick={() => editor?.chain().focus().toggleOrderedList().run()}
        >
          <ListOrdered className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          label="Blockquote"
          active={editor?.isActive('blockquote')}
          onClick={() => editor?.chain().focus().toggleBlockquote().run()}
        >
          <Quote className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          label="Horizontal divider"
          onClick={() => editor?.chain().focus().setHorizontalRule().run()}
        >
          <Minus className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          label="Insert page break"
          title="Insert manual page break (Ctrl/Cmd+Enter)"
          onClick={onInsertPageBreak}
        >
          <SeparatorHorizontal className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          label="Insert link"
          active={editor?.isActive('link')}
          onClick={onRequestInsertLink}
        >
          <LinkIcon className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          label="Insert image"
          title="Insert image from computer or URL (or paste / drag-drop)"
          active={editor?.isActive('image')}
          onClick={onOpenInsertImage}
        >
          <ImageIcon className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          label="Insert table"
          title="Insert table"
          active={editor?.isActive('table')}
          onClick={onOpenInsertTable}
        >
          <TableIcon className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          label="Find and replace"
          title="Find & Replace (Ctrl/Cmd+F)"
          active={findOpen}
          onClick={onToggleFind}
        >
          <Search className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <ToolbarBtn
          label="Add comment"
          title="Add note to selection or cursor (Ctrl/Cmd+Alt+M)"
          onClick={onAddComment}
        >
          <MessageSquarePlus className="w-3.5 h-3.5" />
        </ToolbarBtn>
        <button
          type="button"
          aria-pressed={commentsOpen}
          aria-label={
            openCommentCount > 0
              ? `Notes (${openCommentCount} open)`
              : 'Toggle notes panel'
          }
          title="Show or hide document notes (Ctrl/Cmd+Shift+M)"
          onClick={onToggleComments}
          className="inline-flex items-center gap-1 px-1.5 h-7 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums focus-visible:outline-2"
          style={{
            backgroundColor: commentsOpen ? 'var(--accent-soft)' : 'transparent',
            color: commentsOpen ? 'var(--accent)' : 'var(--text-secondary)',
            outlineColor: 'var(--accent)',
          }}
        >
          <MessageSquareText className="w-3.5 h-3.5" />
          <span className="hidden 2xl:inline">Notes</span>
          {openCommentCount > 0 && (
            <span className="font-mono text-[11px]">{openCommentCount}</span>
          )}
        </button>
      </div>

      {/* Right: AI Guardrails, Layout & Visual Theme Switcher */}
      <div className="flex items-center gap-0.5 shrink-0 pl-0.5">
        {/* Background Spelling & Grammar Toggle */}
        <button
          type="button"
          role="switch"
          aria-checked={proofreadEnabled}
          onClick={onToggleProofread}
          title={
            proofreadEnabled
              ? 'Background AI spelling & grammar is ON (click for distraction-free mode)'
              : 'Proofreading is OFF — distraction-free writing'
          }
          className="inline-flex items-center gap-1 px-1.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2"
          style={{
            backgroundColor: proofreadEnabled ? 'var(--accent-soft)' : 'transparent',
            borderColor: proofreadEnabled ? 'var(--accent)' : 'var(--border-subtle)',
            color: proofreadEnabled ? 'var(--accent)' : 'var(--text-muted)',
            outlineColor: 'var(--accent)',
          }}
        >
          <SpellCheck className="w-3.5 h-3.5" />
          <span>Proofread</span>
        </button>

        {/* Long Document Rolling Edit Pass Toggle */}
        <button
          type="button"
          aria-pressed={editPassActive}
          onClick={onToggleEditPass}
          title="Long Editing Pass: start at your cursor and roll forward a few paragraphs at a time (Ctrl/Cmd+Shift+E)"
          className="inline-flex items-center gap-1 px-1.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2"
          style={{
            backgroundColor: editPassActive ? 'var(--accent)' : 'transparent',
            borderColor: editPassActive ? 'var(--accent)' : 'var(--border-subtle)',
            color: editPassActive ? 'var(--accent-fg)' : 'var(--text-secondary)',
            outlineColor: 'var(--accent)',
          }}
        >
          <ScanText className="w-3.5 h-3.5" />
          <span>Edit Pass</span>
        </button>

        {/* Explicit Permission Gate for AI Rewriting */}
        <button
          type="button"
          role="switch"
          aria-checked={rewriteAllowed}
          onClick={onToggleRewriteAllowed}
          title="Grant explicit permission for AI rewriting and open the revision prompt bar"
          className="inline-flex items-center gap-1 px-1.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2"
          style={{
            backgroundColor: rewriteAllowed ? 'var(--accent)' : 'var(--bg-elevated)',
            borderColor: rewriteAllowed ? 'var(--accent)' : 'var(--border-strong)',
            color: rewriteAllowed ? 'var(--accent-fg)' : 'var(--text-primary)',
            outlineColor: 'var(--accent)',
          }}
        >
          <Wand2 className="w-3.5 h-3.5" />
          <span>AI Rewrite</span>
        </button>

        <Divider />

        {/* Explicit Pageless vs Paged View Toggle */}
        <div
          role="group"
          aria-label="Page layout mode"
          className="flex items-center p-0.5 rounded border shrink-0"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <button
            type="button"
            aria-pressed={!printLayout}
            title="Pageless view — continuous canvas with dotted manual page break markers"
            onClick={() => onSetPrintLayout(false)}
            className="px-1.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2"
            style={{
              backgroundColor: !printLayout ? 'var(--accent)' : 'transparent',
              color: !printLayout ? 'var(--accent-fg)' : 'var(--text-secondary)',
              outlineColor: 'var(--accent)',
            }}
          >
            Pageless
          </button>
          <button
            type="button"
            aria-pressed={printLayout}
            title="Paged view — physical page dimensions, adjustable margins, and live page breaks"
            onClick={() => onSetPrintLayout(true)}
            className="px-1.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2"
            style={{
              backgroundColor: printLayout ? 'var(--accent)' : 'transparent',
              color: printLayout ? 'var(--accent-fg)' : 'var(--text-secondary)',
              outlineColor: 'var(--accent)',
            }}
          >
            Paged
          </button>
        </div>

        <ToolbarBtn
          label="Page setup and margins"
          title="Page Setup & Margins (Letter/A4/Legal, Portrait/Landscape, custom inches)"
          onClick={onOpenPageSetup}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
        </ToolbarBtn>

        <ToolbarBtn
          label={focusMode ? 'Exit focus mode' : 'Enter focus mode'}
          title="Focus Mode (Ctrl/Cmd+Shift+F)"
          active={focusMode}
          onClick={onToggleFocusMode}
        >
          {focusMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </ToolbarBtn>

        {/* 4-Way Aesthetic Switcher: Amber | CRT 84 (1980s P3 Phosphor) | Cyber | Light */}
        <div
          role="group"
          aria-label="Visual theme"
          className="flex items-center p-0.5 rounded border shrink-0"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {(
            [
              { id: 'amber', label: 'Amber', title: 'Modern Amber writing theme' },
              { id: 'amber84', label: 'CRT 84', title: 'Authentic 1980s P3 Amber Phosphor CRT monitor theme' },
              { id: 'cyberpunk', label: 'Cyber', title: 'Cyberpunk dark theme' },
              { id: 'light', label: 'Light', title: 'Clean daylight theme' },
            ] as const
          ).map((item) => {
            const active = theme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                title={item.title}
                onClick={() => onChangeTheme(item.id)}
                className="px-1.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2"
                style={{
                  backgroundColor: active ? 'var(--accent)' : 'transparent',
                  color: active ? 'var(--accent-fg)' : 'var(--text-secondary)',
                  outlineColor: 'var(--accent)',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
