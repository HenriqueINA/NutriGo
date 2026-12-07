// Cliente mínimo da API da Anthropic (Claude). Só para uso no servidor.
// Importar sempre com `await import("@/lib/anthropic.server")` dentro de handlers.

const API_URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2023-06-01";

// Modelo mais capaz por omissão; pode ser trocado com a variável ANTHROPIC_MODEL.
export const CLAUDE_MODEL = process.env["ANTHROPIC_MODEL"] ?? "claude-opus-5-5";

export class AnthropicError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "AnthropicError";
    this.status = status;
  }
}

function requestHeaders(): Record<string, string> {
  const apiKey = process.env["ANTHROPIC_API_KEY"];
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY em falta no servidor.");
  return {
    "content-type": "application/json",
    "x-api-key": apiKey,
    "anthropic-version": API_VERSION,
  };
}

async function post(body: Record<string, unknown>): Promise<Response> {
  const response = await fetch(API_URL, {
    method: "POST",
    headers: requestHeaders(),
    body: JSON.stringify({ model: CLAUDE_MODEL, ...body }),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new AnthropicError(response.status, text.slice(0, 500));
  }
  return response;
}

/** Analisa uma imagem (data URL) e devolve o objeto estruturado, validado pelo schema JSON dado. */
export async function analyzeImageStructured(opts: {
  system: string;
  prompt: string;
  imageDataUrl: string;
  toolName: string;
  schema: Record<string, unknown>;
}): Promise<unknown> {
  const match = /^data:(image\/(?:jpeg|png|gif|webp));base64,(.+)$/s.exec(opts.imageDataUrl);
  if (!match) throw new Error("Formato de imagem não suportado (use JPEG, PNG, GIF ou WebP).");

  const response = await post({
    max_tokens: 4096,
    system: opts.system,
    tools: [
      {
        name: opts.toolName,
        description: "Devolve o resultado da análise do prato.",
        input_schema: opts.schema,
      },
    ],
    tool_choice: { type: "tool", name: opts.toolName },
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: match[1], data: match[2] } },
          { type: "text", text: opts.prompt },
        ],
      },
    ],
  });

  const json = (await response.json()) as {
    content?: Array<{ type: string; input?: unknown }>;
  };
  const block = json.content?.find((b) => b.type === "tool_use");
  if (!block) throw new Error("Resposta da IA sem resultado estruturado.");
  return block.input;
}

/** Conversa em streaming; devolve os fragmentos de texto à medida que chegam. */
export async function* streamChat(opts: {
  system: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
}): AsyncGenerator<string> {
  // A API exige que a conversa comece por uma mensagem do utilizador.
  const firstUser = opts.messages.findIndex((m) => m.role === "user");
  const messages = firstUser === -1 ? opts.messages : opts.messages.slice(firstUser);
  const response = await post({
    max_tokens: 4096,
    stream: true,
    system: opts.system,
    messages,
  });
  if (!response.body) throw new Error("Resposta sem corpo.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload) continue;
      try {
        const event = JSON.parse(payload) as {
          type: string;
          delta?: { type?: string; text?: string };
          error?: { message?: string };
        };
        if (event.type === "content_block_delta" && event.delta?.type === "text_delta") {
          yield event.delta.text ?? "";
        } else if (event.type === "error") {
          throw new Error(event.error?.message ?? "Erro no stream da IA.");
        }
      } catch (e) {
        if (e instanceof SyntaxError) continue;
        throw e;
      }
    }
  }
}