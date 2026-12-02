import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Leaf, LogOut } from "lucide-react";
import heroPlate from "@/assets/hero-plate.jpg";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "NutriGo — Escaneie o seu prato e crie planos com IA" },
      {
        name: "description",
        content:
          "Fotografe a sua refeição para identificar ingredientes com IA, peça planos para emagrecer ou ganhar peso e guarde tudo na NutriGo.",
      },
      { property: "og:title", content: "NutriGo — Escaneie o seu prato e crie planos com IA" },
      {
        property: "og:description",
        content:
          "Fotografe a sua refeição para identificar ingredientes com IA, peça planos para emagrecer ou ganhar peso e guarde tudo na NutriGo.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: IndexPage,
});

function IndexPage() {
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(({ data }) => {
      if (active) setUserEmail(data.user?.email ?? null);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserEmail(session?.user?.email ?? null);
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  async function handleSignOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    setUserEmail(null);
    void navigate({ to: "/auth", search: { tab: "login", redirect: undefined }, replace: true });
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="relative z-20 mx-auto grid w-full max-w-5xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 py-4 sm:flex sm:justify-between md:px-10">
        <Link to="/" className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-glow">
            <Leaf className="size-5" />
          </span>
          <span className="truncate font-display text-xl font-bold tracking-tight">NutriGo</span>
        </Link>

        <div className="flex shrink-0 items-center gap-2">
          {userEmail ? (
            <>
              <Button asChild size="sm" className="rounded-full px-4">
                <Link to="/scanner">Abrir app</Link>
              </Button>
              <Button variant="outline" size="sm" className="rounded-full" onClick={handleSignOut}>
                <LogOut className="size-4" />
                <span className="hidden sm:inline">Sair</span>
              </Button>
            </>
          ) : (
            <Button asChild variant="outline" size="sm" className="rounded-full px-4">
              <Link to="/auth" search={{ tab: "login", redirect: undefined }}>
                Entrar
              </Link>
            </Button>
          )}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-between px-5 pb-8 pt-2 md:grid md:grid-cols-2 md:items-center md:gap-12 md:px-10 md:py-12">
        <div className="relative flex w-full max-w-sm items-center justify-center md:order-2 md:max-w-md">
          <div className="relative aspect-[4/4.3] w-full overflow-hidden rounded-[36px] bg-secondary/70 shadow-soft">
            <img
              src={heroPlate}
              alt="Prato saudável com salmão grelhado, abacate, batata-doce e rúcula"
              className="size-full object-cover object-center"
            />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-background/70 to-transparent" />
          </div>
        </div>

        <div className="mt-7 flex w-full max-w-sm flex-col items-center text-center md:order-1 md:mt-0 md:max-w-lg md:items-start md:text-left">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary">
            Nutrição com IA
          </p>
          <h1 className="font-display text-5xl font-extrabold leading-[1.05] tracking-tight sm:text-6xl">
            Coma melhor,
            <span className="block text-primary">Viva melhor.</span>
          </h1>
          <p className="mt-3.5 max-w-xs text-base leading-relaxed text-muted-foreground md:max-w-md">
            Escaneie o seu prato com a câmara, confirme os ingredientes com IA e guarde planos
            alimentares feitos para si.
          </p>

          <div className="mt-7 w-full max-w-xs space-y-3 md:max-w-sm">
            {userEmail ? (
              <Link
                to="/scanner"
                className="flex h-14 w-full items-center justify-between rounded-full bg-primary pl-6 pr-2 text-base font-semibold text-primary-foreground shadow-glow transition-transform hover:bg-primary/95 active:scale-[0.99]"
              >
                <span>Abrir o Scanner</span>
                <span className="flex size-10 items-center justify-center rounded-full bg-card text-foreground shadow-sm">
                  <ChevronRight className="size-5" />
                </span>
              </Link>
            ) : (
              <>
                <Link
                  to="/auth"
                  search={{ tab: "signup", redirect: undefined }}
                  className="flex h-14 w-full items-center justify-between rounded-full bg-primary pl-6 pr-2 text-base font-semibold text-primary-foreground shadow-glow transition-transform hover:bg-primary/95 active:scale-[0.99]"
                >
                  <span>Começar agora</span>
                  <span className="flex size-10 items-center justify-center rounded-full bg-card text-foreground shadow-sm">
                    <ChevronRight className="size-5" />
                  </span>
                </Link>
                <div className="text-center md:text-left">
                  <Link
                    to="/auth"
                    search={{ tab: "login", redirect: undefined }}
                    className="text-sm font-medium text-muted-foreground transition-colors hover:text-primary"
                  >
                    Já tem conta? <span className="font-semibold text-foreground">Entrar</span>
                  </Link>
                </div>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
