import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Camera,
  Check,
  CheckCircle2,
  Droplet,
  Flame,
  ImagePlus,
  Leaf,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Utensils,
  Wheat,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  analyzeMealPhoto,
  listScannedMeals,
  saveScannedMeal,
  type MealAnalysisResult,
} from "@/lib/nutrition.functions";
import {
  summarizeConfirmedIngredients,
  type ScannedIngredient,
} from "@/lib/nutrition-validation";
import { profileQueryOptions } from "./route";

const scannedMealsQueryOptions = queryOptions({
  queryKey: ["scanned-meals"],
  queryFn: () => listScannedMeals(),
});

export const Route = createFileRoute("/_authenticated/scanner")({
  loader: ({ context }) => context.queryClient.ensureQueryData(scannedMealsQueryOptions),
  head: () => ({
    meta: [
      { title: "Escanear Prato — NutriGo" },
      {
        name: "description",
        content: "Aponte a câmara para o seu prato e identifique os ingredientes com IA.",
      },
      { property: "og:title", content: "Escanear Prato — NutriGo" },
      {
        property: "og:description",
        content: "Aponte a câmara para o seu prato e identifique os ingredientes com IA.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ScannerPage,
});

function resizeImageToJpeg(source: HTMLVideoElement | HTMLImageElement): string {
  const maxSide = 1024;
  const srcW = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const srcH = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  const scale = Math.min(1, maxSide / Math.max(srcW || 1, srcH || 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(srcW * scale));
  canvas.height = Math.max(1, Math.round(srcH * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Não foi possível preparar a imagem.");
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.82);
}

function SegmentedCalorieRing({ consumed, target }: { consumed: number; target: number }) {
  const segments = 8;
  const ratio = Math.min(1, Math.max(0, target > 0 ? consumed / target : 0));
  const activeSegments = consumed > 0 ? Math.max(1, Math.round(ratio * segments)) : 0;
  const radius = 84;
  const cx = 110;
  const cy = 110;
  const startAngle = 230;
  const sweepTotal = 260;
  const gapDeg = 10;
  const segDeg = (sweepTotal - gapDeg * (segments - 1)) / segments;

  function polarToCartesian(angleDeg: number) {
    const rad = ((angleDeg - 90) * Math.PI) / 180;
    return { x: cx + radius * Math.cos(rad), y: cy + radius * Math.sin(rad) };
  }

  function arcPath(fromDeg: number, toDeg: number) {
    const start = polarToCartesian(toDeg);
    const end = polarToCartesian(fromDeg);
    const largeArc = toDeg - fromDeg <= 180 ? "0" : "1";
    return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  }

  return (
    <div className="relative mx-auto flex w-56 items-center justify-center">
      <svg viewBox="0 0 220 190" className="w-full overflow-visible" aria-hidden="true">
        {Array.from({ length: segments }).map((_, idx) => {
          const from = startAngle + idx * (segDeg + gapDeg);
          const to = from + segDeg;
          const filled = idx < activeSegments;
          return (
            <path
              key={idx}
              d={arcPath(from, to)}
              fill="none"
              stroke="currentColor"
              strokeWidth="14"
              strokeLinecap="round"
              className={filled ? "text-primary transition-colors" : "text-border"}
            />
          );
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center pt-5 text-center">
        <Leaf className="mb-1 size-4 text-primary" />
        <span className="text-xs font-medium text-muted-foreground">Hoje</span>
        <span className="font-display text-4xl font-extrabold leading-none tracking-tight">
          {consumed}
        </span>
        <span className="mt-0.5 text-xs font-medium text-muted-foreground">kcal</span>
        <span className="mt-1.5 text-xs font-semibold text-primary">Meta {target} kcal</span>
      </div>
    </div>
  );
}

function ScannerPage() {
  const { data: recentMeals } = useSuspenseQuery(scannedMealsQueryOptions);
  const { data: profile } = useSuspenseQuery(profileQueryOptions);
  const queryClient = useQueryClient();
  const analyzePhotoFn = useServerFn(analyzeMealPhoto);
  const saveMealFn = useServerFn(saveScannedMeal);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<MealAnalysisResult | null>(null);
  const [ingredients, setIngredients] = useState<ScannedIngredient[]>([]);
  const [newName, setNewName] = useState("");
  const [newPortion, setNewPortion] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  async function startCamera() {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Este navegador não suporta acesso direto à câmara. Carregue uma foto do prato.");
      return;
    }
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = mediaStream;
      setCameraActive(true);
      setPreviewUrl(null);
      setAnalysis(null);
      setSavedSuccess(false);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = mediaStream;
          void videoRef.current.play();
        }
      });
    } catch {
      setCameraError(
        "Permissão da câmara recusada ou indisponível. Pode ativar nas definições do navegador ou carregar uma foto.",
      );
    }
  }

  async function runAnalysis(dataUrl: string) {
    setPreviewUrl(dataUrl);
    setAnalyzing(true);
    setAnalysis(null);
    setSavedSuccess(false);
    try {
      const { result, error } = await analyzePhotoFn({ data: { imageDataUrl: dataUrl } });
      if (error || !result) {
        toast.error(error ?? "Não foi possível analisar a foto.");
        return;
      }
      setAnalysis(result);
      setIngredients(
        result.ingredients.map((item, index) => ({
          ...item,
          id: `${Date.now()}-${index}`,
          confirmed: true,
        })),
      );
    } catch {
      toast.error("Erro ao comunicar com o scanner de IA. Tente novamente.");
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleCaptureFrame() {
    if (!videoRef.current) return;
    try {
      const dataUrl = resizeImageToJpeg(videoRef.current);
      stopCamera();
      await runAnalysis(dataUrl);
    } catch {
      toast.error("Não foi possível capturar a fotografia.");
    }
  }

  function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    stopCamera();
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const dataUrl = resizeImageToJpeg(img);
          void runAnalysis(dataUrl);
        } catch {
          toast.error("Não foi possível processar esta imagem.");
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  function toggleIngredient(id: string) {
    setIngredients((prev) =>
      prev.map((item) => (item.id === id ? { ...item, confirmed: !item.confirmed } : item)),
    );
  }

  function removeIngredient(id: string) {
    setIngredients((prev) => prev.filter((item) => item.id !== id));
  }

  function handleAddMissingIngredient(e: FormEvent) {
    e.preventDefault();
    const clean = newName.trim();
    if (!clean) return;
    setIngredients((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}`,
        name: clean,
        portion: newPortion.trim() || "1 porção",
        calories: 0,
        protein_g: 0,
        carbs_g: 0,
        fat_g: 0,
        confirmed: true,
      },
    ]);
    setNewName("");
    setNewPortion("");
  }

  async function handleConfirmMeal() {
    if (!analysis) return;
    const confirmedItems = ingredients.filter((i) => i.confirmed);
    if (confirmedItems.length === 0) {
      toast.error("Selecione ou adicione pelo menos um ingrediente para confirmar.");
      return;
    }
    setSaving(true);
    try {
      const summary = summarizeConfirmedIngredients(ingredients);
      await saveMealFn({
        data: {
          meal_name: analysis.meal_name || "Refeição escaneada",
          ingredients: confirmedItems.map(({ name, portion, calories, protein_g, carbs_g, fat_g }) => ({
            name,
            portion,
            calories,
            protein_g,
            carbs_g,
            fat_g,
          })),
          total_calories: summary.calories,
          notes: analysis.notes,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["scanned-meals"] });
      setSavedSuccess(true);
      toast.success("Prato confirmado e guardado no seu histórico!");
    } catch {
      toast.error("Não foi possível guardar o prato confirmado.");
    } finally {
      setSaving(false);
    }
  }

  function resetScanner() {
    stopCamera();
    setPreviewUrl(null);
    setAnalysis(null);
    setIngredients([]);
    setSavedSuccess(false);
  }

  const totals = summarizeConfirmedIngredients(ingredients);
  const todayKey = new Date().toISOString().slice(0, 10);
  const todayMeals = recentMeals.filter((meal) => meal.created_at.slice(0, 10) === todayKey);
  const todayCalories = todayMeals.reduce((sum, meal) => sum + meal.total_calories, 0);
  const todayMacros = todayMeals.reduce(
    (acc, meal) => {
      for (const ing of meal.ingredients) {
        acc.protein += ing.protein_g || 0;
        acc.carbs += ing.carbs_g || 0;
        acc.fat += ing.fat_g || 0;
      }
      return acc;
    },
    { protein: 0, carbs: 0, fat: 0 },
  );
  const calorieTarget = profile.daily_calorie_target ?? 2000;

  return (
    <div className="space-y-6">
      <div className="space-y-1 text-center sm:text-left">
        <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
          Scanner de Comida
        </h1>
        <p className="text-sm text-muted-foreground">
          Fotografe o seu prato, confirme os ingredientes detetados pela IA e acompanhe o seu dia.
        </p>
      </div>

      <section className="space-y-4 rounded-[28px] border border-border bg-card p-5 shadow-soft">
        <SegmentedCalorieRing consumed={todayCalories} target={calorieTarget} />

        <div className="grid grid-cols-3 gap-2.5">
          <div className="flex flex-col items-center rounded-2xl bg-surface px-2.5 py-3 text-center">
            <span className="mb-1.5 flex size-8 items-center justify-center rounded-full bg-macro-protein-soft text-macro-protein">
              <Flame className="size-4" />
            </span>
            <span className="text-[11px] font-medium text-muted-foreground">Proteína</span>
            <span className="font-display text-base font-bold">
              {Math.round(todayMacros.protein)}g
            </span>
          </div>
          <div className="flex flex-col items-center rounded-2xl bg-surface px-2.5 py-3 text-center">
            <span className="mb-1.5 flex size-8 items-center justify-center rounded-full bg-macro-carbs-soft text-macro-carbs">
              <Wheat className="size-4" />
            </span>
            <span className="text-[11px] font-medium text-muted-foreground">Hidratos</span>
            <span className="font-display text-base font-bold">
              {Math.round(todayMacros.carbs)}g
            </span>
          </div>
          <div className="flex flex-col items-center rounded-2xl bg-surface px-2.5 py-3 text-center">
            <span className="mb-1.5 flex size-8 items-center justify-center rounded-full bg-macro-fat-soft text-macro-fat">
              <Droplet className="size-4" />
            </span>
            <span className="text-[11px] font-medium text-muted-foreground">Gordura</span>
            <span className="font-display text-base font-bold">
              {Math.round(todayMacros.fat)}g
            </span>
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-[28px] border border-border bg-card shadow-soft">
        <div className="relative flex aspect-[4/3] w-full items-center justify-center bg-surface sm:aspect-[16/10]">
          {cameraActive ? (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                className="size-full object-cover"
                aria-label="Pré-visualização da câmara"
              />
              <div className="pointer-events-none absolute inset-6 rounded-2xl border-2 border-dashed border-primary/80" />
            </>
          ) : previewUrl ? (
            <img
              src={previewUrl}
              alt="Fotografia do prato capturada"
              className="size-full object-cover"
            />
          ) : (
            <div className="flex max-w-sm flex-col items-center px-6 text-center">
              <div className="mb-4 flex size-16 items-center justify-center rounded-3xl bg-secondary text-primary">
                <Camera className="size-8" />
              </div>
              <h2 className="font-display text-lg font-semibold">Aponte para o seu prato</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Vamos pedir acesso à câmara do seu dispositivo ou pode escolher uma foto da galeria.
              </p>
            </div>
          )}

          {analyzing && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background/80 backdrop-blur-sm">
              <Loader2 className="size-9 animate-spin text-primary" />
              <p className="font-display text-base font-semibold">
                A reconhecer ingredientes com IA...
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-4 sm:p-5">
          {cameraActive ? (
            <>
              <Button variant="outline" onClick={stopCamera}>
                Cancelar
              </Button>
              <Button size="lg" onClick={handleCaptureFrame} className="flex-1 sm:flex-none">
                <Camera className="size-4" />
                Fotografar prato
              </Button>
            </>
          ) : (
            <>
              <Button size="lg" onClick={startCamera} className="flex-1 sm:flex-none">
                <Camera className="size-4" />
                {previewUrl ? "Usar câmara novamente" : "Ativar câmara"}
              </Button>
              <Button
                variant="secondary"
                size="lg"
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 sm:flex-none"
              >
                <ImagePlus className="size-4" />
                Carregar foto
              </Button>
              {previewUrl && (
                <Button variant="ghost" size="sm" onClick={resetScanner}>
                  <RefreshCw className="size-4" />
                  Limpar
                </Button>
              )}
            </>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileSelected}
            className="hidden"
          />
        </div>

        {cameraError && (
          <p
            role="alert"
            className="mx-4 mb-4 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
          >
            {cameraError}
          </p>
        )}
      </section>

      {analysis && (
        <section className="space-y-5 rounded-3xl border border-border bg-card p-5 shadow-soft sm:p-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-2xl font-bold">{analysis.meal_name}</h2>
              <span className="rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-secondary-foreground">
                ~{totals.calories} kcal selecionadas
              </span>
            </div>
            <p className="rounded-2xl bg-surface px-4 py-3 text-sm font-medium text-foreground">
              {analysis.ai_question || "São estes os ingredientes que tem no seu prato?"}
            </p>
          </div>

          <div className="space-y-2">
            {ingredients.length === 0 ? (
              <p className="py-3 text-sm text-muted-foreground">
                Nenhum ingrediente detetado. Pode adicionar manualmente abaixo ou tirar outra foto.
              </p>
            ) : (
              ingredients.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 transition-colors ${
                    item.confirmed
                      ? "border-primary/40 bg-secondary/40"
                      : "border-border bg-background opacity-60"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleIngredient(item.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span
                      className={`flex size-5 shrink-0 items-center justify-center rounded-md border ${
                        item.confirmed
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input bg-background"
                      }`}
                    >
                      {item.confirmed && <Check className="size-3.5" />}
                    </span>
                    <div className="min-w-0">
                      <p className="break-words text-sm font-semibold leading-snug">{item.name}</p>
                      <p className="break-words text-xs text-muted-foreground">
                        {item.portion}
                        {item.calories > 0
                          ? ` · ${Math.round(item.calories)} kcal · P ${Math.round(item.protein_g)}g · H ${Math.round(item.carbs_g)}g · G ${Math.round(item.fat_g)}g`
                          : ""}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeIngredient(item.id)}
                    aria-label={`Remover ${item.name}`}
                    className="shrink-0 rounded-lg p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleAddMissingIngredient} className="flex flex-col gap-2 sm:flex-row">
            <Input
              placeholder="Falta algum ingrediente? (ex: Azeite)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="flex-1"
            />
            <Input
              placeholder="Porção (ex: 1 colher)"
              value={newPortion}
              onChange={(e) => setNewPortion(e.target.value)}
              className="sm:w-44"
            />
            <Button type="submit" variant="secondary">
              <Plus className="size-4" />
              Adicionar
            </Button>
          </form>

          <div className="grid grid-cols-3 gap-2 rounded-2xl bg-surface p-3 text-center">
            <div>
              <p className="text-xs text-muted-foreground">Proteína</p>
              <p className="font-display text-lg font-bold">{totals.protein_g}g</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Hidratos</p>
              <p className="font-display text-lg font-bold">{totals.carbs_g}g</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Gordura</p>
              <p className="font-display text-lg font-bold">{totals.fat_g}g</p>
            </div>
          </div>

          {savedSuccess ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-secondary p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-secondary-foreground">
                <CheckCircle2 className="size-5 text-primary" />
                Ingredientes confirmados e registados!
              </div>
              <Button variant="outline" size="sm" onClick={resetScanner}>
                Escanear outro prato
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button
                size="lg"
                onClick={handleConfirmMeal}
                disabled={saving}
                className="flex-1 sm:flex-none"
              >
                {saving ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="size-4" />
                )}
                Sim, são estes — confirmar prato
              </Button>
              <Button variant="outline" size="lg" onClick={resetScanner}>
                Tirar nova foto
              </Button>
            </div>
          )}
        </section>
      )}

      {recentMeals.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold">Refeições registadas</h2>
          <div className="space-y-2.5">
            {recentMeals.map((meal) => {
              const timeStr = new Intl.DateTimeFormat("pt-PT", {
                hour: "2-digit",
                minute: "2-digit",
              }).format(new Date(meal.created_at));
              return (
                <article
                  key={meal.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-[22px] border border-border bg-card p-4 shadow-soft"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-secondary text-primary">
                      <Utensils className="size-5" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="truncate font-display text-sm font-bold">{meal.meal_name}</h3>
                      <p className="truncate text-xs text-muted-foreground">
                        {timeStr} · {meal.ingredients.map((i) => i.name).join(", ")}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-display text-lg font-extrabold leading-none text-primary">
                      {meal.total_calories}
                    </p>
                    <p className="text-[11px] font-medium text-muted-foreground">kcal</p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}