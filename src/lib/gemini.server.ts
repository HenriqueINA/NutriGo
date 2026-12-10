// Cliente mínimo da API Gemini. Só para uso no servidor.
// Importar sempre com `await import("@/lib/gemini.server")` dentro de handlers.

const API_URL = "https://generativelanguage.googleapis.com/v1beta/models";
const MODELS = (
  process.env["GEMINI_MODELS"] ??
  process.env["GEMINI_MODEL"] ??
  "gemini-3.8-flash,gemini-3.1-flash-lite,gemini-flash-latest"
)
  .split(",")
  .map((m) => m.trim())
  .filter(Boolean);
export const GEMINI_MODEL = MODELS[0] ?? "gemini-3.8-flash";

export class GeminiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "GeminiError";
    this.status = status;
  }
}

function requestHeaders(): HeadersInit {
  const apiKey = process.env["GEMINI_API_KEY"];
  if (!apiKey) throw new Error("GEMINI_API_KEY em falta no servidor.");
  return { "content-type": "application/json", "x-goog-api-key": apiKey };
}

async function post(
  action: "generateContent" | "streamGenerateContent?alt=sse",
  body: Record<string, unknown>,
  signal?: AbortSignal,
  model = GEMINI_MODEL,
): Promise<Response> {
  const response = await fetch(`${API_URL}/${model}:${action}`, {    method: "POST",
    headers: requestHeaders(),
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new GeminiError(response.status, text.slice(0, 500));
  }
  return response;
}

type GeminiResponse = {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
  }>;
  error?: { code?: number; message?: string };
};

function parseStreamEvent(line: string): string[] {
  if (!line.startsWith("data:")) return [];
  const payload = line.slice(5).trim();
  if (!payload || payload === "[DONE]") return [];

  let event: GeminiResponse;
  try {
    event = JSON.parse(payload) as GeminiResponse;
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error("Resposta inválida no stream do Gemini.");
    }
    throw error;
  }

  if (event.error) {
    throw new GeminiError(
      event.error.code ?? 502,
      event.error.message ?? "Erro no stream do Gemini.",
    );
  }

  return (
    event.candidates?.flatMap(
      (candidate) =>
        candidate.content?.parts?.flatMap((part) => (part.text ? [part.text] : [])) ?? [],
    ) ?? []
  );
}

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
  const match = /^data:(image\/(?:jpeg|png|gif|webp));base64,(.+)$/s.exec(opts.imageDataUrl);
  if (!match) throw new Error("Formato de imagem não suportado (use JPEG, PNG, GIF ou WebP).");

  const body = {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents: [
      {
        role: "user",
        parts: [{ inlineData: { mimeType: match[1], data: match[2] } }, { text: opts.prompt }],
      },
    ],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: opts.schema,
      thinkingConfig: { thinkingLevel: "low" },
    },
  };

  // Tenta os modelos da lista por ordem; se um estiver sobrecarregado (503), sem quota (429)
  // ou já não existir (404), passa ao seguinte. No fim volta ao início com pausas maiores.
  const maxAttempts = MODELS.length + 2;
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const response = await post("generateContent", body, undefined, MODELS[attempt % MODELS.length]);
      const json = (await response.json()) as GeminiResponse;
      const text = json.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("");
      if (!text) throw new Error("Resposta da IA sem resultado estruturado.");
      return JSON.parse(text) as unknown;
    } catch (error) {
      lastError = error;
      const retryable =
        error instanceof GeminiError &&
        (error.status === 404 || error.status === 429 || error.status === 503);
      if (!retryable || attempt === maxAttempts - 1) throw error;
      if ((error as GeminiError).status !== 404) await waitForRetry(750 * (attempt + 1));
    }
  }
  throw lastError;
}

/** Conversa em streaming; devolve os fragmentos de texto à medida que chegam. */
export async function* streamChat(opts: {
  system: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  signal?: AbortSignal;
}): AsyncGenerator<string> {
  const body = {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents: opts.messages.map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }],
    })),
    generationConfig: {
      maxOutputTokens: 4096,
      thinkingConfig: { thinkingLevel: "low" },
    },
  };
  let retries = 0;
  let yieldedText = false;

  while (true) {
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      const response = await post(
        "streamGenerateContent?alt=sse",
        body,
        opts.signal,
        MODELS[retries % MODELS.length],
      );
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
          for (const text of parseStreamEvent(line)) {
            yieldedText = true;
            yield text;
          }
        }
      }
      for (const text of parseStreamEvent(buffer)) {
        yieldedText = true;
        yield text;
      }
      return;
    } catch (error) {
      if (
        opts.signal?.aborted ||
        yieldedText ||
        !(error instanceof GeminiError) ||
        (error.status !== 429 && error.status !== 503) ||
        retries >= 3
      ) {
        throw error;
      }
      await waitForRetry(500 * 2 ** retries, opts.signal);
      retries += 1;
    } finally {
      reader?.releaseLock();
    }
  }
}
