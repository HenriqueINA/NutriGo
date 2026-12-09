import { useEffect, useRef, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BookmarkPlus,
  Check,
  Loader2,
  MessagesSquare,
  Plus,
  Send,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormattedPlanText } from "@/components/FormattedPlanText";
import { supabase } from "@/integrations/supabase/client";
import {
  deleteAssistantConversation,
  listAssistantConversations,
  listAssistantMessages,
  saveMealPlan,
  type AssistantConversationDTO,
} from "@/lib/nutrition.functions";
import {
  extractPlanMetadata,
  type ExtractedMealPlan,
  type NutritionGoal,
} from "@/lib/nutrition-validation";

export const Route = createFileRoute("/_authenticated/assistente")({
  head: () => ({
    meta: [
      { title: "NutriGo" },
      {
        name: "description",
        content:
          "Converse com a IA da NutriGo para pedir planos para emagrecer, ganhar peso ou tirar dúvidas sobre alimentação.",
      },
      { property: "og:title", content: "NutriGo" },
      {
        property: "og:description",
        content: "Crie planos alimentares personalizados com IA e guarde-os na sua conta.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AssistentePage,
});

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  savedPlanId?: string;
}

const QUICK_PROMPTS = [
  "Cria um plano alimentar completo para emagrecer de forma saudável",
  "Cria um plano alimentar para engordar e ganhar massa muscular",
  "Faz um plano equilibrado para manter o meu peso atual",
  "Sugere 3 jantares rápidos, económicos e ricos em proteína",
];

const GOAL_OPTIONS: { value: NutritionGoal; label: string }[] = [
  { value: "emagrecer", label: "Emagrecer" },
  { value: "engordar", label: "Engordar / Ganhar massa" },
  { value: "manter", label: "Manter peso" },
  { value: "personalizado", label: "Personalizado" },
];

function AssistentePage() {
  const queryClient = useQueryClient();
  const saveMealPlanFn = useServerFn(saveMealPlan);
  const listConversationsFn = useServerFn(listAssistantConversations);
  const listMessagesFn = useServerFn(listAssistantMessages);
  const deleteConversationFn = useServerFn(deleteAssistantConversation);

  const [conversations, setConversations] = useState<AssistantConversationDTO[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const [draftPlan, setDraftPlan] = useState<(ExtractedMealPlan & { messageId: string }) | null>(
    null,
  );
  const [planCaloriesInput, setPlanCaloriesInput] = useState("");
  const [savingPlan, setSavingPlan] = useState(false);

  async function refreshConversations() {
    try {
      setConversations(await listConversationsFn());
    } catch {
      toast.error("Não foi possível carregar as conversas.");
    }
  }

  useEffect(() => {
    void refreshConversations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function openConversation(id: string) {
    setListOpen(false);
    if (streaming || id === activeId) return;
    setLoadingConversation(true);
    try {
      const history = await listMessagesFn({ data: { conversationId: id } });
      setMessages(history);
      setActiveId(id);
    } catch {
      toast.error("Não foi possível abrir a conversa.");
    } finally {
      setLoadingConversation(false);
    }
  }

  function startNewConversation() {
    setListOpen(false);
    if (streaming) return;
    setMessages([]);
    setActiveId(null);
    setInput("");
  }

  async function handleDeleteConversation(id: string) {
    if (streaming) return;
    if (!window.confirm("Apagar esta conversa?")) return;
    try {
      await deleteConversationFn({ data: { conversationId: id } });
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (id === activeId) {
        setMessages([]);
        setActiveId(null);
      }
    } catch {
      toast.error("Não foi possível apagar a conversa.");
    }
  }

  async function sendMessage(text: string) {
    const clean = text.trim();
    if (!clean || streaming) return;

    const userMessage: ChatMessage = { id: `u-${Date.now()}`, role: "user", content: clean };
    const assistantId = `a-${Date.now() + 1}`;
    const nextHistory = [...messages, userMessage];

    setMessages([...nextHistory, { id: assistantId, role: "assistant", content: "" }]);
    setInput("");
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        toast.error("A sua sessão expirou. Inicie sessão novamente.");
        setMessages(nextHistory);
        return;
      }

      const response = await fetch("/api/nutrition-chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          conversationId: activeId,
          messages: (() => {
            const recent = nextHistory.slice(-20);
            const firstUser = recent.findIndex((m) => m.role === "user");
            const toSend = firstUser > 0 ? recent.slice(firstUser) : recent;
            return toSend.map(({ role, content }) => ({ role, content }));
          })(),
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const errBody = (await response.json().catch(() => null)) as { error?: string } | null;
        toast.error(errBody?.error ?? "Não foi possível contactar o assistente IA.");
        setMessages(nextHistory);
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() ?? "";

        for (const chunk of chunks) {
          const line = chunk.trim();
          if (!line.startsWith("data:")) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;
          const parsed = JSON.parse(jsonStr) as {
            type: string;
            text?: string;
            message?: string;
            conversationId?: string | null;
          };
          if (parsed.type === "delta" && parsed.text) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: m.content + parsed.text } : m,
              ),
            );
          } else if (parsed.type === "done" && parsed.conversationId) {
            setActiveId(parsed.conversationId);
            void refreshConversations();
          } else if (parsed.type === "error" && parsed.message) {
            toast.error(parsed.message);
          }
        }
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        toast.error("Erro na ligação com o assistente. Tente novamente.");
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(input);
  }

  function handleStop() {
    abortRef.current?.abort();
  }

  function openSaveDialog(message: ChatMessage) {
    const extracted = extractPlanMetadata(message.content);
    setDraftPlan({ ...extracted, messageId: message.id });
    setPlanCaloriesInput(extracted.dailyCalories ? String(extracted.dailyCalories) : "");
  }

  async function handleConfirmSavePlan(e: FormEvent) {
    e.preventDefault();
    if (!draftPlan) return;
    const cleanTitle = draftPlan.title.trim();
    if (cleanTitle.length < 2) {
      toast.error("Dê um título ao plano antes de guardar.");
      return;
    }
    let calories: number | null = null;
    if (planCaloriesInput.trim()) {
      const num = Number.parseInt(planCaloriesInput.trim(), 10);
      if (Number.isNaN(num) || num < 500 || num > 10000) {
        toast.error("As calorias diárias devem estar entre 500 e 10000 kcal.");
        return;
      }
      calories = num;
    }

    setSavingPlan(true);
    try {
      const saved = await saveMealPlanFn({
        data: {
          title: cleanTitle,
          goal: draftPlan.goal,
          summary: draftPlan.summary,
          content: draftPlan.content,
          daily_calories: calories,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["meal-plans"] });
      setMessages((prev) =>
        prev.map((m) => (m.id === draftPlan.messageId ? { ...m, savedPlanId: saved.id } : m)),
      );
      setDraftPlan(null);
      toast.success("Plano guardado em Os Meus Planos!");
    } catch {
      toast.error("Não foi possível guardar este plano.");
    } finally {
      setSavingPlan(false);
    }
  }

  const conversationList = (
    <div className="flex flex-col gap-2">
      <Button
        onClick={startNewConversation}
        disabled={streaming}
        className="w-full justify-start gap-2"
      >
        <Plus className="size-4" />
        Nova conversa
      </Button>
      <p className="px-2 pt-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        Conversas
      </p>
      {conversations.length === 0 ? (
        <p className="px-2 py-2 text-sm text-muted-foreground">
          Ainda não tem conversas guardadas.
        </p>
      ) : (
        <ul className="space-y-1">
          {conversations.map((c) => (
            <li key={c.id} className="group relative">
              <button
                type="button"
                onClick={() => void openConversation(c.id)}
                disabled={streaming}
                className={cn(
                  "w-full truncate rounded-xl px-3 py-2 pr-9 text-left text-sm transition-colors",
                  c.id === activeId ? "bg-secondary font-semibold" : "hover:bg-secondary/60",
                )}
              >
                {c.title}
              </button>
              <button
                type="button"
                aria-label="Apagar conversa"
                onClick={() => void handleDeleteConversation(c.id)}
                disabled={streaming}
                className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-lg p-1.5 text-muted-foreground transition hover:text-destructive focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
              >
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="flex min-h-[calc(100vh-9.5rem)] gap-5 md:min-h-[calc(100vh-5rem)]">
      <aside className="hidden w-64 shrink-0 md:block">
        <div className="sticky top-8 max-h-[calc(100vh-4rem)] overflow-y-auto rounded-3xl border border-border bg-card p-3 shadow-soft">
          {conversationList}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col gap-5">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-bold tracking-tight">Assistente de Nutrição</h1>
          <p className="text-sm text-muted-foreground">
            Peça um plano para emagrecer ou engordar, ideias de refeições ou conselhos alimentares —
            e guarde os planos na sua conta.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0 md:hidden"
          onClick={() => setListOpen(true)}
        >
          <MessagesSquare className="size-3.5" />
          Conversas
        </Button>
      </div>
      <div className="flex flex-1 flex-col gap-4 rounded-3xl border border-border bg-card p-4 shadow-soft sm:p-6">
        {loadingConversation ? (
          <div className="my-auto flex justify-center py-10">
            <Loader2 className="size-6 animate-spin text-primary" />
          </div>
        ) : messages.length === 0 ? (
          <div className="my-auto flex flex-col items-center py-8 text-center">
            <div className="mb-4 flex size-14 items-center justify-center rounded-3xl bg-secondary text-primary">
              <Sparkles className="size-7" />
            </div>
            <h2 className="font-display text-xl font-bold">Em que posso ajudar hoje?</h2>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              Escolha uma sugestão rápida ou escreva o seu objetivo alimentar abaixo.
            </p>
            <div className="mt-6 grid w-full max-w-2xl gap-2.5 sm:grid-cols-2">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendMessage(prompt)}
                  className="rounded-2xl border border-border bg-surface px-4 py-3 text-left text-sm font-medium transition-colors hover:border-primary/50 hover:bg-secondary/60"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex-1 space-y-4 overflow-y-auto pr-1">
            {messages.map((msg) => {
              const isUser = msg.role === "user";
              const extracted = !isUser && msg.content ? extractPlanMetadata(msg.content) : null;
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`max-w-[92%] rounded-2xl px-4 py-3 sm:max-w-[82%] ${
                      isUser
                        ? "bg-primary text-primary-foreground"
                        : "border border-border bg-surface text-foreground"
                    }`}
                  >
                    {isUser ? (
                      <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                    ) : msg.content ? (
                      <FormattedPlanText content={msg.content} />
                    ) : (
                      <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                        <Loader2 className="size-4 animate-spin text-primary" />A preparar resposta...
                      </span>
                    )}
                  </div>

                  {!isUser && msg.content.length > 40 && !streaming && (
                    <div className="mt-2 flex items-center gap-2">
                      {msg.savedPlanId ? (
                        <Button asChild size="sm" variant="secondary">
                          <Link to="/planos">
                            <Check className="size-3.5 text-primary" />
                            Guardado — ver em Planos
                          </Link>
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant={extracted?.looksLikePlan ? "default" : "outline"}
                          onClick={() => openSaveDialog(msg)}
                        >
                          <BookmarkPlus className="size-3.5" />
                          Guardar plano
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <form
          onSubmit={handleFormSubmit}
          className="flex items-end gap-2 border-t border-border pt-3"
        >
          <Textarea
            rows={2}
            placeholder="Ex: Quero um plano de 5 refeições para emagrecer sem laticínios..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void sendMessage(input);
              }
            }}
            className="min-h-12 resize-none"
            disabled={streaming}
          />
          {streaming ? (
            <Button type="button" variant="destructive" size="icon" onClick={handleStop} aria-label="Parar resposta">
              <Square className="size-4" />
            </Button>
          ) : (
            <Button type="submit" size="icon" disabled={!input.trim()} aria-label="Enviar mensagem">
              <Send className="size-4" />
            </Button>
          )}
        </form>
      </div>

      </div>

      <Sheet open={listOpen} onOpenChange={setListOpen}>
        <SheetContent side="left" className="w-72 overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Conversas</SheetTitle>
            <SheetDescription className="sr-only">
              Lista das suas conversas com o assistente
            </SheetDescription>
          </SheetHeader>
          <div className="mt-4">{conversationList}</div>
        </SheetContent>
      </Sheet>

      <Dialog open={draftPlan !== null} onOpenChange={(open) => !open && setDraftPlan(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display">Guardar plano alimentar</DialogTitle>
            <DialogDescription>
              Personalize o título e o objetivo para encontrar este plano facilmente em Os Meus
              Planos.
            </DialogDescription>
          </DialogHeader>
          {draftPlan && (
            <form onSubmit={handleConfirmSavePlan} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="planTitle">Título do plano</Label>
                <Input
                  id="planTitle"
                  value={draftPlan.title}
                  onChange={(e) => setDraftPlan({ ...draftPlan, title: e.target.value })}
                  required
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="planGoal">Objetivo</Label>
                  <select
                    id="planGoal"
                    value={draftPlan.goal}
                    onChange={(e) =>
                      setDraftPlan({ ...draftPlan, goal: e.target.value as NutritionGoal })
                    }
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    {GOAL_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="planKcal">Calorias diárias (opcional)</Label>
                  <Input
                    id="planKcal"
                    type="number"
                    min={500}
                    max={10000}
                    placeholder="ex: 2000"
                    value={planCaloriesInput}
                    onChange={(e) => setPlanCaloriesInput(e.target.value)}
                  />
                </div>
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setDraftPlan(null)}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={savingPlan}>
                  {savingPlan ? "A guardar..." : "Guardar plano"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}