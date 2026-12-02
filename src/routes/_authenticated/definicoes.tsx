import { useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, KeyRound, LogOut, Moon, Sun, User, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { updateProfile } from "@/lib/nutrition.functions";
import {
  checkPasswordStrength,
  validateCalorieTarget,
  validateUsername,
} from "@/lib/nutrition-validation";
import { useTheme, type AppTheme } from "@/lib/theme";
import { profileQueryOptions } from "./route";

export const Route = createFileRoute("/_authenticated/definicoes")({
  head: () => ({
    meta: [
      { title: "Definições da Conta — NutriGo" },
      {
        name: "description",
        content: "Personalize o tema claro ou escuro, perfil nutricional, palavra-passe e sessão.",
      },
      { property: "og:title", content: "Definições da Conta — NutriGo" },
      {
        property: "og:description",
        content: "Personalize a sua conta NutriGo.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DefinicoesPage,
});

function DefinicoesPage() {
  const { userEmail } = Route.useRouteContext();
  const { data: profile } = useSuspenseQuery(profileQueryOptions);
  const { theme, setTheme } = useTheme();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const updateProfileFn = useServerFn(updateProfile);

  const [username, setUsername] = useState(profile.username);
  const [nutritionGoal, setNutritionGoal] = useState<"emagrecer" | "manter" | "engordar">(
    profile.nutrition_goal,
  );
  const [calorieInput, setCalorieInput] = useState(
    profile.daily_calorie_target ? String(profile.daily_calorie_target) : "",
  );
  const [dietaryNotes, setDietaryNotes] = useState(profile.dietary_notes);
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const strength = checkPasswordStrength(newPassword);

  async function handleThemeChange(nextTheme: AppTheme) {
    setTheme(nextTheme);
    try {
      await updateProfileFn({ data: { theme: nextTheme } });
      await queryClient.invalidateQueries({ queryKey: ["profile"] });
      toast.success(nextTheme === "dark" ? "Tema escuro ativado." : "Tema claro ativado.");
    } catch {
      toast.error("Não foi possível guardar o tema na conta.");
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    const nameError = validateUsername(username);
    if (nameError) {
      toast.error(nameError);
      return;
    }
    const { value: calorieTarget, error: calError } = validateCalorieTarget(calorieInput);
    if (calError) {
      toast.error(calError);
      return;
    }

    setSavingProfile(true);
    try {
      await updateProfileFn({
        data: {
          username: username.trim(),
          nutrition_goal: nutritionGoal,
          daily_calorie_target: calorieTarget,
          dietary_notes: dietaryNotes.trim(),
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["profile"] });
      toast.success("Definições do perfil guardadas!");
    } catch {
      toast.error("Não foi possível atualizar o perfil.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function handlePasswordChange(e: FormEvent) {
    e.preventDefault();
    setPasswordError(null);
    if (!currentPassword) {
      setPasswordError("Introduza a sua palavra-passe atual.");
      return;
    }
    if (!strength.isValid) {
      setPasswordError("A nova palavra-passe deve cumprir todos os requisitos de segurança.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("As novas palavras-passe não coincidem.");
      return;
    }

    setSavingPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
        current_password: currentPassword,
      } as { password: string; current_password: string });
      if (error) {
        setPasswordError(error.message);
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success("Palavra-passe atualizada com segurança.");
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleSignOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    void navigate({ to: "/auth", search: { tab: "login", redirect: undefined }, replace: true });
  }

  const strengthRules = [
    { ok: strength.minLength, label: "8+ caracteres" },
    { ok: strength.hasUpper, label: "Maiúscula" },
    { ok: strength.hasLower, label: "Minúscula" },
    { ok: strength.hasNumber, label: "Número" },
    { ok: strength.hasSymbol, label: "Símbolo" },
  ];

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
          Definições da Conta
        </h1>
        <p className="text-sm text-muted-foreground">
          Personalize o aspeto da NutriGo, os seus objetivos alimentares e a segurança da conta.
        </p>
      </div>

      <section className="space-y-4 rounded-[26px] border border-border bg-card p-5 shadow-soft sm:p-6">
        <div className="space-y-0.5">
          <h2 className="font-display text-lg font-bold">Tema da aplicação</h2>
          <p className="text-sm text-muted-foreground">
            Escolha entre o modo claro luminoso ou o modo escuro confortável à noite.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => void handleThemeChange("light")}
            className={`flex items-center justify-center gap-2.5 rounded-2xl border px-4 py-3.5 text-sm font-semibold transition-colors ${
              theme === "light"
                ? "border-primary bg-secondary text-secondary-foreground"
                : "border-border bg-surface text-muted-foreground hover:text-foreground"
            }`}
          >
            <Sun className="size-4.5" />
            Claro
          </button>
          <button
            type="button"
            onClick={() => void handleThemeChange("dark")}
            className={`flex items-center justify-center gap-2.5 rounded-2xl border px-4 py-3.5 text-sm font-semibold transition-colors ${
              theme === "dark"
                ? "border-primary bg-secondary text-secondary-foreground"
                : "border-border bg-surface text-muted-foreground hover:text-foreground"
            }`}
          >
            <Moon className="size-4.5" />
            Escuro
          </button>
        </div>
      </section>

      <form
        onSubmit={handleSaveProfile}
        className="space-y-4 rounded-[26px] border border-border bg-card p-5 shadow-soft sm:p-6"
      >
        <div className="flex items-center gap-2">
          <User className="size-5 text-primary" />
          <h2 className="font-display text-lg font-bold">Perfil e preferências nutricionais</h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="settingsUsername">Nome de utilizador</Label>
            <Input
              id="settingsUsername"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="settingsEmail">Email</Label>
            <Input id="settingsEmail" value={userEmail} disabled className="opacity-75" />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="settingsGoal">Objetivo principal</Label>
            <select
              id="settingsGoal"
              value={nutritionGoal}
              onChange={(e) =>
                setNutritionGoal(e.target.value as "emagrecer" | "manter" | "engordar")
              }
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
            >
              <option value="emagrecer">Emagrecer</option>
              <option value="manter">Manter peso</option>
              <option value="engordar">Engordar / Ganhar massa</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="settingsCalories">Meta calórica diária (kcal)</Label>
            <Input
              id="settingsCalories"
              type="number"
              min={800}
              max={8000}
              placeholder="ex: 2000"
              value={calorieInput}
              onChange={(e) => setCalorieInput(e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="settingsNotes">Alergias, intolerâncias ou preferências</Label>
          <Textarea
            id="settingsNotes"
            rows={2}
            placeholder="ex: Sem lactose, vegetariano, não gosto de peixe..."
            value={dietaryNotes}
            onChange={(e) => setDietaryNotes(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            O Assistente IA utiliza estas notas para adaptar os seus planos alimentares.
          </p>
        </div>

        <Button type="submit" className="rounded-full px-6" disabled={savingProfile}>
          {savingProfile ? "A guardar..." : "Guardar alterações"}
        </Button>
      </form>

      <form
        onSubmit={handlePasswordChange}
        className="space-y-4 rounded-[26px] border border-border bg-card p-5 shadow-soft sm:p-6"
      >
        <div className="flex items-center gap-2">
          <KeyRound className="size-5 text-primary" />
          <h2 className="font-display text-lg font-bold">Alterar palavra-passe</h2>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="currentPassword">Palavra-passe atual</Label>
          <Input
            id="currentPassword"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="settingsNewPassword">Nova palavra-passe</Label>
            <Input
              id="settingsNewPassword"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="settingsConfirmPassword">Confirmar nova palavra-passe</Label>
            <Input
              id="settingsConfirmPassword"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
          </div>
        </div>

        {newPassword.length > 0 && (
          <ul className="flex flex-wrap gap-2 text-xs">
            {strengthRules.map((rule) => (
              <li
                key={rule.label}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${
                  rule.ok
                    ? "bg-secondary font-medium text-secondary-foreground"
                    : "bg-surface text-muted-foreground"
                }`}
              >
                {rule.ok ? <Check className="size-3" /> : <X className="size-3" />}
                {rule.label}
              </li>
            ))}
          </ul>
        )}

        {passwordError && (
          <p
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {passwordError}
          </p>
        )}

        <Button type="submit" variant="secondary" className="rounded-full px-6" disabled={savingPassword}>
          {savingPassword ? "A atualizar..." : "Atualizar palavra-passe"}
        </Button>
      </form>

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-[26px] border border-border bg-card p-5 shadow-soft sm:p-6">
        <div>
          <h2 className="font-display text-base font-bold">Sessão</h2>
          <p className="text-sm text-muted-foreground">
            Terminar sessão neste dispositivo com segurança.
          </p>
        </div>
        <Button variant="outline" className="rounded-full px-5" onClick={handleSignOut}>
          <LogOut className="size-4" />
          Terminar sessão
        </Button>
      </section>
    </div>
  );
}