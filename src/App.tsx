import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import Placeholder from '@tiptap/extension-placeholder';
import Highlight from '@tiptap/extension-highlight';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import { ChevronDown, ChevronUp, Link as LinkIcon, Replace, X } from 'lucide-react';
import type {
  AiSettings,
  CommentCategory,
  CommentSortMode,
  CommentStatusFilter,
  DetachablePanelId,
  DocumentComment,
  EditorFontChoice,
  FlatHeading,
  HeadingLevel,
  LeftRailMode,
  LineSpacingConfig,
  PageSetupConfig,
  ParagraphIndentConfig,
  PrintCommentsMode,
  ProofreadWindowSelection,
  ProseMirrorIssueRange,
  RewriteResult,
  StoryNote,
  StoryNoteCategory,
  ThemeMode,
  WriterDocument,
} from './types/editor';
import { DEFAULT_DOCUMENTS } from './data/seedDocuments';
import {
  buildOutlineTree,
  computeEditPassNextStart,
  computeMetrics,
  findActiveHeadingId,
  findBlockIndexAtPos,
  htmlToMarkdown,
  markdownToHtml,
  mergeWindowIssues,
  pickNextIssueIdAfterResolve,
  remapIssuesAfterReplacement,
  sanitizeHtmlForEditor,
  selectEditPassWindow,
  selectLookbackWindow,
} from './utils/documentLogic';
import {
  EXPORT_FORMATS,
  buildExportPayload,
  parseDocxBytesToHtml,
  parseOdtBytesToHtml,
  type ExportFormat,
} from './utils/documentExport';
import {
  deleteFileHandleFromIndexedDb,
  loadDocumentsFromIndexedDb,
  loadFileHandleFromIndexedDb,
  loadStoryNotesFromIndexedDb,
  saveDocumentsToIndexedDb,
  saveFileHandleToIndexedDb,
  saveStoryNotesToIndexedDb,
} from './utils/novelStorage';
import {
  getDisplayFileName,
  inferEditableFormatFromName,
  isEditableExportFormat,
  openDocumentFromDisk,
  printCurrentDocument,
  saveDocumentAsToDisk,
  writeBytesToSourceDiskFile,
  type FileSystemFileHandleLike,
  type LinkedSourceTarget,
} from './utils/nativeFileBridge';
import {
  areIssueListsEqual,
  extractTextBlocks,
  extractTextWithPosMap,
  mapRawIssuesToWindowProseMirror,
  ProofreadDecorations,
  proofreadPluginKey,
} from './extensions/proofreadPlugin';
import { ParagraphIndent } from './extensions/paragraphIndent';
import { ExtendedHeading } from './extensions/extendedHeading';
import { LineSpacing } from './extensions/lineSpacing';
import { TextBlockStyle } from './extensions/textBlockStyle';
import { PageBreak } from './extensions/pageBreak';
import { PaginationDecorations, paginationPluginKey } from './extensions/paginationPlugin';
import {
  ResizableImage,
  readImageFileAsDataUrl,
  type ImageAlign,
} from './extensions/resizableImage';
import {
  DEFAULT_PARAGRAPH_INDENT,
  hasNonZeroIndent,
  normalizeParagraphIndent,
} from './utils/indentLogic';
import {
  DEFAULT_LINE_SPACING,
  clampHeadingLevel,
  normalizeLineSpacing,
} from './utils/spacingLogic';
import {
  DEFAULT_PAGE_SETUP,
  PAGE_SIZE_SPECS,
  buildDynamicPrintCss,
  formatMarginSummary,
  getPageLayoutPx,
  normalizePageSetup,
} from './utils/pageSetupLogic';
import {
  computeMarginAwarePagination,
  estimatePaginationForSetup,
  getPageNumberForCursor,
  normalizeExternalPageBreaksHtml,
  type EstimatedDocBlock,
  type FlowMeasuredBlock,
  type PaginationPlan,
} from './utils/paginationLogic';
import { isTauriRuntime, proofreadText, rewriteText } from './services/aiService';
import {
  closeNativeDetachedPanel,
  openNativeDetachedPanel,
} from './services/embeddedAiService';
import { extractModelDisplayNameFromPath } from './utils/localModelCatalog';
import { DEFAULT_STORY_NOTES } from './utils/storyNotesLogic';
import {
  STORY_NOTES_STORAGE_KEY,
  postPanelSyncMessage,
  savePanelSnapshotToStorage,
  subscribePanelSync,
} from './utils/panelSync';
import { TopBar } from './components/TopBar';
import { FormatToolbar } from './components/FormatToolbar';
import { LeftWorkspaceRail } from './components/LeftWorkspaceRail';
import { OutlinePaneContent } from './components/OutlinePaneContent';
import { StoryNotesPanel } from './components/StoryNotesPanel';
import { FloatingPanelWindow } from './components/FloatingPanelWindow';
import {
  cancelModelDownloadJob,
  dismissModelDownloadJob,
  getModelDownloadJobsSnapshot,
  onEmbeddedModelInstalled,
  retryModelDownloadJob,
  startOllamaModelPull,
  subscribeModelDownloads,
} from './services/modelDownloadManager';
import { StatusBar, type SaveFeedbackNotice } from './components/StatusBar';
import { ModelDownloadBar } from './components/ModelDownloadBar';
import { RewritePromptBar, SideBySideRevisionPane } from './components/RewriteStudio';
import { EditPassBar } from './components/EditPassBar';
import { IssuePopover } from './components/IssuePopover';
import { SettingsModal } from './components/SettingsModal';
import { ExportSaveModal } from './components/ExportSaveModal';
import { IndentationModal, type IndentApplyScope } from './components/IndentationModal';
import type { SpacingApplyScope } from './components/LineSpacingMenu';
import { PageSetupModal } from './components/PageSetupModal';
import { PageMarginRuler } from './components/PageMarginRuler';
import {
  CommentDecorations,
  CommentMark,
  commentPluginKey,
  extractCommentAnchors,
} from './extensions/commentMark';
import {
  enrichCommentsWithPositions,
  filterAndSortComments,
  formatCommentReferenceTag,
  getCommentCategoryMeta,
  selectCommentsForPrint,
  truncateQuotedExcerpt,
  type CommentAnchorPosition,
  type EnrichedDocumentComment,
} from './utils/commentsLogic';
import { CommentsSidebar, type ComposerDraftContext } from './components/CommentsSidebar';
import { PrintOptionsModal, type PrintJobOptions } from './components/PrintOptionsModal';
import {
  ImageContextBar,
  InsertImageModal,
  InsertTableModal,
  TableContextBar,
} from './components/InsertMediaModals';
import { getKeyclickKind, playTerminalKeyclick } from './utils/retroAudio';

const STORAGE_DOCS_KEY = 'phosphorwrite_docs_v1';
const STORAGE_PREFS_KEY = 'phosphorwrite_prefs_v1';

const DEFAULT_AI_SETTINGS: AiSettings = {
  provider: 'cloud',
  ollamaBaseUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'gemma4:e4b',
  ollamaRewriteModel: 'gemma4:12b',
  autoUnloadOnModelSwap: true,
  embeddedServerPort: 11435,
  embeddedProofreadModelPath: '',
  embeddedRewriteModelPath: '',
  cloudModel: 'gemini-helium',
  autoCheckDelayMs: 2500,
  crtScanlines: true,
  crtBloom: true,
  crtVignette: true,
  crtKeyclicks: false,
  lookbackParagraphs: 3,
  editPassAheadParagraphs: 4,
  maxWindowChars: 3000,
};

function loadInitialDocuments(): WriterDocument[] {
  try {
    const raw = localStorage.getItem(STORAGE_DOCS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as WriterDocument[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // fallback to defaults
  }
  return DEFAULT_DOCUMENTS;
}

function loadInitialStoryNotes(): StoryNote[] {
  try {
    const raw = localStorage.getItem(STORY_NOTES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StoryNote[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // fallback to defaults
  }
  return DEFAULT_STORY_NOTES;
}

function getDefaultLeftRailMode(): LeftRailMode {
  if (typeof window !== 'undefined' && window.innerWidth >= 1280 && window.innerHeight >= 760) {
    return 'stacked';
  }
  return 'outline';
}

interface StoredPrefs {
  theme: ThemeMode;
  fontChoice: EditorFontChoice;
  printLayout: boolean;
  proofreadEnabled: boolean;
  leftRailMode?: LeftRailMode;
  aiSettings: AiSettings;
}

function loadInitialPrefs(): StoredPrefs {
  const inTauri = isTauriRuntime();
  const runtimeDefaults: AiSettings = {
    ...DEFAULT_AI_SETTINGS,
    provider: inTauri ? 'ollama' : 'cloud',
  };

  try {
    const raw = localStorage.getItem(STORAGE_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
      const mergedAi: AiSettings = {
        ...runtimeDefaults,
        ...(parsed.aiSettings ?? {}),
      };
      // Standalone Tauri app has no Express /api/ai/* backend — keep local provider active
      if (inTauri && mergedAi.provider === 'cloud') {
        mergedAi.provider = 'ollama';
      }
      return {
        theme: parsed.theme ?? 'amber',
        fontChoice: parsed.fontChoice ?? 'mono',
        printLayout: Boolean(parsed.printLayout),
        proofreadEnabled: parsed.proofreadEnabled ?? true,
        leftRailMode: parsed.leftRailMode ?? getDefaultLeftRailMode(),
        aiSettings: mergedAi,
      };
    }
  } catch {
    // fallback to defaults
  }
  return {
    theme: 'amber',
    fontChoice: 'mono',
    printLayout: false,
    proofreadEnabled: true,
    leftRailMode: getDefaultLeftRailMode(),
    aiSettings: runtimeDefaults,
  };
}

export default function App() {
  const initialPrefs = useMemo(() => loadInitialPrefs(), []);
  const initialDocs = useMemo(() => loadInitialDocuments(), []);
  const initialStoryNotes = useMemo(() => loadInitialStoryNotes(), []);

  const [documents, setDocuments] = useState<WriterDocument[]>(initialDocs);
  const [storyNotes, setStoryNotes] = useState<StoryNote[]>(initialStoryNotes);
  const [activeDocId, setActiveDocId] = useState<string>(initialDocs[0].id);
  const [theme, setTheme] = useState<ThemeMode>(initialPrefs.theme);
  const [fontChoice, setFontChoice] = useState<EditorFontChoice>(initialPrefs.fontChoice);
  const [printLayout, setPrintLayout] = useState<boolean>(initialPrefs.printLayout);
  const [focusMode, setFocusMode] = useState<boolean>(false);
  const [outlineOpen, setOutlineOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 900 : true
  );
  const [leftRailMode, setLeftRailMode] = useState<LeftRailMode>(
    initialPrefs.leftRailMode ?? getDefaultLeftRailMode()
  );
  const [detachedPanels, setDetachedPanels] = useState<Record<DetachablePanelId, boolean>>({
    outline: false,
    'story-notes': false,
    comments: false,
  });
  const [floatingPanels, setFloatingPanels] = useState<Record<DetachablePanelId, boolean>>({
    outline: false,
    'story-notes': false,
    comments: false,
  });
  const [floatingFocusOrder, setFloatingFocusOrder] = useState<DetachablePanelId[]>([]);
  const [proofreadEnabled, setProofreadEnabled] = useState<boolean>(initialPrefs.proofreadEnabled);
  const [aiSettings, setAiSettings] = useState<AiSettings>(initialPrefs.aiSettings);

  // Persistent background AI model download jobs (survives closing AI & Setup modal)
  const modelDownloadJobs = useSyncExternalStore(
    subscribeModelDownloads,
    getModelDownloadJobsSnapshot,
    getModelDownloadJobsSnapshot
  );

  useEffect(() => {
    return onEmbeddedModelInstalled((installed, entry) => {
      setAiSettings((prev) => {
        const prevMeta = (prev.embeddedModelsMetadata ?? []).filter(
          (m) => m.filePath !== installed.filePath
        );
        return {
          ...prev,
          embeddedModelsMetadata: [installed, ...prevMeta],
          ...(entry.slot === 'proofread' && !prev.embeddedProofreadModelPath
            ? { embeddedProofreadModelPath: installed.filePath }
            : {}),
          ...(entry.slot === 'rewrite' && !prev.embeddedRewriteModelPath
            ? { embeddedRewriteModelPath: installed.filePath }
            : {}),
        };
      });
    });
  }, []);

  const handlePullModelViaOllamaFromBar = useCallback(
    (ollamaTag: string, dismissJobId: string) => {
      dismissModelDownloadJob(dismissJobId);
      const isRewriteTag = /12b|26b|27b|14b/i.test(ollamaTag);
      const baseUrl = aiSettingsRef.current.ollamaBaseUrl;
      setAiSettings((prev) => ({
        ...prev,
        provider: 'ollama',
        ...(isRewriteTag ? { ollamaRewriteModel: ollamaTag } : { ollamaModel: ollamaTag }),
      }));
      startOllamaModelPull(baseUrl, ollamaTag);
    },
    []
  );

  // Rewrite permission is strictly OFF by default
  const [rewriteAllowed, setRewriteAllowed] = useState<boolean>(false);
  const [rewritePrompt, setRewritePrompt] = useState<string>('');
  const [rewriteLoading, setRewriteLoading] = useState<boolean>(false);
  const [rewriteStatusMessage, setRewriteStatusMessage] = useState<string | null>(null);
  const [rewriteError, setRewriteError] = useState<string | null>(null);
  const [rewriteResult, setRewriteResult] = useState<RewriteResult | null>(null);
  const [rewriteSelectionRange, setRewriteSelectionRange] = useState<{ from: number; to: number } | null>(null);
  const [copiedRevision, setCopiedRevision] = useState<boolean>(false);

  // Save & Multi-Format Export state
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [saveFeedback, setSaveFeedback] = useState<SaveFeedbackNotice | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false);
  const [webHandleLinkedDocIds, setWebHandleLinkedDocIds] = useState<Record<string, boolean>>({});

  // Live outline, metrics, and windowed proofread state
  const [flatHeadings, setFlatHeadings] = useState<FlatHeading[]>([]);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const [plainText, setPlainText] = useState<string>('');
  const [hasSelection, setHasSelection] = useState<boolean>(false);
  const [issues, setIssues] = useState<ProseMirrorIssueRange[]>([]);
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [proofreadStatus, setProofreadStatus] = useState<'idle' | 'checking' | 'error'>('idle');
  const [proofreadError, setProofreadError] = useState<string | null>(null);

  // Long Editing Pass mode (cursor-anchored rolling forward window for novel-length manuscripts)
  const [editPassActive, setEditPassActive] = useState<boolean>(false);
  const [editPassAutoFollow, setEditPassAutoFollow] = useState<boolean>(true);
  const [editPassWindow, setEditPassWindow] = useState<ProofreadWindowSelection | null>(null);

  // Find & Replace, Link Dialog, Settings Modal
  const [findOpen, setFindOpen] = useState<boolean>(false);
  const [findQuery, setFindQuery] = useState<string>('');
  const [replaceQuery, setReplaceQuery] = useState<string>('');
  const [findMatchIdx, setFindMatchIdx] = useState<number>(0);

  const [linkBarOpen, setLinkBarOpen] = useState<boolean>(false);
  const [linkUrlInput, setLinkUrlInput] = useState<string>('');
  const [indentModalOpen, setIndentModalOpen] = useState<boolean>(false);
  const [pageSetupModalOpen, setPageSetupModalOpen] = useState<boolean>(false);
  const [insertImageModalOpen, setInsertImageModalOpen] = useState<boolean>(false);
  const [insertTableModalOpen, setInsertTableModalOpen] = useState<boolean>(false);
  const [isTableSelected, setIsTableSelected] = useState<boolean>(false);
  const [selectedImageMeta, setSelectedImageMeta] = useState<{ width: number; align: ImageAlign } | null>(null);
  const [activeParagraphIndent, setActiveParagraphIndent] =
    useState<ParagraphIndentConfig>(DEFAULT_PARAGRAPH_INDENT);
  const [activeLineSpacing, setActiveLineSpacing] =
    useState<LineSpacingConfig>(DEFAULT_LINE_SPACING);

  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<'ai' | 'shortcuts' | 'desktop'>('ai');

  // Author Notes & Comments state (color-coded + CRT 84 monochrome visual clues + printable)
  const [commentsOpen, setCommentsOpen] = useState<boolean>(false);
  const [commentAnchors, setCommentAnchors] = useState<CommentAnchorPosition[]>([]);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [commentSearch, setCommentSearch] = useState<string>('');
  const [commentStatusFilter, setCommentStatusFilter] = useState<CommentStatusFilter>('open');
  const [commentCategoryFilter, setCommentCategoryFilter] = useState<CommentCategory | 'all'>('all');
  const [commentSortMode, setCommentSortMode] = useState<CommentSortMode>('doc-order');
  const [commentComposerOpen, setCommentComposerOpen] = useState<boolean>(false);
  const [commentComposerContext, setCommentComposerContext] =
    useState<ComposerDraftContext | null>(null);
  const pendingCommentRangeRef = useRef<{ from: number; to: number } | null>(null);

  // Print Options Modal & Active Print-With-Comments State
  const [printModalOpen, setPrintModalOpen] = useState<boolean>(false);
  const [printModalInitialMode, setPrintModalInitialMode] = useState<PrintCommentsMode>('none');
  const [activePrintJob, setActivePrintJob] = useState<PrintJobOptions | null>(null);

  const activeDoc = useMemo(
    () => documents.find((d) => d.id === activeDocId) ?? documents[0],
    [documents, activeDocId]
  );

  const activePageSetup = useMemo(
    () => normalizePageSetup(activeDoc.pageSetup ?? DEFAULT_PAGE_SETUP),
    [activeDoc.pageSetup]
  );

  const activePageLayoutPx = useMemo(
    () => getPageLayoutPx(activePageSetup),
    [activePageSetup]
  );

  // Refs to avoid stale closures inside TipTap callbacks and debounced timers
  const activeDocIdRef = useRef(activeDocId);
  activeDocIdRef.current = activeDocId;
  const documentsRef = useRef(documents);
  documentsRef.current = documents;
  const proofreadEnabledRef = useRef(proofreadEnabled);
  proofreadEnabledRef.current = proofreadEnabled;
  const proofreadStatusRef = useRef(proofreadStatus);
  proofreadStatusRef.current = proofreadStatus;
  const issuesRef = useRef(issues);
  issuesRef.current = issues;
  const rewriteLoadingRef = useRef(rewriteLoading);
  rewriteLoadingRef.current = rewriteLoading;
  const aiSettingsRef = useRef(aiSettings);
  aiSettingsRef.current = aiSettings;
  const editPassActiveRef = useRef(editPassActive);
  editPassActiveRef.current = editPassActive;
  const editPassAutoFollowRef = useRef(editPassAutoFollow);
  editPassAutoFollowRef.current = editPassAutoFollow;
  const editPassWindowRef = useRef<ProofreadWindowSelection | null>(editPassWindow);
  editPassWindowRef.current = editPassWindow;
  const runEditPassAtBlockRef = useRef<(startIndex: number, scrollIntoView?: boolean) => void>(() => {});
  const dismissedKeysRef = useRef<Set<string>>(new Set());
  const proofreadTimerRef = useRef<number | null>(null);
  const editPassFollowTimerRef = useRef<number | null>(null);
  const saveIndicatorTimerRef = useRef<number | null>(null);
  const saveFeedbackTimerRef = useRef<number | null>(null);
  const fallbackFileInputRef = useRef<HTMLInputElement | null>(null);
  const proofreadReqIdRef = useRef<number>(0);
  const isSwitchingDocRef = useRef<boolean>(false);
  const isApplyingIssueRef = useRef<boolean>(false);
  const idbHydratedRef = useRef<boolean>(false);
  const linkedFileHandlesRef = useRef<Map<string, FileSystemFileHandleLike>>(new Map());

  const [crtWarmupPulse, setCrtWarmupPulse] = useState<boolean>(false);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const editorHostRef = useRef<HTMLDivElement | null>(null);
  const lastDispatchedPlanRef = useRef<PaginationPlan | null>(null);
  const [paginationPlan, setPaginationPlan] = useState<PaginationPlan | null>(null);
  const [pagelessPageMetrics, setPagelessPageMetrics] = useState<{
    totalPages: number;
    currentPage: number;
    manualBreakCount: number;
  }>({ totalPages: 1, currentPage: 1, manualBreakCount: 0 });
  const [cursorPos, setCursorPos] = useState<number>(0);
  const themeRef = useRef<ThemeMode>(theme);
  themeRef.current = theme;
  const prevThemeRef = useRef<ThemeMode>(theme);

  // Apply visual theme and CRT comfort attributes on <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute(
      'data-scanlines',
      aiSettings.crtScanlines ? 'true' : 'false'
    );
    document.documentElement.setAttribute(
      'data-crt-bloom',
      aiSettings.crtBloom ? 'true' : 'false'
    );
    document.documentElement.setAttribute(
      'data-crt-vignette',
      aiSettings.crtVignette ? 'true' : 'false'
    );

    if (theme === 'amber84' && prevThemeRef.current !== 'amber84') {
      setCrtWarmupPulse(true);
      const t = window.setTimeout(() => setCrtWarmupPulse(false), 400);
      prevThemeRef.current = theme;
      return () => window.clearTimeout(t);
    }
    prevThemeRef.current = theme;
  }, [theme, aiSettings.crtScanlines, aiSettings.crtBloom, aiSettings.crtVignette]);

  // Keep dynamic @media print @page rule synced with the active document's paper size & margins
  useEffect(() => {
    const styleId = 'pw-dynamic-print-page';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = buildDynamicPrintCss(activePageSetup);
  }, [activePageSetup]);

  // Persist documents continuously to IndexedDB (300+ page safe) and best-effort localStorage
  useEffect(() => {
    void saveDocumentsToIndexedDb(documents);
    try {
      localStorage.setItem(STORAGE_DOCS_KEY, JSON.stringify(documents));
    } catch {
      // IndexedDB handles large manuscripts beyond localStorage's ~5MB quota
    }
  }, [documents]);

  // Persist Scrivener-style project notes to IndexedDB + localStorage
  useEffect(() => {
    void saveStoryNotesToIndexedDb(storyNotes);
    try {
      localStorage.setItem(STORY_NOTES_STORAGE_KEY, JSON.stringify(storyNotes));
    } catch {
      // IndexedDB preserves large project binders
    }
  }, [storyNotes]);

  // Hydrate Story Notes from IndexedDB on startup if saved
  useEffect(() => {
    let active = true;
    void loadStoryNotesFromIndexedDb().then((stored) => {
      if (!active || !stored) return;
      setStoryNotes(stored);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    try {
      const prefs: StoredPrefs = {
        theme,
        fontChoice,
        printLayout,
        proofreadEnabled,
        leftRailMode,
        aiSettings,
      };
      localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  }, [theme, fontChoice, printLayout, proofreadEnabled, leftRailMode, aiSettings]);

  const handleSelectIssueFromEditor = useCallback((issue: ProseMirrorIssueRange) => {
    setSelectedIssueId(issue.id);
  }, []);

  const handleSelectCommentFromEditor = useCallback((commentId: string) => {
    setActiveCommentId(commentId);
    setCommentsOpen(true);
  }, []);

  // Auto-collapse outline drawer when viewport narrows to mobile width
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth < 768) {
        setOutlineOpen(false);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
        link: {
          openOnClick: false,
          HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' },
        },
      }),
      ExtendedHeading,
      TextAlign.configure({
        types: ['heading', 'paragraph'],
      }),
      ParagraphIndent,
      LineSpacing,
      TextBlockStyle,
      PageBreak,
      Highlight,
      ResizableImage.configure({
        allowBase64: true,
        inline: false,
      }),
      Table.configure({
        resizable: true,
      }),
      TableRow,
      TableHeader,
      TableCell,
      Placeholder.configure({
        placeholder: 'Begin writing... Use Headings 1–8 and text styles to structure your document.',
      }),
      ProofreadDecorations.configure({
        onSelectIssue: handleSelectIssueFromEditor,
      }),
      CommentMark,
      CommentDecorations.configure({
        onSelectComment: handleSelectCommentFromEditor,
      }),
      PaginationDecorations,
    ],
    content: activeDoc.contentHtml,
    editorProps: {
      attributes: {
        class: 'pw-editor-content',
        spellcheck: 'false',
        'aria-label': 'Document editor',
      },
      transformPastedHTML: (html) => normalizeExternalPageBreaksHtml(html),
      handlePaste: (view, event) => {
        const items = Array.from(event.clipboardData?.items ?? []);
        const imageItem = items.find((item) => item.type.startsWith('image/'));
        if (!imageItem) return false;
        const file = imageItem.getAsFile();
        if (!file) return false;
        event.preventDefault();
        void readImageFileAsDataUrl(file).then((src) => {
          const nodeType = view.state.schema.nodes.image;
          if (!nodeType) return;
          const node = nodeType.create({ src, alt: 'Pasted image', width: 75, align: 'center' });
          view.dispatch(view.state.tr.replaceSelectionWith(node));
        });
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved) return false;
        const files = Array.from(event.dataTransfer?.files ?? []);
        const imageFile = files.find((f) => f.type.startsWith('image/'));
        if (!imageFile) return false;
        event.preventDefault();
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
        void readImageFileAsDataUrl(imageFile).then((src) => {
          const nodeType = view.state.schema.nodes.image;
          if (!nodeType) return;
          const node = nodeType.create({
            src,
            alt: imageFile.name.replace(/\.[^.]+$/, '') || 'Dropped image',
            width: 75,
            align: 'center',
          });
          const insertPos = coords?.pos ?? view.state.selection.from;
          view.dispatch(view.state.tr.insert(insertPos, node));
        });
        return true;
      },
      handleKeyDown: (_view, event) => {
        if (
          aiSettingsRef.current.crtKeyclicks &&
          (themeRef.current === 'amber84' || themeRef.current === 'amber')
        ) {
          const kind = getKeyclickKind(event.key, {
            ctrlKey: event.ctrlKey,
            metaKey: event.metaKey,
            altKey: event.altKey,
          });
          if (kind) {
            playTerminalKeyclick(kind);
          }
        }
        return false;
      },
    },
    onUpdate({ editor: ed }) {
      const html = ed.getHTML();
      const { text } = extractTextWithPosMap(ed.state.doc);
      setPlainText(text);

      // Extract headings for live nested outline
      const headings: FlatHeading[] = [];
      let idx = 0;
      ed.state.doc.descendants((node, pos) => {
        if (node.type.name === 'heading') {
          const level = clampHeadingLevel(node.attrs.level || 1);
          headings.push({
            id: `h-${idx++}-${pos}`,
            level,
            text: node.textContent,
            pos,
          });
        }
      });
      setFlatHeadings(headings);
      setCursorPos(ed.state.selection.from);
      setActiveHeadingId(findActiveHeadingId(headings, ed.state.selection.from));
      setCommentAnchors(extractCommentAnchors(ed.state.doc));

      if (!isSwitchingDocRef.current) {
        // Invalidate any in-flight AI proofread response calculated on pre-edit offsets
        if (proofreadStatusRef.current === 'checking') {
          proofreadReqIdRef.current++;
          setProofreadStatus('idle');
        }

        // Keep React issues & Edit Pass window coordinates locked in sync with ProseMirror's tr.mapping
        if (!isApplyingIssueRef.current) {
          const pluginState = proofreadPluginKey.getState(ed.state);
          if (pluginState && !areIssueListsEqual(issuesRef.current, pluginState.issues)) {
            issuesRef.current = pluginState.issues;
            setIssues(pluginState.issues);
            setSelectedIssueId((prevSelected) =>
              prevSelected && pluginState.issues.some((i) => i.id === prevSelected)
                ? prevSelected
                : null
            );
          }
          if (
            pluginState &&
            editPassActiveRef.current &&
            editPassWindowRef.current &&
            pluginState.activeWindowRanges.length > 0
          ) {
            const first = pluginState.activeWindowRanges[0];
            const last = pluginState.activeWindowRanges[pluginState.activeWindowRanges.length - 1];
            const cur = editPassWindowRef.current;
            if (cur.pmFrom !== first.from || cur.pmTo !== last.to) {
              const updatedWin: ProofreadWindowSelection = {
                ...cur,
                pmFrom: first.from,
                pmTo: last.to,
                blockRanges: pluginState.activeWindowRanges,
              };
              editPassWindowRef.current = updatedWin;
              setEditPassWindow(updatedWin);
            }
          }
        }

        const docId = activeDocIdRef.current;
        setDocuments((prev) =>
          prev.map((d) =>
            d.id === docId ? { ...d, contentHtml: html, updatedAt: Date.now() } : d
          )
        );
      }
    },
    onSelectionUpdate({ editor: ed }) {
      const { from, to } = ed.state.selection;
      setCursorPos(from);
      setHasSelection(to > from);
      setIsTableSelected(ed.isActive('table'));
      if (ed.isActive('image')) {
        const imgAttrs = ed.getAttributes('image');
        setSelectedImageMeta({
          width: Number(imgAttrs.width) || 75,
          align:
            imgAttrs.align === 'left' || imgAttrs.align === 'right' ? imgAttrs.align : 'center',
        });
      } else {
        setSelectedImageMeta(null);
      }
      const pAttrs = ed.getAttributes('paragraph');
      setActiveParagraphIndent(
        normalizeParagraphIndent({
          leftIndent: pAttrs.leftIndent,
          rightIndent: pAttrs.rightIndent,
          specialType: pAttrs.specialIndentType,
          specialIndent: pAttrs.specialIndent,
        })
      );
      const spacingAttrs = ed.isActive('heading') ? ed.getAttributes('heading') : pAttrs;
      setActiveLineSpacing(
        normalizeLineSpacing({
          lineHeight: spacingAttrs.lineHeight,
          spaceBeforePt: spacingAttrs.spaceBeforePt,
          spaceAfterPt: spacingAttrs.spaceAfterPt,
        })
      );
      const headings: FlatHeading[] = [];
      let idx = 0;
      ed.state.doc.descendants((node, pos) => {
        if (node.type.name === 'heading') {
          const level = clampHeadingLevel(node.attrs.level || 1);
          headings.push({
            id: `h-${idx++}-${pos}`,
            level,
            text: node.textContent,
            pos,
          });
        }
      });
      setActiveHeadingId(findActiveHeadingId(headings, from));

      // Long Editing Pass: automatically roll look-ahead window forward as cursor advances
      if (
        editPassActiveRef.current &&
        editPassAutoFollowRef.current &&
        proofreadEnabledRef.current &&
        editPassWindowRef.current
      ) {
        const blocks = extractTextBlocks(ed.state.doc);
        const cursorBlockIdx = findBlockIndexAtPos(blocks, from);
        const curWin = editPassWindowRef.current;
        const nextStart = computeEditPassNextStart(
          curWin.startIndex,
          curWin.endIndex,
          cursorBlockIdx,
          blocks.length
        );
        if (nextStart !== null) {
          if (editPassFollowTimerRef.current) {
            window.clearTimeout(editPassFollowTimerRef.current);
          }
          editPassFollowTimerRef.current = window.setTimeout(() => {
            if (editPassActiveRef.current && editPassAutoFollowRef.current) {
              runEditPassAtBlockRef.current(nextStart, false);
            }
          }, 350);
        }
      }
    },
  });

  // Sync outline & metrics on initial editor mount
  useEffect(() => {
    if (!editor) return;
    const { text } = extractTextWithPosMap(editor.state.doc);
    setPlainText(text);
    const headings: FlatHeading[] = [];
    let idx = 0;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'heading') {
        const level = clampHeadingLevel(node.attrs.level || 1);
        headings.push({
          id: `h-${idx++}-${pos}`,
          level,
          text: node.textContent,
          pos,
        });
      }
    });
    setFlatHeadings(headings);
    setActiveHeadingId(findActiveHeadingId(headings, editor.state.selection.from));
    setCommentAnchors(extractCommentAnchors(editor.state.doc));
  }, [editor]);

  // Recompute margin-accurate pagination spacers in Paged View and setup-aware page counts in Pageless View
  useEffect(() => {
    if (!editor || editor.isDestroyed) {
      return;
    }

    const arePlansEqual = (a: PaginationPlan | null, b: PaginationPlan | null): boolean => {
      if (a === b) return true;
      if (!a || !b) return false;
      if (
        a.totalPages !== b.totalPages ||
        a.totalSheetHeightPx !== b.totalSheetHeightPx ||
        a.contentHeightPx !== b.contentHeightPx ||
        a.marginTopPx !== b.marginTopPx ||
        a.marginBottomPx !== b.marginBottomPx ||
        a.autoBreaks.length !== b.autoBreaks.length ||
        a.manualBreaks.length !== b.manualBreaks.length
      ) {
        return false;
      }
      for (let i = 0; i < a.autoBreaks.length; i++) {
        const x = a.autoBreaks[i];
        const y = b.autoBreaks[i];
        if (
          x.pos !== y.pos ||
          x.nextPage !== y.nextPage ||
          x.beforeSpacerPx !== y.beforeSpacerPx ||
          x.afterSpacerPx !== y.afterSpacerPx ||
          Boolean(x.isInlineSplit) !== Boolean(y.isInlineSplit) ||
          Math.round(x.inlineExtraLeftPx ?? 0) !== Math.round(y.inlineExtraLeftPx ?? 0) ||
          Math.round(x.inlineExtraRightPx ?? 0) !== Math.round(y.inlineExtraRightPx ?? 0)
        ) {
          return false;
        }
      }
      for (let i = 0; i < a.manualBreaks.length; i++) {
        const x = a.manualBreaks[i];
        const y = b.manualBreaks[i];
        if (
          x.pos !== y.pos ||
          x.nodeSize !== y.nodeSize ||
          x.nextPage !== y.nextPage ||
          x.beforeSpacerPx !== y.beforeSpacerPx ||
          x.afterSpacerPx !== y.afterSpacerPx
        ) {
          return false;
        }
      }
      return true;
    };

    const collectEstimatedBlocks = (): EstimatedDocBlock[] => {
      const blocks: EstimatedDocBlock[] = [];
      editor.state.doc.forEach((node, offset) => {
        const name = node.type.name;
        const blockSpacing = {
          lineHeight: typeof node.attrs.lineHeight === 'number' ? node.attrs.lineHeight : null,
          spaceBeforePt: typeof node.attrs.spaceBeforePt === 'number' ? node.attrs.spaceBeforePt : null,
          spaceAfterPt: typeof node.attrs.spaceAfterPt === 'number' ? node.attrs.spaceAfterPt : null,
        };
        if (name === 'pageBreak') {
          blocks.push({ type: 'pageBreak', pos: offset });
        } else if (name === 'heading') {
          const lvl = clampHeadingLevel(Number(node.attrs.level) || 1);
          blocks.push({
            type: 'heading',
            headingLevel: lvl,
            textLength: node.textContent.length,
            pos: offset,
            ...blockSpacing,
          });
        } else if (name === 'horizontalRule') {
          blocks.push({ type: 'hr', pos: offset });
        } else if (name === 'image') {
          blocks.push({
            type: 'image',
            widthPercent: Number(node.attrs.width) || 75,
            pos: offset,
          });
        } else if (name === 'table') {
          blocks.push({
            type: 'table',
            rowCount: Math.max(1, node.childCount),
            pos: offset,
          });
        } else if (name === 'bulletList' || name === 'orderedList') {
          blocks.push({
            type: 'list',
            itemCount: Math.max(1, node.childCount),
            textLength: node.textContent.length,
            pos: offset,
          });
        } else if (name === 'blockquote') {
          blocks.push({
            type: 'blockquote',
            textLength: node.textContent.length,
            pos: offset,
          });
        } else {
          blocks.push({
            type: 'paragraph',
            textLength: node.textContent.length,
            pos: offset,
            ...blockSpacing,
          });
        }
      });
      return blocks;
    };

    // Pageless Mode: clear Paged View spacer decorations and compute setup-aware page count
    if (!printLayout) {
      if (lastDispatchedPlanRef.current !== null) {
        lastDispatchedPlanRef.current = null;
        setPaginationPlan(null);
        editor.view.dispatch(
          editor.state.tr
            .setMeta(paginationPluginKey, { enabled: false, plan: null })
            .setMeta('addToHistory', false)
        );
      }

      const updatePagelessEstimate = () => {
        if (editor.isDestroyed) return;
        const est = estimatePaginationForSetup(
          collectEstimatedBlocks(),
          activePageSetup,
          fontChoice,
          editor.state.selection.from
        );
        setPagelessPageMetrics((prev) =>
          prev.totalPages === est.totalPages &&
          prev.currentPage === est.currentPage &&
          prev.manualBreakCount === est.manualBreakCount
            ? prev
            : est
        );
      };

      updatePagelessEstimate();
      editor.on('update', updatePagelessEstimate);
      editor.on('selectionUpdate', updatePagelessEstimate);
      return () => {
        editor.off('update', updatePagelessEstimate);
        editor.off('selectionUpdate', updatePagelessEstimate);
      };
    }

    // Paged Mode: measure intrinsic top-level block heights & visual paragraph lines WITHOUT ever
    // mutating .ProseMirror DOM (zero display:none toggling, zero scroll anchoring jumps, zero WKWebView resets)
    let rafId: number | null = null;
    let typingDebounceId: number | null = null;
    let measureMirrorEl: HTMLDivElement | null = null;

    const getMeasureMirror = (pmEl: HTMLElement): HTMLDivElement => {
      if (!measureMirrorEl) {
        measureMirrorEl = document.createElement('div');
        measureMirrorEl.setAttribute('aria-hidden', 'true');
        measureMirrorEl.className = 'pw-editor-content';
        measureMirrorEl.style.position = 'fixed';
        measureMirrorEl.style.left = '-100000px';
        measureMirrorEl.style.top = '0';
        measureMirrorEl.style.visibility = 'hidden';
        measureMirrorEl.style.pointerEvents = 'none';
        measureMirrorEl.style.zIndex = '-1';
        measureMirrorEl.style.contain = 'layout style';
        document.body.appendChild(measureMirrorEl);
      }
      const pmCs = window.getComputedStyle(pmEl);
      const pmWidth = pmEl.getBoundingClientRect().width;
      measureMirrorEl.style.width = `${pmWidth}px`;
      measureMirrorEl.style.fontFamily = pmCs.fontFamily;
      measureMirrorEl.style.fontSize = pmCs.fontSize;
      measureMirrorEl.style.lineHeight = pmCs.lineHeight;
      measureMirrorEl.style.letterSpacing = pmCs.letterSpacing;
      return measureMirrorEl;
    };

    const measureElementVisualLines = (
      el: HTMLElement,
      elRect: DOMRect,
      cs: CSSStyleDeclaration,
      pmNode: Parameters<Parameters<typeof editor.state.doc.forEach>[0]>[0],
      nodeOffset: number
    ): Array<{ startPos: number; height: number }> | undefined => {
      const fontSize = parseFloat(cs.fontSize) || 16.5;
      const computedLineHeight = parseFloat(cs.lineHeight) || fontSize * 1.5;
      const paddingTop = parseFloat(cs.paddingTop) || 0;
      const paddingBottom = parseFloat(cs.paddingBottom) || 0;
      const innerHeight = Math.max(0, elRect.height - paddingTop - paddingBottom);

      // Fast-path: single-line paragraphs never split
      if (innerHeight <= computedLineHeight * 1.45) return undefined;

      // Collect ProseMirror inline text runs with exact document positions
      const pmRuns: Array<{ pmStart: number; length: number }> = [];
      pmNode.forEach((child, relOffset) => {
        if (child.isText && child.text && child.text.length > 0) {
          pmRuns.push({ pmStart: nodeOffset + 1 + relOffset, length: child.text.length });
        }
      });
      if (pmRuns.length === 0) return undefined;

      // Walk editable DOM Text nodes inside `el` (skipping any contenteditable="false" nodes)
      const domTexts: Text[] = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let curNode = walker.nextNode();
      while (curNode) {
        const textNode = curNode as Text;
        if (textNode.data.length > 0) {
          let blocked = false;
          let parent = textNode.parentElement;
          while (parent && parent !== el) {
            if (parent.getAttribute('contenteditable') === 'false') {
              blocked = true;
              break;
            }
            parent = parent.parentElement;
          }
          if (!blocked) {
            domTexts.push(textNode);
          }
        }
        curNode = walker.nextNode();
      }
      if (domTexts.length === 0) return undefined;

      // Align DOM Text nodes with ProseMirror text runs into contiguous addressable segments
      const segments: Array<{
        domNode: Text;
        domOffset: number;
        charStart: number;
        length: number;
        pmStart: number;
      }> = [];
      let domIdx = 0;
      let domOff = 0;
      let runIdx = 0;
      let runOff = 0;
      let charCursor = 0;

      while (domIdx < domTexts.length && runIdx < pmRuns.length) {
        const domText = domTexts[domIdx];
        const run = pmRuns[runIdx];
        const availDom = domText.data.length - domOff;
        const availRun = run.length - runOff;
        const take = Math.min(availDom, availRun);
        if (take > 0) {
          segments.push({
            domNode: domText,
            domOffset: domOff,
            charStart: charCursor,
            length: take,
            pmStart: run.pmStart + runOff,
          });
          charCursor += take;
          domOff += take;
          runOff += take;
        }
        if (domOff >= domText.data.length) {
          domIdx += 1;
          domOff = 0;
        }
        if (runOff >= run.length) {
          runIdx += 1;
          runOff = 0;
        }
      }

      const totalChars = charCursor;
      if (totalChars < 2 || segments.length === 0) return undefined;

      const range = document.createRange();
      const locateChar = (charIdx: number): { top: number; pmPos: number } | null => {
        let lo = 0;
        let hi = segments.length - 1;
        let seg = segments[0];
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          const candidate = segments[mid];
          if (charIdx < candidate.charStart) {
            hi = mid - 1;
          } else if (charIdx >= candidate.charStart + candidate.length) {
            lo = mid + 1;
          } else {
            seg = candidate;
            break;
          }
        }
        const delta = charIdx - seg.charStart;
        if (delta < 0 || delta >= seg.length) return null;
        try {
          range.setStart(seg.domNode, seg.domOffset + delta);
          range.setEnd(seg.domNode, seg.domOffset + delta + 1);
          const rects = range.getClientRects();
          const r = rects.length > 0 ? rects[0] : range.getBoundingClientRect();
          if (!r || !Number.isFinite(r.top) || (r.width === 0 && r.height === 0)) return null;
          return { top: r.top, pmPos: seg.pmStart + delta };
        } catch {
          return null;
        }
      };

      // Find first measurable character on line 0
      let firstCharIdx = 0;
      let firstLoc = locateChar(0);
      while (!firstLoc && firstCharIdx < totalChars - 1) {
        firstCharIdx += 1;
        firstLoc = locateChar(firstCharIdx);
      }
      if (!firstLoc) return undefined;

      const lineStarts: Array<{ startPos: number; top: number }> = [
        { startPos: firstLoc.pmPos, top: firstLoc.top },
      ];
      const lineJumpThreshold = Math.max(8, computedLineHeight * 0.45);
      let currentCharIdx = firstCharIdx;
      let currentTop = firstLoc.top;
      const maxLines = 400;

      while (currentCharIdx < totalChars - 1 && lineStarts.length < maxLines) {
        let lo = currentCharIdx + 1;
        let hi = totalChars - 1;
        let nextIdx = -1;
        let nextLoc: { top: number; pmPos: number } | null = null;

        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          const loc = locateChar(mid);
          if (loc && loc.top >= currentTop + lineJumpThreshold) {
            nextIdx = mid;
            nextLoc = loc;
            hi = mid - 1;
          } else {
            lo = mid + 1;
          }
        }

        if (nextIdx === -1 || !nextLoc) break;
        lineStarts.push({ startPos: nextLoc.pmPos, top: nextLoc.top });
        currentCharIdx = nextIdx;
        currentTop = nextLoc.top;
      }

      if (lineStarts.length < 2) return undefined;

      const halfLead = Math.max(0, firstLoc.top - (elRect.top + paddingTop));
      const boxTops = lineStarts.map((line, idx) =>
        idx === 0 ? elRect.top : Math.max(elRect.top, line.top - halfLead)
      );

      return lineStarts.map((line, idx) => {
        const nextEdge = idx < boxTops.length - 1 ? boxTops[idx + 1] : elRect.bottom;
        return {
          startPos: line.startPos,
          height: Math.max(1, nextEdge - boxTops[idx]),
        };
      });
    };

    const measurePagination = () => {
      if (editor.isDestroyed) return;
      const pmRoot = editor.view.dom;
      const layout = getPageLayoutPx(activePageSetup);
      const contentHeightPx = Math.max(
        180,
        layout.minHeightPx - layout.paddingTopPx - layout.paddingBottomPx
      );

      const blocks: FlowMeasuredBlock[] = [];
      let approxUsed = 0;
      let approxPrevMb = 0;
      let approxHasContent = false;
      let prevWasHeadingNearBottom = false;

      editor.state.doc.forEach((node, offset) => {
        const isManualBreak = node.type.name === 'pageBreak';
        if (isManualBreak) {
          blocks.push({
            pos: offset,
            nodeSize: node.nodeSize,
            height: 0,
            marginTop: 0,
            marginBottom: 0,
            isManualBreak: true,
          });
          approxUsed = 0;
          approxPrevMb = 0;
          approxHasContent = false;
          prevWasHeadingNearBottom = false;
          return;
        }

        const dom = editor.view.nodeDOM(offset);
        if (!dom || !(dom instanceof HTMLElement)) return;
        const cs = window.getComputedStyle(dom);
        const marginTop = parseFloat(cs.marginTop) || 0;
        const marginBottom = parseFloat(cs.marginBottom) || 0;

        const textStyle = typeof node.attrs.textStyle === 'string' ? node.attrs.textStyle : 'body';
        const isHeading =
          node.type.name === 'heading' ||
          (node.type.name === 'paragraph' && (textStyle === 'title' || textStyle === 'subtitle'));
        const isSplittableCandidate =
          node.type.name === 'paragraph' &&
          textStyle !== 'title' &&
          textStyle !== 'subtitle' &&
          textStyle !== 'callout' &&
          node.textContent.trim().length > 0;

        const hasInlineSpacer = Boolean(dom.querySelector('.pw-auto-page-break-spacer'));
        let intrinsicHeight = 0;
        let lines: Array<{ startPos: number; height: number }> | undefined;

        if (hasInlineSpacer && isSplittableCandidate) {
          // Measure pure unsplit height & visual lines in an off-screen mirror without touching .ProseMirror
          const mirror = getMeasureMirror(pmRoot);
          const clone = dom.cloneNode(true) as HTMLElement;
          clone.querySelectorAll('.pw-auto-page-break-spacer').forEach((sp) => sp.remove());
          mirror.innerHTML = '';
          mirror.appendChild(clone);
          const cloneRect = clone.getBoundingClientRect();
          intrinsicHeight = cloneRect.height;
          lines = measureElementVisualLines(clone, cloneRect, cs, node, offset);
          mirror.innerHTML = '';
        } else {
          const rect = dom.getBoundingClientRect();
          intrinsicHeight = rect.height;

          // Only run line-level measurement on multi-line paragraphs that approach/cross a page boundary
          const approxGap = approxHasContent ? Math.max(approxPrevMb, marginTop) : 0;
          const crossesBoundary =
            approxUsed + approxGap + intrinsicHeight > contentHeightPx - 4 ||
            intrinsicHeight > contentHeightPx - 4 ||
            prevWasHeadingNearBottom;

          if (isSplittableCandidate && crossesBoundary) {
            lines = measureElementVisualLines(dom, rect, cs, node, offset);
          }
        }

        const inlineExtraLeftPx = isSplittableCandidate
          ? (parseFloat(cs.marginLeft) || 0) + (parseFloat(cs.paddingLeft) || 0)
          : 0;
        const inlineExtraRightPx = isSplittableCandidate
          ? (parseFloat(cs.marginRight) || 0) + (parseFloat(cs.paddingRight) || 0)
          : 0;

        blocks.push({
          pos: offset,
          nodeSize: node.nodeSize,
          height: intrinsicHeight,
          marginTop,
          marginBottom,
          isManualBreak: false,
          isHeading,
          splittable: Boolean(lines && lines.length >= 2),
          lines,
          inlineExtraLeftPx,
          inlineExtraRightPx,
        });

        // Advance fast approximate page cursor so we know which blocks sit near page breaks
        const approxGap = approxHasContent ? Math.max(approxPrevMb, marginTop) : 0;
        if (approxUsed + approxGap + intrinsicHeight > contentHeightPx) {
          approxUsed = (approxUsed + approxGap + intrinsicHeight) % contentHeightPx;
        } else {
          approxUsed += approxGap + intrinsicHeight;
        }
        approxPrevMb = marginBottom;
        approxHasContent = true;
        prevWasHeadingNearBottom = isHeading && approxUsed > contentHeightPx * 0.72;
      });

      const nextPlan = computeMarginAwarePagination(blocks, activePageSetup);
      if (!arePlansEqual(lastDispatchedPlanRef.current, nextPlan)) {
        lastDispatchedPlanRef.current = nextPlan;
        setPaginationPlan(nextPlan);

        // Preserve main viewport scroll position across non-history decoration dispatch
        const scrollEl = mainScrollRef.current;
        const savedScrollTop = scrollEl ? scrollEl.scrollTop : null;
        editor.view.dispatch(
          editor.state.tr
            .setMeta(paginationPluginKey, { enabled: true, plan: nextPlan })
            .setMeta('addToHistory', false)
        );
        if (scrollEl && savedScrollTop !== null && Math.abs(scrollEl.scrollTop - savedScrollTop) > 2) {
          scrollEl.scrollTop = savedScrollTop;
        }
      }
    };

    const scheduleMeasureImmediate = () => {
      if (typingDebounceId !== null) {
        window.clearTimeout(typingDebounceId);
        typingDebounceId = null;
      }
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        measurePagination();
      });
    };

    const scheduleMeasureOnTyping = () => {
      if (typingDebounceId !== null) window.clearTimeout(typingDebounceId);
      typingDebounceId = window.setTimeout(() => {
        typingDebounceId = null;
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          measurePagination();
        });
      }, 120);
    };

    scheduleMeasureImmediate();
    editor.on('update', scheduleMeasureOnTyping);

    const pmEl = editorHostRef.current?.querySelector('.ProseMirror');
    let observer: ResizeObserver | null = null;
    let lastObservedWidth = pmEl ? Math.round(pmEl.getBoundingClientRect().width) : 0;
    if (pmEl && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver((entries) => {
        const w = Math.round(entries[0]?.contentRect?.width ?? 0);
        if (w > 0 && Math.abs(w - lastObservedWidth) >= 2) {
          lastObservedWidth = w;
          scheduleMeasureImmediate();
        }
      });
      observer.observe(pmEl);
    }

    return () => {
      if (typingDebounceId !== null) window.clearTimeout(typingDebounceId);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      editor.off('update', scheduleMeasureOnTyping);
      observer?.disconnect();
      if (measureMirrorEl && measureMirrorEl.parentNode) {
        measureMirrorEl.parentNode.removeChild(measureMirrorEl);
        measureMirrorEl = null;
      }
    };
  }, [editor, printLayout, activePageSetup, fontChoice, activeDoc.id]);

  // Hydrate larger manuscripts from IndexedDB on initial mount if newer than localStorage
  useEffect(() => {
    if (!editor || idbHydratedRef.current) return;
    idbHydratedRef.current = true;
    let cancelled = false;
    void loadDocumentsFromIndexedDb().then((storedDocs) => {
      if (cancelled || !storedDocs || storedDocs.length === 0 || editor.isDestroyed) return;
      const currentDocs = documentsRef.current;
      const storedLatest = Math.max(...storedDocs.map((d) => d.updatedAt || 0));
      const currentLatest = Math.max(...currentDocs.map((d) => d.updatedAt || 0));
      if (storedLatest > currentLatest) {
        isSwitchingDocRef.current = true;
        setDocuments(storedDocs);
        const match = storedDocs.find((d) => d.id === activeDocIdRef.current) ?? storedDocs[0];
        setActiveDocId(match.id);
        editor.commands.setContent(match.contentHtml, { emitUpdate: true });
        window.setTimeout(() => {
          isSwitchingDocRef.current = false;
        }, 0);
      }

      // Restore any persisted browser FileSystemFileHandles for direct Cmd+S saving
      const allDocs = storedLatest > currentLatest ? storedDocs : currentDocs;
      void Promise.all(
        allDocs
          .filter((d) => !d.sourceFilePath && d.sourceFormat)
          .map(async (d) => {
            const handle = await loadFileHandleFromIndexedDb<FileSystemFileHandleLike>(d.id);
            if (!cancelled && handle && typeof handle.createWritable === 'function') {
              linkedFileHandlesRef.current.set(d.id, handle);
              setWebHandleLinkedDocIds((prev) => (prev[d.id] ? prev : { ...prev, [d.id]: true }));
            }
          })
      );
    });
    return () => {
      cancelled = true;
    };
  }, [editor]);

  // Push proofread decoration state (underlines + Edit Pass window rail) into ProseMirror
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const desiredIssues = proofreadEnabled ? issues : [];
    const desiredActiveId = proofreadEnabled ? selectedIssueId : null;
    const desiredWindows =
      proofreadEnabled && editPassActive && editPassWindow ? editPassWindow.blockRanges : [];

    const current = proofreadPluginKey.getState(editor.state);
    if (
      current &&
      current.enabled === proofreadEnabled &&
      current.activeIssueId === desiredActiveId &&
      areIssueListsEqual(current.issues, desiredIssues) &&
      current.activeWindowRanges.length === desiredWindows.length &&
      current.activeWindowRanges.every(
        (r, idx) => r.from === desiredWindows[idx]?.from && r.to === desiredWindows[idx]?.to
      )
    ) {
      return;
    }

    const tr = editor.state.tr.setMeta(proofreadPluginKey, {
      enabled: proofreadEnabled,
      issues: desiredIssues,
      activeIssueId: desiredActiveId,
      activeWindowRanges: desiredWindows,
    });
    editor.view.dispatch(tr);
  }, [editor, proofreadEnabled, issues, selectedIssueId, editPassActive, editPassWindow]);

  // Proofread strictly within a small rolling paragraph window (never sends whole 300-page novel)
  const runProofreadWindow = useCallback(
    async (windowSel: ProofreadWindowSelection | null) => {
      if (!editor || editor.isDestroyed || !proofreadEnabledRef.current) return;
      // Never compete with an active rewrite model in unified RAM
      if (rewriteLoadingRef.current) return;
      if (!windowSel || windowSel.text.trim().length < 8) {
        setProofreadStatus('idle');
        setProofreadError(null);
        return;
      }

      const reqId = ++proofreadReqIdRef.current;
      setProofreadStatus('checking');
      setProofreadError(null);

      try {
        const response = await proofreadText(windowSel.text, aiSettingsRef.current);
        if (reqId !== proofreadReqIdRef.current || !proofreadEnabledRef.current || editor.isDestroyed) {
          return;
        }
        const mapped = mapRawIssuesToWindowProseMirror(
          editor.state.doc,
          response.issues,
          windowSel.pmFrom,
          windowSel.pmTo
        ).filter((item) => !dismissedKeysRef.current.has(`${item.original}::${item.suggestion}`));

        const liveBase = proofreadPluginKey.getState(editor.state)?.issues ?? issuesRef.current;
        const merged = mergeWindowIssues(liveBase, mapped, windowSel.pmFrom, windowSel.pmTo);
        issuesRef.current = merged;
        setIssues(merged);
        setProofreadStatus('idle');
      } catch (err) {
        if (reqId !== proofreadReqIdRef.current) return;
        setProofreadStatus('error');
        setProofreadError(err instanceof Error ? err.message : 'Proofreading failed.');
      }
    },
    [editor]
  );

  // Anchor & scan a specific starting paragraph in Long Editing Pass mode
  const runEditPassAtBlock = useCallback(
    (startIndex: number, scrollIntoView = false) => {
      if (!editor || editor.isDestroyed) return;
      const blocks = extractTextBlocks(editor.state.doc);
      if (blocks.length === 0) {
        setEditPassWindow(null);
        return;
      }
      const settings = aiSettingsRef.current;
      const win = selectEditPassWindow(
        blocks,
        startIndex,
        settings.editPassAheadParagraphs,
        settings.maxWindowChars
      );
      editPassWindowRef.current = win;
      setEditPassWindow(win);

      if (scrollIntoView && win) {
        editor.chain().focus().setTextSelection(Math.min(editor.state.doc.content.size, win.pmFrom + 1)).scrollIntoView().run();
      }
      void runProofreadWindow(win);
    },
    [editor, runProofreadWindow]
  );
  runEditPassAtBlockRef.current = runEditPassAtBlock;

  // Run rolling look-back check (Writing mode) or re-scan active chunk (Edit Pass mode)
  const runProofread = useCallback(async () => {
    if (!editor || editor.isDestroyed || !proofreadEnabledRef.current) return;
    const blocks = extractTextBlocks(editor.state.doc);
    if (blocks.length === 0) {
      setIssues([]);
      setProofreadStatus('idle');
      setProofreadError(null);
      return;
    }

    const settings = aiSettingsRef.current;
    if (editPassActiveRef.current) {
      const startIdx =
        editPassWindowRef.current?.startIndex ??
        Math.max(0, findBlockIndexAtPos(blocks, editor.state.selection.from));
      runEditPassAtBlock(startIdx, false);
      return;
    }

    const lookbackWin = selectLookbackWindow(
      blocks,
      editor.state.selection.from,
      settings.lookbackParagraphs,
      settings.maxWindowChars
    );
    await runProofreadWindow(lookbackWin);
  }, [editor, runEditPassAtBlock, runProofreadWindow]);

  const handleToggleEditPass = useCallback(() => {
    if (!editor) return;
    if (editPassActiveRef.current) {
      editPassActiveRef.current = false;
      setEditPassActive(false);
      setEditPassWindow(null);
      if (editPassFollowTimerRef.current) {
        window.clearTimeout(editPassFollowTimerRef.current);
      }
      return;
    }

    if (!proofreadEnabledRef.current) {
      proofreadEnabledRef.current = true;
      setProofreadEnabled(true);
    }
    editPassActiveRef.current = true;
    setEditPassActive(true);
    const blocks = extractTextBlocks(editor.state.doc);
    const startIdx = Math.max(0, findBlockIndexAtPos(blocks, editor.state.selection.from));
    runEditPassAtBlock(startIdx, false);
  }, [editor, runEditPassAtBlock]);

  const handleEditPassStartAtCursor = useCallback(() => {
    if (!editor) return;
    const blocks = extractTextBlocks(editor.state.doc);
    const startIdx = Math.max(0, findBlockIndexAtPos(blocks, editor.state.selection.from));
    runEditPassAtBlock(startIdx, false);
  }, [editor, runEditPassAtBlock]);

  const handleEditPassNextWindow = useCallback(() => {
    if (!editor || !editPassWindowRef.current) return;
    const cur = editPassWindowRef.current;
    const nextStart = Math.min(cur.totalBlocks - 1, cur.endIndex + 1);
    runEditPassAtBlock(nextStart, true);
  }, [editor, runEditPassAtBlock]);

  const handleEditPassPrevWindow = useCallback(() => {
    if (!editor || !editPassWindowRef.current) return;
    const cur = editPassWindowRef.current;
    const prevStart = Math.max(0, cur.startIndex - aiSettingsRef.current.editPassAheadParagraphs);
    runEditPassAtBlock(prevStart, true);
  }, [editor, runEditPassAtBlock]);

  // Debounced background proofreading when enabled (only scans rolling look-back / active window)
  useEffect(() => {
    if (proofreadTimerRef.current) {
      window.clearTimeout(proofreadTimerRef.current);
      proofreadTimerRef.current = null;
    }

    if (!proofreadEnabled) {
      setIssues([]);
      setSelectedIssueId(null);
      setProofreadStatus('idle');
      setProofreadError(null);
      setEditPassActive(false);
      setEditPassWindow(null);
      return;
    }

    if (settingsOpen || exportModalOpen || rewriteLoading || aiSettings.autoCheckDelayMs <= 0) return;

    proofreadTimerRef.current = window.setTimeout(() => {
      runProofread();
    }, aiSettings.autoCheckDelayMs);

    return () => {
      if (proofreadTimerRef.current) {
        window.clearTimeout(proofreadTimerRef.current);
      }
    };
  }, [
    plainText,
    proofreadEnabled,
    settingsOpen,
    exportModalOpen,
    rewriteLoading,
    aiSettings.provider,
    aiSettings.ollamaModel,
    aiSettings.cloudModel,
    aiSettings.autoCheckDelayMs,
    aiSettings.lookbackParagraphs,
    aiSettings.maxWindowChars,
    runProofread,
  ]);

  // Switch active document tab cleanly
  const handleSelectDoc = useCallback(
    (docId: string) => {
      if (docId === activeDocId || !editor) return;
      const target = documents.find((d) => d.id === docId);
      if (!target) return;

      isSwitchingDocRef.current = true;
      setActiveDocId(docId);
      setIssues([]);
      setSelectedIssueId(null);
      setActiveCommentId(null);
      setCommentComposerOpen(false);
      setRewriteResult(null);
      setEditPassActive(false);
      setEditPassWindow(null);
      dismissedKeysRef.current.clear();

      editor.commands.setContent(target.contentHtml, { emitUpdate: true });
      window.setTimeout(() => {
        isSwitchingDocRef.current = false;
      }, 0);
    },
    [activeDocId, documents, editor]
  );

  const handleCreateDoc = useCallback(() => {
    const newDoc: WriterDocument = {
      id: `doc-${Date.now()}`,
      title: `Untitled Document ${documents.length + 1}`,
      contentHtml: '<h1>Untitled Document</h1><p></p>',
      updatedAt: Date.now(),
    };
    setDocuments((prev) => [...prev, newDoc]);
    if (editor) {
      isSwitchingDocRef.current = true;
      setActiveDocId(newDoc.id);
      setIssues([]);
      setSelectedIssueId(null);
      setRewriteResult(null);
      setEditPassActive(false);
      setEditPassWindow(null);
      editor.commands.setContent(newDoc.contentHtml, { emitUpdate: true });
      editor.commands.focus('end');
      window.setTimeout(() => {
        isSwitchingDocRef.current = false;
      }, 0);
    }
  }, [documents.length, editor]);

  const handleCloseDoc = useCallback(
    (docId: string) => {
      if (documents.length <= 1) return;
      linkedFileHandlesRef.current.delete(docId);
      void deleteFileHandleFromIndexedDb(docId);
      setWebHandleLinkedDocIds((prev) => {
        if (!prev[docId]) return prev;
        const next = { ...prev };
        delete next[docId];
        return next;
      });
      const remaining = documents.filter((d) => d.id !== docId);
      setDocuments(remaining);
      if (docId === activeDocId && editor) {
        const next = remaining[0];
        isSwitchingDocRef.current = true;
        setActiveDocId(next.id);
        setIssues([]);
        setSelectedIssueId(null);
        setRewriteResult(null);
        setEditPassActive(false);
        setEditPassWindow(null);
        editor.commands.setContent(next.contentHtml, { emitUpdate: true });
        window.setTimeout(() => {
          isSwitchingDocRef.current = false;
        }, 0);
      }
    },
    [documents, activeDocId, editor]
  );

  const handleRenameTitle = (nextTitle: string) => {
    setDocuments((prev) =>
      prev.map((d) =>
        d.id === activeDoc.id ? { ...d, title: nextTitle, updatedAt: Date.now() } : d
      )
    );
  };

  const showSaveFeedback = useCallback(
    (text: string, tone: SaveFeedbackNotice['tone'], durationMs = 4000) => {
      setSaveFeedback({ text, tone });
      if (saveFeedbackTimerRef.current) {
        window.clearTimeout(saveFeedbackTimerRef.current);
      }
      saveFeedbackTimerRef.current = window.setTimeout(() => {
        setSaveFeedback(null);
      }, durationMs);
    },
    []
  );

  const parseDocumentBytesToHtml = async (
    filename: string,
    bytes: Uint8Array
  ): Promise<string> => {
    const lowerName = filename.toLowerCase();
    if (lowerName.endsWith('.docx')) {
      return parseDocxBytesToHtml(bytes);
    }
    if (lowerName.endsWith('.odt')) {
      return parseOdtBytesToHtml(bytes);
    }
    const text = new TextDecoder().decode(bytes);
    const isHtml = /\.html?$/i.test(filename);
    return isHtml ? sanitizeHtmlForEditor(text) : markdownToHtml(text);
  };

  const mountOpenedDocument = useCallback(
    (
      name: string,
      contentHtml: string,
      sourceMeta: {
        path?: string;
        handle?: FileSystemFileHandleLike;
        format: WriterDocument['sourceFormat'];
      }
    ) => {
      const title = name.replace(/\.[^.]+$/, '') || 'Imported Document';
      const docId = `doc-${Date.now()}`;
      const imported: WriterDocument = {
        id: docId,
        title,
        contentHtml: contentHtml || '<p></p>',
        updatedAt: Date.now(),
        sourceFilePath: sourceMeta.path,
        sourceFileName: name,
        sourceFormat: sourceMeta.format,
      };

      if (sourceMeta.handle) {
        linkedFileHandlesRef.current.set(docId, sourceMeta.handle);
        setWebHandleLinkedDocIds((prev) => ({ ...prev, [docId]: true }));
        void saveFileHandleToIndexedDb(docId, sourceMeta.handle);
      }

      setDocuments((prev) => [...prev, imported]);
      if (editor) {
        isSwitchingDocRef.current = true;
        setActiveDocId(docId);
        setIssues([]);
        setSelectedIssueId(null);
        setEditPassActive(false);
        setEditPassWindow(null);
        editor.commands.setContent(imported.contentHtml, { emitUpdate: true });
        window.setTimeout(() => {
          isSwitchingDocRef.current = false;
        }, 0);
      }

      if ((sourceMeta.path || sourceMeta.handle) && sourceMeta.format) {
        showSaveFeedback(`Opened ${name} · Save updates source file`, 'disk', 4500);
      } else {
        showSaveFeedback(
          `Opened copy of ${name} · Use Save As to write back to disk`,
          'app',
          4500
        );
      }
    },
    [editor, showSaveFeedback]
  );

  // Open (.docx, .odt, .md, .txt, .html) preserving a direct write target whenever supported
  const handleOpenDocument = useCallback(async () => {
    const opened = await openDocumentFromDisk();
    if (opened.kind === 'cancelled') return;
    if (opened.kind === 'fallback-input') {
      fallbackFileInputRef.current?.click();
      return;
    }
    try {
      const contentHtml = await parseDocumentBytesToHtml(opened.name, opened.bytes);
      mountOpenedDocument(opened.name, contentHtml, {
        path: opened.kind === 'tauri' ? opened.path : undefined,
        handle: opened.kind === 'web-handle' ? opened.handle : undefined,
        format: opened.format ?? undefined,
      });
    } catch {
      showSaveFeedback(`Could not read ${opened.name}`, 'warning', 4500);
    }
  }, [mountOpenedDocument, showSaveFeedback]);

  // Fallback <input type="file"> importer for browsers without native disk handles (e.g. Safari)
  const handleFallbackImportFile = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const contentHtml = await parseDocumentBytesToHtml(file.name, bytes);
      mountOpenedDocument(file.name, contentHtml, {
        format: inferEditableFormatFromName(file.name) ?? undefined,
      });
    } catch {
      showSaveFeedback(`Could not read ${file.name}`, 'warning', 4500);
    }
  };

  const triggerSavedIndicator = useCallback(() => {
    setSaveStatus('saved');
    if (saveIndicatorTimerRef.current) {
      window.clearTimeout(saveIndicatorTimerRef.current);
    }
    saveIndicatorTimerRef.current = window.setTimeout(() => {
      setSaveStatus('idle');
    }, 1800);
  }, []);

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleSaveDocument = useCallback(async () => {
    const activeId = activeDocIdRef.current;
    const liveHtml = editor && !editor.isDestroyed ? editor.getHTML() : null;
    const now = Date.now();
    const updatedDocs = documentsRef.current.map((d) =>
      d.id === activeId && liveHtml !== null ? { ...d, contentHtml: liveHtml, updatedAt: now } : d
    );
    const doc = updatedDocs.find((d) => d.id === activeId) ?? updatedDocs[0];
    if (!doc) return;

    if (liveHtml !== null) {
      documentsRef.current = updatedDocs;
      setDocuments(updatedDocs);
    }

    setSaveStatus('saving');
    await saveDocumentsToIndexedDb(updatedDocs);
    try {
      localStorage.setItem(STORAGE_DOCS_KEY, JSON.stringify(updatedDocs));
    } catch {
      // IndexedDB holds large manuscripts
    }

    // Resolve direct source disk target (native Tauri path OR Chromium FileSystemFileHandle)
    let diskTarget: LinkedSourceTarget | null = null;
    const editableFormat = doc.sourceFormat;

    if (doc.sourceFilePath && editableFormat) {
      diskTarget = {
        kind: 'tauri',
        path: doc.sourceFilePath,
        format: editableFormat,
        name: doc.sourceFileName || getDisplayFileName(doc.sourceFilePath),
      };
    } else if (editableFormat) {
      let handle = linkedFileHandlesRef.current.get(doc.id) ?? null;
      if (!handle) {
        const persisted = await loadFileHandleFromIndexedDb<FileSystemFileHandleLike>(doc.id);
        if (persisted && typeof persisted.createWritable === 'function') {
          handle = persisted;
          linkedFileHandlesRef.current.set(doc.id, persisted);
          setWebHandleLinkedDocIds((prev) => (prev[doc.id] ? prev : { ...prev, [doc.id]: true }));
        }
      }
      if (handle) {
        diskTarget = {
          kind: 'web-handle',
          handle,
          format: editableFormat,
          name: doc.sourceFileName || handle.name,
        };
      }
    }

    if (diskTarget) {
      const payload = await buildExportPayload(
        diskTarget.format,
        doc.title,
        doc.contentHtml,
        doc.pageSetup
      );
      const writeResult = await writeBytesToSourceDiskFile(
        diskTarget,
        payload.bytes,
        payload.blob
      );
      if (writeResult.ok) {
        showSaveFeedback(`Saved to ${diskTarget.name}`, 'disk', 3500);
        triggerSavedIndicator();
        return;
      }
      showSaveFeedback(
        `Saved in app · Could not overwrite ${diskTarget.name} (use Save As)`,
        'warning',
        5500
      );
      triggerSavedIndicator();
      return;
    }

    if (doc.sourceFileName) {
      showSaveFeedback(
        `Saved in app · Use Save As to update ${doc.sourceFileName} on disk`,
        'warning',
        5500
      );
    } else {
      showSaveFeedback('Saved in app storage', 'app', 2500);
    }

    triggerSavedIndicator();
  }, [editor, showSaveFeedback, triggerSavedIndicator]);

  const handleExportDocument = useCallback(
    async (format: ExportFormat, customFilename: string) => {
      const activeId = activeDocIdRef.current;
      const liveHtml = editor && !editor.isDestroyed ? editor.getHTML() : null;
      const currentDocs = documentsRef.current;
      const doc = currentDocs.find((d) => d.id === activeId) ?? currentDocs[0];
      if (!doc) return;
      const htmlToExport = liveHtml ?? doc.contentHtml;

      const payload = await buildExportPayload(
        format,
        customFilename || doc.title,
        htmlToExport,
        doc.pageSetup
      );
      const formatMeta = EXPORT_FORMATS.find((f) => f.id === format) ?? EXPORT_FORMATS[0];

      const saved = await saveDocumentAsToDisk({
        filename: payload.filename,
        extension: formatMeta.extension,
        filterLabel: formatMeta.label,
        mimeType: formatMeta.mimeType,
        bytes: payload.bytes,
        blob: payload.blob,
        triggerDownloadFallback: triggerBlobDownload,
      });

      if (saved.kind === 'cancelled') {
        throw new DOMException('Save cancelled', 'AbortError');
      }

      if (isEditableExportFormat(format) && (saved.kind === 'tauri' || saved.kind === 'web-handle')) {
        if (saved.kind === 'web-handle') {
          linkedFileHandlesRef.current.set(doc.id, saved.handle);
          setWebHandleLinkedDocIds((prev) => ({ ...prev, [doc.id]: true }));
          void saveFileHandleToIndexedDb(doc.id, saved.handle);
        }

        const nextDocs = documentsRef.current.map((d) =>
          d.id === doc.id
            ? {
                ...d,
                contentHtml: htmlToExport,
                updatedAt: Date.now(),
                sourceFilePath: saved.kind === 'tauri' ? saved.path : undefined,
                sourceFileName: saved.name,
                sourceFormat: format,
              }
            : d
        );
        documentsRef.current = nextDocs;
        setDocuments(nextDocs);
        showSaveFeedback(`Saved to ${saved.name}`, 'disk', 4000);
      } else {
        showSaveFeedback(`Exported ${saved.name}`, 'disk', 4000);
      }

      triggerSavedIndicator();
    },
    [editor, showSaveFeedback, triggerSavedIndicator]
  );

  // Apply or ignore individual proofread issue with atomic offset remapping & exact slice verification
  const handleApplyIssue = (issue: ProseMirrorIssueRange) => {
    if (!editor || editor.isDestroyed) return;

    // Always resolve against the live ProseMirror plugin state so positions are never stale
    const pluginBefore = proofreadPluginKey.getState(editor.state);
    const liveList = pluginBefore?.issues ?? issuesRef.current;
    const liveIssue = liveList.find((i) => i.id === issue.id) ?? issue;

    const docSize = editor.state.doc.content.size;
    const inBounds =
      liveIssue.pmFrom >= 0 && liveIssue.pmTo > liveIssue.pmFrom && liveIssue.pmTo <= docSize;
    const currentSlice = inBounds
      ? editor.state.doc.textBetween(liveIssue.pmFrom, liveIssue.pmTo, '\n')
      : null;

    // Guard: never blind-splice into mismatched text
    if (currentSlice !== liveIssue.original) {
      const cleaned = liveList.filter((i) => i.id !== liveIssue.id);
      issuesRef.current = cleaned;
      setIssues(cleaned);
      setSelectedIssueId(pickNextIssueIdAfterResolve(liveIssue.pmFrom, cleaned));
      return;
    }

    // Cancel any stale in-flight proofread scan computed on pre-edit offsets
    proofreadReqIdRef.current++;
    if (proofreadStatusRef.current === 'checking') {
      setProofreadStatus('idle');
    }

    isApplyingIssueRef.current = true;
    try {
      editor
        .chain()
        .focus()
        .command(({ tr, dispatch }) => {
          if (dispatch) {
            tr.insertText(liveIssue.suggestion, liveIssue.pmFrom, liveIssue.pmTo);
            dispatch(tr);
          }
          return true;
        })
        .run();
    } finally {
      isApplyingIssueRef.current = false;
    }

    // Remap every remaining issue accurately for the new text length and verify against live doc
    const updatedDoc = editor.state.doc;
    const updatedSize = updatedDoc.content.size;
    const remappedList = remapIssuesAfterReplacement(
      liveList,
      liveIssue.id,
      liveIssue.pmFrom,
      liveIssue.pmTo,
      liveIssue.suggestion.length,
      (from, to) => {
        if (from < 0 || to <= from || to > updatedSize) return '';
        return updatedDoc.textBetween(from, to, '\n');
      }
    );

    const nextSelectedId = pickNextIssueIdAfterResolve(liveIssue.pmFrom, remappedList);

    // Sync Edit Pass window coordinates if active
    const pluginAfter = proofreadPluginKey.getState(editor.state);
    if (
      pluginAfter &&
      editPassActiveRef.current &&
      editPassWindowRef.current &&
      pluginAfter.activeWindowRanges.length > 0
    ) {
      const first = pluginAfter.activeWindowRanges[0];
      const last = pluginAfter.activeWindowRanges[pluginAfter.activeWindowRanges.length - 1];
      const updatedWin: ProofreadWindowSelection = {
        ...editPassWindowRef.current,
        pmFrom: first.from,
        pmTo: last.to,
        blockRanges: pluginAfter.activeWindowRanges,
      };
      editPassWindowRef.current = updatedWin;
      setEditPassWindow(updatedWin);
    }

    // Update ProseMirror plugin and React state together so underlines jump instantaneously to exact words
    issuesRef.current = remappedList;
    const syncTr = editor.state.tr.setMeta(proofreadPluginKey, {
      issues: remappedList,
      activeIssueId: nextSelectedId,
    });
    editor.view.dispatch(syncTr);
    setIssues(remappedList);
    setSelectedIssueId(nextSelectedId);
  };

  const handleDismissIssue = (issue: ProseMirrorIssueRange) => {
    dismissedKeysRef.current.add(`${issue.original}::${issue.suggestion}`);
    const liveList =
      (editor && !editor.isDestroyed
        ? proofreadPluginKey.getState(editor.state)?.issues
        : null) ?? issuesRef.current;
    const nextList = liveList.filter((i) => i.id !== issue.id);
    issuesRef.current = nextList;
    setIssues(nextList);
    setSelectedIssueId(pickNextIssueIdAfterResolve(issue.pmFrom, nextList));
  };

  // Gated AI Rewrite Studio execution
  const handleRunRewrite = async (instructionsOverride?: string) => {
    if (!editor || !rewriteAllowed) return;
    const instructions = (instructionsOverride ?? rewritePrompt).trim();
    if (!instructions) return;

    const { from, to } = editor.state.selection;
    const usingSelection = to > from;
    const sourceText = usingSelection
      ? editor.state.doc.textBetween(from, to, '\n')
      : extractTextWithPosMap(editor.state.doc).text;

    if (!sourceText.trim()) {
      setRewriteError('Add some writing to your document before requesting a revision.');
      return;
    }

    // Cancel any queued proofread timer so proofread model doesn't collide with rewrite model in RAM
    if (proofreadTimerRef.current) {
      window.clearTimeout(proofreadTimerRef.current);
      proofreadTimerRef.current = null;
    }

    rewriteLoadingRef.current = true;
    setRewriteLoading(true);
    setRewriteStatusMessage(
      aiSettings.provider === 'ollama'
        ? `Preparing ${aiSettings.ollamaRewriteModel || aiSettings.ollamaModel}...`
        : 'Revising...'
    );
    setRewriteError(null);
    setRewriteSelectionRange(usingSelection ? { from, to } : null);

    try {
      const response = await rewriteText(sourceText, instructions, aiSettings, (status) => {
        setRewriteStatusMessage(status);
      });
      setRewriteResult({
        originalText: sourceText,
        instructions,
        revisedHtml: response.revisedHtml,
        changesSummary: response.changesSummary,
        scope: usingSelection ? 'selection' : 'document',
        modelUsed: response.modelUsed,
        providerUsed: aiSettings.provider,
        generatedAt: Date.now(),
      });
    } catch (err) {
      setRewriteError(err instanceof Error ? err.message : 'Unable to generate revision.');
    } finally {
      rewriteLoadingRef.current = false;
      setRewriteLoading(false);
      setRewriteStatusMessage(null);
    }
  };

  const handleApplyRewriteReplace = () => {
    if (!editor || !rewriteResult) return;
    if (rewriteResult.scope === 'selection' && rewriteSelectionRange) {
      editor
        .chain()
        .focus()
        .insertContentAt(rewriteSelectionRange, rewriteResult.revisedHtml)
        .run();
    } else {
      editor.chain().focus().setContent(rewriteResult.revisedHtml, { emitUpdate: true }).run();
    }
    setRewriteResult(null);
    setRewriteSelectionRange(null);
  };

  const handleAppendRewriteBelow = () => {
    if (!editor || !rewriteResult) return;
    editor
      .chain()
      .focus('end')
      .insertContent(`<hr />${rewriteResult.revisedHtml}`)
      .run();
    setRewriteResult(null);
  };

  const handleCopyRewrite = async () => {
    if (!rewriteResult) return;
    const md = htmlToMarkdown(rewriteResult.revisedHtml);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedRevision(true);
      window.setTimeout(() => setCopiedRevision(false), 1800);
    } catch {
      // clipboard fallback ignored in restricted contexts
    }
  };

  // Find & Replace matching
  const findMatches = useMemo(() => {
    if (!findQuery || !editor) return [];
    const { text, posMap } = extractTextWithPosMap(editor.state.doc);
    const needle = findQuery.toLowerCase();
    const haystack = text.toLowerCase();
    const matches: Array<{ from: number; to: number }> = [];
    let start = 0;
    while (start < haystack.length) {
      const idx = haystack.indexOf(needle, start);
      if (idx === -1) break;
      const pmFrom = posMap[idx];
      const pmTo = posMap[idx + needle.length - 1] + 1;
      if (pmFrom !== undefined && pmTo !== undefined) {
        matches.push({ from: pmFrom, to: pmTo });
      }
      start = idx + needle.length;
    }
    return matches;
  }, [findQuery, plainText, editor]);

  const jumpToFindMatch = (index: number) => {
    if (!editor || findMatches.length === 0) return;
    const wrapped = ((index % findMatches.length) + findMatches.length) % findMatches.length;
    setFindMatchIdx(wrapped);
    const match = findMatches[wrapped];
    editor.chain().focus().setTextSelection(match).scrollIntoView().run();
  };

  const handleReplaceCurrent = () => {
    if (!editor || findMatches.length === 0) return;
    const match = findMatches[findMatchIdx % findMatches.length];
    editor.chain().focus().insertContentAt(match, replaceQuery).run();
  };

  const handleReplaceAll = () => {
    if (!editor || findMatches.length === 0) return;
    // Apply from end to start so earlier positions remain valid
    const chain = editor.chain().focus();
    for (let i = findMatches.length - 1; i >= 0; i--) {
      chain.insertContentAt(findMatches[i], replaceQuery);
    }
    chain.run();
  };

  // Inline Link insertion (avoiding window.prompt)
  const handleRequestInsertLink = () => {
    if (!editor) return;
    const existing = editor.getAttributes('link').href as string | undefined;
    setLinkUrlInput(existing || 'https://');
    setLinkBarOpen(true);
  };

  const handleApplyLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor) return;
    const cleaned = linkUrlInput.trim();
    if (!cleaned || cleaned === 'https://') {
      editor.chain().focus().unsetLink().run();
    } else if (/^https?:\/\//i.test(cleaned) || /^mailto:/i.test(cleaned)) {
      editor.chain().focus().extendMarkRange('link').setLink({ href: cleaned }).run();
    }
    setLinkBarOpen(false);
  };

  // Custom Google Docs-style paragraph indentation (Left, Right, First-line, Hanging)
  const handleOpenIndentModal = () => {
    if (editor) {
      const pAttrs = editor.getAttributes('paragraph');
      setActiveParagraphIndent(
        normalizeParagraphIndent({
          leftIndent: pAttrs.leftIndent,
          rightIndent: pAttrs.rightIndent,
          specialType: pAttrs.specialIndentType,
          specialIndent: pAttrs.specialIndent,
        })
      );
    }
    setIndentModalOpen(true);
  };

  const handleApplyIndent = (config: ParagraphIndentConfig, scope: IndentApplyScope) => {
    if (!editor) return;
    if (scope === 'all') {
      editor.chain().focus().applyIndentToAllParagraphs(config).run();
    } else {
      editor.chain().focus().setParagraphIndent(config).run();
    }
    setActiveParagraphIndent(normalizeParagraphIndent(config));
  };

  // Line & paragraph spacing (Single, 1.15, 1.5, Double, Custom + Before/After pt)
  const handleApplyLineSpacing = (config: LineSpacingConfig, scope: SpacingApplyScope) => {
    if (!editor) return;
    const normalized = normalizeLineSpacing(config);
    if (scope === 'all') {
      editor.chain().focus().applyLineSpacingToAll(normalized).run();
    } else {
      editor.chain().focus().setLineSpacing(normalized).run();
    }
    setActiveLineSpacing(normalized);
  };

  const handleResetLineSpacing = (scope: SpacingApplyScope) => {
    if (!editor) return;
    if (scope === 'all') {
      editor.chain().focus().applyLineSpacingToAll(DEFAULT_LINE_SPACING).run();
    } else {
      editor.chain().focus().resetLineSpacing().run();
    }
    setActiveLineSpacing(DEFAULT_LINE_SPACING);
  };

  // Outline navigation
  const handleJumpToHeading = (pos: number, id: string) => {
    if (!editor) return;
    setActiveHeadingId(id);
    editor.chain().focus().setTextSelection(pos + 1).scrollIntoView().run();
    if (window.innerWidth < 768) {
      setOutlineOpen(false);
    }
  };

  const handleInsertHeading = (level: HeadingLevel) => {
    if (!editor) return;
    editor.chain().focus().setExtendedHeading({ level }).run();
  };

  const handleUpdatePageSetup = useCallback(
    (nextSetup: PageSetupConfig, enablePageView?: boolean) => {
      const normalized = normalizePageSetup(nextSetup);
      const targetId = activeDocIdRef.current;
      setDocuments((prev) =>
        prev.map((d) =>
          d.id === targetId ? { ...d, pageSetup: normalized, updatedAt: Date.now() } : d
        )
      );
      if (enablePageView) {
        setPrintLayout(true);
      }
    },
    []
  );

  const handleOpenPrintModal = useCallback((initialMode: PrintCommentsMode = 'none') => {
    setPrintModalInitialMode(initialMode);
    setPrintModalOpen(true);
  }, []);

  const handleOpenCommentComposer = useCallback(() => {
    if (!editor) return;
    const { from, to } = editor.state.selection;
    let targetFrom = from;
    let targetTo = to;

    // If no text is selected, smartly expand to the word under the cursor when available
    if (targetFrom === targetTo) {
      const $pos = editor.state.doc.resolve(from);
      const parentText = $pos.parent.isTextblock ? $pos.parent.textContent : '';
      const offsetInParent = $pos.parentOffset;
      if (parentText.trim().length > 0) {
        let start = offsetInParent;
        let end = offsetInParent;
        while (start > 0 && /[\w'-]/.test(parentText[start - 1])) start--;
        while (end < parentText.length && /[\w'-]/.test(parentText[end])) end++;
        if (end > start) {
          const parentStart = from - offsetInParent;
          targetFrom = parentStart + start;
          targetTo = parentStart + end;
        }
      }
    }

    const quoted =
      targetTo > targetFrom
        ? truncateQuotedExcerpt(editor.state.doc.textBetween(targetFrom, targetTo, ' '))
        : '';

    pendingCommentRangeRef.current =
      targetTo > targetFrom ? { from: targetFrom, to: targetTo } : null;

    const currentSection =
      flatHeadings.find((h) => h.id === findActiveHeadingId(flatHeadings, targetFrom))?.text ??
      undefined;

    setCommentComposerContext({
      quotedText: quoted,
      sectionTitle: currentSection,
      hasSelection: targetTo > targetFrom,
    });
    setCommentsOpen(true);
    setCommentComposerOpen(true);
  }, [editor, flatHeadings]);

  const handleCreateComment = useCallback(
    ({ category, body }: { category: CommentCategory; body: string }) => {
      if (!editor) return;
      const now = Date.now();
      const id = `note-${now}-${Math.random().toString(36).slice(2, 7)}`;
      const range = pendingCommentRangeRef.current;

      if (range && range.to > range.from && range.to <= editor.state.doc.content.size) {
        editor
          .chain()
          .setTextSelection(range)
          .setCommentAnchor(id)
          .run();
      }

      const newComment: DocumentComment = {
        id,
        category,
        body,
        quotedText: commentComposerContext?.quotedText || '',
        sectionTitle: commentComposerContext?.sectionTitle,
        createdAt: now,
        updatedAt: now,
        resolved: false,
      };

      const targetDocId = activeDocIdRef.current;
      setDocuments((prev) =>
        prev.map((d) =>
          d.id === targetDocId
            ? { ...d, comments: [...(d.comments ?? []), newComment], updatedAt: now }
            : d
        )
      );
      setActiveCommentId(id);
      setCommentComposerOpen(false);
      pendingCommentRangeRef.current = null;
      if (commentStatusFilter === 'resolved') {
        setCommentStatusFilter('open');
      }
      if (commentCategoryFilter !== 'all' && commentCategoryFilter !== category) {
        setCommentCategoryFilter('all');
      }
    },
    [editor, commentComposerContext, commentStatusFilter, commentCategoryFilter]
  );

  const handleSelectCommentFromSidebar = useCallback(
    (comment: EnrichedDocumentComment) => {
      setActiveCommentId(comment.id);
      if (!editor) return;
      if (
        comment.anchorFrom !== null &&
        comment.anchorTo !== null &&
        comment.anchorTo <= editor.state.doc.content.size
      ) {
        editor
          .chain()
          .focus()
          .setTextSelection({ from: comment.anchorFrom, to: comment.anchorTo })
          .scrollIntoView()
          .run();
      }
    },
    [editor]
  );

  const handleUpdateComment = useCallback(
    (id: string, updates: { body: string; category: CommentCategory }) => {
      const now = Date.now();
      const targetDocId = activeDocIdRef.current;
      setDocuments((prev) =>
        prev.map((d) =>
          d.id === targetDocId
            ? {
                ...d,
                comments: (d.comments ?? []).map((c) =>
                  c.id === id
                    ? { ...c, body: updates.body, category: updates.category, updatedAt: now }
                    : c
                ),
                updatedAt: now,
              }
            : d
        )
      );
    },
    []
  );

  const handleToggleResolveComment = useCallback((id: string) => {
    const now = Date.now();
    const targetDocId = activeDocIdRef.current;
    setDocuments((prev) =>
      prev.map((d) =>
        d.id === targetDocId
          ? {
              ...d,
              comments: (d.comments ?? []).map((c) =>
                c.id === id ? { ...c, resolved: !c.resolved, updatedAt: now } : c
              ),
              updatedAt: now,
            }
          : d
      )
    );
  }, []);

  const handleDeleteComment = useCallback(
    (id: string) => {
      if (editor && !editor.isDestroyed) {
        editor.chain().unsetCommentAnchor(id).run();
      }
      const now = Date.now();
      const targetDocId = activeDocIdRef.current;
      setDocuments((prev) =>
        prev.map((d) =>
          d.id === targetDocId
            ? {
                ...d,
                comments: (d.comments ?? []).filter((c) => c.id !== id),
                updatedAt: now,
              }
            : d
        )
      );
      setActiveCommentId((prev) => (prev === id ? null : prev));
    },
    [editor]
  );

  const handleExecutePrint = useCallback((options: PrintJobOptions) => {
    setPrintModalOpen(false);
    setActivePrintJob(options);
    document.documentElement.setAttribute('data-print-comments', options.commentsMode);

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      window.removeEventListener('afterprint', cleanup);
      document.documentElement.removeAttribute('data-print-comments');
      setActivePrintJob(null);
    };

    window.addEventListener('afterprint', cleanup);

    // Wait two animation frames so React + ProseMirror commit inline print callouts / appendix
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        void printCurrentDocument().finally(() => {
          // On browsers where window.print() is synchronous or afterprint doesn't fire (e.g. some webviews),
          // keep print attributes alive long enough for the native print snapshot then clean up safely.
          window.setTimeout(cleanup, 1200);
        });
      });
    });
  }, []);

  const handleInsertImage = useCallback(
    (payload: { src: string; alt: string; width: number; align: ImageAlign }) => {
      if (!editor) return;
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'image',
          attrs: {
            src: payload.src,
            alt: payload.alt,
            width: payload.width,
            align: payload.align,
          },
        })
        .run();
    },
    [editor]
  );

  const handleInsertTable = useCallback(
    (rows: number, cols: number, withHeaderRow: boolean) => {
      if (!editor) return;
      editor
        .chain()
        .focus()
        .insertTable({ rows, cols, withHeaderRow })
        .run();
    },
    [editor]
  );

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) {
        if (e.key === 'Escape') {
          setFindOpen(false);
          setLinkBarOpen(false);
          setSelectedIssueId(null);
          setCommentComposerOpen(false);
          if (settingsOpen) setSettingsOpen(false);
          if (exportModalOpen) setExportModalOpen(false);
          if (indentModalOpen) setIndentModalOpen(false);
          if (pageSetupModalOpen) setPageSetupModalOpen(false);
          if (insertImageModalOpen) setInsertImageModalOpen(false);
          if (insertTableModalOpen) setInsertTableModalOpen(false);
          if (printModalOpen) setPrintModalOpen(false);
        }
        return;
      }

      if (e.altKey) {
        return;
      }

      const key = e.key.toLowerCase();
      const digitMatch = e.code.match(/^Digit([0-8])$/);
      if (key === 'o' && !e.shiftKey) {
        e.preventDefault();
        void handleOpenDocument();
      } else if (key === 's' && !e.shiftKey) {
        e.preventDefault();
        void handleSaveDocument();
      } else if (key === 's' && e.shiftKey) {
        e.preventDefault();
        setExportModalOpen(true);
      } else if (key === 'p' && !e.shiftKey) {
        e.preventDefault();
        handleOpenPrintModal('none');
      } else if (key === 'm' && e.shiftKey) {
        e.preventDefault();
        handleOpenCommentComposer();
      } else if (key === 'l' && e.shiftKey) {
        e.preventDefault();
        setCommentsOpen((prev) => !prev);
      } else if (key === 'f' && !e.shiftKey) {
        e.preventDefault();
        setFindOpen((prev) => !prev);
      } else if (key === 'f' && e.shiftKey) {
        e.preventDefault();
        setFocusMode((prev) => !prev);
      } else if (key === 'p' && e.shiftKey) {
        e.preventDefault();
        setProofreadEnabled((prev) => !prev);
      } else if (key === 'e' && e.shiftKey) {
        e.preventDefault();
        handleToggleEditPass();
      } else if (key === 'r' && e.shiftKey) {
        e.preventDefault();
        setRewriteAllowed((prev) => !prev);
      } else if (key === '/') {
        e.preventDefault();
        setSettingsInitialTab('shortcuts');
        setSettingsOpen(true);
      } else if (editor && ((/^[1-8]$/.test(key) && !e.shiftKey) || (e.shiftKey && digitMatch && digitMatch[1] !== '0'))) {
        e.preventDefault();
        const rawLevel = e.shiftKey && digitMatch ? Number(digitMatch[1]) : Number(key);
        const level = clampHeadingLevel(rawLevel);
        editor.chain().focus().setExtendedHeading({ level }).run();
      } else if (editor && ((key === '0' && !e.shiftKey) || (e.shiftKey && digitMatch?.[1] === '0'))) {
        e.preventDefault();
        editor.chain().focus().setParagraphTextStyle('body').run();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    editor,
    settingsOpen,
    exportModalOpen,
    indentModalOpen,
    pageSetupModalOpen,
    insertImageModalOpen,
    insertTableModalOpen,
    printModalOpen,
    handleToggleEditPass,
    handleOpenDocument,
    handleSaveDocument,
    handleOpenPrintModal,
    handleOpenCommentComposer,
  ]);

  const outlineTree = useMemo(() => buildOutlineTree(flatHeadings), [flatHeadings]);
  const metrics = useMemo(() => computeMetrics(plainText), [plainText]);
  const activeSectionTitle = useMemo(
    () => flatHeadings.find((h) => h.id === activeHeadingId)?.text ?? null,
    [flatHeadings, activeHeadingId]
  );

  // Enrich active document comments with reading-order numbers, live anchor positions, and page numbers
  const enrichedComments = useMemo(
    () =>
      enrichCommentsWithPositions(
        activeDoc.comments ?? [],
        commentAnchors,
        printLayout ? (pos) => getPageNumberForCursor(paginationPlan, pos) : undefined
      ),
    [activeDoc.comments, commentAnchors, printLayout, paginationPlan]
  );

  const visibleComments = useMemo(
    () =>
      filterAndSortComments(enrichedComments, {
        searchQuery: commentSearch,
        status: commentStatusFilter,
        category: commentCategoryFilter,
        sort: commentSortMode,
      }),
    [
      enrichedComments,
      commentSearch,
      commentStatusFilter,
      commentCategoryFilter,
      commentSortMode,
    ]
  );

  const openCommentCount = useMemo(
    () => enrichedComments.filter((c) => !c.resolved).length,
    [enrichedComments]
  );

  const printableComments = useMemo(() => {
    if (!activePrintJob || activePrintJob.commentsMode === 'none') return [];
    return selectCommentsForPrint(enrichedComments, {
      includeResolved: activePrintJob.includeResolved,
      categoryFilter: activePrintJob.categoryFilter,
    });
  }, [activePrintJob, enrichedComments]);

  const unanchoredPrintableComments = useMemo(
    () => printableComments.filter((c) => c.anchorFrom === null),
    [printableComments]
  );

  const appendixCommentsToPrint = useMemo(() => {
    if (!activePrintJob || activePrintJob.commentsMode === 'none') return [];
    return activePrintJob.commentsMode === 'endnotes'
      ? printableComments
      : unanchoredPrintableComments;
  }, [activePrintJob, printableComments, unanchoredPrintableComments]);

  // Push live comment metadata & print callout state into ProseMirror decorations
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const printMode: PrintCommentsMode = activePrintJob?.commentsMode ?? 'none';
    const printableIds = printableComments.map((c) => c.id);
    const tr = editor.state.tr
      .setMeta(commentPluginKey, {
        comments: enrichedComments,
        activeCommentId,
        printCommentsMode: printMode,
        printableCommentIds: printableIds,
      })
      .setMeta('addToHistory', false);
    editor.view.dispatch(tr);
  }, [editor, enrichedComments, activeCommentId, activePrintJob, printableComments]);

  const selectedIssueIndex = useMemo(
    () => issues.findIndex((i) => i.id === selectedIssueId),
    [issues, selectedIssueId]
  );
  const selectedIssue = selectedIssueIndex >= 0 ? issues[selectedIssueIndex] : null;

  const editPassWindowIssues = useMemo(() => {
    if (!editPassActive || !editPassWindow) return [];
    return issues.filter(
      (item) => item.pmTo > editPassWindow.pmFrom && item.pmFrom < editPassWindow.pmTo
    );
  }, [editPassActive, editPassWindow, issues]);

  const activeWindowLabel = useMemo(() => {
    if (!proofreadEnabled) return null;
    if (editPassActive && editPassWindow) {
      return `Edit Pass ¶ ${editPassWindow.startIndex + 1}–${editPassWindow.endIndex + 1}/${editPassWindow.totalBlocks}`;
    }
    return `Last ${aiSettings.lookbackParagraphs} ¶`;
  }, [proofreadEnabled, editPassActive, editPassWindow, aiSettings.lookbackParagraphs]);

  const activeModelName =
    aiSettings.provider === 'ollama'
      ? aiSettings.ollamaModel
      : aiSettings.provider === 'embedded'
        ? extractModelDisplayNameFromPath(aiSettings.embeddedProofreadModelPath)
        : aiSettings.cloudModel;
  const activeRewriteModelName =
    aiSettings.provider === 'ollama'
      ? aiSettings.ollamaRewriteModel || aiSettings.ollamaModel
      : aiSettings.provider === 'embedded'
        ? extractModelDisplayNameFromPath(
            aiSettings.embeddedRewriteModelPath || aiSettings.embeddedProofreadModelPath
          )
        : aiSettings.cloudModel;
  const activeLinkedFileName =
    activeDoc.sourceFileName ??
    (activeDoc.sourceFilePath ? getDisplayFileName(activeDoc.sourceFilePath) : null);
  const activeHasDirectDiskLink = Boolean(
    activeDoc.sourceFormat &&
      (activeDoc.sourceFilePath || webHandleLinkedDocIds[activeDoc.id])
  );

  // Scrivener-style Project Notes CRUD handlers
  const handleCreateStoryNote = useCallback(
    (payload: {
      title: string;
      category: StoryNoteCategory;
      body: string;
      tags: string[];
      documentId?: string;
    }) => {
      const now = Date.now();
      const created: StoryNote = {
        id: `sn-${now}-${Math.random().toString(36).slice(2, 6)}`,
        title: payload.title,
        category: payload.category,
        body: payload.body,
        tags: payload.tags,
        pinned: false,
        documentId: payload.documentId,
        createdAt: now,
        updatedAt: now,
      };
      setStoryNotes((prev) => [created, ...prev]);
    },
    []
  );

  const handleUpdateStoryNote = useCallback(
    (
      id: string,
      updates: {
        title: string;
        category: StoryNoteCategory;
        body: string;
        tags: string[];
        documentId?: string;
      }
    ) => {
      setStoryNotes((prev) =>
        prev.map((n) => (n.id === id ? { ...n, ...updates, updatedAt: Date.now() } : n))
      );
    },
    []
  );

  const handleTogglePinStoryNote = useCallback((id: string) => {
    setStoryNotes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, pinned: !n.pinned, updatedAt: Date.now() } : n))
    );
  }, []);

  const handleDeleteStoryNote = useCallback((id: string) => {
    setStoryNotes((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const bringFloatingToFront = useCallback((panel: DetachablePanelId) => {
    setFloatingFocusOrder((prev) => [...prev.filter((p) => p !== panel), panel]);
  }, []);

  // Detach panel into a true native secondary OS window (Tauri) OR draggable floating window (web)
  const handleDetachPanel = useCallback(
    async (panel: DetachablePanelId) => {
      const titles: Record<DetachablePanelId, string> = {
        outline: 'PhosphorWrite — Document Outline',
        'story-notes': 'PhosphorWrite — Project Notes',
        comments: 'PhosphorWrite — Document Notes',
      };
      const openedNative = await openNativeDetachedPanel(panel, titles[panel], 380, 740);
      setDetachedPanels((prev) => ({ ...prev, [panel]: true }));
      if (!openedNative) {
        setFloatingPanels((prev) => ({ ...prev, [panel]: true }));
        bringFloatingToFront(panel);
      }
    },
    [bringFloatingToFront]
  );

  const handleRedockPanel = useCallback(async (panel: DetachablePanelId) => {
    await closeNativeDetachedPanel(panel);
    setDetachedPanels((prev) => ({ ...prev, [panel]: false }));
    setFloatingPanels((prev) => ({ ...prev, [panel]: false }));
    if (panel === 'comments') {
      setCommentsOpen(true);
    } else {
      setOutlineOpen(true);
    }
  }, []);

  const panelSnapshot = useMemo(
    () => ({
      updatedAt: Date.now(),
      theme,
      fontChoice,
      crtScanlines: aiSettings.crtScanlines,
      crtBloom: aiSettings.crtBloom,
      crtVignette: aiSettings.crtVignette,
      activeDocId: activeDoc.id,
      activeDocTitle: activeDoc.title,
      outlineTree,
      activeHeadingId,
      storyNotes,
      comments: enrichedComments,
      activeCommentId,
    }),
    [
      theme,
      fontChoice,
      aiSettings.crtScanlines,
      aiSettings.crtBloom,
      aiSettings.crtVignette,
      activeDoc.id,
      activeDoc.title,
      outlineTree,
      activeHeadingId,
      storyNotes,
      enrichedComments,
      activeCommentId,
    ]
  );

  const panelSnapshotRef = useRef(panelSnapshot);
  panelSnapshotRef.current = panelSnapshot;

  // Broadcast live workspace state to any detached multi-monitor windows
  useEffect(() => {
    savePanelSnapshotToStorage(panelSnapshot);
    postPanelSyncMessage({ type: 'snapshot', payload: panelSnapshot });
  }, [panelSnapshot]);

  // Receive real-time actions from detached multi-monitor windows (jump heading, edit notes, re-dock)
  useEffect(() => {
    return subscribePanelSync((msg) => {
      if (msg.type === 'request-snapshot') {
        postPanelSyncMessage({ type: 'snapshot', payload: panelSnapshotRef.current });
      } else if (msg.type === 'jump-heading') {
        handleJumpToHeading(msg.pos, msg.id);
      } else if (msg.type === 'insert-heading') {
        handleInsertHeading(msg.level);
      } else if (msg.type === 'story-notes-replace') {
        setStoryNotes(msg.notes);
      } else if (msg.type === 'comment-select') {
        const match = enrichedComments.find((c) => c.id === msg.commentId);
        if (match) handleSelectCommentFromSidebar(match);
      } else if (msg.type === 'comment-create') {
        handleCreateComment({ category: msg.category, body: msg.body });
      } else if (msg.type === 'comment-update') {
        handleUpdateComment(msg.id, { body: msg.body, category: msg.category });
      } else if (msg.type === 'comment-toggle-resolve') {
        handleToggleResolveComment(msg.id);
      } else if (msg.type === 'comment-delete') {
        handleDeleteComment(msg.id);
      } else if (msg.type === 'comment-print') {
        handleOpenPrintModal('inline');
      } else if (msg.type === 'panel-closed' || msg.type === 'panel-redock') {
        setDetachedPanels((prev) => ({ ...prev, [msg.panel]: false }));
        setFloatingPanels((prev) => ({ ...prev, [msg.panel]: false }));
        if (msg.panel === 'comments') {
          setCommentsOpen(true);
        }
      }
    });
  }, [
    enrichedComments,
    handleCreateComment,
    handleDeleteComment,
    handleInsertHeading,
    handleJumpToHeading,
    handleOpenPrintModal,
    handleSelectCommentFromSidebar,
    handleToggleResolveComment,
    handleUpdateComment,
  ]);

  return (
    <div
      className={`h-screen w-full flex flex-col overflow-hidden pw-crt-surface pw-font-${fontChoice}${crtWarmupPulse ? ' pw-crt-warmup-active' : ''}`}
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Non-interactive 1984 P3 Amber CRT glass overlay (active only in CRT 84 theme) */}
      <div className="pw-crt-glass-overlay" aria-hidden="true" />
      {/* Hidden fallback file input for browsers without native disk handles (e.g. Safari) */}
      <input
        ref={fallbackFileInputRef}
        type="file"
        accept=".docx,.odt,.md,.markdown,.txt,.html,.htm"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void handleFallbackImportFile(file);
            e.target.value = '';
          }
        }}
        className="hidden"
        aria-hidden="true"
      />

      {/* Top Bar & Document Tabs (Hidden in Focus Mode) */}
      {!focusMode && (
        <TopBar
          documents={documents}
          activeDocId={activeDoc.id}
          outlineOpen={outlineOpen}
          saveStatus={saveStatus}
          linkedFileName={activeLinkedFileName}
          hasDirectDiskLink={activeHasDirectDiskLink}
          onToggleOutline={() => setOutlineOpen((o) => !o)}
          onSelectDoc={handleSelectDoc}
          onCreateDoc={handleCreateDoc}
          onCloseDoc={handleCloseDoc}
          onOpenDocument={() => {
            void handleOpenDocument();
          }}
          onSaveDocument={() => {
            void handleSaveDocument();
          }}
          onOpenExportModal={() => setExportModalOpen(true)}
          onPrint={() => handleOpenPrintModal('none')}
          onOpenSettings={() => {
            setSettingsInitialTab('ai');
            setSettingsOpen(true);
          }}
        />
      )}

      {/* Rich Formatting & AI Guardrails Toolbar (Hidden in Focus Mode) */}
      {!focusMode && (
        <FormatToolbar
          editor={editor}
          theme={theme}
          fontChoice={fontChoice}
          printLayout={printLayout}
          focusMode={focusMode}
          proofreadEnabled={proofreadEnabled}
          editPassActive={editPassActive}
          rewriteAllowed={rewriteAllowed}
          findOpen={findOpen}
          commentsOpen={commentsOpen}
          openCommentCount={openCommentCount}
          hasCustomIndent={hasNonZeroIndent(activeParagraphIndent)}
          activeLineSpacing={activeLineSpacing}
          onChangeTheme={setTheme}
          onChangeFont={setFontChoice}
          onSetPrintLayout={(paged) => setPrintLayout(paged)}
          onOpenPageSetup={() => setPageSetupModalOpen(true)}
          onToggleFocusMode={() => setFocusMode((f) => !f)}
          onToggleProofread={() => setProofreadEnabled((p) => !p)}
          onToggleEditPass={handleToggleEditPass}
          onToggleRewriteAllowed={() => {
            setRewriteAllowed((prev) => {
              const next = !prev;
              if (!next) {
                setRewriteError(null);
              }
              return next;
            });
          }}
          onToggleFind={() => setFindOpen((f) => !f)}
          onAddComment={handleOpenCommentComposer}
          onToggleComments={() => setCommentsOpen((prev) => !prev)}
          onInsertPageBreak={() => editor?.chain().focus().insertPageBreak().run()}
          onRequestInsertLink={handleRequestInsertLink}
          onOpenInsertImage={() => setInsertImageModalOpen(true)}
          onOpenInsertTable={() => setInsertTableModalOpen(true)}
          onOpenIndentModal={handleOpenIndentModal}
          onApplyLineSpacing={handleApplyLineSpacing}
          onResetLineSpacing={handleResetLineSpacing}
        />
      )}

      {/* Contextual Table & Image Toolbars (Visible only when editing a table or image) */}
      {!focusMode && editor && isTableSelected && !selectedImageMeta && (
        <TableContextBar editor={editor} />
      )}
      {!focusMode && editor && selectedImageMeta && (
        <ImageContextBar
          editor={editor}
          width={selectedImageMeta.width}
          align={selectedImageMeta.align}
        />
      )}

      {/* Focus Mode Minimal Exit Button */}
      {focusMode && (
        <div className="no-print fixed top-3 right-4 z-30">
          <button
            type="button"
            onClick={() => setFocusMode(false)}
            className="px-3 py-1.5 text-xs font-medium rounded border cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-secondary)',
            }}
          >
            Exit Focus Mode (Ctrl+Shift+F)
          </button>
        </div>
      )}

      {/* Long Editing Pass Rolling Window Bar */}
      {!focusMode && proofreadEnabled && editPassActive && (
        <EditPassBar
          activeWindow={editPassWindow}
          windowIssueCount={editPassWindowIssues.length}
          isChecking={proofreadStatus === 'checking'}
          autoFollowCursor={editPassAutoFollow}
          aheadParagraphs={aiSettings.editPassAheadParagraphs}
          onStartAtCursor={handleEditPassStartAtCursor}
          onPrevWindow={handleEditPassPrevWindow}
          onNextWindow={handleEditPassNextWindow}
          onToggleAutoFollow={() => setEditPassAutoFollow((prev) => !prev)}
          onChangeAheadParagraphs={(count) => {
            const nextSettings = { ...aiSettingsRef.current, editPassAheadParagraphs: count };
            aiSettingsRef.current = nextSettings;
            setAiSettings(nextSettings);
            if (editPassWindowRef.current) {
              runEditPassAtBlock(editPassWindowRef.current.startIndex, false);
            }
          }}
          onOpenWindowIssue={() => {
            if (editPassWindowIssues.length > 0) {
              setSelectedIssueId(editPassWindowIssues[0].id);
            }
          }}
          onClose={handleToggleEditPass}
        />
      )}

      {/* Gated AI Rewrite Prompt Bar — only visible when user explicitly grants permission */}
      {!focusMode && rewriteAllowed && (
        <RewritePromptBar
          prompt={rewritePrompt}
          scope={hasSelection ? 'selection' : 'document'}
          rewriteModelName={activeRewriteModelName}
          isGenerating={rewriteLoading}
          statusMessage={rewriteStatusMessage}
          error={rewriteError}
          onChangePrompt={setRewritePrompt}
          onRunRewrite={handleRunRewrite}
          onClosePermission={() => {
            setRewriteAllowed(false);
            setRewriteError(null);
          }}
        />
      )}

      {/* Find & Replace Utility Bar */}
      {findOpen && (
        <div
          role="region"
          aria-label="Find and replace"
          className="no-print flex flex-wrap items-center gap-2 px-4 py-2 border-b text-xs shrink-0"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <input
            type="text"
            aria-label="Find text"
            value={findQuery}
            onChange={(e) => {
              setFindQuery(e.target.value);
              setFindMatchIdx(0);
            }}
            placeholder="Find..."
            className="h-8 px-2.5 rounded border w-44"
            style={{
              backgroundColor: 'var(--bg-sheet)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          />
          <span className="font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {findQuery ? `${findMatches.length > 0 ? (findMatchIdx % findMatches.length) + 1 : 0}/${findMatches.length}` : '0/0'}
          </span>
          <button
            type="button"
            onClick={() => jumpToFindMatch(findMatchIdx - 1)}
            disabled={findMatches.length === 0}
            aria-label="Previous match"
            className="w-7 h-7 inline-flex items-center justify-center rounded border cursor-pointer disabled:opacity-40"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => jumpToFindMatch(findMatchIdx + 1)}
            disabled={findMatches.length === 0}
            aria-label="Next match"
            className="w-7 h-7 inline-flex items-center justify-center rounded border cursor-pointer disabled:opacity-40"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>

          <input
            type="text"
            aria-label="Replace with"
            value={replaceQuery}
            onChange={(e) => setReplaceQuery(e.target.value)}
            placeholder="Replace with..."
            className="h-8 px-2.5 rounded border w-44"
            style={{
              backgroundColor: 'var(--bg-sheet)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          />
          <button
            type="button"
            onClick={handleReplaceCurrent}
            disabled={findMatches.length === 0}
            className="inline-flex items-center gap-1 px-2.5 h-8 rounded border cursor-pointer disabled:opacity-40"
            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
          >
            <Replace className="w-3 h-3" />
            <span>Replace</span>
          </button>
          <button
            type="button"
            onClick={handleReplaceAll}
            disabled={findMatches.length === 0}
            className="px-2.5 h-8 rounded border cursor-pointer disabled:opacity-40"
            style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
          >
            Replace All
          </button>
          <button
            type="button"
            onClick={() => setFindOpen(false)}
            aria-label="Close find and replace"
            className="ml-auto w-7 h-7 inline-flex items-center justify-center rounded cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Inline Link Insertion Bar */}
      {linkBarOpen && (
        <form
          onSubmit={handleApplyLink}
          className="no-print flex flex-wrap items-center gap-2 px-4 py-2 border-b text-xs shrink-0"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <LinkIcon className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
          <input
            type="url"
            aria-label="Link URL"
            value={linkUrlInput}
            onChange={(e) => setLinkUrlInput(e.target.value)}
            placeholder="https://example.com"
            className="h-8 px-2.5 rounded border w-72 font-mono"
            style={{
              backgroundColor: 'var(--bg-sheet)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          />
          <button
            type="submit"
            className="h-8 px-3 rounded font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            Apply Link
          </button>
          <button
            type="button"
            onClick={() => {
              editor?.chain().focus().unsetLink().run();
              setLinkBarOpen(false);
            }}
            className="h-8 px-2.5 rounded border cursor-pointer"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            Remove
          </button>
          <button
            type="button"
            onClick={() => setLinkBarOpen(false)}
            aria-label="Cancel link edit"
            className="ml-auto w-7 h-7 inline-flex items-center justify-center rounded cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </form>
      )}

      {/* Main Workspace: Left Rail (Outline + Scrivener Project Notes) + Document Editor + Side-by-Side Revision Window */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {!focusMode && (
          <LeftWorkspaceRail
            isOpen={outlineOpen}
            mode={leftRailMode}
            theme={theme}
            nodes={outlineTree}
            activeHeadingId={activeHeadingId}
            storyNotes={storyNotes}
            activeDocumentId={activeDoc.id}
            activeDocumentTitle={activeDoc.title}
            detachedPanels={detachedPanels}
            onChangeMode={setLeftRailMode}
            onCloseMobile={() => setOutlineOpen(false)}
            onJumpToHeading={handleJumpToHeading}
            onInsertHeading={handleInsertHeading}
            onCreateStoryNote={handleCreateStoryNote}
            onUpdateStoryNote={handleUpdateStoryNote}
            onTogglePinStoryNote={handleTogglePinStoryNote}
            onDeleteStoryNote={handleDeleteStoryNote}
            onDetachPanel={(panel) => {
              void handleDetachPanel(panel);
            }}
            onRedockPanel={(panel) => {
              void handleRedockPanel(panel);
            }}
          />
        )}

        {/* Primary Document Canvas */}
        <main
          ref={mainScrollRef}
          className="pw-print-container flex-1 min-w-0 overflow-y-auto px-4 sm:px-8 py-6"
        >
          {printLayout && !focusMode && (
            <>
              {/* Non-printed document title strip sits above the margin ruler so Page 1 top margin is 100% exact */}
              <div
                className="no-print mx-auto mb-2 pb-1.5 border-b"
                style={{
                  width: '100%',
                  maxWidth: `${activePageLayoutPx.widthPx}px`,
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <input
                  type="text"
                  aria-label="Document title"
                  value={activeDoc.title}
                  onChange={(e) => handleRenameTitle(e.target.value)}
                  placeholder="Document title..."
                  className="w-full bg-transparent text-xs font-medium tracking-wide focus:outline-none"
                  style={{ color: 'var(--text-muted)' }}
                />
              </div>
              <PageMarginRuler
                pageSetup={activePageSetup}
                totalPages={paginationPlan?.totalPages ?? 1}
                manualBreakCount={paginationPlan?.manualBreakCount ?? 0}
                onChangeMargins={(next) => handleUpdatePageSetup(next)}
                onOpenPageSetup={() => setPageSetupModalOpen(true)}
              />
            </>
          )}
          <div
            className={
              printLayout
                ? 'pw-print-sheet pw-crt-text'
                : 'pw-fluid-sheet max-w-3xl mx-auto px-2 sm:px-6 py-4 pw-crt-text'
            }
            data-print-layout={printLayout ? 'true' : 'false'}
            style={
              printLayout
                ? ({
                    '--page-width': `${activePageLayoutPx.widthPx}px`,
                    '--page-min-height': `${activePageLayoutPx.minHeightPx}px`,
                    '--sheet-total-min-height': `${paginationPlan?.totalSheetHeightPx ?? activePageLayoutPx.minHeightPx}px`,
                    '--page-pad-top': `${activePageLayoutPx.paddingTopPx}px`,
                    '--page-pad-right': `${activePageLayoutPx.paddingRightPx}px`,
                    '--page-pad-bottom': `${activePageLayoutPx.paddingBottomPx}px`,
                    '--page-pad-left': `${activePageLayoutPx.paddingLeftPx}px`,
                  } as React.CSSProperties)
                : undefined
            }
          >
            {/* Editable Document Title (rendered inside fluid canvas in Pageless View) */}
            {!printLayout && (
              <div className="no-print mb-5 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <input
                  type="text"
                  aria-label="Document title"
                  value={activeDoc.title}
                  onChange={(e) => handleRenameTitle(e.target.value)}
                  placeholder="Document title..."
                  className="w-full bg-transparent text-xs font-medium tracking-wide focus:outline-none"
                  style={{ color: 'var(--text-muted)' }}
                />
              </div>
            )}

            <div ref={editorHostRef} className="pw-editor-page-host">
              <EditorContent editor={editor} />
            </div>

            {/* Print-Only Author Notes & Comments Appendix (Endnotes mode, or general unanchored notes in Inline mode) */}
            {appendixCommentsToPrint.length > 0 && (
              <section
                className="pw-print-comments-appendix"
                data-has-unanchored={unanchoredPrintableComments.length > 0 ? 'true' : 'false'}
                aria-hidden="true"
              >
                <h2 className="pw-print-comments-appendix-title">
                  {activePrintJob?.commentsMode === 'inline'
                    ? 'General Document Notes'
                    : 'Author Notes & Comments'}
                </h2>
                <p className="pw-print-comments-appendix-subtitle">
                  {activeDoc.title || 'Untitled Document'} · {appendixCommentsToPrint.length}{' '}
                  {appendixCommentsToPrint.length === 1 ? 'note' : 'notes'}
                </p>
                {appendixCommentsToPrint.map((comment) => {
                  const meta = getCommentCategoryMeta(comment.category);
                  const refTag = formatCommentReferenceTag(comment.docNumber, comment.category);
                  return (
                    <div key={comment.id} className="pw-print-comments-appendix-item">
                      <div className="pw-print-comments-appendix-meta">
                        [{refTag}] {meta.crtGlyph} {meta.label}
                        {comment.pageNumber !== null ? ` · Page ${comment.pageNumber}` : ''}
                        {comment.sectionTitle ? ` · ${comment.sectionTitle}` : ''}
                        {comment.resolved ? ' · Resolved' : ''}
                      </div>
                      {comment.quotedText && (
                        <div className="pw-print-comments-appendix-quote">
                          “{comment.quotedText}”
                        </div>
                      )}
                      <div className="pw-print-comments-appendix-body">{comment.body}</div>
                    </div>
                  );
                })}
              </section>
            )}
          </div>
        </main>

        {/* Right-Docked Notes & Comments Sidebar */}
        {!focusMode && !rewriteResult && !detachedPanels.comments && (
          <CommentsSidebar
            isOpen={commentsOpen}
            theme={theme}
            allComments={enrichedComments}
            visibleComments={visibleComments}
            activeCommentId={activeCommentId}
            searchQuery={commentSearch}
            statusFilter={commentStatusFilter}
            categoryFilter={commentCategoryFilter}
            sortMode={commentSortMode}
            composerOpen={commentComposerOpen}
            composerContext={commentComposerContext}
            onChangeSearch={setCommentSearch}
            onChangeStatusFilter={setCommentStatusFilter}
            onChangeCategoryFilter={setCommentCategoryFilter}
            onChangeSortMode={setCommentSortMode}
            onOpenComposer={handleOpenCommentComposer}
            onCancelComposer={() => {
              setCommentComposerOpen(false);
              pendingCommentRangeRef.current = null;
            }}
            onCreateComment={handleCreateComment}
            onSelectComment={handleSelectCommentFromSidebar}
            onUpdateComment={handleUpdateComment}
            onToggleResolveComment={handleToggleResolveComment}
            onDeleteComment={handleDeleteComment}
            onPrintWithComments={() => handleOpenPrintModal('inline')}
            onDetach={() => {
              void handleDetachPanel('comments');
            }}
            onClose={() => setCommentsOpen(false)}
          />
        )}

        {/* Side-by-Side AI Revision Comparison Pane */}
        {rewriteResult && (
          <SideBySideRevisionPane
            result={rewriteResult}
            onApplyReplace={handleApplyRewriteReplace}
            onAppendBelow={handleAppendRewriteBelow}
            onCopyText={handleCopyRewrite}
            copied={copiedRevision}
            onDiscard={() => setRewriteResult(null)}
          />
        )}
      </div>

      {/* Floating Detached Panel Inspector Windows (Web Preview Fallback; Native OS Windows in Tauri Desktop) */}
      {floatingPanels.outline && (
        <FloatingPanelWindow
          title="Document Outline"
          initialX={64}
          initialY={84}
          initialWidth={320}
          initialHeight={520}
          zIndex={44 + Math.max(0, floatingFocusOrder.indexOf('outline'))}
          onFocus={() => bringFloatingToFront('outline')}
          onRedock={() => {
            void handleRedockPanel('outline');
          }}
        >
          <OutlinePaneContent
            nodes={outlineTree}
            activeHeadingId={activeHeadingId}
            isDetachedView
            onJumpToHeading={handleJumpToHeading}
            onInsertHeading={handleInsertHeading}
          />
        </FloatingPanelWindow>
      )}

      {floatingPanels['story-notes'] && (
        <FloatingPanelWindow
          title="Project Notes"
          initialX={108}
          initialY={104}
          initialWidth={360}
          initialHeight={580}
          zIndex={44 + Math.max(0, floatingFocusOrder.indexOf('story-notes'))}
          onFocus={() => bringFloatingToFront('story-notes')}
          onRedock={() => {
            void handleRedockPanel('story-notes');
          }}
        >
          <StoryNotesPanel
            notes={storyNotes}
            activeDocumentId={activeDoc.id}
            activeDocumentTitle={activeDoc.title}
            theme={theme}
            isDetachedView
            onCreateNote={handleCreateStoryNote}
            onUpdateNote={handleUpdateStoryNote}
            onTogglePinNote={handleTogglePinStoryNote}
            onDeleteNote={handleDeleteStoryNote}
          />
        </FloatingPanelWindow>
      )}

      {floatingPanels.comments && (
        <FloatingPanelWindow
          title="Document Notes & Comments"
          initialX={Math.max(120, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 410)}
          initialY={92}
          initialWidth={360}
          initialHeight={580}
          zIndex={44 + Math.max(0, floatingFocusOrder.indexOf('comments'))}
          onFocus={() => bringFloatingToFront('comments')}
          onRedock={() => {
            void handleRedockPanel('comments');
          }}
        >
          <CommentsSidebar
            isOpen
            embeddedInWindow
            isDetachedView
            theme={theme}
            allComments={enrichedComments}
            visibleComments={visibleComments}
            activeCommentId={activeCommentId}
            searchQuery={commentSearch}
            statusFilter={commentStatusFilter}
            categoryFilter={commentCategoryFilter}
            sortMode={commentSortMode}
            composerOpen={commentComposerOpen}
            composerContext={commentComposerContext}
            onChangeSearch={setCommentSearch}
            onChangeStatusFilter={setCommentStatusFilter}
            onChangeCategoryFilter={setCommentCategoryFilter}
            onChangeSortMode={setCommentSortMode}
            onOpenComposer={handleOpenCommentComposer}
            onCancelComposer={() => {
              setCommentComposerOpen(false);
              pendingCommentRangeRef.current = null;
            }}
            onCreateComment={handleCreateComment}
            onSelectComment={handleSelectCommentFromSidebar}
            onUpdateComment={handleUpdateComment}
            onToggleResolveComment={handleToggleResolveComment}
            onDeleteComment={handleDeleteComment}
            onPrintWithComments={() => handleOpenPrintModal('inline')}
            onClose={() => {
              void handleRedockPanel('comments');
            }}
          />
        </FloatingPanelWindow>
      )}

      {/* Contextual Spelling / Grammar Suggestion Popover (Only when Proofreading is ON) */}
      {proofreadEnabled && selectedIssue && (
        <IssuePopover
          issue={selectedIssue}
          totalIssues={issues.length}
          currentIndex={selectedIssueIndex}
          onApply={handleApplyIssue}
          onDismiss={handleDismissIssue}
          onNext={() => {
            if (issues.length <= 1) return;
            const nextIdx = (selectedIssueIndex + 1) % issues.length;
            setSelectedIssueId(issues[nextIdx].id);
          }}
          onClose={() => setSelectedIssueId(null)}
        />
      )}

      {/* Persistent Background AI Model Download & Error Bar */}
      <ModelDownloadBar
        jobs={modelDownloadJobs}
        onCancel={cancelModelDownloadJob}
        onRetry={retryModelDownloadJob}
        onDismiss={dismissModelDownloadJob}
        onPullViaOllama={handlePullModelViaOllamaFromBar}
        onOpenAiSettings={() => {
          setSettingsInitialTab('ai');
          setSettingsOpen(true);
        }}
      />

      {/* Bottom Writing Metrics Status Bar */}
      <StatusBar
        metrics={metrics}
        currentPage={
          printLayout
            ? getPageNumberForCursor(paginationPlan, cursorPos)
            : pagelessPageMetrics.currentPage
        }
        totalPages={printLayout ? (paginationPlan?.totalPages ?? 1) : pagelessPageMetrics.totalPages}
        pageSetupSummary={`${PAGE_SIZE_SPECS[activePageSetup.paperSize].label} · ${
          activePageSetup.orientation === 'landscape' ? 'Landscape' : 'Portrait'
        } · ${formatMarginSummary(activePageSetup)}`}
        activeSectionTitle={activeSectionTitle}
        linkedFileName={activeLinkedFileName}
        hasDirectDiskLink={activeHasDirectDiskLink}
        saveFeedback={saveFeedback}
        proofreadEnabled={proofreadEnabled}
        proofreadStatus={proofreadStatus}
        proofreadError={proofreadError}
        issueCount={issues.length}
        provider={aiSettings.provider}
        activeModel={activeModelName}
        windowLabel={activeWindowLabel}
        openCommentCount={openCommentCount}
        onOpenPageSetup={() => setPageSetupModalOpen(true)}
        onOpenComments={() => setCommentsOpen(true)}
        onRunProofreadNow={runProofread}
        onOpenFirstIssue={() => {
          if (issues.length > 0) {
            setSelectedIssueId(issues[0].id);
          }
        }}
      />

      {/* Google Docs-Style Indentation Options Dialog */}
      <IndentationModal
        isOpen={indentModalOpen}
        initialConfig={activeParagraphIndent}
        hasTextSelection={hasSelection}
        onApply={handleApplyIndent}
        onClose={() => setIndentModalOpen(false)}
      />

      {/* Google Docs-Style Page Setup & Adjustable Margins Dialog */}
      <PageSetupModal
        isOpen={pageSetupModalOpen}
        initialSetup={activePageSetup}
        printLayoutEnabled={printLayout}
        onApply={handleUpdatePageSetup}
        onClose={() => setPageSetupModalOpen(false)}
      />

      {/* Work Document Image & Table Insertion Dialogs */}
      <InsertImageModal
        isOpen={insertImageModalOpen}
        onInsert={handleInsertImage}
        onClose={() => setInsertImageModalOpen(false)}
      />
      <InsertTableModal
        isOpen={insertTableModalOpen}
        onInsert={handleInsertTable}
        onClose={() => setInsertTableModalOpen(false)}
      />

      {/* Save As & Multi-Format Export Modal (DOCX, ODT, PDF, EPUB, MD) */}
      <ExportSaveModal
        isOpen={exportModalOpen}
        documentTitle={activeDoc.title}
        wordCount={metrics.words}
        linkedFileName={activeLinkedFileName}
        hasDirectDiskLink={activeHasDirectDiskLink}
        onExport={handleExportDocument}
        onClose={() => setExportModalOpen(false)}
      />

      {/* Print Options Modal (Clean Manuscript vs Pages + Inline Comments vs Notes Appendix) */}
      <PrintOptionsModal
        isOpen={printModalOpen}
        initialCommentsMode={printModalInitialMode}
        documentTitle={activeDoc.title}
        pageSetupSummary={`${PAGE_SIZE_SPECS[activePageSetup.paperSize].label} · ${
          activePageSetup.orientation === 'landscape' ? 'Landscape' : 'Portrait'
        } · ${formatMarginSummary(activePageSetup)}`}
        comments={enrichedComments}
        onExecutePrint={handleExecutePrint}
        onOpenPageSetup={() => setPageSetupModalOpen(true)}
        onClose={() => setPrintModalOpen(false)}
      />

      {/* AI Model Settings, Shortcuts & Cross-Platform Build Guide Modal */}
      <SettingsModal
        isOpen={settingsOpen}
        initialTab={settingsInitialTab}
        settings={aiSettings}
        onUpdateSettings={setAiSettings}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
