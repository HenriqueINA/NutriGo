-- Conversas do assistente (várias por utilizador) e ligação das mensagens a cada conversa.

create table public.assistant_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null default 'Nova conversa',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index assistant_conversations_user_id_updated_at_idx
  on public.assistant_conversations (user_id, updated_at desc);

grant select, insert, update, delete on public.assistant_conversations to authenticated;
grant all on public.assistant_conversations to service_role;

alter table public.assistant_conversations enable row level security;

create policy "Users can read own assistant conversations"
  on public.assistant_conversations for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert own assistant conversations"
  on public.assistant_conversations for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update own assistant conversations"
  on public.assistant_conversations for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete own assistant conversations"
  on public.assistant_conversations for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Ligar as mensagens a uma conversa.
alter table public.assistant_messages
  add column conversation_id uuid references public.assistant_conversations(id) on delete cascade;

-- Mensagens que já existiam: ficam todas numa conversa "Conversa anterior" por utilizador.
insert into public.assistant_conversations (user_id, title, created_at, updated_at)
select user_id, 'Conversa anterior', min(created_at), max(created_at)
from public.assistant_messages
where conversation_id is null
group by user_id;

update public.assistant_messages m
set conversation_id = c.id
from public.assistant_conversations c
where m.conversation_id is null
  and c.user_id = m.user_id
  and c.title = 'Conversa anterior';

alter table public.assistant_messages alter column conversation_id set not null;

create index assistant_messages_conversation_id_id_idx
  on public.assistant_messages (conversation_id, id);
