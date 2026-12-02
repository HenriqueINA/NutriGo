export interface PasswordCheck {
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
  isValid: boolean;
  score: number;
}

export function checkPasswordStrength(password: string): PasswordCheck {
  const minLength = password.length >= 8;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);
  const checks = [minLength, hasUpper, hasLower, hasNumber, hasSymbol];
  const score = checks.filter(Boolean).length;
  return {
    minLength,
    hasUpper,
    hasLower,
    hasNumber,
    hasSymbol,
    isValid: score === 5,
    score,
  };
}

export function validateUsername(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length < 2) return "O nome de utilizador deve ter pelo menos 2 caracteres.";
  if (trimmed.length > 30) return "O nome de utilizador não pode ultrapassar 30 caracteres.";
  if (!/^[\p{L}\p{N}._\- ]+$/u.test(trimmed)) {
    return "Use apenas letras, números, espaços, pontos, hífenes ou underscores.";
  }
  return null;
}

export function validateCalorieTarget(raw: string): { value: number | null; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { value: null, error: null };
  if (!/^\d+$/.test(trimmed)) {
    return { value: null, error: "Introduza apenas números inteiros positivos." };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (parsed < 800 || parsed > 8000) {
    return { value: null, error: "A meta calórica deve estar entre 800 e 8000 kcal." };
  }
  return { value: parsed, error: null };
}

export interface ScannedIngredient {
  id: string;
  name: string;
  portion: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  confirmed: boolean;
}

export function summarizeConfirmedIngredients(ingredients: ScannedIngredient[]) {
  const confirmed = ingredients.filter((item) => item.confirmed);
  return {
    count: confirmed.length,
    calories: Math.round(confirmed.reduce((sum, item) => sum + Math.max(0, item.calories), 0)),
    protein_g: Math.round(confirmed.reduce((sum, item) => sum + Math.max(0, item.protein_g), 0)),
    carbs_g: Math.round(confirmed.reduce((sum, item) => sum + Math.max(0, item.carbs_g), 0)),
    fat_g: Math.round(confirmed.reduce((sum, item) => sum + Math.max(0, item.fat_g), 0)),
  };
}

export type NutritionGoal = "emagrecer" | "manter" | "engordar" | "personalizado";

export interface ExtractedMealPlan {
  title: string;
  goal: NutritionGoal;
  dailyCalories: number | null;
  summary: string;
  content: string;
  looksLikePlan: boolean;
}

export function extractPlanMetadata(text: string): ExtractedMealPlan {
  const lower = text.toLowerCase();
  const looksLikePlan =
    /plano\s+alimentar|pequeno[- ]almo[çc]o|almo[çc]o|jantar|lanche|refei[çc][õo]es/.test(lower) &&
    text.length > 140;

  let goal: NutritionGoal = "personalizado";
  if (/emagrec|perder peso|d[ée]fice cal[óo]rico|perda de peso/.test(lower)) {
    goal = "emagrecer";
  } else if (/engord|ganhar peso|ganho de massa|super[áa]vit|hipercal[óo]ric/.test(lower)) {
    goal = "engordar";
  } else if (/manter peso|manuten[çc][ãa]o|equilibrad/.test(lower)) {
    goal = "manter";
  }

  const headingMatch = text.match(/^#{1,3}\s+(.+)$/m);
  const firstLine = text.split("\n").find((line) => line.trim().length > 4)?.trim() ?? "";
  const rawTitle = (headingMatch?.[1] ?? firstLine).replace(/[*#`]/g, "").trim();
  const title =
    rawTitle.length >= 4 && rawTitle.length <= 80
      ? rawTitle
      : goal === "emagrecer"
        ? "Plano para Emagrecer"
        : goal === "engordar"
          ? "Plano para Ganhar Peso"
          : goal === "manter"
            ? "Plano de Manutenção Equilibrado"
            : "Plano Alimentar Personalizado";

  const kcalMatch = text.match(/(\d{3,4})\s*kcal/i);
  const parsedKcal = kcalMatch?.[1] ? Number.parseInt(kcalMatch[1], 10) : null;
  const dailyCalories =
    parsedKcal !== null && parsedKcal >= 500 && parsedKcal <= 10000 ? parsedKcal : null;

  const cleanLines = text
    .split("\n")
    .map((line) => line.replace(/^#+\s*/, "").replace(/[*_`]/g, "").trim())
    .filter((line) => line.length > 20);
  const summary = (cleanLines[0] ?? "Plano criado com o assistente de nutrição NutriGo.").slice(0, 180);

  return { title, goal, dailyCalories, summary, content: text.trim(), looksLikePlan };
}

export function sanitizeRedirectPath(raw: string | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/scanner";
  return raw;
}