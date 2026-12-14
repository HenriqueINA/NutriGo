// Cálculo nutricional puro (sem rede nem base de dados), partilhado por servidor e testes.
// Regra de ouro: os valores nunca vêm da IA nem do navegador. Saem sempre de dados estruturados
// por 100 g (USDA) multiplicados pelas gramas confirmadas pelo utilizador.

export const NUTRIENT_KEYS = [
  "calories",
  "protein_g",
  "carbs_g",
  "fat_g",
  "saturated_fat_g",
  "fiber_g",
  "sugars_g",
  "sodium_mg",
  "calcium_mg",
  "iron_mg",
  "potassium_mg",
  "vitamin_c_mg",
] as const;

export type NutrientKey = (typeof NUTRIENT_KEYS)[number];

/** Valores em falta ficam `undefined` ("sem dados"), nunca 0. */
export type Nutrients = Partial<Record<NutrientKey, number>>;

export type Preparation = "raw" | "cooked" | "unknown";

export const NUTRIENT_LABELS: Record<NutrientKey, { label: string; unit: string }> = {
  calories: { label: "Calorias", unit: "kcal" },
  protein_g: { label: "Proteínas", unit: "g" },
  carbs_g: { label: "Hidratos de carbono", unit: "g" },
  fat_g: { label: "Gorduras totais", unit: "g" },
  saturated_fat_g: { label: "Gorduras saturadas", unit: "g" },
  fiber_g: { label: "Fibra", unit: "g" },
  sugars_g: { label: "Açúcares", unit: "g" },
  sodium_mg: { label: "Sódio", unit: "mg" },
  calcium_mg: { label: "Cálcio", unit: "mg" },
  iron_mg: { label: "Ferro", unit: "mg" },
  potassium_mg: { label: "Potássio", unit: "mg" },
  vitamin_c_mg: { label: "Vitamina C", unit: "mg" },
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function isValidAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/** nutriente_total = (quantidade_em_gramas * nutriente_por_100g) / 100 */
export function scaleNutrients(per100g: Nutrients, grams: number): Nutrients {
  const out: Nutrients = {};
  if (!Number.isFinite(grams) || grams <= 0) return out;
  for (const key of NUTRIENT_KEYS) {
    const value = per100g[key];
    if (isValidAmount(value)) out[key] = round2((grams * value) / 100);
  }
  return out;
}

export interface NutritionSummary {
  totals: Nutrients;
  /** Para cada nutriente: quantos ingredientes não têm esse dado (ficam fora do total). */
  missing: Partial<Record<NutrientKey, number>>;
  /** Ingredientes sem qualquer dado nutricional (sem correspondência na USDA). */
  ingredientsWithoutData: number;
}

/** Soma os nutrientes de todos os ingredientes. `null` = ingrediente sem dados nutricionais. */
export function sumNutrients(items: Array<Nutrients | null>): NutritionSummary {
  const totals: Nutrients = {};
  const missing: Partial<Record<NutrientKey, number>> = {};
  let ingredientsWithoutData = 0;

  for (const item of items) {
    if (!item || NUTRIENT_KEYS.every((key) => !isValidAmount(item[key]))) {
      ingredientsWithoutData += 1;
    }
  }

  for (const key of NUTRIENT_KEYS) {
    let sum = 0;
    let withData = 0;
    for (const item of items) {
      const value = item?.[key];
      if (isValidAmount(value)) {
        sum += value;
        withData += 1;
      }
    }
    if (withData > 0) totals[key] = round2(sum);
    const lacking = items.length - withData;
    if (lacking > 0) missing[key] = lacking;
  }

  return { totals, missing, ingredientsWithoutData };
}

/** Sal (g) = sódio (mg) x 2,5 / 1000. */
export function saltGramsFromSodiumMg(sodiumMg: number): number {
  return round2((sodiumMg * 2.5) / 1000);
}

// ---------------------------------------------------------------------------
// USDA FoodData Central: leitura dos nutrientes e escolha do melhor alimento
// ---------------------------------------------------------------------------

/** Números de nutriente da USDA, por ordem de preferência. */
const USDA_NUTRIENT_NUMBERS: Record<NutrientKey, string[]> = {
  calories: ["208", "957", "958"],
  protein_g: ["203"],
  carbs_g: ["205"],
  fat_g: ["204"],
  saturated_fat_g: ["606"],
  fiber_g: ["291"],
  sugars_g: ["269", "269.3", "269.2"],
  sodium_mg: ["307"],
  calcium_mg: ["301"],
  iron_mg: ["303"],
  potassium_mg: ["306"],
  vitamin_c_mg: ["401"],
};

function normalizeNumber(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string" && value.trim()) return String(Number(value.trim()));
  return null;
}

/** Aceita os dois formatos da USDA: resultado de pesquisa (nutrientNumber/value) e detalhe (nutrient.number/amount). */
export function extractPer100g(foodNutrients: unknown): Nutrients {
  const byNumber = new Map<string, number>();
  if (Array.isArray(foodNutrients)) {
    for (const raw of foodNutrients) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as {
        nutrientNumber?: unknown;
        value?: unknown;
        nutrient?: { number?: unknown };
        amount?: unknown;
      };
      const number = normalizeNumber(item.nutrientNumber ?? item.nutrient?.number);
      const amount = item.value ?? item.amount;
      if (number && isValidAmount(amount) && !byNumber.has(number)) byNumber.set(number, amount);
    }
  }

  const out: Nutrients = {};
  for (const key of NUTRIENT_KEYS) {
    for (const number of USDA_NUTRIENT_NUMBERS[key]) {
      const amount = byNumber.get(normalizeNumber(number) ?? number);
      if (amount !== undefined) {
        out[key] = amount;
        break;
      }
    }
  }
  return out;
}

export interface UsdaCandidate {
  fdcId: number;
  description: string;
  dataType?: string;
  per100g: Nutrients;
}

const COOKED_WORDS = /\b(cooked|boiled|roasted|grilled|baked|fried|steamed|broiled|braised|stewed)\b/i;
const RAW_WORD = /\braw\b/i;

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length >= 3);
}

/** Escolhe o alimento USDA que melhor corresponde ao nome (em inglês) e ao estado (cru/cozinhado). */
export function pickBestMatch(
  candidates: UsdaCandidate[],
  query: { nameEn: string; preparation: Preparation },
): UsdaCandidate | null {
  const queryTokens = tokens(query.nameEn);
  let best: { candidate: UsdaCandidate; score: number } | null = null;

  for (const candidate of candidates) {
    if (!isValidAmount(candidate.per100g.calories)) continue; // sem energia não serve

    const description = candidate.description.toLowerCase();
    const matched = queryTokens.filter((token) => description.includes(token)).length;
    if (queryTokens.length > 0 && matched === 0) continue;

    let score = matched * 2;
    if (queryTokens[0] && description.startsWith(queryTokens[0])) score += 3;
    if (candidate.dataType === "Foundation") score += 3;
    else if (candidate.dataType === "SR Legacy") score += 2;
    else if (candidate.dataType === "Branded") score -= 3;

    const isCooked = COOKED_WORDS.test(candidate.description);
    const isRaw = RAW_WORD.test(candidate.description);
    if (query.preparation === "cooked") {
      if (isCooked) score += 4;
      if (isRaw) score -= 4;
    } else if (query.preparation === "raw") {
      if (isRaw) score += 4;
      if (isCooked) score -= 4;
    }

    score -= candidate.description.length / 100; // descrições mais curtas = mais genéricas

    if (!best || score > best.score) best = { candidate, score };
  }

  return best?.candidate ?? null;
}
