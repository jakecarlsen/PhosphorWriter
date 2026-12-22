import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Download,
  FileCode,
  FileText,
  HardDrive,
  Loader2,
  Printer,
  X,
} from 'lucide-react';
import {
  EXPORT_FORMATS,
  sanitizeFilename,
  type ExportFormat,
} from '../utils/documentExport';

interface ExportSaveModalProps {
  isOpen: boolean;
  documentTitle: string;
  wordCount: number;
  linkedFileName: string | null;
  hasDirectDiskLink?: boolean;
  onExport: (format: ExportFormat, customFilename: string) => Promise<void>;
  onClose: () => void;
}

const FORMAT_ICONS: Record<ExportFormat, React.ComponentType<{ className?: string }>> = {
  docx: FileText,
  odt: FileText,
  pdf: Printer,
  epub: BookOpen,
  md: FileCode,
};

export const ExportSaveModal: React.FC<ExportSaveModalProps> = ({
  isOpen,
  documentTitle,
  wordCount,
  linkedFileName,
  hasDirectDiskLink = false,
  onExport,
  onClose,
}) => {
  const [selectedFormat, setSelectedFormat] = useState<ExportFormat>('docx');
  const [filename, setFilename] = useState<string>(() => sanitizeFilename(documentTitle));
  const [exporting, setExporting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setFilename(sanitizeFilename(documentTitle));
      setError(null);
      setExporting(false);
    }
  }, [isOpen, documentTitle]);

  if (!isOpen) return null;

  const activeMeta =
    EXPORT_FORMATS.find((f) => f.id === selectedFormat) ?? EXPORT_FORMATS[0];
  const resolvedBase = sanitizeFilename(filename || documentTitle);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (exporting) return;
    setExporting(true);
    setError(null);
    try {
      await onExport(selectedFormat, resolvedBase);
      onClose();
    } catch (err) {
      // Ignore AbortError when user cancels native file picker dialog
      if (err instanceof DOMException && err.name === 'AbortError') {
        setExporting(false);
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to export document.');
      setExporting(false);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Save As and Export Document"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[88vh] flex flex-col rounded-md border overflow-hidden shadow-2xl"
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
          <div>
            <h2
              className="text-base font-bold"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Save As &amp; Export
            </h2>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              100% offline export · {wordCount.toLocaleString()} words
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close save as dialog"
            className="inline-flex items-center justify-center w-8 h-8 rounded cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Local Auto-Save Status Info */}
          <div
            className="flex items-start gap-2.5 p-3 rounded border"
            style={{
              backgroundColor: 'var(--bg-sheet)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <HardDrive className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--accent)' }} />
            <div className="space-y-0.5 leading-relaxed">
              <p className="font-medium" style={{ color: 'var(--text-primary)' }}>
                {linkedFileName && hasDirectDiskLink
                  ? `Linked to source file: ${linkedFileName}`
                  : 'Auto-saved in app storage (IndexedDB)'}
              </p>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {linkedFileName && hasDirectDiskLink
                  ? 'Pressing Save (Cmd/Ctrl+S) overwrites this source file directly on disk. Use Save As below to save a copy or switch formats.'
                  : 'Edits are backed up inside the app automatically. Save as Word (.docx), LibreOffice (.odt), or Markdown (.md) below to link a disk file for direct Cmd/Ctrl+S saving.'}
              </p>
            </div>
          </div>

          {/* Filename Input */}
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
              File Name
            </span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={filename}
                onChange={(e) => setFilename(e.target.value)}
                placeholder="My Novel"
                className="flex-1 h-9 px-3 rounded border text-xs"
                style={{
                  backgroundColor: 'var(--bg-sheet)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
              <span
                className="px-2.5 h-9 inline-flex items-center rounded border font-mono text-xs shrink-0"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--accent)',
                }}
              >
                {activeMeta.extension}
              </span>
            </div>
          </label>

          {/* Format Selection Grid */}
          <div className="space-y-1.5">
            <span className="font-medium block" style={{ color: 'var(--text-secondary)' }}>
              Choose File Format
            </span>
            <div className="grid grid-cols-1 gap-2" role="radiogroup" aria-label="Export file format">
              {EXPORT_FORMATS.map((fmt) => {
                const Icon = FORMAT_ICONS[fmt.id];
                const selected = selectedFormat === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setSelectedFormat(fmt.id)}
                    className="flex items-start gap-3 p-3 rounded border text-left transition-colors cursor-pointer focus-visible:outline-2"
                    style={{
                      backgroundColor: selected ? 'var(--accent-soft)' : 'var(--bg-sheet)',
                      borderColor: selected ? 'var(--accent)' : 'var(--border-subtle)',
                      outlineColor: 'var(--accent)',
                    }}
                  >
                    <div
                      className="w-8 h-8 rounded flex items-center justify-center shrink-0 mt-0.5"
                      style={{
                        backgroundColor: selected ? 'var(--accent)' : 'var(--bg-surface)',
                        color: selected ? 'var(--accent-fg)' : 'var(--text-secondary)',
                      }}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="font-semibold"
                          style={{ color: selected ? 'var(--accent)' : 'var(--text-primary)' }}
                        >
                          {fmt.label}
                        </span>
                        <span
                          className="font-mono text-[10px] uppercase tracking-wider shrink-0"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {fmt.extension}
                        </span>
                      </div>
                      <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                        {fmt.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <p role="alert" className="text-xs" style={{ color: 'var(--danger)' }}>
              {error}
            </p>
          )}

          {/* Footer Buttons */}
          <div
            className="flex items-center justify-between gap-3 pt-3 border-t"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <span className="font-mono text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
              {resolvedBase}
              {activeMeta.extension}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                disabled={exporting}
                className="px-3 py-1.5 text-xs rounded border cursor-pointer disabled:opacity-50"
                style={{
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={exporting}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                {exporting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Building {activeMeta.extension}...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    <span>Save {activeMeta.extension.toUpperCase()}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
