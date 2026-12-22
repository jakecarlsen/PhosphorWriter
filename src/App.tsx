import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import Placeholder from '@tiptap/extension-placeholder';
import Highlight from '@tiptap/extension-highlight';
import { ChevronDown, ChevronUp, Link as LinkIcon, Replace, X } from 'lucide-react';
import type {
  AiSettings,
  EditorFontChoice,
  FlatHeading,
  ProseMirrorIssueRange,
  RewriteResult,
  ThemeMode,
  WriterDocument,
} from './types/editor';
import { DEFAULT_DOCUMENTS } from './data/seedDocuments';
import {
  buildOutlineTree,
  computeMetrics,
  findActiveHeadingId,
  htmlToMarkdown,
  markdownToHtml,
  sanitizeHtmlForEditor,
} from './utils/documentLogic';
import {
  extractTextWithPosMap,
  mapRawIssuesToProseMirror,
  ProofreadDecorations,
  proofreadPluginKey,
} from './extensions/proofreadPlugin';
import { isTauriRuntime, proofreadText, rewriteText } from './services/aiService';
import { TopBar } from './components/TopBar';
import { FormatToolbar } from './components/FormatToolbar';
import { OutlineSidebar } from './components/OutlineSidebar';
import { StatusBar } from './components/StatusBar';
import { RewritePromptBar, SideBySideRevisionPane } from './components/RewriteStudio';
import { IssuePopover } from './components/IssuePopover';
import { SettingsModal } from './components/SettingsModal';

const STORAGE_DOCS_KEY = 'phosphorwrite_docs_v1';
const STORAGE_PREFS_KEY = 'phosphorwrite_prefs_v1';

const DEFAULT_AI_SETTINGS: AiSettings = {
  provider: 'cloud',
  ollamaBaseUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'gemma4:12b',
  cloudModel: 'gemini-helium',
  autoCheckDelayMs: 2500,
  crtScanlines: true,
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

interface StoredPrefs {
  theme: ThemeMode;
  fontChoice: EditorFontChoice;
  printLayout: boolean;
  proofreadEnabled: boolean;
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
      // Standalone Tauri app has no Express /api/ai/* backend — keep Local Ollama active
      if (inTauri && mergedAi.provider === 'cloud') {
        mergedAi.provider = 'ollama';
      }
      return {
        theme: parsed.theme ?? 'amber',
        fontChoice: parsed.fontChoice ?? 'mono',
        printLayout: Boolean(parsed.printLayout),
        proofreadEnabled: parsed.proofreadEnabled ?? true,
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
    aiSettings: runtimeDefaults,
  };
}

export default function App() {
  const initialPrefs = useMemo(() => loadInitialPrefs(), []);
  const initialDocs = useMemo(() => loadInitialDocuments(), []);

  const [documents, setDocuments] = useState<WriterDocument[]>(initialDocs);
  const [activeDocId, setActiveDocId] = useState<string>(initialDocs[0].id);
  const [theme, setTheme] = useState<ThemeMode>(initialPrefs.theme);
  const [fontChoice, setFontChoice] = useState<EditorFontChoice>(initialPrefs.fontChoice);
  const [printLayout, setPrintLayout] = useState<boolean>(initialPrefs.printLayout);
  const [focusMode, setFocusMode] = useState<boolean>(false);
  const [outlineOpen, setOutlineOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 900 : true
  );
  const [proofreadEnabled, setProofreadEnabled] = useState<boolean>(initialPrefs.proofreadEnabled);
  const [aiSettings, setAiSettings] = useState<AiSettings>(initialPrefs.aiSettings);

  // Rewrite permission is strictly OFF by default
  const [rewriteAllowed, setRewriteAllowed] = useState<boolean>(false);
  const [rewritePrompt, setRewritePrompt] = useState<string>('');
  const [rewriteLoading, setRewriteLoading] = useState<boolean>(false);
  const [rewriteError, setRewriteError] = useState<string | null>(null);
  const [rewriteResult, setRewriteResult] = useState<RewriteResult | null>(null);
  const [rewriteSelectionRange, setRewriteSelectionRange] = useState<{ from: number; to: number } | null>(null);
  const [copiedRevision, setCopiedRevision] = useState<boolean>(false);

  // Live outline, metrics, and proofread state
  const [flatHeadings, setFlatHeadings] = useState<FlatHeading[]>([]);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const [plainText, setPlainText] = useState<string>('');
  const [hasSelection, setHasSelection] = useState<boolean>(false);
  const [issues, setIssues] = useState<ProseMirrorIssueRange[]>([]);
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [proofreadStatus, setProofreadStatus] = useState<'idle' | 'checking' | 'error'>('idle');
  const [proofreadError, setProofreadError] = useState<string | null>(null);

  // Find & Replace, Link Dialog, Settings Modal
  const [findOpen, setFindOpen] = useState<boolean>(false);
  const [findQuery, setFindQuery] = useState<string>('');
  const [replaceQuery, setReplaceQuery] = useState<string>('');
  const [findMatchIdx, setFindMatchIdx] = useState<number>(0);

  const [linkBarOpen, setLinkBarOpen] = useState<boolean>(false);
  const [linkUrlInput, setLinkUrlInput] = useState<string>('');

  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<'ai' | 'shortcuts' | 'desktop'>('ai');

  const activeDoc = useMemo(
    () => documents.find((d) => d.id === activeDocId) ?? documents[0],
    [documents, activeDocId]
  );

  // Refs to avoid stale closures inside TipTap callbacks and debounced timers
  const activeDocIdRef = useRef(activeDocId);
  activeDocIdRef.current = activeDocId;
  const proofreadEnabledRef = useRef(proofreadEnabled);
  proofreadEnabledRef.current = proofreadEnabled;
  const aiSettingsRef = useRef(aiSettings);
  aiSettingsRef.current = aiSettings;
  const dismissedKeysRef = useRef<Set<string>>(new Set());
  const proofreadTimerRef = useRef<number | null>(null);
  const proofreadReqIdRef = useRef<number>(0);
  const isSwitchingDocRef = useRef<boolean>(false);

  // Apply visual theme attributes on <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute(
      'data-scanlines',
      aiSettings.crtScanlines ? 'true' : 'false'
    );
  }, [theme, aiSettings.crtScanlines]);

  // Persist documents & preferences locally
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_DOCS_KEY, JSON.stringify(documents));
    } catch {
      // ignore storage quota issues
    }
  }, [documents]);

  useEffect(() => {
    try {
      const prefs: StoredPrefs = {
        theme,
        fontChoice,
        printLayout,
        proofreadEnabled,
        aiSettings,
      };
      localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  }, [theme, fontChoice, printLayout, proofreadEnabled, aiSettings]);

  const handleSelectIssueFromEditor = useCallback((issue: ProseMirrorIssueRange) => {
    setSelectedIssueId(issue.id);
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
        heading: { levels: [1, 2, 3] },
        link: {
          openOnClick: false,
          HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' },
        },
      }),
      TextAlign.configure({
        types: ['heading', 'paragraph'],
      }),
      Highlight,
      Placeholder.configure({
        placeholder: 'Begin writing... Use Heading 1, 2, and 3 to structure your outline.',
      }),
      ProofreadDecorations.configure({
        onSelectIssue: handleSelectIssueFromEditor,
      }),
    ],
    content: activeDoc.contentHtml,
    editorProps: {
      attributes: {
        class: 'pw-editor-content',
        spellcheck: 'false',
        'aria-label': 'Document editor',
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
          const level = Math.min(3, Math.max(1, node.attrs.level || 1)) as 1 | 2 | 3;
          headings.push({
            id: `h-${idx++}-${pos}`,
            level,
            text: node.textContent,
            pos,
          });
        }
      });
      setFlatHeadings(headings);
      setActiveHeadingId(findActiveHeadingId(headings, ed.state.selection.from));

      if (!isSwitchingDocRef.current) {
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
      setHasSelection(to > from);
      const headings: FlatHeading[] = [];
      let idx = 0;
      ed.state.doc.descendants((node, pos) => {
        if (node.type.name === 'heading') {
          const level = Math.min(3, Math.max(1, node.attrs.level || 1)) as 1 | 2 | 3;
          headings.push({
            id: `h-${idx++}-${pos}`,
            level,
            text: node.textContent,
            pos,
          });
        }
      });
      setActiveHeadingId(findActiveHeadingId(headings, from));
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
        const level = Math.min(3, Math.max(1, node.attrs.level || 1)) as 1 | 2 | 3;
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
  }, [editor]);

  // Push proofread decoration state into ProseMirror whenever enabled/issues/active change
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const tr = editor.state.tr.setMeta(proofreadPluginKey, {
      enabled: proofreadEnabled,
      issues: proofreadEnabled ? issues : [],
      activeIssueId: proofreadEnabled ? selectedIssueId : null,
    });
    editor.view.dispatch(tr);
  }, [editor, proofreadEnabled, issues, selectedIssueId]);

  // Run real AI background spelling & grammar check
  const runProofread = useCallback(async () => {
    if (!editor || editor.isDestroyed || !proofreadEnabledRef.current) return;
    const { text } = extractTextWithPosMap(editor.state.doc);
    if (text.trim().length < 8) {
      setIssues([]);
      setProofreadStatus('idle');
      setProofreadError(null);
      return;
    }

    const reqId = ++proofreadReqIdRef.current;
    setProofreadStatus('checking');
    setProofreadError(null);

    try {
      const response = await proofreadText(text, aiSettingsRef.current);
      if (reqId !== proofreadReqIdRef.current || !proofreadEnabledRef.current || editor.isDestroyed) {
        return;
      }
      const mapped = mapRawIssuesToProseMirror(editor.state.doc, response.issues).filter(
        (item) => !dismissedKeysRef.current.has(`${item.original}::${item.suggestion}`)
      );
      setIssues(mapped);
      setProofreadStatus('idle');
    } catch (err) {
      if (reqId !== proofreadReqIdRef.current) return;
      setProofreadStatus('error');
      setProofreadError(err instanceof Error ? err.message : 'Proofreading failed.');
    }
  }, [editor]);

  // Debounced background proofreading when enabled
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
      return;
    }

    if (settingsOpen || aiSettings.autoCheckDelayMs <= 0) return;

    proofreadTimerRef.current = window.setTimeout(() => {
      runProofread();
    }, aiSettings.autoCheckDelayMs);

    return () => {
      if (proofreadTimerRef.current) {
        window.clearTimeout(proofreadTimerRef.current);
      }
    };
  }, [plainText, proofreadEnabled, settingsOpen, aiSettings.provider, aiSettings.ollamaModel, aiSettings.cloudModel, aiSettings.autoCheckDelayMs, runProofread]);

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
      setRewriteResult(null);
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
      const remaining = documents.filter((d) => d.id !== docId);
      setDocuments(remaining);
      if (docId === activeDocId && editor) {
        const next = remaining[0];
        isSwitchingDocRef.current = true;
        setActiveDocId(next.id);
        setIssues([]);
        setSelectedIssueId(null);
        setRewriteResult(null);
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

  // Import & Export handlers
  const handleImportFile = async (file: File) => {
    const text = await file.text();
    const isHtml = /\.html?$/i.test(file.name);
    const contentHtml = isHtml ? sanitizeHtmlForEditor(text) : markdownToHtml(text);
    const title = file.name.replace(/\.[^.]+$/, '') || 'Imported Document';
    const imported: WriterDocument = {
      id: `doc-${Date.now()}`,
      title,
      contentHtml: contentHtml || '<p></p>',
      updatedAt: Date.now(),
    };
    setDocuments((prev) => [...prev, imported]);
    if (editor) {
      isSwitchingDocRef.current = true;
      setActiveDocId(imported.id);
      setIssues([]);
      setSelectedIssueId(null);
      editor.commands.setContent(imported.contentHtml, { emitUpdate: true });
      window.setTimeout(() => {
        isSwitchingDocRef.current = false;
      }, 0);
    }
  };

  const handleExportMarkdown = () => {
    const md = htmlToMarkdown(activeDoc.contentHtml);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName = (activeDoc.title || 'document').replace(/[^a-z0-9-_ ]/gi, '').trim() || 'document';
    a.download = `${safeName}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Apply or ignore individual proofread issue
  const handleApplyIssue = (issue: ProseMirrorIssueRange) => {
    if (!editor) return;
    editor
      .chain()
      .focus()
      .insertContentAt({ from: issue.pmFrom, to: issue.pmTo }, issue.suggestion)
      .run();
    const nextList = issues.filter((i) => i.id !== issue.id);
    setIssues(nextList);
    setSelectedIssueId(nextList[0]?.id ?? null);
  };

  const handleDismissIssue = (issue: ProseMirrorIssueRange) => {
    dismissedKeysRef.current.add(`${issue.original}::${issue.suggestion}`);
    const nextList = issues.filter((i) => i.id !== issue.id);
    setIssues(nextList);
    setSelectedIssueId(nextList[0]?.id ?? null);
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

    setRewriteLoading(true);
    setRewriteError(null);
    setRewriteSelectionRange(usingSelection ? { from, to } : null);

    try {
      const response = await rewriteText(sourceText, instructions, aiSettings);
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
      setRewriteLoading(false);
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

  // Outline navigation
  const handleJumpToHeading = (pos: number, id: string) => {
    if (!editor) return;
    setActiveHeadingId(id);
    editor.chain().focus().setTextSelection(pos + 1).scrollIntoView().run();
    if (window.innerWidth < 768) {
      setOutlineOpen(false);
    }
  };

  const handleInsertHeading = (level: 1 | 2 | 3) => {
    if (!editor) return;
    editor.chain().focus().setHeading({ level }).run();
  };

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) {
        if (e.key === 'Escape') {
          setFindOpen(false);
          setLinkBarOpen(false);
          setSelectedIssueId(null);
          if (settingsOpen) setSettingsOpen(false);
        }
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'f' && !e.shiftKey) {
        e.preventDefault();
        setFindOpen((prev) => !prev);
      } else if (key === 'f' && e.shiftKey) {
        e.preventDefault();
        setFocusMode((prev) => !prev);
      } else if (key === 'p' && e.shiftKey) {
        e.preventDefault();
        setProofreadEnabled((prev) => !prev);
      } else if (key === 'r' && e.shiftKey) {
        e.preventDefault();
        setRewriteAllowed((prev) => !prev);
      } else if (key === '/') {
        e.preventDefault();
        setSettingsInitialTab('shortcuts');
        setSettingsOpen(true);
      } else if (key === '1' && editor) {
        e.preventDefault();
        editor.chain().focus().setHeading({ level: 1 }).run();
      } else if (key === '2' && editor) {
        e.preventDefault();
        editor.chain().focus().setHeading({ level: 2 }).run();
      } else if (key === '3' && editor) {
        e.preventDefault();
        editor.chain().focus().setHeading({ level: 3 }).run();
      } else if (key === '0' && editor) {
        e.preventDefault();
        editor.chain().focus().setParagraph().run();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editor, settingsOpen]);

  const outlineTree = useMemo(() => buildOutlineTree(flatHeadings), [flatHeadings]);
  const metrics = useMemo(() => computeMetrics(plainText), [plainText]);
  const activeSectionTitle = useMemo(
    () => flatHeadings.find((h) => h.id === activeHeadingId)?.text ?? null,
    [flatHeadings, activeHeadingId]
  );

  const selectedIssueIndex = useMemo(
    () => issues.findIndex((i) => i.id === selectedIssueId),
    [issues, selectedIssueId]
  );
  const selectedIssue = selectedIssueIndex >= 0 ? issues[selectedIssueIndex] : null;

  const activeModelName =
    aiSettings.provider === 'ollama' ? aiSettings.ollamaModel : aiSettings.cloudModel;

  return (
    <div
      className={`h-screen w-full flex flex-col overflow-hidden pw-crt-surface pw-font-${fontChoice}`}
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Top Bar & Document Tabs (Hidden in Focus Mode) */}
      {!focusMode && (
        <TopBar
          documents={documents}
          activeDocId={activeDoc.id}
          outlineOpen={outlineOpen}
          onToggleOutline={() => setOutlineOpen((o) => !o)}
          onSelectDoc={handleSelectDoc}
          onCreateDoc={handleCreateDoc}
          onCloseDoc={handleCloseDoc}
          onImportFile={handleImportFile}
          onExportMarkdown={handleExportMarkdown}
          onPrint={() => window.print()}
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
          rewriteAllowed={rewriteAllowed}
          findOpen={findOpen}
          onChangeTheme={setTheme}
          onChangeFont={setFontChoice}
          onTogglePrintLayout={() => setPrintLayout((p) => !p)}
          onToggleFocusMode={() => setFocusMode((f) => !f)}
          onToggleProofread={() => setProofreadEnabled((p) => !p)}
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
          onRequestInsertLink={handleRequestInsertLink}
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

      {/* Gated AI Rewrite Prompt Bar — only visible when user explicitly grants permission */}
      {!focusMode && rewriteAllowed && (
        <RewritePromptBar
          prompt={rewritePrompt}
          scope={hasSelection ? 'selection' : 'document'}
          isGenerating={rewriteLoading}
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

      {/* Main Workspace: Outline Sidebar + Document Editor + Side-by-Side Revision Window */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {!focusMode && (
          <OutlineSidebar
            nodes={outlineTree}
            activeHeadingId={activeHeadingId}
            isOpen={outlineOpen}
            onCloseMobile={() => setOutlineOpen(false)}
            onJumpToHeading={handleJumpToHeading}
            onInsertHeading={handleInsertHeading}
          />
        )}

        {/* Primary Document Canvas */}
        <main className="pw-print-container flex-1 min-w-0 overflow-y-auto px-4 sm:px-8 py-6">
          <div
            className={
              printLayout
                ? 'pw-print-sheet pw-crt-text'
                : 'pw-fluid-sheet max-w-3xl mx-auto px-2 sm:px-6 py-4 pw-crt-text'
            }
            data-print-layout={printLayout ? 'true' : 'false'}
          >
            {/* Editable Document Title (syncs directly with document tab name) */}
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

            <EditorContent editor={editor} />
          </div>
        </main>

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

      {/* Bottom Writing Metrics Status Bar */}
      <StatusBar
        metrics={metrics}
        activeSectionTitle={activeSectionTitle}
        proofreadEnabled={proofreadEnabled}
        proofreadStatus={proofreadStatus}
        proofreadError={proofreadError}
        issueCount={issues.length}
        provider={aiSettings.provider}
        activeModel={activeModelName}
        onRunProofreadNow={runProofread}
        onOpenFirstIssue={() => {
          if (issues.length > 0) {
            setSelectedIssueId(issues[0].id);
          }
        }}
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
