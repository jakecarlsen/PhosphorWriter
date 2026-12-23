export type ThemeMode = 'amber' | 'amber84' | 'cyberpunk' | 'light';

export type AiProvider = 'embedded' | 'ollama' | 'cloud';

export type EditorFontChoice = 'mono' | 'crt' | 'sans' | 'serif';

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export type ParagraphTextStyle =
  | 'body'
  | 'title'
  | 'subtitle'
  | 'lead'
  | 'caption'
  | 'footnote'
  | 'callout'
  | 'epigraph';

export interface LineSpacingConfig {
  /** CSS unitless line-height multiplier (e.g. 1.0, 1.15, 1.5, 2.0, or custom 0.8–4.0); null = theme default */
  lineHeight: number | null;
  /** Paragraph spacing before in pt (0–72); null = theme default */
  spaceBeforePt: number | null;
  /** Paragraph spacing after in pt (0–72); null = theme default */
  spaceAfterPt: number | null;
}

export type SpecialIndentType = 'none' | 'first-line' | 'hanging';

export interface ParagraphIndentConfig {
  /** Left paragraph indent in inches (0 to 4) */
  leftIndent: number;
  /** Right paragraph indent in inches (0 to 4) */
  rightIndent: number;
  /** Special first-line or hanging indent mode */
  specialType: SpecialIndentType;
  /** Special indent amount in inches (e.g. 0.5) */
  specialIndent: number;
}

export type EditableFileFormat = 'docx' | 'odt' | 'md';

export type PagePaperSize = 'letter' | 'a4' | 'legal';

export type PageOrientation = 'portrait' | 'landscape';

export interface PageSetupConfig {
  paperSize: PagePaperSize;
  orientation: PageOrientation;
  /** Top page margin in inches */
  marginTop: number;
  /** Right page margin in inches */
  marginRight: number;
  /** Bottom page margin in inches */
  marginBottom: number;
  /** Left page margin in inches */
  marginLeft: number;
  /** When true (default), keep at least 2 lines together when splitting paragraphs across pages; when false, allow single-line splits */
  widowOrphanControl?: boolean;
}

export type CommentCategory = 'idea' | 'revision' | 'research' | 'continuity' | 'question';

export type CommentSortMode = 'doc-order' | 'newest' | 'oldest' | 'category' | 'status';

export type CommentStatusFilter = 'open' | 'resolved' | 'all';

export type PrintCommentsMode = 'none' | 'inline' | 'endnotes';

export interface DocumentComment {
  id: string;
  /** Semantic category used for color-coding AND monochrome CRT 84 visual clues */
  category: CommentCategory;
  /** Author's note body */
  body: string;
  /** Short excerpt of the anchored passage (or empty for general notes) */
  quotedText: string;
  /** Optional nearest heading title where the note lives */
  sectionTitle?: string;
  createdAt: number;
  updatedAt: number;
  resolved: boolean;
}

export type StoryNoteCategory =
  | 'general'
  | 'plot'
  | 'setting'
  | 'character'
  | 'world'
  | 'technical';

export type StoryNoteSortMode = 'pinned-recent' | 'newest' | 'title' | 'category';

export interface StoryNote {
  id: string;
  title: string;
  category: StoryNoteCategory;
  body: string;
  tags: string[];
  pinned: boolean;
  /** Optional document id to link a note to a specific manuscript; undefined = Project-wide */
  documentId?: string;
  createdAt: number;
  updatedAt: number;
}

export type LeftRailMode = 'outline' | 'story-notes' | 'stacked';

export type DetachablePanelId = 'outline' | 'story-notes' | 'comments';

export interface InstalledLocalModel {
  id: string;
  name: string;
  fileName: string;
  filePath: string;
  sizeBytes: number;
  family?: string;
  generation?: number;
  parameterLabel?: string;
  quantization?: string;
  repoId?: string;
  revision?: string;
  downloadedAt: number;
  /** True if user browsed and linked their own GGUF file outside PhosphorWrite's managed folder */
  isExternal?: boolean;
}

export interface WriterDocument {
  id: string;
  title: string;
  contentHtml: string;
  updatedAt: number;
  /** Author comments & margin notes attached to this document */
  comments?: DocumentComment[];
  /** Native desktop disk path (macOS/Linux Tauri) for direct Cmd+S overwrite */
  sourceFilePath?: string;
  /** Display filename of the linked source file (e.g. "MyNovel.docx") */
  sourceFileName?: string;
  /** Editable format of the linked source file */
  sourceFormat?: EditableFileFormat;
  /** Document page size, orientation, and margins (inches) */
  pageSetup?: PageSetupConfig;
}

export interface FlatHeading {
  id: string;
  level: HeadingLevel;
  text: string;
  pos: number;
}

export interface OutlineNode extends FlatHeading {
  children: OutlineNode[];
}

export type ProofreadCategory = 'spelling' | 'grammar';

export interface RawProofreadIssue {
  original: string;
  suggestion: string;
  category: ProofreadCategory;
  explanation: string;
  context?: string;
}

export interface ProofreadIssue extends RawProofreadIssue {
  id: string;
  /** 0-based character offsets within plain text */
  from: number;
  to: number;
}

export interface ProseMirrorIssueRange extends ProofreadIssue {
  /** ProseMirror document positions */
  pmFrom: number;
  pmTo: number;
}

export interface RewriteResult {
  originalText: string;
  instructions: string;
  revisedHtml: string;
  changesSummary: string[];
  scope: 'document' | 'selection';
  modelUsed: string;
  providerUsed: AiProvider;
  generatedAt: number;
}

export interface DocumentMetrics {
  words: number;
  lines: number;
  characters: number;
  charactersNoSpaces: number;
  paragraphs: number;
  readingTimeMinutes: number;
}

export interface TextBlockSpan {
  /** 0-based index among non-empty text blocks */
  index: number;
  /** ProseMirror position before the block node */
  nodePos: number;
  /** ProseMirror position after the block node */
  nodeEnd: number;
  /** Plain text inside the block */
  text: string;
}

export interface ProofreadWindowSelection {
  mode: 'writing-lookback' | 'edit-pass';
  /** Inclusive 0-based start block index */
  startIndex: number;
  /** Inclusive 0-based end block index */
  endIndex: number;
  /** Total non-empty blocks in the document */
  totalBlocks: number;
  /** ProseMirror document positions spanning the selected blocks */
  pmFrom: number;
  pmTo: number;
  /** Text slice to send to the AI */
  text: string;
  /** Individual block node spans for visual Edit Pass highlighting */
  blockRanges: Array<{ from: number; to: number }>;
}

export interface AiSettings {
  provider: AiProvider;
  ollamaBaseUrl: string;
  /** Fast local model used for background spelling & grammar proofreading (Ollama) */
  ollamaModel: string;
  /** Larger, more capable local model used when AI Rewrite permission is toggled ON (Ollama) */
  ollamaRewriteModel: string;
  /** Unload the idle local model before loading the other model to protect 16–18GB RAM */
  autoUnloadOnModelSwap: boolean;
  /** Built-in Zero-Ollama llama-server local port */
  embeddedServerPort: number;
  /** Absolute disk path to the active fast proofread .gguf model */
  embeddedProofreadModelPath: string;
  /** Absolute disk path to the active deep rewrite .gguf model */
  embeddedRewriteModelPath: string;
  /** Tracked metadata for downloaded or linked local .gguf models */
  embeddedModelsMetadata?: InstalledLocalModel[];
  /** Cloud API fallback model (web / Android DeX) */
  cloudModel: string;
  autoCheckDelayMs: number;
  crtScanlines: boolean;
  /** Dual-layer P3 amber phosphor halation bloom in CRT 84 mode */
  crtBloom: boolean;
  /** Smoked-glass CRT bezel vignette in CRT 84 mode */
  crtVignette: boolean;
  /** Subtle synthesized 1980s terminal keyswitch clicks while typing (off by default) */
  crtKeyclicks: boolean;
  /** Number of paragraphs behind/including cursor checked while writing */
  lookbackParagraphs: number;
  /** Number of paragraphs ahead checked per chunk in Long Edit Pass mode */
  editPassAheadParagraphs: number;
  /** Character cap per AI proofread chunk (protects small/fast short-context models) */
  maxWindowChars: number;
}
