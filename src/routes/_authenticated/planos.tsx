import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BookmarkCheck, Flame, Sparkles, Trash2, ChevronDown, ChevronUp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FormattedPlanText } from "@/components/FormattedPlanText";
import { deleteMealPlan, listMealPlans, type MealPlanDTO } from "@/lib/nutrition.functions";

const mealPlansQueryOptions = queryOptions({
  queryKey: ["meal-plans"],
  queryFn: () => listMealPlans(),
});

export const Route = createFileRoute("/_authenticated/planos")({
  loader: ({ context }) => context.queryClient.ensureQueryData(mealPlansQueryOptions),
  head: () => ({
    meta: [
      { title: "Os Meus Planos — NutriGo" },
      {
        name: "description",
        content: "Consulte e gira todos os planos alimentares guardados a partir do Assistente IA.",
      },
      { property: "og:title", content: "Os Meus Planos — NutriGo" },
      {
        property: "og:description",
        content: "Consulte e gira todos os planos alimentares guardados na sua conta NutriGo.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PlanosPage,
});

const GOAL_LABELS: Record<MealPlanDTO["goal"], string> = {
  emagrecer: "Emagrecer",
  engordar: "Ganhar peso",
  manter: "Manter peso",
  personalizado: "Personalizado",
};

function PlanosPage() {
  const { data: plans } = useSuspenseQuery(mealPlansQueryOptions);
  const queryClient = useQueryClient();
  const deletePlanFn = useServerFn(deleteMealPlan);
  const [expandedId, setExpandedId] = useState<string | null>(plans[0]?.id ?? null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function handleDelete(id: string) {
    setDeletingId(id);
    try {
      await deletePlanFn({ data: { id } });
      await queryClient.invalidateQueries({ queryKey: ["meal-plans"] });
      if (expandedId === id) setExpandedId(null);
      toast.success("Plano removido.");
    } catch {
      toast.error("Não foi possível eliminar o plano.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 sm:flex sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className="truncate font-display text-2xl font-bold tracking-tight sm:text-3xl">
            Os Meus Planos
          </h1>
          <p className="text-sm text-muted-foreground">
            Planos alimentares criados e guardados com o Assistente IA.
          </p>
        </div>
        <Button asChild size="sm" className="shrink-0 rounded-full px-4">
          <Link to="/assistente">
            <Sparkles className="size-4" />
            Novo plano
          </Link>
        </Button>
      </div>

      {plans.length === 0 ? (
        <div className="flex flex-col items-center rounded-[28px] border border-border bg-card px-6 py-12 text-center shadow-soft">
          <div className="mb-4 flex size-16 items-center justify-center rounded-3xl bg-secondary text-primary">
            <BookmarkCheck className="size-8" />
          </div>
          <h2 className="font-display text-xl font-bold">Ainda não tem planos guardados</h2>
          <p className="mt-2 max-w-sm text-sm text-muted-foreground">
            Peça ao Assistente IA um plano para emagrecer, ganhar peso ou manter a sua rotina e
            clique em Guardar plano.
          </p>
          <Button asChild size="lg" className="mt-6 rounded-full px-6">
            <Link to="/assistente">
              <Sparkles className="size-4" />
              Pedir um plano à IA
            </Link>
          </Button>
        </div>
      ) : (
        <div className="space-y-3.5">
          {plans.map((plan) => {
            const isOpen = expandedId === plan.id;
            const formattedDate = new Intl.DateTimeFormat("pt-PT", {
              day: "2-digit",
              month: "short",
              year: "numeric",
            }).format(new Date(plan.created_at));

            return (
              <article
                key={plan.id}
                className="overflow-hidden rounded-[26px] border border-border bg-card shadow-soft transition-colors"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : plan.id)}
                  className="flex w-full items-start justify-between gap-3 p-5 text-left"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-secondary px-3 py-0.5 text-xs font-semibold text-secondary-foreground">
                        {GOAL_LABELS[plan.goal]}
                      </span>
                      {plan.daily_calories !== null && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-macro-fat-soft px-2.5 py-0.5 text-xs font-semibold text-macro-fat">
                          <Flame className="size-3" />
                          {plan.daily_calories} kcal/dia
                        </span>
                      )}
                      <span className="text-xs text-muted-foreground">{formattedDate}</span>
                    </div>
                    <h2 className="font-display text-lg font-bold tracking-tight">{plan.title}</h2>
                    {!isOpen && plan.summary && (
                      <p className="line-clamp-2 text-sm text-muted-foreground">{plan.summary}</p>
                    )}
                  </div>
                  <span className="mt-1 flex size-8 shrink-0 items-center justify-center rounded-full bg-surface text-muted-foreground">
                    {isOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                  </span>
                </button>

                {isOpen && (
                  <div className="border-t border-border bg-surface/60 px-5 py-5">
                    <FormattedPlanText content={plan.content} />
                    <div className="mt-5 flex justify-end border-t border-border pt-4">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={deletingId === plan.id}
                        onClick={() => void handleDelete(plan.id)}
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="size-4" />
                        {deletingId === plan.id ? "A eliminar..." : "Eliminar plano"}
                      </Button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}