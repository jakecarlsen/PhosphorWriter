import type { AiSettings, RawProofreadIssue } from '../types/editor';
import {
  markdownToHtml,
  normalizeOllamaBaseUrl,
  sanitizeHtmlForEditor,
} from '../utils/documentLogic';

export interface ProofreadResponse {
  issues: RawProofreadIssue[];
  modelUsed: string;
}

export interface RewriteApiResponse {
  revisedHtml: string;
  changesSummary: string[];
  modelUsed: string;
}

export interface OllamaModelInfo {
  name: string;
  size?: number;
  modified_at?: string;
}

/**
 * Detects whether PhosphorWrite is running inside the standalone native Tauri
 * desktop wrapper (macOS / Linux / Windows) where no Express backend exists.
 */
export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const proto = window.location?.protocol ?? '';
  const host = window.location?.hostname ?? '';
  return (
    proto === 'tauri:' ||
    host === 'tauri.localhost' ||
    '__TAURI_INTERNALS__' in window ||
    '__TAURI__' in window
  );
}

/**
 * Safely reads and parses JSON from a Fetch Response without ever calling
 * response.json() directly on HTML or empty bodies (which causes WebKit/Safari
 * to throw "The string did not match the expected pattern.").
 */
async function readJsonResponse<T>(
  resp: Response
): Promise<{ data: T | null; rawText: string }> {
  const rawText = await resp.text().catch(() => '');
  const contentType = resp.headers.get('content-type')?.toLowerCase() ?? '';
  const trimmed = rawText.trim();

  if (!trimmed || contentType.includes('text/html') || trimmed.startsWith('<!') || trimmed.startsWith('<html')) {
    return { data: null, rawText };
  }

  try {
    return { data: JSON.parse(trimmed) as T, rawText };
  } catch {
    return { data: null, rawText };
  }
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as Record<string, unknown>;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callOllamaChat(
  rawBaseUrl: string,
  model: string,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  format?: 'json',
  options?: { temperature?: number }
): Promise<string> {
  const baseUrl = normalizeOllamaBaseUrl(rawBaseUrl);
  const inTauri = isTauriRuntime();

  // Only attempt the local Express bridge when running in the hosted web app
  let proxyErrorMsg: string | null = null;
  if (!inTauri) {
    const payload = { baseUrl, model, messages, format };
    const proxyResp = await fetch('/api/ollama/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => null);

    if (proxyResp) {
      const { data } = await readJsonResponse<{ message?: { content?: string }; error?: string }>(proxyResp);
      if (proxyResp.ok && data && typeof data.message?.content === 'string') {
        return data.message.content;
      }
      if (data?.error) {
        proxyErrorMsg = data.error;
      }
    }
  }

  // Direct connection to local Ollama (primary path in native macOS/Linux Tauri app)
  try {
    const directResp = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        ...(format ? { format } : {}),
        ...(options ? { options } : {}),
      }),
    });
    const { data, rawText } = await readJsonResponse<{
      message?: { content?: string };
      error?: string;
    }>(directResp);

    if (!directResp.ok) {
      const detail = data?.error || rawText.trim() || `HTTP ${directResp.status}`;
      if (directResp.status === 403) {
        throw new Error(
          `Ollama blocked the request (HTTP 403 CORS). On macOS, run: launchctl setenv OLLAMA_ORIGINS "*" then quit and reopen the Ollama app.`
        );
      }
      throw new Error(`Ollama error (${directResp.status}): ${detail}`);
    }

    if (!data) {
      throw new Error(`Ollama returned an unexpected non-JSON response from ${baseUrl}/api/chat.`);
    }

    return data.message?.content ?? '';
  } catch (directError) {
    if (proxyErrorMsg) {
      throw new Error(proxyErrorMsg);
    }
    const msg = directError instanceof Error ? directError.message : 'Connection failed';
    if (msg.startsWith('Ollama error') || msg.startsWith('Ollama blocked')) {
      throw new Error(msg);
    }
    if (inTauri) {
      throw new Error(
        `Could not reach Ollama at ${baseUrl} (${msg}). Make sure Ollama is running. If macOS blocks local origins, run: launchctl setenv OLLAMA_ORIGINS "*" then quit and reopen Ollama.`
      );
    }
    throw new Error(
      `Local Ollama unreachable at ${baseUrl} (${msg}). Start Ollama with OLLAMA_ORIGINS="*" ollama serve, or switch to Cloud API in Settings.`
    );
  }
}

export async function fetchOllamaModels(rawBaseUrl: string): Promise<OllamaModelInfo[]> {
  const baseUrl = normalizeOllamaBaseUrl(rawBaseUrl);
  const inTauri = isTauriRuntime();

  let proxyErrorMsg: string | null = null;
  if (!inTauri) {
    const proxyResp = await fetch('/api/ollama/tags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl }),
    }).catch(() => null);

    if (proxyResp) {
      const { data } = await readJsonResponse<{ models?: OllamaModelInfo[]; error?: string }>(proxyResp);
      if (proxyResp.ok && data && Array.isArray(data.models)) {
        return data.models;
      }
      if (data?.error) {
        proxyErrorMsg = data.error;
      }
    }
  }

  try {
    const directResp = await fetch(`${baseUrl}/api/tags`);
    const { data, rawText } = await readJsonResponse<{
      models?: OllamaModelInfo[];
      error?: string;
    }>(directResp);

    if (!directResp.ok) {
      const detail = data?.error || rawText.trim() || `HTTP ${directResp.status}`;
      if (directResp.status === 403) {
        throw new Error(
          `Ollama blocked the connection (HTTP 403). On macOS, run: launchctl setenv OLLAMA_ORIGINS "*" then quit and reopen Ollama.`
        );
      }
      throw new Error(`Ollama returned HTTP ${directResp.status}: ${detail}`);
    }

    if (!data) {
      throw new Error(`Unexpected non-JSON response from ${baseUrl}/api/tags.`);
    }

    return Array.isArray(data.models) ? data.models : [];
  } catch (directError) {
    if (proxyErrorMsg) {
      throw new Error(proxyErrorMsg);
    }
    const msg = directError instanceof Error ? directError.message : 'Connection failed';
    if (msg.startsWith('Ollama ') || msg.startsWith('Unexpected non-JSON')) {
      throw new Error(msg);
    }
    if (inTauri) {
      throw new Error(
        `Could not connect to Ollama at ${baseUrl} (${msg}). Ensure the Ollama app is open. If macOS blocks local origins, run: launchctl setenv OLLAMA_ORIGINS "*" then quit and reopen Ollama.`
      );
    }
    throw new Error(
      `Could not connect to Ollama at ${baseUrl}. Start Ollama locally or set OLLAMA_ORIGINS="*" when accessing from a browser.`
    );
  }
}

export async function proofreadText(
  text: string,
  settings: AiSettings
): Promise<ProofreadResponse> {
  const charBudget = Math.max(400, settings.maxWindowChars || 3000);
  const chunk = text.slice(0, charBudget);

  if (!chunk.trim()) {
    return { issues: [], modelUsed: settings.provider === 'ollama' ? settings.ollamaModel : settings.cloudModel };
  }

  if (settings.provider === 'cloud') {
    if (isTauriRuntime()) {
      throw new Error(
        'Cloud API is only available in the hosted web app. Switch to Local Ollama in Settings for the standalone desktop app.'
      );
    }
    const response = await fetch('/api/ai/proofread', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: chunk, model: settings.cloudModel }),
    });
    const { data } = await readJsonResponse<{
      issues?: RawProofreadIssue[];
      model?: string;
      error?: string;
    }>(response);
    if (!response.ok || !data) {
      throw new Error(data?.error || `Proofread failed (HTTP ${response.status})`);
    }
    return {
      issues: Array.isArray(data.issues) ? data.issues : [],
      modelUsed: data.model || settings.cloudModel,
    };
  }

  // Concise copyedit prompt tuned for fast lightweight local Gemma models (e2b / e4b / 4b / 12b)
  const systemPrompt =
    'Strict copyeditor: flag ONLY clear spelling and grammar errors. Never rewrite style or voice. ' +
    'Return ONLY valid JSON: {"issues":[{"original":"exact wrong substring","suggestion":"fix","category":"spelling"|"grammar","explanation":"brief reason","context":"4-8 surrounding words"}]}. ' +
    'If none, return {"issues":[]}.';

  const content = await callOllamaChat(
    settings.ollamaBaseUrl,
    settings.ollamaModel,
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `Proofread ONLY this excerpt:\n\n${chunk}` },
    ],
    'json',
    { temperature: 0.1 }
  );

  const parsed = extractJsonObject(content);
  const rawIssues = Array.isArray(parsed?.issues) ? (parsed.issues as RawProofreadIssue[]) : [];
  return {
    issues: rawIssues,
    modelUsed: settings.ollamaModel,
  };
}

export async function rewriteText(
  text: string,
  instructions: string,
  settings: AiSettings
): Promise<RewriteApiResponse> {
  if (settings.provider === 'cloud') {
    if (isTauriRuntime()) {
      throw new Error(
        'Cloud API is only available in the hosted web app. Switch to Local Ollama in Settings for the standalone desktop app.'
      );
    }
    const response = await fetch('/api/ai/rewrite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, instructions, model: settings.cloudModel }),
    });
    const { data } = await readJsonResponse<{
      revisedHtml?: string;
      changesSummary?: string[];
      model?: string;
      error?: string;
    }>(response);
    if (!response.ok || !data) {
      throw new Error(data?.error || `Rewrite failed (HTTP ${response.status})`);
    }
    return {
      revisedHtml: sanitizeHtmlForEditor(data.revisedHtml || ''),
      changesSummary: Array.isArray(data.changesSummary) ? data.changesSummary : [],
      modelUsed: data.model || settings.cloudModel,
    };
  }

  // Local Ollama rewriting
  const systemPrompt =
    'You are an executive writing editor. Revise the user text strictly according to their instructions while preserving all factual details. ' +
    'Use clean semantic HTML (<h2>, <h3>, <p>, <ul>, <li>, <strong>, <em>) to make key actions scannable and bold important deadlines or owners. ' +
    'Return valid JSON: {"revisedHtml":"...","changesSummary":["change 1","change 2","change 3"]}.';

  const content = await callOllamaChat(
    settings.ollamaBaseUrl,
    settings.ollamaModel,
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `Instructions:\n${instructions}\n\nOriginal text:\n${text.slice(0, 18000)}` },
    ],
    'json'
  );

  const parsed = extractJsonObject(content);
  if (parsed && typeof parsed.revisedHtml === 'string' && parsed.revisedHtml.trim()) {
    return {
      revisedHtml: sanitizeHtmlForEditor(parsed.revisedHtml),
      changesSummary: Array.isArray(parsed.changesSummary)
        ? (parsed.changesSummary as string[]).map(String)
        : ['Revised using local Ollama model'],
      modelUsed: settings.ollamaModel,
    };
  }

  // Graceful fallback if local model emitted Markdown instead of JSON
  return {
    revisedHtml: sanitizeHtmlForEditor(markdownToHtml(content)),
    changesSummary: ['Revised using local Ollama model'],
    modelUsed: settings.ollamaModel,
  };
}
