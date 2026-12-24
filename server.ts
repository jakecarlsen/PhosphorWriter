import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  CURATED_GEMMA_CATALOG,
  parseHuggingFaceGemmaRepos,
  pickLatestLlamaBinaryRelease,
  type EngineReleaseInfo,
  type GemmaCatalogEntry,
  type GemmaCatalogResponse,
  type GitHubReleaseLike,
  type HuggingFaceRepoLike,
} from './src/utils/localModelCatalog';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_CLOUD_MODELS = new Set([
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
]);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in server environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function validateLocalOllamaUrl(rawUrl: unknown): string {
  const fallback = 'http://127.0.0.1:11434';
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return fallback;
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid Ollama base URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Ollama URL must use http or https.');
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== 'localhost' && host !== '127.0.0.1' && host !== '::1') {
    throw new Error('For security, the local Ollama proxy only connects to localhost or 127.0.0.1.');
  }
  return parsed.origin;
}

function resolveCloudModel(requested: unknown): string {
  if (typeof requested === 'string' && ALLOWED_CLOUD_MODELS.has(requested.trim())) {
    return requested.trim();
  }
  return 'gemini-helium';
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      cloudConfigured: Boolean(
        process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
    });
  });

  // Proofread endpoint: strictly flags spelling and grammar errors without rewriting prose
  app.post('/api/ai/proofread', async (req, res) => {
    try {
      const { text, model } = req.body ?? {};
      if (typeof text !== 'string' || !text.trim()) {
        return res.json({ issues: [] });
      }
      const trimmed = text.slice(0, 18000);
      const ai = getGeminiClient();
      const targetModel = resolveCloudModel(model);

      const interaction = await ai.interactions.create({
        model: targetModel,
        system_instruction:
          'You are a strict copyeditor performing ONLY spelling and grammar checks. ' +
          'Never rewrite style, tone, or structure. Only flag genuine spelling mistakes, typos, ' +
          'subject-verb disagreement, wrong homophones (their/there/they\'re, its/it\'s, affect/effect), ' +
          'missing or misplaced punctuation that breaks grammar, or duplicated words. ' +
          'For every issue, return the EXACT verbatim substring from the input text in "original", ' +
          'a short surrounding snippet (4-8 words containing original) in "context", ' +
          'the minimal corrected replacement in "suggestion", category ("spelling" or "grammar"), ' +
          'and a concise plain-English "explanation" under 14 words. If there are no errors, return an empty issues array.',
        input: `Check this text for spelling and grammar errors only:\n\n${trimmed}`,
        store: false,
        generation_config: targetModel === 'gemini-helium' ? { thinking_level: 'low' } : undefined,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              issues: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    original: { type: 'string' },
                    suggestion: { type: 'string' },
                    category: { type: 'string', enum: ['spelling', 'grammar'] },
                    explanation: { type: 'string' },
                    context: { type: 'string' },
                  },
                  required: ['original', 'suggestion', 'category', 'explanation', 'context'],
                },
              },
            },
            required: ['issues'],
          },
        },
      });

      const raw = interaction.output_text?.trim() || '{"issues":[]}';
      const parsed = JSON.parse(raw);
      const issues = Array.isArray(parsed?.issues) ? parsed.issues : [];
      return res.json({ issues, model: targetModel });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Proofreading request failed.';
      console.error('[api/ai/proofread]', message);
      return res.status(502).json({ error: message });
    }
  });

  // Rewrite endpoint: only invoked when the user explicitly toggles AI rewrite permission
  app.post('/api/ai/rewrite', async (req, res) => {
    try {
      const { text, instructions, model } = req.body ?? {};
      if (typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ error: 'Provide text to revise.' });
      }
      if (typeof instructions !== 'string' || !instructions.trim()) {
        return res.status(400).json({ error: 'Provide revision instructions.' });
      }

      const trimmed = text.slice(0, 24000);
      const ai = getGeminiClient();
      const targetModel = resolveCloudModel(model);

      const interaction = await ai.interactions.create({
        model: targetModel,
        system_instruction:
          'You are an executive writing editor. Revise the user\'s draft strictly according to their instructions. ' +
          'Preserve all factual details, names, dates, and intent. ' +
          'When instructions call for clarity, brevity, or actionability, use clean semantic HTML structure: ' +
          '<h2>/<h3> headings where helpful, concise <p> paragraphs, <ul><li> bulleted lists for scannable points, ' +
          'and <strong> bolding on key decisions, deadlines, owners, and action items. ' +
          'Return JSON with "revisedHtml" (valid semantic HTML fragment using only h1, h2, h3, p, ul, ol, li, strong, em, blockquote) ' +
          'and "changesSummary" (3-5 concise bullet strings describing what improved).',
        input: `Revision instructions:\n${instructions.trim()}\n\nOriginal draft:\n${trimmed}`,
        store: false,
        generation_config: targetModel === 'gemini-helium' ? { thinking_level: 'low' } : undefined,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              revisedHtml: { type: 'string' },
              changesSummary: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['revisedHtml', 'changesSummary'],
          },
        },
      });

      const raw = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(raw);
      return res.json({
        revisedHtml: typeof parsed.revisedHtml === 'string' ? parsed.revisedHtml : '',
        changesSummary: Array.isArray(parsed.changesSummary) ? parsed.changesSummary : [],
        model: targetModel,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Rewrite request failed.';
      console.error('[api/ai/rewrite]', message);
      return res.status(502).json({ error: message });
    }
  });

  // Local Ollama bridge (strictly localhost/127.0.0.1) for desktop / local self-hosted usage
  app.post('/api/ollama/tags', async (req, res) => {
    try {
      const baseUrl = validateLocalOllamaUrl(req.body?.baseUrl);
      const upstream = await fetch(`${baseUrl}/api/tags`, {
        signal: AbortSignal.timeout(4000),
      });
      if (!upstream.ok) {
        return res.status(upstream.status).json({ error: `Ollama returned HTTP ${upstream.status}` });
      }
      const data = await upstream.json();
      return res.json(data);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not reach local Ollama instance.';
      return res.status(503).json({
        error: `Could not reach Ollama (${message}). Ensure Ollama is running locally ("ollama serve").`,
      });
    }
  });

  app.post('/api/ollama/unload', async (req, res) => {
    try {
      const baseUrl = validateLocalOllamaUrl(req.body?.baseUrl);
      const { model } = req.body ?? {};
      if (typeof model !== 'string' || !model.trim()) {
        return res.status(400).json({ error: 'Specify an Ollama model name to unload.' });
      }
      const upstream = await fetch(`${baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: model.trim(),
          prompt: '',
          stream: false,
          keep_alive: 0,
        }),
        signal: AbortSignal.timeout(10000),
      });
      return res.json({ unloaded: upstream.ok, model: model.trim() });
    } catch {
      return res.json({ unloaded: false });
    }
  });

  app.post('/api/ollama/pull', async (req, res) => {
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    });

    try {
      const baseUrl = validateLocalOllamaUrl(req.body?.baseUrl);
      const { model } = req.body ?? {};
      if (typeof model !== 'string' || !model.trim()) {
        return res.status(400).json({ error: 'Specify an Ollama model tag to download (e.g. gemma4:e4b).' });
      }

      const upstream = await fetch(`${baseUrl}/api/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: model.trim(), stream: true }),
        signal: controller.signal,
      });

      if (!upstream.ok) {
        const bodyText = await upstream.text().catch(() => '');
        return res.status(upstream.status).json({
          error: bodyText.trim() || `Ollama returned HTTP ${upstream.status} while pulling ${model.trim()}.`,
        });
      }

      if (!upstream.body) {
        return res.status(502).json({ error: 'Ollama returned an empty download stream.' });
      }

      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const reader = upstream.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0 && !res.writableEnded) {
            res.write(Buffer.from(value));
          }
        }
      } finally {
        reader.releaseLock();
      }

      if (!res.writableEnded) {
        res.end();
      }
      return undefined;
    } catch (error) {
      if (controller.signal.aborted) {
        if (!res.writableEnded) res.end();
        return undefined;
      }
      const message = error instanceof Error ? error.message : 'Could not reach local Ollama instance.';
      if (!res.headersSent) {
        return res.status(503).json({
          error: `Could not reach Ollama (${message}). Ensure Ollama is running locally ("ollama serve").`,
        });
      }
      if (!res.writableEnded) {
        res.write(`${JSON.stringify({ error: message })}\n`);
        res.end();
      }
      return undefined;
    }
  });

  app.post('/api/ollama/chat', async (req, res) => {
    try {
      const baseUrl = validateLocalOllamaUrl(req.body?.baseUrl);
      const { model, messages, format, options, keep_alive } = req.body ?? {};
      if (typeof model !== 'string' || !model.trim()) {
        return res.status(400).json({ error: 'Specify an Ollama model name (e.g. gemma4:12b).' });
      }
      const upstream = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: model.trim(),
          messages,
          stream: false,
          ...(format ? { format } : {}),
          ...(options ? { options } : {}),
          ...(keep_alive !== undefined ? { keep_alive } : {}),
        }),
        signal: AbortSignal.timeout(180000),
      });
      if (!upstream.ok) {
        const text = await upstream.text();
        return res.status(upstream.status).json({ error: text || `Ollama error ${upstream.status}` });
      }
      const data = await upstream.json();
      return res.json(data);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Ollama request failed.';
      return res.status(503).json({
        error: `Local Ollama connection failed (${message}). Start Ollama or switch to Cloud API in AI Settings.`,
      });
    }
  });

  // Live Gemma 4 / 5 / 6 / 7+ GGUF catalog & llama.cpp engine release check
  app.get('/api/models/gemma-catalog', async (_req, res) => {
    try {
      const [hf4Resp, hfFutureResp, ghResp] = await Promise.all([
        fetch(
          'https://huggingface.co/api/models?search=gemma-4&filter=gguf&sort=downloads&direction=-1&limit=25&full=true',
          { signal: AbortSignal.timeout(6500) }
        ).catch(() => null),
        fetch(
          'https://huggingface.co/api/models?search=gemma-&filter=gguf&sort=lastModified&direction=-1&limit=35&full=true',
          { signal: AbortSignal.timeout(6500) }
        ).catch(() => null),
        fetch('https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=10', {
          headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'PhosphorWrite' },
          signal: AbortSignal.timeout(6500),
        }).catch(() => null),
      ]);

      const rawRepos: HuggingFaceRepoLike[] = [];
      if (hf4Resp?.ok) {
        const list = await hf4Resp.json().catch(() => []);
        if (Array.isArray(list)) rawRepos.push(...list);
      }
      if (hfFutureResp?.ok) {
        const list = await hfFutureResp.json().catch(() => []);
        if (Array.isArray(list)) rawRepos.push(...list);
      }

      const discovered = parseHuggingFaceGemmaRepos(rawRepos);
      const mergedMap = new Map<string, GemmaCatalogEntry>();
      for (const base of CURATED_GEMMA_CATALOG) {
        mergedMap.set(`gemma-${base.generation}-${base.parameterLabel.toLowerCase()}`, base);
      }
      for (const live of discovered) {
        mergedMap.set(`gemma-${live.generation}-${live.parameterLabel.toLowerCase()}`, live);
      }

      const models = Array.from(mergedMap.values()).sort((a, b) => {
        if (b.generation !== a.generation) return b.generation - a.generation;
        return a.parameterBillions - b.parameterBillions;
      });

      let engineRelease: EngineReleaseInfo | null = null;
      if (ghResp?.ok) {
        const rels = (await ghResp.json().catch(() => null)) as
          | GitHubReleaseLike[]
          | GitHubReleaseLike
          | null;
        engineRelease = pickLatestLlamaBinaryRelease(rels);
      }

      const latestGenerationFound = models.reduce((m, item) => Math.max(m, item.generation), 4);
      const payload: GemmaCatalogResponse = {
        checkedAt: Date.now(),
        source: discovered.length > 0 ? 'live' : 'curated-fallback',
        models,
        latestGenerationFound,
        engineRelease,
        warning:
          discovered.length === 0
            ? 'Hugging Face discovery was unavailable; showing curated Gemma 4 baseline.'
            : undefined,
      };
      return res.json(payload);
    } catch {
      const fallback: GemmaCatalogResponse = {
        checkedAt: Date.now(),
        source: 'curated-fallback',
        models: CURATED_GEMMA_CATALOG,
        latestGenerationFound: 4,
        engineRelease: null,
        warning: 'Offline — showing curated Gemma 4 baseline catalog.',
      };
      return res.json(fallback);
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PhosphorWrite server listening on http://localhost:${PORT}`);
  });
}

createServer();
