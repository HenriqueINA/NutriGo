import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json, TablesUpdate } from "@/integrations/supabase/types";

export interface UserProfile {
  id: string;
  username: string;
  theme: "light" | "dark";
  nutrition_goal: "emagrecer" | "manter" | "engordar";
  dietary_notes: string;
  daily_calorie_target: number | null;
}

export interface AnalyzedIngredientDTO {
  name: string;
  portion: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export interface MealAnalysisResult {
  meal_name: string;
  ai_question: string;
  ingredients: AnalyzedIngredientDTO[];
  notes: string;
}

export interface MealPlanDTO {
  id: string;
  title: string;
  goal: "emagrecer" | "manter" | "engordar" | "personalizado";
  summary: string;
  content: string;
  daily_calories: number | null;
  created_at: string;
}

export interface ScannedMealDTO {
  id: string;
  meal_name: string;
  ingredients: AnalyzedIngredientDTO[];
  total_calories: number;
  confirmed: boolean;
  notes: string;
  created_at: string;
}

function isGeminiError(error: unknown): error is Error & { status: number } {
  return (
    error instanceof Error &&
    (error.name === "GrokError" || error.name === "GeminiError") &&
    "status" in error &&
    typeof error.status === "number"
  );
}

function mapGeminiErrorMessage(error: unknown): string {
  if (isGeminiError(error)) {
    if (error.status === 429 || error.status === 503) {
      return "O serviço de IA está momentaneamente ocupado. Aguarde alguns segundos e tente de novo.";
    }
    return "Não foi possível completar a análise com IA neste momento. Tente novamente.";
  }
  return "Ocorreu um erro inesperado ao analisar a imagem. Tente novamente.";
}

export const getProfile = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<UserProfile> => {
    const { supabase, userId, claims } = context;
    const { data, error } = await supabase
      .from("profiles")
      .select("id, username, theme, nutrition_goal, dietary_notes, daily_calorie_target")
      .eq("id", userId)
      .maybeSingle();

    if (error) throw new Error(error.message);

    if (data) {
      return {
        id: data.id,
        username: data.username,
        theme: data.theme === "dark" ? "dark" : "light",
        nutrition_goal:
          data.nutrition_goal === "emagrecer" || data.nutrition_goal === "engordar"
            ? data.nutrition_goal
            : "manter",
        dietary_notes: data.dietary_notes,
        daily_calorie_target: data.daily_calorie_target,
      };
    }

    const emailClaim = typeof claims["email"] === "string" ? claims["email"] : "";
    const fallbackName = emailClaim.split("@")[0]?.trim() || "utilizador";
    const { data: created, error: insertError } = await supabase
      .from("profiles")
      .insert({ id: userId, username: fallbackName })
      .select("id, username, theme, nutrition_goal, dietary_notes, daily_calorie_target")
      .single();

    if (insertError || !created) {
      throw new Error(insertError?.message ?? "Não foi possível carregar o perfil.");
    }

    return {
      id: created.id,
      username: created.username,
      theme: created.theme === "dark" ? "dark" : "light",
      nutrition_goal:
        created.nutrition_goal === "emagrecer" || created.nutrition_goal === "engordar"
          ? created.nutrition_goal
          : "manter",
      dietary_notes: created.dietary_notes,
      daily_calorie_target: created.daily_calorie_target,
    };
  });

const updateProfileSchema = z.object({
  username: z.string().trim().min(2).max(30).optional(),
  theme: z.enum(["light", "dark"]).optional(),
  nutrition_goal: z.enum(["emagrecer", "manter", "engordar"]).optional(),
  dietary_notes: z.string().trim().max(400).optional(),
  daily_calorie_target: z.number().int().min(800).max(8000).nullable().optional(),
});

export const updateProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data) => updateProfileSchema.parse(data))
  .handler(async ({ data, context }): Promise<UserProfile> => {
    const { supabase, userId } = context;
    const patch: TablesUpdate<"profiles"> = {};
    if (data.username !== undefined) patch.username = data.username;
    if (data.theme !== undefined) patch.theme = data.theme;
    if (data.nutrition_goal !== undefined) patch.nutrition_goal = data.nutrition_goal;
    if (data.dietary_notes !== undefined) patch.dietary_notes = data.dietary_notes;
    if (data.daily_calorie_target !== undefined) {
      patch.daily_calorie_target = data.daily_calorie_target;
    }

    const { data: updated, error } = await supabase
      .from("profiles")
      .update(patch)
      .eq("id", userId)
      .select("id, username, theme, nutrition_goal, dietary_notes, daily_calorie_target")
      .single();

    if (error || !updated) {
      throw new Error(error?.message ?? "Não foi possível atualizar o perfil.");
    }

    return {
      id: updated.id,
      username: updated.username,
      theme: updated.theme === "dark" ? "dark" : "light",
      nutrition_goal:
        updated.nutrition_goal === "emagrecer" || updated.nutrition_goal === "engordar"
          ? updated.nutrition_goal
          : "manter",
      dietary_notes: updated.dietary_notes,
      daily_calorie_target: updated.daily_calorie_target,
    };
  });

const analyzePhotoSchema = z.object({
  imageDataUrl: z
    .string()
    .min(30)
    .max(5_000_000)
    .refine((v) => v.startsWith("data:image/"), "Formato de imagem inválido."),
});

const mealAnalysisOutputSchema = z.object({
  meal_name: z.string(),
  ai_question: z.string(),
  notes: z.string(),
  ingredients: z.array(
    z.object({
      name: z.string(),
      portion: z.string(),
      calories: z.number(),
      protein_g: z.number(),
      carbs_g: z.number(),
      fat_g: z.number(),
    }),
  ),
});

type MealAnalysisResponse = { result: MealAnalysisResult | null; error: string | null };

export const analyzeMealPhoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data) => analyzePhotoSchema.parse(data))
  .handler(async ({ data }): Promise<MealAnalysisResponse> => {
    try {
      const { analyzeImageStructured } = await import("@/lib/grok.server");
      const raw = await analyzeImageStructured({
        system:
          "És um nutricionista experiente que escreve sempre em português europeu (PT-PT). Analisa a fotografia do prato enviada pelo utilizador e identifica todos os ingredientes visíveis com porções estimadas e valores nutricionais aproximados (calorias, proteína, hidratos de carbono e gordura em gramas). Se a imagem não contiver comida, devolve uma lista vazia e explica educadamente em ai_question.",
        prompt:
          "Identifica todos os ingredientes neste prato em português europeu. Em ai_question pergunta de forma simpática ao utilizador se os ingredientes identificados estão corretos ou se falta algum.",
        imageDataUrl: data.imageDataUrl,
        schema: {
          type: "object",
          required: ["meal_name", "ai_question", "notes", "ingredients"],
          properties: {
            meal_name: { type: "string" },
            ai_question: { type: "string" },
            notes: { type: "string" },
            ingredients: {
              type: "array",
              items: {
                type: "object",
                required: ["name", "portion", "calories", "protein_g", "carbs_g", "fat_g"],
                properties: {
                  name: { type: "string" },
                  portion: { type: "string" },
                  calories: { type: "number" },
                  protein_g: { type: "number" },
                  carbs_g: { type: "number" },
                  fat_g: { type: "number" },
                },
              },
            },
          },
        },
      });

      const parsed = mealAnalysisOutputSchema.parse(raw);
      return { result: parsed, error: null };
    } catch (error) {
      console.error("[analyzeMealPhoto]", error);
      return { result: null, error: mapGeminiErrorMessage(error) };
    }
  });

const saveScannedMealSchema = z.object({
  meal_name: z.string().trim().min(1).max(120),
  ingredients: z.array(
    z.object({
      name: z.string().trim().min(1).max(80),
      portion: z.string().trim().max(60),
      calories: z.number().min(0),
      protein_g: z.number().min(0),
      carbs_g: z.number().min(0),
      fat_g: z.number().min(0),
    }),
  ),
  total_calories: z.number().int().min(0),
  notes: z.string().trim().max(500).default(""),
});

export const saveScannedMeal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data) => saveScannedMealSchema.parse(data))
  .handler(async ({ data, context }): Promise<ScannedMealDTO> => {
    const { supabase, userId } = context;
    const { data: row, error } = await supabase
      .from("scanned_meals")
      .insert({
        user_id: userId,
        meal_name: data.meal_name,
        ingredients: data.ingredients as unknown as NonNullable<Json>,
        total_calories: data.total_calories,
        confirmed: true,
        notes: data.notes,
      })
      .select("id, meal_name, ingredients, total_calories, confirmed, notes, created_at")
      .single();

    if (error || !row) throw new Error(error?.message ?? "Não foi possível guardar o prato.");

    return {
      id: row.id,
      meal_name: row.meal_name,
      ingredients: Array.isArray(row.ingredients)
        ? (row.ingredients as unknown as AnalyzedIngredientDTO[])
        : [],
      total_calories: row.total_calories,
      confirmed: row.confirmed,
      notes: row.notes,
      created_at: row.created_at,
    };
  });

export const listScannedMeals = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ScannedMealDTO[]> => {
    const { supabase, userId } = context;
    const { data, error } = await supabase
      .from("scanned_meals")
      .select("id, meal_name, ingredients, total_calories, confirmed, notes, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(12);

    if (error) throw new Error(error.message);

    return (data ?? []).map((row) => ({
      id: row.id,
      meal_name: row.meal_name,
      ingredients: Array.isArray(row.ingredients)
        ? (row.ingredients as unknown as AnalyzedIngredientDTO[])
        : [],
      total_calories: row.total_calories,
      confirmed: row.confirmed,
      notes: row.notes,
      created_at: row.created_at,
    }));
  });

export const listMealPlans = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<MealPlanDTO[]> => {
    const { supabase, userId } = context;
    const { data, error } = await supabase
      .from("meal_plans")
      .select("id, title, goal, summary, content, daily_calories, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) throw new Error(error.message);

    return (data ?? []).map((row) => ({
      id: row.id,
      title: row.title,
      goal:
        row.goal === "emagrecer" || row.goal === "manter" || row.goal === "engordar"
          ? row.goal
          : "personalizado",
      summary: row.summary,
      content: row.content,
      daily_calories: row.daily_calories,
      created_at: row.created_at,
    }));
  });

const saveMealPlanSchema = z.object({
  title: z.string().trim().min(2).max(120),
  goal: z.enum(["emagrecer", "manter", "engordar", "personalizado"]),
  summary: z.string().trim().max(240).default(""),
  content: z.string().trim().min(10).max(20_000),
  daily_calories: z.number().int().min(500).max(10000).nullable().optional(),
});

export const saveMealPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data) => saveMealPlanSchema.parse(data))
  .handler(async ({ data, context }): Promise<MealPlanDTO> => {
    const { supabase, userId } = context;
    const { data: row, error } = await supabase
      .from("meal_plans")
      .insert({
        user_id: userId,
        title: data.title,
        goal: data.goal,
        summary: data.summary,
        content: data.content,
        daily_calories: data.daily_calories ?? null,
      })
      .select("id, title, goal, summary, content, daily_calories, created_at")
      .single();

    if (error || !row) throw new Error(error?.message ?? "Não foi possível guardar o plano.");

    return {
      id: row.id,
      title: row.title,
      goal:
        row.goal === "emagrecer" || row.goal === "manter" || row.goal === "engordar"
          ? row.goal
          : "personalizado",
      summary: row.summary,
      content: row.content,
      daily_calories: row.daily_calories,
      created_at: row.created_at,
    };
  });

export const deleteMealPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { error } = await supabase
      .from("meal_plans")
      .delete()
      .eq("id", data.id)
      .eq("user_id", userId);

    if (error) throw new Error(error.message);
    return { deleted: true };
  });

export interface AssistantMessageDTO {
  id: string;
  role: "user" | "assistant";
  content: string;
}

export interface AssistantConversationDTO {
  id: string;
  title: string;
  updated_at: string;
}

const conversationIdSchema = z.object({ conversationId: z.string().uuid() });

export const listAssistantConversations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AssistantConversationDTO[]> => {
    const { supabase, userId } = context;
    const { data, error } = await supabase
      .from("assistant_conversations")
      .select("id, title, updated_at")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(100);

    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const listAssistantMessages = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => conversationIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<AssistantMessageDTO[]> => {
    const { supabase, userId } = context;
    const { data: rows, error } = await supabase
      .from("assistant_messages")
      .select("id, role, content")
      .eq("user_id", userId)
      .eq("conversation_id", data.conversationId)
      .order("id", { ascending: false })
      .limit(60);

    if (error) throw new Error(error.message);

    return (rows ?? [])
      .reverse()
      .map((row) => ({
        id: `db-${row.id}`,
        role: row.role === "assistant" ? "assistant" : "user",
        content: row.content,
      }));
  });

export const deleteAssistantConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => conversationIdSchema.parse(data))
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    const { supabase, userId } = context;
    const { error } = await supabase
      .from("assistant_conversations")
      .delete()
      .eq("id", data.conversationId)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
