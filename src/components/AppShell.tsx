import type { ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { Bookmark, Leaf, ScanLine, Sparkles, User } from "lucide-react";
import { cn } from "@/lib/utils";

interface AppShellProps {
  username: string;
  children: ReactNode;
}

const NAV_ITEMS = [
  { to: "/scanner" as const, label: "Escanear", icon: ScanLine, featured: true },
  { to: "/assistente" as const, label: "Assistente", icon: Sparkles, featured: false },
  { to: "/planos" as const, label: "Planos", icon: Bookmark, featured: false },
  { to: "/definicoes" as const, label: "Conta", icon: User, featured: false },
];

export function AppShell({ username, children }: AppShellProps) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const initials = username.trim().slice(0, 2).toUpperCase() || "NG";

  return (
    <div className="min-h-screen bg-background text-foreground md:flex">
      <aside className="hidden md:flex md:w-64 md:shrink-0 md:flex-col border-r border-border bg-sidebar">
        <div className="flex items-center gap-2.5 px-6 py-6">
          <div className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-soft">
            <Leaf className="size-5" />
          </div>
          <Link to="/scanner" className="font-display text-xl font-bold tracking-tight">
            NutriGo
          </Link>
        </div>

        <nav className="flex-1 space-y-1.5 px-3" aria-label="Navegação principal">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
            const active = pathname === to;
            return (
              <Link
                key={to}
                to={to}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-primary text-primary-foreground shadow-soft"
                    : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                )}
              >
                <Icon className="size-4.5" />
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-sidebar-border p-4">
          <Link
            to="/definicoes"
            className="flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-sidebar-accent"
          >
            <div className="flex size-9 items-center justify-center rounded-full bg-secondary text-xs font-bold text-secondary-foreground">
              {initials}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{username}</p>
              <p className="text-xs text-muted-foreground">Conta pessoal</p>
            </div>
          </Link>
        </div>
      </aside>

      <div className="flex min-h-screen flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-border bg-background/90 px-4 py-3 backdrop-blur-md md:hidden">
          <Link to="/scanner" className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Leaf className="size-4.5" />
            </div>
            <span className="font-display text-lg font-bold tracking-tight">NutriGo</span>
          </Link>
          <Link
            to="/definicoes"
            className="flex size-8 items-center justify-center rounded-full bg-secondary text-xs font-bold text-secondary-foreground"
            aria-label="Definições da conta"
          >
            {initials}
          </Link>
        </header>

        <main
          className={cn(
            "mx-auto w-full flex-1 px-4 pt-5 pb-28 md:px-8 md:py-8",
            pathname === "/assistente" ? "max-w-6xl" : "max-w-4xl",
          )}
        >
          {children}
        </main>

        <nav
          aria-label="Navegação móvel"
          className="pointer-events-none fixed inset-x-0 bottom-3 z-40 px-4 md:hidden"
        >
          <div className="pointer-events-auto mx-auto grid max-w-sm grid-cols-4 items-center rounded-[28px] border border-border bg-card/95 px-2 py-2 shadow-soft backdrop-blur-md">
            {NAV_ITEMS.map(({ to, label, icon: Icon, featured }) => {
              const active = pathname === to;
              return (
                <Link
                  key={to}
                  to={to}
                  className={cn(
                    "flex flex-col items-center justify-center gap-0.5 rounded-2xl py-1.5 text-[11px] font-medium transition-colors",
                    active
                      ? "text-primary"
                      : featured
                        ? "text-primary/85 hover:text-primary"
                        : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-9 items-center justify-center rounded-2xl transition-colors",
                      active && "bg-secondary text-primary",
                    )}
                  >
                    <Icon className="size-5" />
                  </span>
                  <span>{label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}