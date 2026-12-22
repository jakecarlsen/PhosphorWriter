import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Columns3,
  Image as ImageIcon,
  Plus,
  Rows3,
  Table as TableIcon,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { readImageFileAsDataUrl, type ImageAlign } from '../extensions/resizableImage';

/* ============================================================================
 * 1. INSERT IMAGE MODAL (Upload from Computer OR Insert URL)
 * ========================================================================== */

interface InsertImageModalProps {
  isOpen: boolean;
  onInsert: (payload: { src: string; alt: string; width: number; align: ImageAlign }) => void;
  onClose: () => void;
}

export const InsertImageModal: React.FC<InsertImageModalProps> = ({
  isOpen,
  onInsert,
  onClose,
}) => {
  const [src, setSrc] = useState('');
  const [alt, setAlt] = useState('');
  const [width, setWidth] = useState<number>(75);
  const [align, setAlign] = useState<ImageAlign>('center');
  const [error, setError] = useState<string | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSrc('');
    setAlt('');
    setWidth(75);
    setAlign('center');
    setError(null);
    setLoadingFile(false);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleFilePicked = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setError('Please select an image file (PNG, JPG, WebP, GIF, or SVG).');
      return;
    }
    setLoadingFile(true);
    setError(null);
    try {
      const dataUrl = await readImageFileAsDataUrl(file);
      setSrc(dataUrl);
      if (!alt.trim()) {
        setAlt(file.name.replace(/\.[^.]+$/, ''));
      }
    } catch {
      setError('Unable to read that image file.');
    } finally {
      setLoadingFile(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = src.trim();
    if (!cleaned) {
      setError('Choose an image file or enter an image URL first.');
      return;
    }
    if (!/^data:image\//i.test(cleaned) && !/^https?:\/\//i.test(cleaned)) {
      setError('Image URL must start with https://, http://, or be an uploaded file.');
      return;
    }
    onInsert({ src: cleaned, alt: alt.trim() || 'Inserted image', width, align });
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
        aria-label="Insert image"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[90vh] flex flex-col rounded-md border overflow-hidden shadow-2xl"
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
            <ImageIcon className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-base font-bold" style={{ fontFamily: 'var(--font-display)' }}>
              Insert Image
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close insert image"
            className="inline-flex items-center justify-center w-8 h-8 rounded cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Upload Local Image */}
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  void handleFilePicked(file);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={loadingFile}
              className="w-full flex flex-col items-center justify-center gap-1.5 px-4 py-5 rounded border border-dashed cursor-pointer transition-colors"
              style={{
                backgroundColor: 'var(--bg-sheet)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <Upload className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <span className="font-semibold">
                {loadingFile ? 'Reading image...' : 'Choose Image from Computer'}
              </span>
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                PNG, JPG, WebP, GIF, or SVG · You can also paste or drag-drop images directly
              </span>
            </button>
          </div>

          {/* Or Image URL / Data URI */}
          <label className="block space-y-1">
            <span className="block font-medium" style={{ color: 'var(--text-secondary)' }}>
              Or paste Image URL
            </span>
            <input
              type="text"
              aria-label="Image URL"
              value={src.startsWith('data:image/') ? '(Uploaded local image ready)' : src}
              onChange={(e) => {
                setSrc(e.target.value);
                setError(null);
              }}
              placeholder="https://example.com/chart.png"
              className="w-full h-9 px-3 rounded border font-mono text-xs"
              style={{
                backgroundColor: 'var(--bg-sheet)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
          </label>

          {/* Preview */}
          {src && (/^data:image\//i.test(src) || /^https?:\/\//i.test(src)) && (
            <div
              className="p-2.5 rounded border flex justify-center"
              style={{
                backgroundColor: 'var(--bg-sheet)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <img
                src={src}
                alt={alt || 'Preview'}
                referrerPolicy="no-referrer"
                className="max-h-36 object-contain"
              />
            </div>
          )}

          {/* Alt Text */}
          <label className="block space-y-1">
            <span className="block font-medium" style={{ color: 'var(--text-secondary)' }}>
              Caption / Alt text (optional)
            </span>
            <input
              type="text"
              aria-label="Image description"
              value={alt}
              onChange={(e) => setAlt(e.target.value)}
              placeholder="e.g. Q3 Architecture Diagram"
              className="w-full h-9 px-3 rounded border text-xs"
              style={{
                backgroundColor: 'var(--bg-sheet)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
          </label>

          {/* Width & Alignment */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <span className="block font-medium" style={{ color: 'var(--text-secondary)' }}>
                Width
              </span>
              <div className="grid grid-cols-4 gap-1">
                {[25, 50, 75, 100].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setWidth(pct)}
                    className="py-1.5 rounded border font-mono text-[11px] cursor-pointer"
                    style={{
                      backgroundColor: width === pct ? 'var(--accent)' : 'var(--bg-sheet)',
                      color: width === pct ? 'var(--accent-fg)' : 'var(--text-secondary)',
                      borderColor: width === pct ? 'var(--accent)' : 'var(--border-subtle)',
                    }}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <span className="block font-medium" style={{ color: 'var(--text-secondary)' }}>
                Alignment
              </span>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'left', label: 'Left' },
                    { id: 'center', label: 'Center' },
                    { id: 'right', label: 'Right' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setAlign(item.id)}
                    className="py-1.5 rounded border text-[11px] cursor-pointer"
                    style={{
                      backgroundColor: align === item.id ? 'var(--accent)' : 'var(--bg-sheet)',
                      color: align === item.id ? 'var(--accent-fg)' : 'var(--text-secondary)',
                      borderColor: align === item.id ? 'var(--accent)' : 'var(--border-subtle)',
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {error && <p style={{ color: 'var(--danger)' }}>{error}</p>}

          <div
            className="flex items-center justify-end gap-2 pt-3 border-t"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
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
              Insert Image
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. INSERT TABLE MODAL (Visual Grid Picker + Exact Rows/Cols)
 * ========================================================================== */

interface InsertTableModalProps {
  isOpen: boolean;
  onInsert: (rows: number, cols: number, withHeaderRow: boolean) => void;
  onClose: () => void;
}

export const InsertTableModal: React.FC<InsertTableModalProps> = ({
  isOpen,
  onInsert,
  onClose,
}) => {
  const [rows, setRows] = useState(3);
  const [cols, setCols] = useState(3);
  const [hoverCell, setHoverCell] = useState<{ r: number; c: number } | null>(null);
  const [withHeaderRow, setWithHeaderRow] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    setRows(3);
    setCols(3);
    setHoverCell(null);
    setWithHeaderRow(true);
  }, [isOpen]);

  if (!isOpen) return null;

  const activeRows = hoverCell ? hoverCell.r : rows;
  const activeCols = hoverCell ? hoverCell.c : cols;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onInsert(
      Math.max(1, Math.min(20, rows)),
      Math.max(1, Math.min(12, cols)),
      withHeaderRow
    );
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
        aria-label="Insert table"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-md border overflow-hidden shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-strong)',
          color: 'var(--text-primary)',
        }}
      >
        <div
          className="flex items-center justify-between px-5 py-3.5 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <TableIcon className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-base font-bold" style={{ fontFamily: 'var(--font-display)' }}>
              Insert Table
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close insert table"
            className="inline-flex items-center justify-center w-8 h-8 rounded cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {/* Interactive 6x6 Visual Picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                Pick Dimensions
              </span>
              <span className="font-mono font-semibold" style={{ color: 'var(--accent)' }}>
                {activeCols} cols × {activeRows} rows
              </span>
            </div>
            <div
              className="grid grid-cols-6 gap-1 p-2.5 rounded border w-fit mx-auto"
              style={{
                backgroundColor: 'var(--bg-sheet)',
                borderColor: 'var(--border-subtle)',
              }}
              onMouseLeave={() => setHoverCell(null)}
            >
              {Array.from({ length: 6 }, (_, rIdx) =>
                Array.from({ length: 6 }, (_, cIdx) => {
                  const r = rIdx + 1;
                  const c = cIdx + 1;
                  const highlighted = r <= activeRows && c <= activeCols;
                  return (
                    <button
                      key={`${r}-${c}`}
                      type="button"
                      aria-label={`Insert ${c} columns by ${r} rows table`}
                      onMouseEnter={() => setHoverCell({ r, c })}
                      onClick={() => {
                        onInsert(r, c, withHeaderRow);
                        onClose();
                      }}
                      className="w-6 h-5 border transition-colors cursor-pointer"
                      style={{
                        backgroundColor: highlighted ? 'var(--accent-soft)' : 'var(--bg-surface)',
                        borderColor: highlighted ? 'var(--accent)' : 'var(--border-subtle)',
                      }}
                    />
                  );
                })
              )}
            </div>
          </div>

          {/* Exact numeric inputs for larger work tables */}
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Columns (1–12)
              </span>
              <input
                type="number"
                aria-label="Table columns"
                min={1}
                max={12}
                value={cols}
                onChange={(e) => setCols(Math.max(1, Math.min(12, Number(e.target.value) || 1)))}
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
                Rows (1–20)
              </span>
              <input
                type="number"
                aria-label="Table rows"
                min={1}
                max={20}
                value={rows}
                onChange={(e) => setRows(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
                className="w-full h-9 px-3 rounded border font-mono text-xs"
                style={{
                  backgroundColor: 'var(--bg-sheet)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>
          </div>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={withHeaderRow}
              onChange={(e) => setWithHeaderRow(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span style={{ color: 'var(--text-secondary)' }}>Include shaded header row</span>
          </label>

          <div
            className="flex items-center justify-end gap-2 pt-3 border-t"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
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
              Insert {cols}×{rows} Table
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. CONTEXTUAL TABLE TOOLS BAR (Visible only when cursor is inside a table)
 * ========================================================================== */

interface TableContextBarProps {
  editor: Editor;
}

export const TableContextBar: React.FC<TableContextBarProps> = ({ editor }) => {
  const btnCls =
    'inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2';
  const btnStyle: React.CSSProperties = {
    backgroundColor: 'var(--bg-sheet)',
    borderColor: 'var(--border-subtle)',
    color: 'var(--text-primary)',
    outlineColor: 'var(--accent)',
  };

  return (
    <div
      role="region"
      aria-label="Table editing controls"
      className="no-print flex items-center gap-1.5 px-4 py-1.5 border-b overflow-x-auto shrink-0 text-xs"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <span
        className="inline-flex items-center gap-1 font-semibold mr-1 shrink-0"
        style={{ color: 'var(--accent)' }}
      >
        <TableIcon className="w-3.5 h-3.5" />
        <span>Table</span>
      </span>

      <button
        type="button"
        onClick={() => editor.chain().focus().addRowBefore().run()}
        className={btnCls}
        style={btnStyle}
      >
        <Plus className="w-3 h-3" />
        <span>Row Above</span>
      </button>
      <button
        type="button"
        onClick={() => editor.chain().focus().addRowAfter().run()}
        className={btnCls}
        style={btnStyle}
      >
        <Rows3 className="w-3 h-3" />
        <span>+ Row Below</span>
      </button>
      <button
        type="button"
        onClick={() => editor.chain().focus().deleteRow().run()}
        className={btnCls}
        style={btnStyle}
      >
        <span>Del Row</span>
      </button>

      <span className="w-px h-4 mx-0.5 shrink-0" style={{ backgroundColor: 'var(--border-subtle)' }} />

      <button
        type="button"
        onClick={() => editor.chain().focus().addColumnBefore().run()}
        className={btnCls}
        style={btnStyle}
      >
        <Plus className="w-3 h-3" />
        <span>Col Left</span>
      </button>
      <button
        type="button"
        onClick={() => editor.chain().focus().addColumnAfter().run()}
        className={btnCls}
        style={btnStyle}
      >
        <Columns3 className="w-3 h-3" />
        <span>+ Col Right</span>
      </button>
      <button
        type="button"
        onClick={() => editor.chain().focus().deleteColumn().run()}
        className={btnCls}
        style={btnStyle}
      >
        <span>Del Col</span>
      </button>

      <span className="w-px h-4 mx-0.5 shrink-0" style={{ backgroundColor: 'var(--border-subtle)' }} />

      <button
        type="button"
        onClick={() => editor.chain().focus().toggleHeaderRow().run()}
        className={btnCls}
        style={btnStyle}
      >
        <span>Header Row</span>
      </button>
      <button
        type="button"
        onClick={() => editor.chain().focus().mergeOrSplit().run()}
        className={btnCls}
        style={btnStyle}
      >
        <span>Merge / Split</span>
      </button>

      <button
        type="button"
        onClick={() => editor.chain().focus().deleteTable().run()}
        className={`${btnCls} ml-auto`}
        style={{
          ...btnStyle,
          borderColor: 'var(--danger)',
          color: 'var(--danger)',
        }}
      >
        <Trash2 className="w-3 h-3" />
        <span>Delete Table</span>
      </button>
    </div>
  );
};

/* ============================================================================
 * 4. CONTEXTUAL IMAGE TOOLS BAR (Visible only when an image is selected)
 * ========================================================================== */

interface ImageContextBarProps {
  editor: Editor;
  width: number;
  align: ImageAlign;
}

export const ImageContextBar: React.FC<ImageContextBarProps> = ({ editor, width, align }) => {
  const updateImageAttrs = (patch: Partial<{ width: number; align: ImageAlign }>) => {
    editor.chain().focus().updateAttributes('image', patch).run();
  };

  return (
    <div
      role="region"
      aria-label="Image formatting controls"
      className="no-print flex items-center gap-2 px-4 py-1.5 border-b overflow-x-auto shrink-0 text-xs"
      style={{
        backgroundColor: 'var(--bg-elevated)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <span
        className="inline-flex items-center gap-1 font-semibold shrink-0"
        style={{ color: 'var(--accent)' }}
      >
        <ImageIcon className="w-3.5 h-3.5" />
        <span>Image</span>
      </span>

      <div className="flex items-center gap-1" role="group" aria-label="Image width">
        {[25, 50, 75, 100].map((pct) => {
          const active = Math.abs(width - pct) <= 5;
          return (
            <button
              key={pct}
              type="button"
              onClick={() => updateImageAttrs({ width: pct })}
              className="px-2 py-1 rounded border font-mono text-[11px] cursor-pointer"
              style={{
                backgroundColor: active ? 'var(--accent)' : 'var(--bg-sheet)',
                color: active ? 'var(--accent-fg)' : 'var(--text-secondary)',
                borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
              }}
            >
              {pct}%
            </button>
          );
        })}
      </div>

      <span className="w-px h-4 shrink-0" style={{ backgroundColor: 'var(--border-subtle)' }} />

      <div className="flex items-center gap-1" role="group" aria-label="Image alignment">
        {(
          [
            { id: 'left', label: 'Align image left', icon: AlignLeft },
            { id: 'center', label: 'Center image', icon: AlignCenter },
            { id: 'right', label: 'Align image right', icon: AlignRight },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const active = align === id;
          return (
            <button
              key={id}
              type="button"
              aria-label={label}
              onClick={() => updateImageAttrs({ align: id })}
              className="inline-flex items-center justify-center w-7 h-7 rounded border cursor-pointer"
              style={{
                backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-sheet)',
                color: active ? 'var(--accent)' : 'var(--text-secondary)',
                borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
              }}
            >
              <Icon className="w-3.5 h-3.5" />
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => editor.chain().focus().deleteSelection().run()}
        className="ml-auto inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border cursor-pointer"
        style={{
          backgroundColor: 'var(--bg-sheet)',
          borderColor: 'var(--danger)',
          color: 'var(--danger)',
        }}
      >
        <Trash2 className="w-3 h-3" />
        <span>Remove Image</span>
      </button>
    </div>
  );
};
