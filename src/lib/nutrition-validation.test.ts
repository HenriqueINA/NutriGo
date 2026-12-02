import { describe, expect, it } from "vitest";
import {
  checkPasswordStrength,
  extractPlanMetadata,
  sanitizeRedirectPath,
  summarizeConfirmedIngredients,
  validateCalorieTarget,
  validateUsername,
} from "./nutrition-validation";

describe("NutriGo validation and nutrition rules", () => {
  it("enforces secure password rules (8+ chars, upper, lower, number, symbol)", () => {
    expect(checkPasswordStrength("abc123").isValid).toBe(false);
    expect(checkPasswordStrength("Password1").isValid).toBe(false);
    expect(checkPasswordStrength("NutriGo2026!").isValid).toBe(true);
    expect(checkPasswordStrength("NutriGo2026!").score).toBe(5);
  });

  it("validates username length and characters", () => {
    expect(validateUsername(" ")).not.toBeNull();
    expect(validateUsername("a")).not.toBeNull();
    expect(validateUsername("Henrique_Silva")).toBeNull();
  });

  it("validates daily calorie target bounds (800-8000 kcal)", () => {
    expect(validateCalorieTarget("").value).toBeNull();
    expect(validateCalorieTarget("-100").error).not.toBeNull();
    expect(validateCalorieTarget("500").error).not.toBeNull();
    expect(validateCalorieTarget("9500").error).not.toBeNull();
    expect(validateCalorieTarget("2100")).toEqual({ value: 2100, error: null });
  });

  it("calculates totals only from user-confirmed scanned ingredients", () => {
    const totals = summarizeConfirmedIngredients([
      {
        id: "1",
        name: "Salmão grelhado",
        portion: "150g",
        calories: 310,
        protein_g: 32,
        carbs_g: 0,
        fat_g: 19,
        confirmed: true,
      },
      {
        id: "2",
        name: "Molho extra",
        portion: "2 colheres",
        calories: 140,
        protein_g: 1,
        carbs_g: 4,
        fat_g: 13,
        confirmed: false,
      },
    ]);
    expect(totals).toEqual({
      count: 1,
      calories: 310,
      protein_g: 32,
      carbs_g: 0,
      fat_g: 19,
    });
  });

  it("extracts title, goal and daily calories from AI meal plans", () => {
    const planText = [
      "# Plano Semanal para Emagrecer",
      "Objetivo: défice calórico sustentável de cerca de 1750 kcal por dia.",
      "## Pequeno-almoço",
      "- Iogurte natural com aveia e frutos vermelhos.",
      "## Almoço",
      "- Peito de frango grelhado com arroz integral e legumes salteados.",
    ].join("\n");

    const meta = extractPlanMetadata(planText);
    expect(meta.looksLikePlan).toBe(true);
    expect(meta.goal).toBe("emagrecer");
    expect(meta.title).toBe("Plano Semanal para Emagrecer");
    expect(meta.dailyCalories).toBe(1750);
  });

  it("sanitizes post-login redirect paths to same-origin relative routes", () => {
    expect(sanitizeRedirectPath("https://evil.example")).toBe("/scanner");
    expect(sanitizeRedirectPath("//evil.example")).toBe("/scanner");
    expect(sanitizeRedirectPath("/planos")).toBe("/planos");
  });
});