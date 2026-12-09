// Cliente mínimo da API do Grok (xAI), compatível com o formato da OpenAI. Só para uso no servidor.
// Importar sempre com `await import("@/lib/grok.server")` dentro de handlers.

const API_URL = "https://api.x.ai/v1/chat/completions";

// Lista de modelos por ordem de preferência; se um falhar (sobrecarga, limite ou nome
// inexistente), o seguinte é tentado. Configurável com GROK_MODELS="modelo1,modelo2".
const MODELS = (
  process.env["GROK_MODELS"] ??
  process.env["GROK_MODEL"] ??
  "grok-4-1-fast-non-reasoning,grok-4-1-fast"
)
  .split(",")
  .map((m) => m.trim())
  .filter(Boolean);
export const GROK_MODEL = MODELS[0] ?? "grok-4-1-fast-non-reasoning";

export class GrokError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "GrokError";
    this.status = status;
  }
}

function requestHeaders(): HeadersInit {
  const apiKey = process.env["XAI_API_KEY"];
  if (!apiKey) throw new Error("XAI_API_KEY em falta no servidor.");
  return { "content-type": "application/json", authorization: `Bearer ${apiKey}` };
}

async function post(
  body: Record<string, unknown>,
  signal?: AbortSignal,
  model = GROK_MODEL,
): Promise<Response> {
  const response = await fetch(API_URL, {
    method: "POST",
    headers: requestHeaders(),
    body: JSON.stringify({ model, ...body }),
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new GrokError(response.status, text.slice(0, 500));
  }
  return response;
}

function isRetryable(error: unknown): error is GrokError {
  return (
    error instanceof GrokError &&
    (error.status === 404 || error.status === 429 || error.status === 503)
  );
}

// Garante `additionalProperties: false` em todos os objetos do schema (exigido pelo modo estrito).
function strictSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(strictSchema);
  if (schema && typeof schema === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
      out[key] = strictSchema(value);
    }
    if (out["type"] === "object" && out["additionalProperties"] === undefined) {
      out["additionalProperties"] = false;
    }
    return out;
  }
  return schema;
}

type ChatCompletion = {
  choices?: Array<{ message?: { content?: string | null }; delta?: { content?: string | null } }>;
  error?: { code?: number | string; message?: string };
};

function waitForRetry(delay: number, signal?: AbortSignal): Promise<void> {
  if (!signal) return new Promise((resolve) => setTimeout(resolve, delay));
  if (signal.aborted) {
    return Promise.reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, delay);
    const onAbort = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Analisa uma imagem (data URL) e devolve o objeto estruturado, validado pelo schema JSON dado. */
export async function analyzeImageStructured(opts: {
  system: string;
  prompt: string;
  imageDataUrl: string;
  schema: Record<string, unknown>;
}): Promise<unknown> {
  if (!/^data:image\/(?:jpeg|png|gif|webp);base64,/.test(opts.imageDataUrl)) {
    throw new Error("Formato de imagem não suportado (use JPEG, PNG, GIF ou WebP).");
  }

  const body = {
    messages: [
      { role: "system", content: opts.system },
      {
        role: "user",
        content: [
          { type: "image_url", image_url: { url: opts.imageDataUrl, detail: "high" } },
          { type: "text", text: opts.prompt },
        ],
      },
    ],
    response_format: {
      type: "json_schema",
      json_schema: { name: "analise_prato", strict: true, schema: strictSchema(opts.schema) },
    },
  };

  let lastError: unknown;
  for (const model of MODELS) {
    try {
      const response = await post(body, undefined, model);
      const json = (await response.json()) as ChatCompletion;
      const text = json.choices?.[0]?.message?.content;
      if (!text) throw new Error("Resposta da IA sem resultado estruturado.");
      const clean = text
        .trim()
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/```$/, "");
      return JSON.parse(clean) as unknown;
    } catch (error) {
      lastError = error;
      if (!isRetryable(error)) throw error;
    }
  }
  throw lastError;
}

function parseStreamLine(line: string): string[] {
  if (!line.startsWith("data:")) return [];
  const payload = line.slice(5).trim();
  if (!payload || payload === "[DONE]") return [];

  let event: ChatCompletion;
  try {
    event = JSON.parse(payload) as ChatCompletion;
  } catch {
    throw new Error("Resposta inválida no stream do Grok.");
  }

  if (event.error) {
    throw new GrokError(Number(event.error.code) || 502, event.error.message ?? "Erro no stream.");
  }

  return (event.choices ?? []).flatMap((choice) =>
    choice.delta?.content ? [choice.delta.content] : [],
  );
}

/** Conversa em streaming; devolve os fragmentos de texto à medida que chegam. */
export async function* streamChat(opts: {
  system: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  signal?: AbortSignal;
}): AsyncGenerator<string> {
  const body = {
    stream: true,
    max_tokens: 4096,
    messages: [{ role: "system", content: opts.system }, ...opts.messages],
  };
  let attempt = 0;
  let yieldedText = false;

  while (true) {
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      const response = await post(body, opts.signal, MODELS[attempt % MODELS.length]);
      if (!response.body) throw new Error("Resposta sem corpo.");

      reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          for (const text of parseStreamLine(line)) {
            yieldedText = true;
            yield text;
          }
        }
      }
      for (const text of parseStreamLine(buffer)) {
        yieldedText = true;
        yield text;
      }
      return;
    } catch (error) {
      if (opts.signal?.aborted || yieldedText || !isRetryable(error) || attempt >= 3) {
        throw error;
      }
      if (error.status !== 404) await waitForRetry(500 * 2 ** attempt, opts.signal);
      attempt += 1;
    } finally {
      reader?.releaseLock();
    }
  }
}
