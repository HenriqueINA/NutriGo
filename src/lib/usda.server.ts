// Cliente mínimo da USDA FoodData Central. Só para uso no servidor.
// Importar sempre com `await import("@/lib/usda.server")` dentro de handlers.
import {
  extractPer100g,
  pickBestMatch,
  type Nutrients,
  type Preparation,
  type UsdaCandidate,
} from "@/lib/nutrition-calc";

const SEARCH_URL = "https://api.nal.usda.gov/fdc/v1/foods/search";
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8000;

export class UsdaError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "UsdaError";
    this.status = status;
  }
}

export interface UsdaMatch {
  fdcId: number;
  description: string;
  dataType: string | null;
  per100g: Nutrients;
}

// Cache em memória: evita chamadas repetidas à USDA (limite de 1000 pedidos/hora por IP).
const cache = new Map<string, { at: number; value: UsdaMatch | null }>();

function cacheKey(nameEn: string, preparation: Preparation): string {
  return `${nameEn.trim().toLowerCase()}|${preparation}`;
}

type SearchResponse = {
  foods?: Array<{
    fdcId?: number;
    description?: string;
    dataType?: string;
    foodNutrients?: unknown;
  }>;
};

/** Procura o alimento na USDA e devolve os nutrientes por 100 g, ou null se não houver correspondência fiável. */
export async function lookupFood(
  nameEn: string,
  preparation: Preparation,
  signal?: AbortSignal,
): Promise<UsdaMatch | null> {
  const apiKey = process.env["USDA_API_KEY"];
  if (!apiKey) throw new Error("USDA_API_KEY em falta no servidor.");

  const clean = nameEn.trim();
  if (!clean) return null;

  const key = cacheKey(clean, preparation);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

  const suffix = preparation === "cooked" ? " cooked" : preparation === "raw" ? " raw" : "";
  const params = new URLSearchParams({
    api_key: apiKey,
    query: `${clean}${suffix}`,
    dataType: "Foundation,SR Legacy",
    pageSize: "10",
  });

  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const response = await fetch(`${SEARCH_URL}?${params.toString()}`, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) {
    throw new UsdaError(response.status, (await response.text()).slice(0, 300));
  }

  const json = (await response.json()) as SearchResponse;
  const candidates: UsdaCandidate[] = (json.foods ?? []).flatMap((food) =>
    typeof food.fdcId === "number" && typeof food.description === "string"
      ? [
          {
            fdcId: food.fdcId,
            description: food.description,
            ...(food.dataType ? { dataType: food.dataType } : {}),
            per100g: extractPer100g(food.foodNutrients),
          },
        ]
      : [],
  );

  const best = pickBestMatch(candidates, { nameEn: clean, preparation });
  const value: UsdaMatch | null = best
    ? {
        fdcId: best.fdcId,
        description: best.description,
        dataType: best.dataType ?? null,
        per100g: best.per100g,
      }
    : null;

  cache.set(key, { at: Date.now(), value });
  return value;
}
