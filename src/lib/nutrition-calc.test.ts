import { describe, expect, it } from "vitest";
import {
  extractPer100g,
  pickBestMatch,
  saltGramsFromSodiumMg,
  scaleNutrients,
  sumNutrients,
  type UsdaCandidate,
} from "./nutrition-calc";

describe("cálculo nutricional", () => {
  it("aplica nutriente_total = gramas x nutriente_por_100g / 100", () => {
    const scaled = scaleNutrients({ calories: 130, protein_g: 2.7, carbs_g: 28 }, 200);
    expect(scaled.calories).toBe(260);
    expect(scaled.protein_g).toBe(5.4);
    expect(scaled.carbs_g).toBe(56);
  });

  it("não inventa nutrientes em falta nem aceita gramas inválidas", () => {
    expect(scaleNutrients({ calories: 100 }, 50).fiber_g).toBeUndefined();
    expect(scaleNutrients({ calories: 100 }, 0)).toEqual({});
    expect(scaleNutrients({ calories: 100 }, -5)).toEqual({});
    expect(scaleNutrients({ calories: -1 }, 100).calories).toBeUndefined();
  });

  it("soma os ingredientes e indica o que ficou sem dados", () => {
    const rice = scaleNutrients({ calories: 130, protein_g: 2.7, fiber_g: 0.4 }, 150);
    const chicken = scaleNutrients({ calories: 165, protein_g: 31 }, 120);
    const summary = sumNutrients([rice, chicken, null]);

    expect(summary.totals.calories).toBe(393);
    expect(summary.totals.protein_g).toBe(41.25);
    expect(summary.totals.fiber_g).toBe(0.6);
    expect(summary.missing.fiber_g).toBe(2);
    expect(summary.missing.calories).toBe(1);
    expect(summary.ingredientsWithoutData).toBe(1);
  });

  it("um nutriente sem dados em nenhum ingrediente não aparece nos totais", () => {
    const summary = sumNutrients([{ calories: 10 }, { calories: 20 }]);
    expect(summary.totals.calories).toBe(30);
    expect("sodium_mg" in summary.totals).toBe(false);
  });

  it("converte sódio em sal", () => {
    expect(saltGramsFromSodiumMg(400)).toBe(1);
    expect(saltGramsFromSodiumMg(0)).toBe(0);
  });
});

describe("leitura da USDA", () => {
  it("lê o formato de pesquisa (nutrientNumber/value)", () => {
    const per100g = extractPer100g([
      { nutrientNumber: "208", value: 130 },
      { nutrientNumber: "203", value: 2.7 },
      { nutrientNumber: "205", value: 28.2 },
      { nutrientNumber: "307", value: 1 },
    ]);
    expect(per100g).toEqual({ calories: 130, protein_g: 2.7, carbs_g: 28.2, sodium_mg: 1 });
  });

  it("lê o formato de detalhe (nutrient.number/amount) e usa a energia alternativa", () => {
    const per100g = extractPer100g([
      { nutrient: { number: "957" }, amount: 250 },
      { nutrient: { number: "269.3" }, amount: 3.1 },
    ]);
    expect(per100g.calories).toBe(250);
    expect(per100g.sugars_g).toBe(3.1);
  });

  it("ignora dados inválidos", () => {
    expect(extractPer100g(null)).toEqual({});
    expect(extractPer100g([{ nutrientNumber: "208", value: "abc" }, null, 3])).toEqual({});
  });
});

describe("escolha do alimento (cru vs cozinhado)", () => {
  const candidates: UsdaCandidate[] = [
    {
      fdcId: 1,
      description: "Rice, white, long-grain, regular, raw, enriched",
      dataType: "SR Legacy",
      per100g: { calories: 365 },
    },
    {
      fdcId: 2,
      description: "Rice, white, long-grain, regular, enriched, cooked",
      dataType: "SR Legacy",
      per100g: { calories: 130 },
    },
    {
      fdcId: 3,
      description: "Rice crackers",
      dataType: "SR Legacy",
      per100g: { calories: 400 },
    },
  ];

  it("prefere cozinhado quando o ingrediente é cozinhado", () => {
    expect(pickBestMatch(candidates, { nameEn: "white rice", preparation: "cooked" })?.fdcId).toBe(2);
  });

  it("prefere cru quando o ingrediente é cru", () => {
    expect(pickBestMatch(candidates, { nameEn: "white rice", preparation: "raw" })?.fdcId).toBe(1);
  });

  it("devolve null sem correspondência ou sem energia", () => {
    expect(pickBestMatch(candidates, { nameEn: "salmon", preparation: "unknown" })).toBeNull();
    expect(
      pickBestMatch([{ fdcId: 9, description: "Salmon, raw", per100g: {} }], {
        nameEn: "salmon",
        preparation: "raw",
      }),
    ).toBeNull();
  });
});
