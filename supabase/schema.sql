-- Trilha de Reforçadores: esquema do Supabase.
-- Rode este arquivo inteiro no SQL Editor do projeto (uma vez).
--
-- Modelo de acesso:
--   * A psicóloga faz login (Supabase Auth) e só enxerga os pacientes dela (RLS).
--   * A paciente não tem conta: o app dela chama as funções patient_* com o
--     código secreto do link. As tabelas ficam fechadas para o papel anônimo.

create table if not exists public.patients (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  token       text not null unique,
  config      jsonb not null default '{}'::jsonb,
  point_offset integer not null default 0,
  -- quantas vezes cada reforçador já foi comemorado: {"r1": 2, "r2": 1}. Reforçador é reusável —
  -- a cada N pontos (N = o custo dele) ela ganha de novo, tipo ficha trocada por prêmio repetidas
  -- vezes, não um troféu de uma vez só.
  celebrated  jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
-- idempotente: converte instalações antigas, onde "celebrated" era uma lista de ids (uma vez cada)
do $$ begin
  if exists (select 1 from information_schema.columns
             where table_schema='public' and table_name='patients'
               and column_name='celebrated' and data_type='ARRAY') then
    alter table public.patients add column celebrated_novo jsonb not null default '{}'::jsonb;
    update public.patients
       set celebrated_novo = coalesce((select jsonb_object_agg(x, 1) from unnest(celebrated) x), '{}'::jsonb);
    alter table public.patients drop column celebrated;
    alter table public.patients rename column celebrated_novo to celebrated;
  end if;
end $$;

create table if not exists public.days (
  patient_id uuid not null references public.patients (id) on delete cascade,
  day        date not null,
  done       text[] not null default '{}',
  -- como cada atividade feita naquele dia realmente foi, na escala de Realidade da planilha
  -- (0/25/50/75/100), por id de atividade: {"a01": 75, "a06": 25}. Compare com o SUDS previsto
  -- da atividade (em config.activities) para acompanhar a ansiedade caindo com a exposição.
  realidade  jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (patient_id, day)
);
-- idempotente: adiciona a coluna em bancos que já tinham a tabela antes dela existir
alter table public.days add column if not exists realidade jsonb not null default '{}'::jsonb;
-- Diário do humor: como ela se sentiu no dia, {"n": 1..5, "e": ["Ansiedade", ...], "t": "o que aconteceu"}.
-- Vazio = sem registro. A paciente grava pelo app (patient_set_humor, só com o diário liberado); a psicóloga, pelo painel.
alter table public.days add column if not exists humor jsonb check (humor is null or jsonb_typeof(humor) = 'object');

-- celular da paciente, opcional: só dígitos, com o código do país (5511912345678), para o painel abrir
-- a conversa dela no WhatsApp. Fica só para a psicóloga: patient_state (o link dela) não entrega esta coluna.
alter table public.patients add column if not exists telefone text check (telefone ~ '^[0-9]{8,15}$');

-- Formulação de caso (anamnese, linha da vida, valores, conceitualização, plano...). Tabela separada
-- de propósito: patients.config é entregue ao app da paciente por patient_state, e isto aqui é
-- prontuário — só a psicóloga dona da paciente lê ou escreve, e não existe função para o link dela.
create table if not exists public.case_notes (
  patient_id uuid primary key references public.patients (id) on delete cascade,
  data       jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 1000000),
  updated_at timestamptz not null default now()
);
alter table public.case_notes enable row level security;
drop policy if exists "dona gerencia formulacao" on public.case_notes;
create policy "dona gerencia formulacao" on public.case_notes
  for all to authenticated
  using (exists (select 1 from public.patients p where p.id = patient_id and p.owner = auth.uid()))
  with check (exists (select 1 from public.patients p where p.id = patient_id and p.owner = auth.uid()));
-- o Supabase dá acesso a anon em tabelas novas; a RLS já barraria, mas prontuário fica fechado duas vezes
revoke all on public.case_notes from anon;

-- Código do link: 12 caracteres sem letras ambíguas (sem I, L, O, 0, 1).
create or replace function public.new_patient_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select string_agg(
           substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789',
                  1 + (get_byte(b, i) % 31), 1), '')
  from (select extensions.gen_random_bytes(12) as b) r,
       generate_series(0, 11) as i;
$$;

alter table public.patients alter column token set default public.new_patient_token();

-- RLS: a psicóloga vê e altera apenas os próprios pacientes.
alter table public.patients enable row level security;
alter table public.days enable row level security;

drop policy if exists "dona gerencia pacientes" on public.patients;
create policy "dona gerencia pacientes" on public.patients
  for all to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid());

drop policy if exists "dona gerencia dias" on public.days;
create policy "dona gerencia dias" on public.days
  for all to authenticated
  using (exists (select 1 from public.patients p where p.id = patient_id and p.owner = auth.uid()))
  with check (exists (select 1 from public.patients p where p.id = patient_id and p.owner = auth.uid()));

-- ---------- Funções usadas pelo app da paciente (sem login) ----------

-- Escalas (recurso Escalas): respostas da paciente pelo app (ela responde o que a psicóloga pediu em config.escalas)
-- ou aplicadas pela psicóloga na sessão. Uma resposta por escala por dia; a pontuação é calculada no painel.
create table if not exists public.escala_respostas (
  id         uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  escala     text not null check (escala ~ '^[a-z0-9_]{2,30}$'),
  dia        date not null,
  respostas  smallint[] not null check (array_length(respostas, 1) between 1 and 100 and 0 <= all (respostas) and 9 >= all (respostas)),
  origem     text not null default 'app' check (origem in ('app','sessao')),
  created_at timestamptz not null default now(),
  unique (patient_id, escala, dia)
);
alter table public.escala_respostas enable row level security;
drop policy if exists "dona gerencia escalas" on public.escala_respostas;
create policy "dona gerencia escalas" on public.escala_respostas
  for all to authenticated
  using (exists (select 1 from public.patients p where p.id = patient_id and p.owner = auth.uid()))
  with check (exists (select 1 from public.patients p where p.id = patient_id and p.owner = auth.uid()));
revoke all on public.escala_respostas from anon;

-- ---------- Exercícios e materiais: o que a paciente registra no app, nos exercícios que a psicóloga liberou ----------
-- (config.exercicios). Cada registro é um objeto curto (os campos do exercício); a paciente vê os dela de volta no app.
create table if not exists public.exercicio_registros (
  id         uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  exercicio  text not null check (exercicio ~ '^[a-z0-9_]{2,30}$'),
  dados      jsonb not null check (jsonb_typeof(dados) = 'object' and pg_column_size(dados) < 20000),
  created_at timestamptz not null default now()
);
create index if not exists exercicio_registros_pac on public.exercicio_registros (patient_id, created_at);
alter table public.exercicio_registros enable row level security;
drop policy if exists "dona gerencia exercicios" on public.exercicio_registros;
create policy "dona gerencia exercicios" on public.exercicio_registros
  for all to authenticated
  using (exists (select 1 from public.patients p where p.id = patient_id and p.owner = auth.uid()))
  with check (exists (select 1 from public.patients p where p.id = patient_id and p.owner = auth.uid()));
revoke all on public.exercicio_registros from anon;


create or replace function public.patient_state(p_token text)
returns json
language sql
stable
security definer
set search_path = ''
as $$
  select json_build_object(
    'name', p.name,
    'config', p.config,
    'offset', p.point_offset,
    'celebrated', p.celebrated,
    'days', coalesce((select json_object_agg(d.day::text, d.done)
                      from public.days d where d.patient_id = p.id), '{}'::json),
    'realidade', coalesce((select json_object_agg(d.day::text, d.realidade)
                      from public.days d where d.patient_id = p.id), '{}'::json),
    'humor', coalesce((select json_object_agg(d.day::text, d.humor)
                      from public.days d where d.patient_id = p.id and d.humor is not null), '{}'::json),
    'escalas', coalesce((select json_object_agg(x.escala, x.ultimo)
                      from (select r.escala, max(r.dia)::text as ultimo from public.escala_respostas r
                            where r.patient_id = p.id group by r.escala) x), '{}'::json),
    -- os registros dela nos exercícios (os 30 mais recentes de cada), para ver de novo no app
    'exercicios', coalesce((select json_object_agg(x.exercicio, x.itens) from (
                      select r.exercicio, json_agg(json_build_object('em', r.created_at, 'dados', r.dados) order by r.created_at desc) as itens
                      from (select r2.*, row_number() over (partition by r2.exercicio order by r2.created_at desc) as n
                            from public.exercicio_registros r2 where r2.patient_id = p.id) r
                      where r.n <= 30 group by r.exercicio) x), '{}'::json)
  )
  from public.patients p
  where p.token = upper(p_token);
$$;

-- a assinatura ganhou um parâmetro (p_realidade); troca de tipos não é "replace" no Postgres, então
-- a função de 3 parâmetros precisa ser removida explicitamente, ou fica duplicada (e o PostgREST
-- não sabe qual das duas chamar).
drop function if exists public.patient_set_day(text, date, text[]);
create or replace function public.patient_set_day(p_token text, p_day date, p_done text[], p_realidade jsonb default '{}'::jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_realidade jsonb := coalesce(p_realidade, '{}'::jsonb);
  v_val jsonb;
begin
  select id into v_id from public.patients where token = upper(p_token);
  if v_id is null then
    return false;
  end if;
  -- a paciente só registra de 7 dias atrás até hoje (1 dia de folga para fuso)
  if p_day < v_today - 8 or p_day > v_today + 1 then
    raise exception 'dia fora do intervalo permitido';
  end if;
  if coalesce(array_length(p_done, 1), 0) > 200 then
    raise exception 'lista grande demais';
  end if;
  if jsonb_typeof(v_realidade) <> 'object' then
    raise exception 'realidade deve ser um objeto';
  end if;
  if (select count(*) from jsonb_each(v_realidade)) > 200 then
    raise exception 'realidade grande demais';
  end if;
  -- só aceita os 5 valores da escala de Realidade da planilha (0/25/50/75/100)
  for v_val in select value from jsonb_each(v_realidade) loop
    if jsonb_typeof(v_val) <> 'number' or (v_val::text)::numeric not in (0,25,50,75,100) then
      raise exception 'valor de realidade inválido';
    end if;
  end loop;
  insert into public.days (patient_id, day, done, realidade, updated_at)
  values (v_id, p_day, coalesce(p_done, '{}'), v_realidade, now())
  on conflict (patient_id, day)
  do update set done = excluded.done, realidade = excluded.realidade, updated_at = now();
  return true;
end;
$$;

-- Diário do humor pelo app da paciente: grava (ou apaga, com p_humor nulo) o humor de um dia. Só vale se a psicóloga
-- liberou o diário (config.humor). Guarda só os três campos, já limpos: nota 1 a 5, até 10 emoções curtas e um texto curto.
create or replace function public.patient_set_humor(p_token text, p_day date, p_humor jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_cfg jsonb;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_n int;
  v_e jsonb := '[]'::jsonb;
  v_t text := '';
  v_x jsonb;
begin
  select id, config into v_id, v_cfg from public.patients where token = upper(p_token);
  if v_id is null then
    return false;
  end if;
  if coalesce((v_cfg->>'humor')::boolean, false) is not true then
    raise exception 'diário do humor não liberado';
  end if;
  if p_day < v_today - 8 or p_day > v_today + 1 then
    raise exception 'dia fora do intervalo permitido';
  end if;
  if p_humor is not null then
    if jsonb_typeof(p_humor) <> 'object' or jsonb_typeof(p_humor->'n') is distinct from 'number' then
      raise exception 'humor inválido';
    end if;
    v_n := (p_humor->>'n')::numeric::int;
    if v_n < 1 or v_n > 5 then
      raise exception 'humor inválido';
    end if;
    if jsonb_typeof(p_humor->'e') = 'array' then
      if jsonb_array_length(p_humor->'e') > 10 then
        raise exception 'emoções demais';
      end if;
      for v_x in select value from jsonb_array_elements(p_humor->'e') loop
        if jsonb_typeof(v_x) <> 'string' or char_length(v_x #>> '{}') > 30 then
          raise exception 'emoção inválida';
        end if;
        v_e := v_e || jsonb_build_array(v_x);
      end loop;
    end if;
    if jsonb_typeof(p_humor->'t') = 'string' then
      v_t := left(p_humor->>'t', 600);
    end if;
    -- ela escolheu guardar o que escreveu só no celular: o texto não fica aqui, só a marca de que existe
    if p_humor->'p' = 'true'::jsonb then
      v_t := '';
    end if;
  end if;
  insert into public.days (patient_id, day, humor, updated_at)
  values (v_id, p_day, case when p_humor is null then null
                            when p_humor->'p' = 'true'::jsonb then jsonb_build_object('n', v_n, 'e', v_e, 't', v_t, 'p', true)
                            else jsonb_build_object('n', v_n, 'e', v_e, 't', v_t) end, now())
  on conflict (patient_id, day)
  do update set humor = excluded.humor, updated_at = now();
  return true;
end;
$$;

-- Substitui a lista inteira de "quantas vezes cada reforçador já comemorou". O app manda sempre o
-- objeto inteiro e já recalculado (comemorar mais, ou uma correção que baixa o total e tira algumas
-- vezes de volta) — mais simples e não tem como o banco e o app discordarem de quem soma o quê.
drop function if exists public.patient_mark_celebrated(text, text[]);
drop function if exists public.patient_prune_celebrated(text, text[]);
create or replace function public.patient_set_celebrated(p_token text, p_celebrated jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_celebrated jsonb := coalesce(p_celebrated, '{}'::jsonb);
  v_val jsonb;
begin
  if jsonb_typeof(v_celebrated) <> 'object' then
    raise exception 'celebrated deve ser um objeto';
  end if;
  if (select count(*) from jsonb_each(v_celebrated)) > 200 then
    raise exception 'celebrated grande demais';
  end if;
  -- cada valor é quantas vezes esse reforçador já comemorou: inteiro, 0 ou mais
  for v_val in select value from jsonb_each(v_celebrated) loop
    if jsonb_typeof(v_val) <> 'number' or (v_val::text)::numeric < 0
       or (v_val::text)::numeric <> floor((v_val::text)::numeric) or (v_val::text)::numeric > 100000 then
      raise exception 'valor de celebrated inválido';
    end if;
  end loop;
  update public.patients set celebrated = v_celebrated where token = upper(p_token);
  return found;
end;
$$;

-- Anamnese que a paciente preenche pelo link (anamnese.html?p=CODIGO). Cada envio fica guardado aqui
-- e o painel leva as respostas para a ficha (case_notes) quando a psicóloga abre a Formulação. Não
-- escreve direto em case_notes de propósito: o painel salva a ficha inteira de uma vez e apagaria um
-- envio que chegasse enquanto ela estivesse com a ficha aberta. A paciente só envia; nunca lê nada daqui.
create table if not exists public.anamnese_envios (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients (id) on delete cascade,
  data        jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 200000),
  created_at  timestamptz not null default now(),
  aplicado_em timestamptz
);
create index if not exists anamnese_envios_patient on public.anamnese_envios (patient_id, created_at);
alter table public.anamnese_envios enable row level security;
drop policy if exists "dona gerencia envios de anamnese" on public.anamnese_envios;
create policy "dona gerencia envios de anamnese" on public.anamnese_envios
  for all to authenticated
  using (exists (select 1 from public.patients p where p.id = patient_id and p.owner = auth.uid()))
  with check (exists (select 1 from public.patients p where p.id = patient_id and p.owner = auth.uid()));
revoke all on public.anamnese_envios from anon;

create or replace function public.patient_send_anamnese(p_token text, p_data jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_key text;
  v_val jsonb;
begin
  select id into v_id from public.patients where token = upper(p_token);
  if v_id is null then
    return false;
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'anamnese deve ser um objeto';
  end if;
  if (select count(*) from jsonb_each(p_data)) > 80 then
    raise exception 'anamnese grande demais';
  end if;
  for v_key, v_val in select key, value from jsonb_each(p_data) loop
    if v_key !~ '^[a-z0-9_]{1,40}$' or jsonb_typeof(v_val) <> 'string' or char_length(v_val #>> '{}') > 8000 then
      raise exception 'campo de anamnese inválido';
    end if;
  end loop;
  -- um link vazado não vira jeito de encher o banco
  if (select count(*) from public.anamnese_envios
      where patient_id = v_id and created_at > now() - interval '1 day') >= 10 then
    raise exception 'muitos envios hoje';
  end if;
  insert into public.anamnese_envios (patient_id, data) values (v_id, p_data);
  return true;
end;
$$;

revoke all on function public.patient_send_anamnese(text, jsonb) from public;
grant execute on function public.patient_send_anamnese(text, jsonb) to anon, authenticated;

-- Biblioteca: materiais gerais da psicóloga (PDF e imagens), não ligados a uma paciente. O arquivo vai
-- para o Storage (bucket privado "biblioteca", pasta = id do login dela); aqui fica a lista.
create table if not exists public.library_docs (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 120),
  path       text not null unique check (char_length(path) < 300),
  mime       text not null check (mime in ('application/pdf','image/png','image/jpeg','image/webp','image/gif')),
  size       bigint not null default 0,
  created_at timestamptz not null default now()
);
alter table public.library_docs enable row level security;
drop policy if exists "dona gerencia biblioteca" on public.library_docs;
create policy "dona gerencia biblioteca" on public.library_docs
  for all to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid() and split_part(path, '/', 1) = auth.uid()::text);
revoke all on public.library_docs from anon;

-- Texto dos PDFs da Biblioteca, uma linha por página, para a Consulta clínica (IA) procurar.
-- O painel extrai o texto no navegador ao enviar o PDF; paginas_texto: null = ainda não preparado, 0 = PDF sem
-- texto (digitalizado).
alter table public.library_docs add column if not exists paginas_texto int;
-- pasta para organizar (um nível só, pelo nome); vazio = sem pasta
alter table public.library_docs add column if not exists pasta text check (pasta is null or char_length(pasta) between 1 and 60);
create table if not exists public.library_pages (
  doc_id uuid not null references public.library_docs (id) on delete cascade,
  page   int  not null check (page between 1 and 5000),
  owner  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  text   text not null check (char_length(text) between 1 and 20000),
  tsv    tsvector generated always as (to_tsvector('portuguese', text)) stored,
  primary key (doc_id, page)
);
create index if not exists library_pages_tsv on public.library_pages using gin (tsv);
alter table public.library_pages enable row level security;
drop policy if exists "dona gerencia texto da biblioteca" on public.library_pages;
create policy "dona gerencia texto da biblioteca" on public.library_pages
  for all to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid() and exists (select 1 from public.library_docs d where d.id = doc_id and d.owner = auth.uid()));
revoke all on public.library_pages from anon;

-- Pergunta em texto livre -> busca em português em que qualquer palavra conta (OU); null se não sobrar palavra.
create or replace function public.tsquery_ou(q text)
returns tsquery
language sql stable set search_path = public as $$
  select nullif(replace(plainto_tsquery('portuguese', left(coalesce(q, ''), 500))::text, '&', '|'), '')::tsquery;
$$;
revoke all on function public.tsquery_ou(text) from public, anon;
grant execute on function public.tsquery_ou(text) to authenticated;

-- Busca em português nas páginas da Biblioteca de quem está logada (security invoker: vale o RLS acima).
-- As páginas com mais palavras da pergunta vêm primeiro.
create or replace function public.library_search(q text, n int default 6)
returns table (doc_id uuid, title text, page int, text text)
language sql stable security invoker set search_path = public as $$
  with t as (select public.tsquery_ou(q) as query)
  select p.doc_id, d.title, p.page, p.text
  from t, public.library_pages p join public.library_docs d on d.id = p.doc_id
  where t.query is not null and p.tsv @@ t.query
  order by ts_rank_cd(p.tsv, t.query) desc, d.title, p.page
  limit least(greatest(coalesce(n, 6), 1), 12);
$$;
revoke all on function public.library_search(text, int) from public, anon;
grant execute on function public.library_search(text, int) to authenticated;

-- Consulta clínica: perguntas gerais à IA (sem dados de paciente) com a resposta e as fontes citadas
create table if not exists public.consultas (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  pergunta   text not null check (char_length(pergunta) between 1 and 4000),
  resposta   text not null default '' check (char_length(resposta) < 100000),
  fontes     jsonb not null default '[]'::jsonb check (jsonb_typeof(fontes) = 'array' and pg_column_size(fontes) < 200000),
  created_at timestamptz not null default now()
);
alter table public.consultas enable row level security;
drop policy if exists "dona gerencia consultas" on public.consultas;
create policy "dona gerencia consultas" on public.consultas
  for all to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid());
revoke all on public.consultas from anon;

-- Memória de consultas: as respostas que a psicóloga marca como confiáveis viram uma fonte a mais para a
-- IA (antes da internet), para perguntas parecidas depois. Só entra o que ela aprovou.
alter table public.consultas add column if not exists confiavel boolean not null default false;
alter table public.consultas add column if not exists tsv tsvector
  generated always as (setweight(to_tsvector('portuguese', pergunta), 'A') || setweight(to_tsvector('portuguese', resposta), 'B')) stored;
create index if not exists consultas_tsv on public.consultas using gin (tsv);

create or replace function public.memoria_search(q text, n int default 4)
returns table (id uuid, pergunta text, resposta text, fontes jsonb, created_at timestamptz)
language sql stable security invoker set search_path = public as $$
  with t as (select public.tsquery_ou(q) as query)
  select c.id, c.pergunta, c.resposta, c.fontes, c.created_at
  from t, public.consultas c
  where t.query is not null and c.confiavel and c.tsv @@ t.query
  order by ts_rank_cd(c.tsv, t.query) desc, c.created_at desc
  limit least(greatest(coalesce(n, 4), 1), 6);
$$;
revoke all on function public.memoria_search(text, int) from public, anon;
grant execute on function public.memoria_search(text, int) to authenticated;

-- Criar com IA: materiais para as sessões (fichas, psicoeducação, exercícios) e conteúdo para o Instagram, sem dados
-- de paciente. pedido = o que ela preencheu no formulário (para refazer ou ajustar depois); texto = a marcação simples
-- (# título, ## seção, - item...) que o painel transforma em folha.
create table if not exists public.criacoes (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tipo       text not null check (tipo in ('recurso', 'marketing')),
  titulo     text not null check (char_length(titulo) between 1 and 200),
  pedido     jsonb not null default '{}'::jsonb check (jsonb_typeof(pedido) = 'object' and pg_column_size(pedido) < 20000),
  texto      text not null check (char_length(texto) between 1 and 60000),
  fontes     jsonb not null default '[]'::jsonb check (jsonb_typeof(fontes) = 'array' and pg_column_size(fontes) < 100000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.criacoes enable row level security;
drop policy if exists "dona gerencia criacoes" on public.criacoes;
create policy "dona gerencia criacoes" on public.criacoes
  for all to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid());
revoke all on public.criacoes from anon;

-- Uso da IA: uma linha por pedido, só com o custo estimado (nenhum texto). A função analisar-caso grava pelo login
-- de quem pediu (ia_registrar) e, antes de chamar a IA, confere o gasto do mês contra o limite (ia_cota).
-- Cada conta só lê as próprias linhas; ninguém altera nem apaga pelo app.
create table if not exists public.ia_uso (
  id         bigint generated always as identity primary key,
  owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  modo       text not null check (char_length(modo) between 1 and 20),
  modelo     text not null check (char_length(modelo) between 1 and 60),
  usd        numeric(10,4) not null check (usd >= 0 and usd < 10),
  created_at timestamptz not null default now()
);
create index if not exists ia_uso_owner_data on public.ia_uso (owner, created_at);
alter table public.ia_uso enable row level security;
drop policy if exists "dona le o proprio uso" on public.ia_uso;
create policy "dona le o proprio uso" on public.ia_uso for select to authenticated using (owner = auth.uid());
revoke all on public.ia_uso from anon;
revoke insert, update, delete on public.ia_uso from authenticated;

-- Limite de gasto com IA por mês (US$), definido por quem administra o app aqui no SQL Editor (o app só lê).
-- Linha sem dono (owner nulo) = limite padrão de todas as contas; linha com dono vale só para ela. Sem nenhuma
-- linha, não há limite. Exemplos:
--   insert into public.ia_limites (owner, usd_mes) values (null, 10);
--   insert into public.ia_limites (owner, usd_mes) select id, 30 from auth.users where email = 'fulana@exemplo.com'
--     on conflict (owner) do update set usd_mes = excluded.usd_mes;
create table if not exists public.ia_limites (
  id      bigint generated always as identity primary key,
  owner   uuid unique references auth.users (id) on delete cascade,
  usd_mes numeric(10,2) not null check (usd_mes >= 0)
);
alter table public.ia_limites enable row level security;
drop policy if exists "dona le o proprio limite" on public.ia_limites;
create policy "dona le o proprio limite" on public.ia_limites for select to authenticated
  using (owner = auth.uid() or owner is null);
revoke all on public.ia_limites from anon;
revoke insert, update, delete on public.ia_limites from authenticated;

-- grava o custo de um pedido em nome de quem está logada (o valor só soma: não dá para descontar)
create or replace function public.ia_registrar(p_modo text, p_modelo text, p_usd numeric)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.ia_uso (owner, modo, modelo, usd)
  select auth.uid(), left(coalesce(nullif(p_modo, ''), '?'), 20), left(coalesce(nullif(p_modelo, ''), '?'), 60),
         least(greatest(coalesce(p_usd, 0), 0), 9.9999)
  where auth.uid() is not null;
$$;
-- gasto do mês (no fuso de Brasília) e o limite que vale para a conta (null = sem limite)
create or replace function public.ia_cota()
returns table (gasto numeric, limite numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((select sum(u.usd) from public.ia_uso u
                   where u.owner = auth.uid()
                     and u.created_at >= (date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')), 0),
         coalesce((select l.usd_mes from public.ia_limites l where l.owner = auth.uid()),
                  (select l.usd_mes from public.ia_limites l where l.owner is null order by l.id limit 1));
$$;
revoke all on function public.ia_registrar(text, text, numeric) from public, anon;
grant execute on function public.ia_registrar(text, text, numeric) to authenticated;
revoke all on function public.ia_cota() from public, anon;
grant execute on function public.ia_cota() to authenticated;

-- Escala respondida pelo app: só a que a psicóloga pediu (config.escalas), com uma resposta por item (0 a 3; na SAST, 0 ou 1).
-- Uma por dia (responder de novo no mesmo dia troca). O número de itens de cada escala fica aqui, como no painel.
create or replace function public.patient_responder_escala(p_token text, p_escala text, p_respostas int[])
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_cfg jsonb;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_n int;
  v_max int;
begin
  select id, config into v_id, v_cfg from public.patients where token = upper(p_token);
  if v_id is null then
    return false;
  end if;
  if jsonb_typeof(v_cfg->'escalas') is distinct from 'array'
     or not exists (select 1 from jsonb_array_elements(v_cfg->'escalas') e where e->>'id' = p_escala) then
    raise exception 'escala não pedida';
  end if;
  v_n := case p_escala when 'dass21' then 21 when 'phq9' then 9 when 'gad7' then 7 when 'sast' then 25 end;
  v_max := case p_escala when 'sast' then 1 else 3 end;
  if v_n is null or coalesce(array_length(p_respostas, 1), 0) <> v_n then
    raise exception 'respostas incompletas';
  end if;
  if exists (select 1 from unnest(p_respostas) x where x is null or x < 0 or x > v_max) then
    raise exception 'resposta inválida';
  end if;
  insert into public.escala_respostas (patient_id, escala, dia, respostas, origem)
  values (v_id, p_escala, v_today, p_respostas::smallint[], 'app')
  on conflict (patient_id, escala, dia)
  do update set respostas = excluded.respostas, origem = 'app', created_at = now();
  return true;
end;
$$;

-- Biblioteca no app da paciente: a Edge Function "material-paciente" (com a chave de serviço) pergunta aqui se o material
-- está liberado para o código do link (config.materiais) e é da mesma psicóloga; recebe o caminho do arquivo e gera um link
-- que vale 10 minutos. Ninguém mais chama esta função: nem o app, nem o painel.
create or replace function public.patient_material(p_token text, p_doc uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_cfg jsonb;
  v_doc record;
begin
  select owner, config into v_owner, v_cfg from public.patients where token = upper(p_token);
  if v_owner is null then
    return null;
  end if;
  if jsonb_typeof(v_cfg->'materiais') is distinct from 'array'
     or not exists (select 1 from jsonb_array_elements(v_cfg->'materiais') e where e->>'id' = p_doc::text) then
    return null;
  end if;
  select path, mime, title into v_doc from public.library_docs where id = p_doc and owner = v_owner;
  if not found then
    return null;
  end if;
  return jsonb_build_object('path', v_doc.path, 'mime', v_doc.mime, 'title', v_doc.title);
end;
$$;
revoke all on function public.patient_material(text, uuid) from public, anon, authenticated;
grant execute on function public.patient_material(text, uuid) to service_role;

-- o schema "storage" só existe no Supabase de verdade (o banco de teste local não tem)
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('biblioteca', 'biblioteca', false, 52428800,
            array['application/pdf','image/png','image/jpeg','image/webp','image/gif'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
                                   allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists "biblioteca da dona" on storage.objects';
    execute $p$create policy "biblioteca da dona" on storage.objects for all to authenticated
      using (bucket_id = 'biblioteca' and (storage.foldername(name))[1] = auth.uid()::text)
      with check (bucket_id = 'biblioteca' and (storage.foldername(name))[1] = auth.uid()::text)$p$;
  end if;
end $$;

revoke all on function public.patient_state(text) from public;
revoke all on function public.patient_set_day(text, date, text[], jsonb) from public;
revoke all on function public.patient_set_celebrated(text, jsonb) from public;
revoke all on function public.patient_set_humor(text, date, jsonb) from public;
revoke all on function public.new_patient_token() from public;
grant execute on function public.patient_state(text) to anon, authenticated;
grant execute on function public.patient_set_day(text, date, text[], jsonb) to anon, authenticated;
grant execute on function public.patient_set_celebrated(text, jsonb) to anon, authenticated;
grant execute on function public.patient_set_humor(text, date, jsonb) to anon, authenticated;
revoke all on function public.patient_responder_escala(text, text, int[]) from public;
grant execute on function public.patient_responder_escala(text, text, int[]) to anon, authenticated;
grant execute on function public.new_patient_token() to authenticated;
-- o Supabase concede EXECUTE a anon por padrão em funções novas; o gerador de códigos é só da psicóloga
revoke execute on function public.new_patient_token() from anon;

-- Financeiro de cada psicóloga, separado do caso e da config (a config vai para o app da paciente; aqui nada vai).
-- fin_pacientes: como cada paciente paga. fin_lancamentos: sessões, faltas cobradas, mensalidades e despesas.
-- Se a paciente for excluída, o lançamento fica, sem o vínculo: os totais do mês não mudam.
create table if not exists public.fin_pacientes (
  patient_id uuid primary key references public.patients (id) on delete cascade,
  modo       text not null default 'sessao' check (modo in ('sessao','mensal','quinzenal','pacote')),
  valor      numeric(10,2) check (valor >= 0)
);
-- banco criado antes do quinzenal: troca a regra da coluna
alter table public.fin_pacientes drop constraint if exists fin_pacientes_modo_check;
alter table public.fin_pacientes add constraint fin_pacientes_modo_check check (modo in ('sessao','mensal','quinzenal','pacote'));
-- pacote: quantas sessões vêm em cada pacote (o valor é o do pacote inteiro)
alter table public.fin_pacientes add column if not exists sessoes smallint check (sessoes is null or sessoes between 1 and 60);
alter table public.fin_pacientes enable row level security;
drop policy if exists "dona gerencia valores" on public.fin_pacientes;
create policy "dona gerencia valores" on public.fin_pacientes
  for all to authenticated
  using (exists (select 1 from public.patients p where p.id = patient_id and p.owner = auth.uid()))
  with check (exists (select 1 from public.patients p where p.id = patient_id and p.owner = auth.uid()));
revoke all on public.fin_pacientes from anon;

create table if not exists public.fin_lancamentos (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tipo       text not null check (tipo in ('sessao','falta','mensalidade','despesa','pacote')),
  patient_id uuid references public.patients (id) on delete set null,
  data       date not null,
  valor      numeric(10,2) not null check (valor >= 0),
  pago_em    date, -- quando o dinheiro entrou; vazio = a receber (despesa não usa)
  descricao  text not null default '' check (char_length(descricao) <= 200),
  created_at timestamptz not null default now(),
  check (tipo <> 'despesa' or patient_id is null)
);
-- reajuste por atraso cobrado ao receber; fica separado para desfazer e para o valor combinado não se perder
alter table public.fin_lancamentos add column if not exists acrescimo numeric(10,2) not null default 0 check (acrescimo >= 0);
-- pacote de sessões pago de uma vez: as sessões da agenda, a partir da data do pacote, vão descontando dele
alter table public.fin_lancamentos add column if not exists sessoes smallint check (sessoes is null or sessoes between 1 and 60);
alter table public.fin_lancamentos drop constraint if exists fin_lancamentos_tipo_check;
alter table public.fin_lancamentos add constraint fin_lancamentos_tipo_check check (tipo in ('sessao','falta','mensalidade','despesa','pacote'));
alter table public.fin_lancamentos drop constraint if exists fin_pacote_sessoes;
alter table public.fin_lancamentos add constraint fin_pacote_sessoes check (tipo <> 'pacote' or sessoes is not null);
create index if not exists fin_lancamentos_data on public.fin_lancamentos (owner, data);
create index if not exists fin_lancamentos_pago on public.fin_lancamentos (owner, pago_em);
-- uma mensalidade por paciente em cada mês
create unique index if not exists fin_mensalidade_unica on public.fin_lancamentos
  (patient_id, (extract(year from data)::int * 100 + extract(month from data)::int)) where tipo = 'mensalidade';
alter table public.fin_lancamentos enable row level security;
drop policy if exists "dona gerencia lancamentos" on public.fin_lancamentos;
create policy "dona gerencia lancamentos" on public.fin_lancamentos
  for all to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid() and (patient_id is null or exists (select 1 from public.patients p where p.id = patient_id and p.owner = auth.uid())));
revoke all on public.fin_lancamentos from anon;

-- Agenda: o horário fixo de cada paciente (a primeira sessão dá o dia da semana e, no quinzenal, de qual semana ela é)
-- e as exceções (sessão desmarcada ou extra). Não vai para o app da paciente nem para a IA.
create table if not exists public.agenda_horarios (
  patient_id uuid primary key references public.patients (id) on delete cascade,
  frequencia text not null default 'semanal' check (frequencia in ('semanal','quinzenal')),
  inicio     date not null,
  hora       time
);
alter table public.agenda_horarios enable row level security;
drop policy if exists "dona gerencia horarios" on public.agenda_horarios;
create policy "dona gerencia horarios" on public.agenda_horarios
  for all to authenticated
  using (exists (select 1 from public.patients p where p.id = patient_id and p.owner = auth.uid()))
  with check (exists (select 1 from public.patients p where p.id = patient_id and p.owner = auth.uid()));
revoke all on public.agenda_horarios from anon;
-- horários que valeram antes (quando a paciente muda de dia ou de hora no meio do processo): [{inicio, ate, frequencia, hora}].
-- As sessões de antes continuam na Agenda e nas contas do Financeiro como foram.
alter table public.agenda_horarios add column if not exists anteriores jsonb not null default '[]'::jsonb
  check (jsonb_typeof(anteriores) = 'array' and jsonb_array_length(anteriores) <= 60);

create table if not exists public.agenda_excecoes (
  id         uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id) on delete cascade,
  data       date not null,
  tipo       text not null check (tipo in ('desmarcada','extra')),
  hora       time,
  unique (patient_id, data, tipo)
);
alter table public.agenda_excecoes enable row level security;
drop policy if exists "dona gerencia excecoes" on public.agenda_excecoes;
create policy "dona gerencia excecoes" on public.agenda_excecoes
  for all to authenticated
  using (exists (select 1 from public.patients p where p.id = patient_id and p.owner = auth.uid()))
  with check (exists (select 1 from public.patients p where p.id = patient_id and p.owner = auth.uid()));
revoke all on public.agenda_excecoes from anon;

-- Horários bloqueados na agenda (supervisão, estudo, almoço, folga). Hora vazia = o dia todo; semanal = repete toda semana
-- a partir da data. Só dela: não vão para o link do Google nem para o app da paciente.
create table if not exists public.agenda_bloqueios (
  id       uuid primary key default gen_random_uuid(),
  owner    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data     date not null,
  hora_ini time,
  hora_fim time,
  motivo   text not null default '' check (char_length(motivo) <= 60),
  semanal  boolean not null default false,
  check (hora_ini is null or hora_fim is null or hora_fim > hora_ini)
);
alter table public.agenda_bloqueios enable row level security;
drop policy if exists "dona gerencia bloqueios" on public.agenda_bloqueios;
create policy "dona gerencia bloqueios" on public.agenda_bloqueios
  for all to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid());
revoke all on public.agenda_bloqueios from anon;

-- Agenda e Google Agenda, de cada psicóloga: feed_token = código do link que o Google Agenda assina (vazio = desligado);
-- duracao = minutos de cada sessão nesse link; google_url = o "endereço secreto no formato iCal" da agenda dela no Google,
-- que a função agenda lê para mostrar os compromissos dela junto das sessões.
create table if not exists public.agenda_config (
  owner      uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  feed_token text unique check (feed_token is null or feed_token ~ '^[A-Za-z0-9]{24,64}$'),
  duracao    int not null default 50 check (duracao between 10 and 240),
  google_url text check (google_url is null or google_url ~ '^https://calendar\.google\.com/calendar/ical/[^[:space:]/]+/[^[:space:]/]+/basic\.ics$')
);
alter table public.agenda_config enable row level security;
drop policy if exists "dona gerencia config da agenda" on public.agenda_config;
create policy "dona gerencia config da agenda" on public.agenda_config
  for all to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid());
revoke all on public.agenda_config from anon;

-- O que vai no link do Google: as sessões (horário fixo, desmarcadas e extras) com o nome da paciente, de quem tem o
-- código. Sem login, como o app da paciente. Pacientes arquivadas ficam de fora. Código errado ou desligado = null.
create or replace function public.agenda_feed(p_token text)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_dur int;
  v_arq jsonb;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9]{24,64}$' then
    return null;
  end if;
  select c.owner, c.duracao into v_owner, v_dur from public.agenda_config c where c.feed_token = p_token;
  if v_owner is null then
    return null;
  end if;
  -- arquivadas: lista de ids nos dados da conta (to_jsonb não depende das colunas de auth.users)
  select coalesce(to_jsonb(u) -> 'raw_user_meta_data' -> 'arquivados', '[]'::jsonb) into v_arq from auth.users u where u.id = v_owner;
  if jsonb_typeof(v_arq) <> 'array' then
    v_arq := '[]'::jsonb;
  end if;
  return json_build_object(
    'duracao', v_dur,
    'horarios', coalesce((select json_agg(json_build_object('id', h.patient_id, 'nome', p.name, 'frequencia', h.frequencia, 'inicio', h.inicio, 'hora', h.hora, 'anteriores', h.anteriores))
                          from public.agenda_horarios h join public.patients p on p.id = h.patient_id
                          where p.owner = v_owner and not (v_arq ? p.id::text)), '[]'::json),
    'excecoes', coalesce((select json_agg(json_build_object('id', e.id, 'patient_id', e.patient_id, 'nome', p.name, 'data', e.data, 'tipo', e.tipo, 'hora', e.hora))
                          from public.agenda_excecoes e join public.patients p on p.id = e.patient_id
                          where p.owner = v_owner and not (v_arq ? p.id::text)), '[]'::json)
  );
end;
$$;
revoke all on function public.agenda_feed(text) from public;
grant execute on function public.agenda_feed(text) to anon, authenticated;

-- ---------- Secretária: vê e cuida só da Agenda e do Financeiro de uma psicóloga ----------
-- A psicóloga cadastra o e-mail dela aqui; a conta da secretária é criada por quem administra o Organizer (Supabase >
-- Authentication > Add user, com o e-mail confirmado). Vale só e-mail confirmado: sem isso, alguém poderia criar uma conta
-- com o e-mail de outra pessoa. A secretária nunca lê a ficha, as notas, o app (days), as escalas nem a tabela patients:
-- os nomes e o celular chegam por secretaria_contexto().
create table if not exists public.equipe (
  owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  email      text not null check (char_length(email) between 5 and 254 and email = lower(email) and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  papel      text not null default 'secretaria' check (papel in ('secretaria')),
  created_at timestamptz not null default now(),
  primary key (owner, email)
);

-- e-mail (confirmado) de quem está logada; null se não confirmado
create or replace function public.meu_email_confirmado()
returns text language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null;
$$;
-- quem está logada é secretária desta psicóloga?
create or replace function public.sou_secretaria_de(p_owner uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.equipe e where e.owner = p_owner and e.email = public.meu_email_confirmado());
$$;
-- a paciente é de uma psicóloga de quem ela é secretária?
create or replace function public.secretaria_do_paciente(p_patient uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.patients p where p.id = p_patient and public.sou_secretaria_de(p.owner));
$$;
-- a paciente pertence a esta psicóloga? (para lançamento no financeiro dela)
create or replace function public.paciente_de(p_patient uuid, p_owner uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.patients p where p.id = p_patient and p.owner = p_owner);
$$;

alter table public.equipe enable row level security;
drop policy if exists "dona gerencia equipe" on public.equipe;
create policy "dona gerencia equipe" on public.equipe
  for all to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid());
drop policy if exists "secretaria ve o proprio vinculo" on public.equipe;
create policy "secretaria ve o proprio vinculo" on public.equipe
  for select to authenticated
  using (email = public.meu_email_confirmado());
revoke all on public.equipe from anon;

-- o que a secretária precisa para trabalhar: de quem ela é secretária, a regra de atraso da psicóloga e as pacientes
-- (só nome e celular; as arquivadas ficam de fora). Quem não é secretária de ninguém recebe null.
create or replace function public.secretaria_contexto()
returns json language plpgsql stable security definer set search_path = '' as $$
declare
  v_email text := public.meu_email_confirmado();
  v_owner uuid;
  v_meta jsonb;
  v_arq jsonb;
begin
  if v_email is null then
    return null;
  end if;
  select e.owner into v_owner from public.equipe e where e.email = v_email and e.owner <> auth.uid() order by e.created_at limit 1;
  if v_owner is null then
    return null;
  end if;
  select coalesce(to_jsonb(u) -> 'raw_user_meta_data', '{}'::jsonb) into v_meta from auth.users u where u.id = v_owner;
  v_arq := case when jsonb_typeof(v_meta -> 'arquivados') = 'array' then v_meta -> 'arquivados' else '[]'::jsonb end;
  return json_build_object(
    'dono', v_owner,
    'fin', coalesce(v_meta -> 'fin', '{}'::jsonb),
    'pacientes', coalesce((select json_agg(json_build_object('id', p.id, 'name', p.name, 'telefone', p.telefone, 'created_at', p.created_at) order by p.name)
                           from public.patients p where p.owner = v_owner and not (v_arq ? p.id::text)), '[]'::json)
  );
end;
$$;

-- o que ela pode fazer: horários, desmarcar/remarcar, bloqueios, valores e lançamentos da psicóloga
drop policy if exists "secretaria gerencia horarios" on public.agenda_horarios;
create policy "secretaria gerencia horarios" on public.agenda_horarios for all to authenticated
  using (public.secretaria_do_paciente(patient_id)) with check (public.secretaria_do_paciente(patient_id));
drop policy if exists "secretaria gerencia excecoes" on public.agenda_excecoes;
create policy "secretaria gerencia excecoes" on public.agenda_excecoes for all to authenticated
  using (public.secretaria_do_paciente(patient_id)) with check (public.secretaria_do_paciente(patient_id));
drop policy if exists "secretaria gerencia bloqueios" on public.agenda_bloqueios;
create policy "secretaria gerencia bloqueios" on public.agenda_bloqueios for all to authenticated
  using (public.sou_secretaria_de(owner)) with check (public.sou_secretaria_de(owner));
drop policy if exists "secretaria gerencia valores" on public.fin_pacientes;
create policy "secretaria gerencia valores" on public.fin_pacientes for all to authenticated
  using (public.secretaria_do_paciente(patient_id)) with check (public.secretaria_do_paciente(patient_id));
drop policy if exists "secretaria gerencia lancamentos" on public.fin_lancamentos;
create policy "secretaria gerencia lancamentos" on public.fin_lancamentos for all to authenticated
  using (public.sou_secretaria_de(owner))
  with check (public.sou_secretaria_de(owner) and (patient_id is null or public.paciente_de(patient_id, owner)));

revoke all on function public.meu_email_confirmado() from public, anon;
revoke all on function public.sou_secretaria_de(uuid) from public, anon;
revoke all on function public.secretaria_do_paciente(uuid) from public, anon;
revoke all on function public.paciente_de(uuid, uuid) from public, anon;
revoke all on function public.secretaria_contexto() from public, anon;
grant execute on function public.meu_email_confirmado() to authenticated;
grant execute on function public.sou_secretaria_de(uuid) to authenticated;
grant execute on function public.secretaria_do_paciente(uuid) to authenticated;
grant execute on function public.paciente_de(uuid, uuid) to authenticated;
grant execute on function public.secretaria_contexto() to authenticated;

create or replace function public.patient_registrar_exercicio(p_token text, p_exercicio text, p_dados jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_cfg jsonb;
  v_key text;
  v_val jsonb;
begin
  select id, config into v_id, v_cfg from public.patients where token = upper(p_token);
  if v_id is null then
    return false;
  end if;
  if jsonb_typeof(v_cfg->'exercicios') is distinct from 'array'
     or not exists (select 1 from jsonb_array_elements(v_cfg->'exercicios') e where e->>'id' = p_exercicio) then
    raise exception 'exercício não liberado';
  end if;
  if p_dados is null or jsonb_typeof(p_dados) <> 'object' or (select count(*) from jsonb_each(p_dados)) not between 1 and 20 then
    raise exception 'registro inválido';
  end if;
  for v_key, v_val in select key, value from jsonb_each(p_dados) loop
    if v_key !~ '^[a-z0-9_]{1,30}$' or jsonb_typeof(v_val) not in ('string','number','boolean')
       or (jsonb_typeof(v_val) = 'string' and char_length(v_val #>> '{}') > 1500) then
      raise exception 'campo inválido';
    end if;
  end loop;
  -- um link vazado não vira jeito de encher o banco
  if (select count(*) from public.exercicio_registros where patient_id = v_id and created_at > now() - interval '1 day') >= 40 then
    raise exception 'muitos registros hoje';
  end if;
  insert into public.exercicio_registros (patient_id, exercicio, dados) values (v_id, p_exercicio, p_dados);
  return true;
end;
$$;
revoke all on function public.patient_registrar_exercicio(text, text, jsonb) from public;
grant execute on function public.patient_registrar_exercicio(text, text, jsonb) to anon, authenticated;
