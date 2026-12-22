import React, { useRef } from 'react';
import {
  Check,
  Download,
  PanelLeft,
  Plus,
  Printer,
  Save,
  Settings,
  Upload,
  X,
} from 'lucide-react';
import type { WriterDocument } from '../types/editor';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  documents: WriterDocument[];
  activeDocId: string;
  outlineOpen: boolean;
  saveStatus: 'idle' | 'saving' | 'saved';
  linkedFileName?: string | null;
  onToggleOutline: () => void;
  onSelectDoc: (id: string) => void;
  onCreateDoc: () => void;
  onCloseDoc: (id: string) => void;
  onImportFile: (file: File) => void;
  onSaveDocument: () => void;
  onOpenExportModal: () => void;
  onPrint: () => void;
  onOpenSettings: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  documents,
  activeDocId,
  outlineOpen,
  saveStatus,
  linkedFileName,
  onToggleOutline,
  onSelectDoc,
  onCreateDoc,
  onCloseDoc,
  onImportFile,
  onSaveDocument,
  onOpenExportModal,
  onPrint,
  onOpenSettings,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportFile(file);
      e.target.value = '';
    }
  };

  return (
    <header
      className="no-print flex items-center justify-between gap-3 border-b px-3 sm:px-4 h-12 shrink-0 select-none"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Zone 1: Brand + Outline Toggle */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onToggleOutline}
          aria-label={outlineOpen ? 'Hide document outline' : 'Show document outline'}
          aria-expanded={outlineOpen}
          className="inline-flex items-center justify-center w-8 h-8 rounded transition-colors cursor-pointer focus-visible:outline-2"
          style={{
            color: outlineOpen ? 'var(--accent)' : 'var(--text-secondary)',
            backgroundColor: outlineOpen ? 'var(--accent-soft)' : 'transparent',
            outlineColor: 'var(--accent)',
          }}
        >
          <PanelLeft className="w-4 h-4" />
        </button>
        <span
          className="text-sm sm:text-base font-bold tracking-tight whitespace-nowrap shrink-0 pw-crt-text"
          style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}
        >
          PhosphorWrite
        </span>
      </div>

      {/* Zone 2: Document Tabs Panel */}
      <div
        role="tablist"
        aria-label="Open documents"
        className="flex items-center gap-1 overflow-x-auto min-w-0 flex-1 max-w-3xl px-1"
      >
        {documents.map((doc) => {
          const active = doc.id === activeDocId;
          return (
            <div
              key={doc.id}
              className="group flex items-center rounded border transition-colors shrink-0 max-w-[200px]"
              style={{
                backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                borderColor: active ? 'var(--border-strong)' : 'transparent',
              }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectDoc(doc.id)}
                className="px-2.5 py-1.5 text-xs font-medium truncate max-w-[164px] cursor-pointer whitespace-nowrap focus-visible:outline-2"
                style={{
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  outlineColor: 'var(--accent)',
                }}
                title={doc.title}
              >
                {doc.title || 'Untitled Document'}
              </button>
              {documents.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseDoc(doc.id);
                  }}
                  aria-label={`Close ${doc.title || 'Untitled Document'}`}
                  className="pr-1.5 pl-0.5 py-1 opacity-60 hover:opacity-100 cursor-pointer focus-visible:outline-2"
                  style={{ color: 'var(--text-muted)', outlineColor: 'var(--accent)' }}
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          onClick={onCreateDoc}
          aria-label="New document tab"
          title="New document"
          className="inline-flex items-center justify-center w-7 h-7 rounded transition-colors shrink-0 cursor-pointer focus-visible:outline-2"
          style={{
            color: 'var(--text-secondary)',
            outlineColor: 'var(--accent)',
          }}
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {/* Zone 3: File & Settings Actions */}
      <div className="flex items-center gap-1 shrink-0">
        <input
          ref={fileInputRef}
          type="file"
          accept=".docx,.odt,.md,.markdown,.txt,.html,.htm"
          onChange={handleFileChange}
          className="hidden"
          aria-hidden="true"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          aria-label="Import document"
          title="Import Word (.docx), LibreOffice (.odt), Markdown, Text, or HTML"
          className="hidden sm:inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2"
          style={{ color: 'var(--text-secondary)', outlineColor: 'var(--accent)' }}
        >
          <Upload className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Import</span>
        </button>
        <button
          type="button"
          onClick={onSaveDocument}
          aria-label="Save document"
          title={
            linkedFileName
              ? `Save to ${linkedFileName} & local storage (Ctrl/Cmd+S)`
              : 'Save manuscript to local storage (Ctrl/Cmd+S)'
          }
          className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2"
          style={{
            color: saveStatus === 'saved' ? 'var(--accent)' : 'var(--text-secondary)',
            backgroundColor: saveStatus === 'saved' ? 'var(--accent-soft)' : 'transparent',
            outlineColor: 'var(--accent)',
          }}
        >
          {saveStatus === 'saved' ? (
            <Check className="w-3.5 h-3.5" />
          ) : (
            <Save className="w-3.5 h-3.5" />
          )}
          <span className="hidden md:inline">
            {saveStatus === 'saved' ? 'Saved' : 'Save'}
          </span>
        </button>
        <button
          type="button"
          onClick={onOpenExportModal}
          aria-label="Save As or Export document"
          title="Save As / Export as Word (.docx), LibreOffice (.odt), PDF, EPUB, or Markdown (Ctrl/Cmd+Shift+S)"
          className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2"
          style={{ color: 'var(--text-secondary)', outlineColor: 'var(--accent)' }}
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Save As</span>
        </button>
        <button
          type="button"
          onClick={onPrint}
          aria-label="Print document"
          title="Print (Ctrl/Cmd+P)"
          className="hidden sm:inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2"
          style={{ color: 'var(--text-secondary)', outlineColor: 'var(--accent)' }}
        >
          <Printer className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Print</span>
        </button>
        <PWAInstallButton variant="topbar" />
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="AI model settings and build guide"
          title="AI Models, Shortcuts & Desktop Build Guide"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2"
          style={{
            color: 'var(--text-primary)',
            borderColor: 'var(--border-strong)',
            backgroundColor: 'var(--bg-elevated)',
            outlineColor: 'var(--accent)',
          }}
        >
          <Settings className="w-3.5 h-3.5" />
          <span className="hidden md:inline">AI &amp; Setup</span>
        </button>
      </div>
    </header>
  );
};
