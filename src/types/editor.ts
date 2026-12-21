export type ThemeMode = 'amber' | 'cyberpunk' | 'light';

export type AiProvider = 'cloud' | 'ollama';

export type EditorFontChoice = 'mono' | 'sans' | 'serif';

export interface WriterDocument {
  id: string;
  title: string;
  contentHtml: string;
  updatedAt: number;
}

export interface FlatHeading {
  id: string;
  level: 1 | 2 | 3;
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

export interface AiSettings {
  provider: AiProvider;
  ollamaBaseUrl: string;
  ollamaModel: string;
  cloudModel: string;
  autoCheckDelayMs: number;
  crtScanlines: boolean;
}
