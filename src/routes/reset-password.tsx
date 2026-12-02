import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Check, CheckCircle2, Leaf, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { checkPasswordStrength } from "@/lib/nutrition-validation";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Nova Palavra-passe — NutriGo" },
      {
        name: "description",
        content: "Defina uma nova palavra-passe segura para a sua conta NutriGo.",
      },
      { property: "og:title", content: "Nova Palavra-passe — NutriGo" },
      {
        property: "og:description",
        content: "Defina uma nova palavra-passe segura para a sua conta NutriGo.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [isRecovery, setIsRecovery] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const hashHasRecovery = window.location.hash.includes("type=recovery");
    if (hashHasRecovery) setIsRecovery(true);

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        setIsRecovery(true);
        setReady(true);
      }
    });

    supabase.auth.getSession().then(({ data }) => {
      if (data.session || hashHasRecovery) {
        setIsRecovery(true);
      }
      setReady(true);
    });

    return () => subscription.unsubscribe();
  }, []);

  const strength = checkPasswordStrength(password);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    if (!strength.isValid) {
      setErrorMsg("A nova palavra-passe deve cumprir todos os requisitos de segurança.");
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg("As palavras-passe não coincidem.");
      return;
    }
    setSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      setDone(true);
      toast.success("Palavra-passe atualizada com sucesso!");
    } finally {
      setSubmitting(false);
    }
  }

  const rules = [
    { ok: strength.minLength, label: "Pelo menos 8 caracteres" },
    { ok: strength.hasUpper, label: "Uma maiúscula" },
    { ok: strength.hasLower, label: "Uma minúscula" },
    { ok: strength.hasNumber, label: "Um número" },
    { ok: strength.hasSymbol, label: "Um símbolo" },
  ];

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-surface px-4 py-10">
      <Link to="/" className="mb-8 flex items-center gap-2.5">
        <span className="flex size-10 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-soft">
          <Leaf className="size-5" />
        </span>
        <span className="font-display text-2xl font-bold tracking-tight">NutriGo</span>
      </Link>

      <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-soft sm:p-8">
        {done ? (
          <div className="space-y-4 py-3 text-center">
            <CheckCircle2 className="mx-auto size-12 text-primary" />
            <h1 className="font-display text-2xl font-bold">Palavra-passe alterada</h1>
            <p className="text-sm text-muted-foreground">
              A sua palavra-passe foi atualizada. Já pode continuar a usar a NutriGo.
            </p>
            <Button
              className="w-full"
              onClick={() => void navigate({ to: "/scanner", replace: true })}
            >
              Ir para a aplicação
            </Button>
          </div>
        ) : !ready ? (
          <p className="py-8 text-center text-sm text-muted-foreground">A validar ligação...</p>
        ) : !isRecovery ? (
          <div className="space-y-4 text-center">
            <h1 className="font-display text-xl font-bold">Ligação inválida ou expirada</h1>
            <p className="text-sm text-muted-foreground">
              Peça uma nova verificação de recuperação de conta para redefinir a palavra-passe.
            </p>
            <Button asChild className="w-full">
              <Link to="/auth" search={{ tab: "recovery", redirect: undefined }}>
                Pedir novo email
              </Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="space-y-1">
              <h1 className="font-display text-2xl font-bold">Definir nova palavra-passe</h1>
              <p className="text-sm text-muted-foreground">
                Escolha uma palavra-passe segura para proteger a sua conta.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="newPassword">Nova palavra-passe</Label>
              <Input
                id="newPassword"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            <ul className="grid grid-cols-2 gap-1 rounded-2xl bg-surface p-3 text-xs">
              {rules.map((rule) => (
                <li
                  key={rule.label}
                  className={`flex items-center gap-1.5 ${
                    rule.ok ? "font-medium text-primary" : "text-muted-foreground"
                  }`}
                >
                  {rule.ok ? <Check className="size-3.5" /> : <X className="size-3.5" />}
                  {rule.label}
                </li>
              ))}
            </ul>

            <div className="space-y-1.5">
              <Label htmlFor="confirmNewPassword">Confirmar nova palavra-passe</Label>
              <Input
                id="confirmNewPassword"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>

            {errorMsg && (
              <p
                role="alert"
                className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {errorMsg}
              </p>
            )}

            <Button type="submit" size="lg" className="w-full" disabled={submitting}>
              {submitting ? "A guardar..." : "Guardar nova palavra-passe"}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}