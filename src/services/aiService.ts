import type { AiSettings, RawProofreadIssue } from '../types/editor';
import { markdownToHtml, sanitizeHtmlForEditor } from '../utils/documentLogic';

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
  baseUrl: string,
  model: string,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  format?: 'json'
): Promise<string> {
  // First attempt through the local Express bridge (avoids browser CORS when run locally).
  // If running in a standalone static / Tauri desktop bundle without Express, fall back to direct fetch.
  const payload = { baseUrl, model, messages, format };
  const proxyResp = await fetch('/api/ollama/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => null);

  if (proxyResp && proxyResp.ok) {
    const data = (await proxyResp.json()) as { message?: { content?: string } };
    return data.message?.content ?? '';
  }

  // Try direct browser -> local Ollama connection (works in Tauri WebView or with OLLAMA_ORIGINS="*")
  try {
    const directResp = await fetch(`${baseUrl.replace(/\/$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: false, ...(format ? { format } : {}) }),
    });
    if (!directResp.ok) {
      const errText = await directResp.text();
      throw new Error(errText || `Ollama returned HTTP ${directResp.status}`);
    }
    const data = (await directResp.json()) as { message?: { content?: string } };
    return data.message?.content ?? '';
  } catch (directError) {
    if (proxyResp) {
      const proxyErr = (await proxyResp.json().catch(() => null)) as { error?: string } | null;
      if (proxyErr?.error) {
        throw new Error(proxyErr.error);
      }
    }
    const msg = directError instanceof Error ? directError.message : 'Unable to connect to local Ollama.';
    throw new Error(
      `Local Ollama unreachable at ${baseUrl} (${msg}). Ensure "ollama serve" is running with OLLAMA_ORIGINS="*", or switch to Cloud API in Settings.`
    );
  }
}

export async function fetchOllamaModels(baseUrl: string): Promise<OllamaModelInfo[]> {
  const proxyResp = await fetch('/api/ollama/tags', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ baseUrl }),
  }).catch(() => null);

  if (proxyResp && proxyResp.ok) {
    const data = (await proxyResp.json()) as { models?: OllamaModelInfo[] };
    return Array.isArray(data.models) ? data.models : [];
  }

  try {
    const directResp = await fetch(`${baseUrl.replace(/\/$/, '')}/api/tags`);
    if (!directResp.ok) {
      throw new Error(`HTTP ${directResp.status}`);
    }
    const data = (await directResp.json()) as { models?: OllamaModelInfo[] };
    return Array.isArray(data.models) ? data.models : [];
  } catch {
    if (proxyResp) {
      const proxyErr = (await proxyResp.json().catch(() => null)) as { error?: string } | null;
      if (proxyErr?.error) {
        throw new Error(proxyErr.error);
      }
    }
    throw new Error(
      `Could not connect to Ollama at ${baseUrl}. Start Ollama locally or set OLLAMA_ORIGINS="*" when accessing from a remote browser.`
    );
  }
}

export async function proofreadText(
  text: string,
  settings: AiSettings
): Promise<ProofreadResponse> {
  if (!text.trim()) {
    return { issues: [], modelUsed: settings.provider === 'ollama' ? settings.ollamaModel : settings.cloudModel };
  }

  if (settings.provider === 'cloud') {
    const response = await fetch('/api/ai/proofread', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model: settings.cloudModel }),
    });
    const data = (await response.json()) as {
      issues?: RawProofreadIssue[];
      model?: string;
      error?: string;
    };
    if (!response.ok) {
      throw new Error(data.error || `Proofread failed (HTTP ${response.status})`);
    }
    return {
      issues: Array.isArray(data.issues) ? data.issues : [],
      modelUsed: data.model || settings.cloudModel,
    };
  }

  // Local Ollama proofreading
  const systemPrompt =
    'You are a strict copyeditor checking ONLY spelling and grammar errors. Never rewrite style. ' +
    'Return ONLY valid JSON of the form {"issues":[{"original":"exact wrong substring","suggestion":"corrected substring","category":"spelling"|"grammar","explanation":"short reason","context":"4-8 surrounding words"}]}. ' +
    'If there are no errors, return {"issues":[]}.';

  const content = await callOllamaChat(
    settings.ollamaBaseUrl,
    settings.ollamaModel,
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `Check this text for spelling and grammar errors only:\n\n${text.slice(0, 14000)}` },
    ],
    'json'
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
    const response = await fetch('/api/ai/rewrite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, instructions, model: settings.cloudModel }),
    });
    const data = (await response.json()) as {
      revisedHtml?: string;
      changesSummary?: string[];
      model?: string;
      error?: string;
    };
    if (!response.ok) {
      throw new Error(data.error || `Rewrite failed (HTTP ${response.status})`);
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
