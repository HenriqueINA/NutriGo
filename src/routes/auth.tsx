import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Check, Eye, EyeOff, KeyRound, Leaf, MailCheck, X } from "lucide-react";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import {
  checkPasswordStrength,
  sanitizeRedirectPath,
  validateUsername,
} from "@/lib/nutrition-validation";

const authSearchSchema = z.object({
  tab: z.enum(["login", "signup", "recovery"]).optional(),
  redirect: z.string().optional(),
});

export const Route = createFileRoute("/auth")({
  validateSearch: (search) => authSearchSchema.parse(search),
  head: () => ({
    meta: [
      { title: "Entrar ou Criar Conta — NutriGo" },
      {
        name: "description",
        content:
          "Aceda à sua conta NutriGo, crie uma conta nova ou recupere a sua palavra-passe por email.",
      },
      { property: "og:title", content: "Entrar ou Criar Conta — NutriGo" },
      {
        property: "og:description",
        content: "Aceda à sua conta NutriGo para escanear refeições e gerir planos alimentares.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const mode = search.tab ?? "login";
  const targetPath = sanitizeRedirectPath(search.redirect);

  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmationSentTo, setConfirmationSentTo] = useState<string | null>(null);
  const [recoverySentTo, setRecoverySentTo] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) {
        void navigate({ to: targetPath as "/scanner", replace: true });
      }
    });
  }, [navigate, targetPath]);

  const strength = checkPasswordStrength(password);

  function switchMode(next: "login" | "signup" | "recovery") {
    setErrorMsg(null);
    setConfirmationSentTo(null);
    setRecoverySentTo(null);
    void navigate({
      to: "/auth",
      search: { tab: next, redirect: search.redirect },
      replace: true,
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg("Introduza um endereço de email válido.");
      return;
    }

    setSubmitting(true);
    try {
      if (mode === "recovery") {
        const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        setRecoverySentTo(cleanEmail);
        toast.success("Email de recuperação enviado.");
        return;
      }

      if (mode === "signup") {
        const usernameError = validateUsername(username);
        if (usernameError) {
          setErrorMsg(usernameError);
          return;
        }
        if (!strength.isValid) {
          setErrorMsg("Escolha uma palavra-passe segura que cumpra todos os requisitos.");
          return;
        }
        if (password !== confirmPassword) {
          setErrorMsg("As palavras-passe não coincidem.");
          return;
        }

        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: { username: username.trim() },
          },
        });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        if (!data.session) {
          setConfirmationSentTo(cleanEmail);
          toast.success("Conta criada! Confirme o seu email.");
          return;
        }
        toast.success("Bem-vindo à NutriGo!");
        void navigate({ to: targetPath as "/scanner", replace: true });
        return;
      }

      if (!password) {
        setErrorMsg("Introduza a sua palavra-passe.");
        return;
      }
      const { error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error) {
        setErrorMsg("Email ou palavra-passe incorretos. Verifique também se confirmou o email.");
        return;
      }
      toast.success("Sessão iniciada com sucesso.");
      void navigate({ to: targetPath as "/scanner", replace: true });
    } finally {
      setSubmitting(false);
    }
  }

  const strengthRules = [
    { ok: strength.minLength, label: "Pelo menos 8 caracteres" },
    { ok: strength.hasUpper, label: "Uma letra maiúscula" },
    { ok: strength.hasLower, label: "Uma letra minúscula" },
    { ok: strength.hasNumber, label: "Um número" },
    { ok: strength.hasSymbol, label: "Um símbolo (!@#$...)" },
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
        {mode !== "recovery" && (
          <div className="mb-6 grid grid-cols-2 rounded-2xl bg-muted p-1">
            <button
              type="button"
              onClick={() => switchMode("login")}
              className={`rounded-xl py-2.5 text-sm font-semibold transition-colors ${
                mode === "login"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Entrar
            </button>
            <button
              type="button"
              onClick={() => switchMode("signup")}
              className={`rounded-xl py-2.5 text-sm font-semibold transition-colors ${
                mode === "signup"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Criar conta
            </button>
          </div>
        )}

        {confirmationSentTo ? (
          <div className="space-y-4 py-4 text-center">
            <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-secondary text-primary">
              <MailCheck className="size-7" />
            </div>
            <h1 className="font-display text-2xl font-bold">Confirme o seu email</h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Enviámos uma ligação de verificação para{" "}
              <strong className="text-foreground">{confirmationSentTo}</strong>. Abra a sua caixa de
              correio e clique no link para ativar a conta.
            </p>
            <Button className="w-full" onClick={() => switchMode("login")}>
              Voltar para Entrar
            </Button>
          </div>
        ) : recoverySentTo ? (
          <div className="space-y-4 py-4 text-center">
            <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-secondary text-primary">
              <KeyRound className="size-7" />
            </div>
            <h1 className="font-display text-2xl font-bold">Verificação enviada</h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Se existir uma conta associada a{" "}
              <strong className="text-foreground">{recoverySentTo}</strong>, receberá um email com
              instruções para definir uma nova palavra-passe.
            </p>
            <Button className="w-full" onClick={() => switchMode("login")}>
              Voltar para Entrar
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="space-y-1">
              <h1 className="font-display text-2xl font-bold tracking-tight">
                {mode === "login"
                  ? "Bem-vindo de volta"
                  : mode === "signup"
                    ? "Crie a sua conta"
                    : "Recuperar conta"}
              </h1>
              <p className="text-sm text-muted-foreground">
                {mode === "login"
                  ? "Introduza o seu email e palavra-passe para continuar."
                  : mode === "signup"
                    ? "Comece a acompanhar a sua alimentação com IA."
                    : "Introduza o seu email para receber uma verificação de recuperação."}
              </p>
            </div>

            {mode === "signup" && (
              <div className="space-y-1.5">
                <Label htmlFor="username">Nome de utilizador</Label>
                <Input
                  id="username"
                  type="text"
                  autoComplete="username"
                  placeholder="ex: henrique.silva"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="nome@exemplo.pt"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            {mode !== "recovery" && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">Palavra-passe</Label>
                  {mode === "login" && (
                    <button
                      type="button"
                      onClick={() => switchMode("recovery")}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      Recuperar conta
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pr-10"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Ocultar palavra-passe" : "Mostrar palavra-passe"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>
            )}

            {mode === "signup" && (
              <>
                <div className="space-y-2 rounded-2xl bg-surface p-3">
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((step) => (
                      <div
                        key={step}
                        className={`h-1.5 flex-1 rounded-full transition-colors ${
                          strength.score >= step
                            ? strength.score >= 4
                              ? "bg-primary"
                              : "bg-citrus"
                            : "bg-border"
                        }`}
                      />
                    ))}
                  </div>
                  <ul className="grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">
                    {strengthRules.map((rule) => (
                      <li
                        key={rule.label}
                        className={`flex items-center gap-1.5 ${
                          rule.ok ? "text-primary font-medium" : "text-muted-foreground"
                        }`}
                      >
                        {rule.ok ? <Check className="size-3.5" /> : <X className="size-3.5" />}
                        {rule.label}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="confirmPassword">Confirmar palavra-passe</Label>
                  <Input
                    id="confirmPassword"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="Repita a palavra-passe"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                  />
                </div>
              </>
            )}

            {errorMsg && (
              <p
                role="alert"
                className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {errorMsg}
              </p>
            )}

            <Button type="submit" size="lg" className="w-full" disabled={submitting}>
              {submitting
                ? "A processar..."
                : mode === "login"
                  ? "Entrar na conta"
                  : mode === "signup"
                    ? "Criar conta"
                    : "Enviar verificação por email"}
            </Button>

            {mode === "recovery" && (
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                onClick={() => switchMode("login")}
              >
                Voltar para Entrar
              </Button>
            )}
          </form>
        )}
      </div>
    </div>
  );
}