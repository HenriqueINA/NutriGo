-- Scanner nutricional: análises de pratos, ingredientes (iniciais e corrigidos) e resultados.
-- Não altera a tabela scanned_meals: o histórico antigo continua a existir.

create table public.food_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'awaiting_confirmation'
    check (status in ('analyzing', 'awaiting_confirmation', 'confirmed', 'failed')),
  meal_name text not null default '',
  ai_provider text not null check (ai_provider in ('logmeal', 'gemini')),
  ai_model text,
  ai_image_id text,                         -- imageId devolvido pela LogMeal
  ai_raw jsonb not null default '{}'::jsonb, -- identificação inicial da IA (para analisar erros)
  notes text not null default '',
  totals jsonb,                             -- valores nutricionais finais (calculados no servidor)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  confirmed_at timestamptz
);

create index food_analyses_user_id_created_at_idx
  on public.food_analyses (user_id, created_at desc);

create trigger food_analyses_set_updated_at
  before update on public.food_analyses
  for each row execute function public.set_updated_at();

create table public.food_analysis_ingredients (
  id uuid primary key default gen_random_uuid(),
  analysis_id uuid not null references public.food_analyses(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  position integer not null default 0,
  name text not null check (char_length(name) between 1 and 80),
  name_en text,                             -- nome em inglês para pesquisar na USDA
  preparation text not null default 'unknown' check (preparation in ('raw', 'cooked', 'unknown')),
  grams numeric(8, 1) not null check (grams > 0 and grams <= 5000),
  grams_source text not null default 'ai' check (grams_source in ('ai', 'default', 'user')),
  origin text not null default 'ai' check (origin in ('ai', 'user')),
  visibility text not null default 'visible' check (visibility in ('visible', 'probable', 'uncertain')),
  confidence numeric(4, 3) check (confidence is null or (confidence >= 0 and confidence <= 1)),
  initial_name text,                        -- o que a IA tinha dito, antes das correções
  initial_grams numeric(8, 1),
  removed boolean not null default false,   -- removido pelo utilizador (mantém-se para análise de erros)
  edited boolean not null default false,
  fdc_id integer,                           -- alimento USDA associado
  fdc_description text,
  per_100g jsonb,                           -- nutrientes por 100 g (USDA)
  nutrients jsonb,                          -- valores calculados para as gramas confirmadas
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index food_analysis_ingredients_analysis_idx
  on public.food_analysis_ingredients (analysis_id, position);

create trigger food_analysis_ingredients_set_updated_at
  before update on public.food_analysis_ingredients
  for each row execute function public.set_updated_at();

grant select, insert, update, delete on public.food_analyses to authenticated;
grant all on public.food_analyses to service_role;
grant select, insert, update, delete on public.food_analysis_ingredients to authenticated;
grant all on public.food_analysis_ingredients to service_role;

alter table public.food_analyses enable row level security;
alter table public.food_analysis_ingredients enable row level security;

create policy "Users can read own food analyses"
  on public.food_analyses for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Users can insert own food analyses"
  on public.food_analyses for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Users can update own food analyses"
  on public.food_analyses for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Users can delete own food analyses"
  on public.food_analyses for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can read own food analysis ingredients"
  on public.food_analysis_ingredients for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Users can insert own food analysis ingredients"
  on public.food_analysis_ingredients for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.food_analyses a
      where a.id = analysis_id and a.user_id = (select auth.uid())
    )
  );
create policy "Users can update own food analysis ingredients"
  on public.food_analysis_ingredients for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Users can delete own food analysis ingredients"
  on public.food_analysis_ingredients for delete to authenticated
  using ((select auth.uid()) = user_id);
