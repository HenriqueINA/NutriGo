import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";

const chatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(20000),
      }),
    )
    .min(1)
    .max(30),
  conversationId: z.string().uuid().nullish(),
});

function createAuthedClient(token: string) {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Configuração do servidor em falta.");
  return createClient<Database>(url, key, {
    global: {
      headers: { Authorization: `Bearer ${token}` },
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) {
          h.delete("Authorization");
        }
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

export const Route = createFileRoute("/api/nutrition-chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authHeader = request.headers.get("authorization");
        if (!authHeader?.startsWith("Bearer ")) {
          return Response.json({ error: "Sessão necessária." }, { status: 401 });
        }
        const token = authHeader.slice(7).trim();
        if (token.split(".").length !== 3) {
          return Response.json({ error: "Token inválido." }, { status: 401 });
        }

        const supabase = createAuthedClient(token);
        const { data: claimsData, error: claimsError } = await supabase.auth.getClaims(token);
        const userId = claimsData?.claims?.sub;
        if (claimsError || !userId) {
          return Response.json({ error: "Sessão expirada." }, { status: 401 });
        }

        let parsedBody: z.infer<typeof chatRequestSchema>;
        try {
          parsedBody = chatRequestSchema.parse(await request.json());
        } catch {
          return Response.json({ error: "Mensagem inválida." }, { status: 400 });
        }

        const { data: profile } = await supabase
          .from("profiles")
          .select("username, nutrition_goal, dietary_notes, daily_calorie_target")
          .eq("id", userId)
          .maybeSingle();

        const profileContext = profile
          ? [
              `Utilizador: ${profile.username}`,
              `Objetivo atual: ${profile.nutrition_goal}`,
              profile.daily_calorie_target
                ? `Meta calórica diária: ${profile.daily_calorie_target} kcal`
                : null,
              profile.dietary_notes ? `Restrições/preferências: ${profile.dietary_notes}` : null,
            ]
              .filter(Boolean)
              .join(" | ")
          : "Sem perfil preenchido.";

        const encoder = new TextEncoder();

        const streamAbort = new AbortController();
        let cancelled = false;
        const onRequestAbort = () => {
          cancelled = true;
          streamAbort.abort();
        };
        request.signal.addEventListener("abort", onRequestAbort, { once: true });

        const sseStream = new ReadableStream<Uint8Array>({
          async start(controller) {
            const sendEvent = (payload: Record<string, unknown>) => {
              if (!cancelled) {
                controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
              }
            };

            try {
              const { streamChat } = await import("@/lib/grok.server");
              const system = [
                "És o assistente de nutrição da NutriGo. Respondes sempre em português europeu (PT-PT), de forma calorosa, prática e baseada em boas práticas nutricionais.",
                "Ajudas o utilizador com dúvidas sobre alimentos, combinações equilibradas, receitas rápidas e criação de planos alimentares personalizados (para emagrecer, engordar/ganhar massa ou manter peso).",
                "Quando o utilizador pedir um plano alimentar, estrutura-o claramente com um título em Markdown (# Título do Plano), indica o objetivo e as calorias diárias aproximadas (ex: ~2100 kcal), e divide por refeições (Pequeno-almoço, Lanche da manhã, Almoço, Lanche da tarde, Jantar) com sugestões simples e acessíveis em Portugal.",
                `Contexto do utilizador: ${profileContext}`,
              ].join("\n");

              let fullText = "";
              for await (const text of streamChat({
                system,
                messages: parsedBody.messages,
                signal: streamAbort.signal,
              })) {
                if (text) {
                  fullText += text;
                  sendEvent({ type: "delta", text });
                }
              }

              let conversationId: string | null = parsedBody.conversationId ?? null;
              let newTitle: string | null = null;
              const lastUser = parsedBody.messages[parsedBody.messages.length - 1];

              if (fullText.trim() && lastUser?.role === "user") {
                if (conversationId) {
                  const { data: existing } = await supabase
                    .from("assistant_conversations")
                    .select("id")
                    .eq("id", conversationId)
                    .eq("user_id", userId)
                    .maybeSingle();
                  if (!existing) conversationId = null;
                }

                if (!conversationId) {
                  newTitle = lastUser.content.replace(/\s+/g, " ").trim().slice(0, 60) || "Nova conversa";
                  const { data: created, error: createError } = await supabase
                    .from("assistant_conversations")
                    .insert({ user_id: userId, title: newTitle })
                    .select("id")
                    .single();
                  if (createError || !created) {
                    console.error("[nutrition-chat] criar conversa:", createError?.message);
                  } else {
                    conversationId = created.id;
                  }
                }

                if (conversationId) {
                  const { error: saveError } = await supabase.from("assistant_messages").insert([
                    {
                      user_id: userId,
                      conversation_id: conversationId,
                      role: "user",
                      content: lastUser.content,
                    },
                    {
                      user_id: userId,
                      conversation_id: conversationId,
                      role: "assistant",
                      content: fullText,
                    },
                  ]);
                  if (saveError) {
                    console.error("[nutrition-chat] histórico:", saveError.message);
                  } else {
                    await supabase
                      .from("assistant_conversations")
                      .update({ updated_at: new Date().toISOString() })
                      .eq("id", conversationId)
                      .eq("user_id", userId);
                  }
                }
              }

              sendEvent({
                type: "done",
                conversationId,
                ...(newTitle ? { title: newTitle } : {}),
              });
            } catch (error) {
              if (cancelled || request.signal.aborted || streamAbort.signal.aborted) return;
              const status =
                error instanceof Error &&
                (error.name === "GrokError" || error.name === "GeminiError") &&
                "status" in error &&
                typeof error.status === "number"
                  ? error.status
                  : 0;
              console.error("[nutrition-chat]", error);
              const message =
                status === 429 || status === 503
                  ? "O assistente está momentaneamente ocupado. Tente novamente dentro de segundos."
                  : "Não foi possível obter resposta do assistente agora. Tente novamente.";
              sendEvent({ type: "error", message });
            } finally {
              request.signal.removeEventListener("abort", onRequestAbort);
              if (!cancelled) controller.close();
            }
          },
          cancel() {
            cancelled = true;
            streamAbort.abort();
            request.signal.removeEventListener("abort", onRequestAbort);
          },
        });

        return new Response(sseStream, {
          headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-store",
            Connection: "keep-alive",
          },
        });
      },
    },
  },
});
