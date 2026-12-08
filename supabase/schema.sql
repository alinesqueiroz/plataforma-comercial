-- =====================================================================
-- Plataforma Comercial · esquema do banco (Supabase / Postgres)
-- Rode este arquivo inteiro no SQL Editor de um projeto Supabase novo.
-- =====================================================================
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Equipe: quem acessa (Luan = estrategista, vendedor = vendedor)
-- ---------------------------------------------------------------------
create table public.perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null,
  papel text not null default 'vendedor' check (papel in ('estrategista','vendedor')),
  criado_em timestamptz not null default now()
);

create or replace function public.eh_equipe() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfis where id = auth.uid());
$$;

create or replace function public.eh_estrategista() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfis where id = auth.uid() and papel = 'estrategista');
$$;

-- ---------------------------------------------------------------------
-- Biblioteca de estratégia (o "segundo cérebro"): só o estrategista edita
-- ---------------------------------------------------------------------
create table public.clientes (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  nicho text,
  persona text,            -- como o vendedor se apresenta nesse cliente
  tom text,                -- tom de voz e regras de escrita
  crm_instrucoes text,     -- como o registro no CRM do cliente deve sair
  cor text not null default '#2563eb',
  whatsapp text,
  instagram text,
  usa_whatsapp boolean not null default false,
  usa_instagram boolean not null default false,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table public.etapas (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  ordem int not null,
  nome text not null,
  objetivo text,
  criterio_saida text,
  followup_horas int        -- depois de quantas horas sem resposta do lead vira follow-up
);
create index on public.etapas (cliente_id, ordem);

create table public.modelos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  etapa_id uuid references public.etapas(id) on delete set null,
  tipo text not null check (tipo in ('regra','abordagem','followup','objecao','confirmacao','reativacao')),
  titulo text not null,
  gatilho text,             -- quando usar
  texto text not null,      -- a mensagem-modelo ou a regra
  canal text not null default 'ambos' check (canal in ('whatsapp','instagram','ambos')),
  ativo boolean not null default true,
  versao int not null default 1,
  atualizado_em timestamptz not null default now()
);
create index on public.modelos (cliente_id, ativo);

create table public.modelos_historico (
  id bigserial primary key,
  modelo_id uuid not null,
  versao int not null,
  titulo text,
  gatilho text,
  texto text,
  salvo_em timestamptz not null default now()
);

create or replace function public.trg_modelos_versao() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.texto is distinct from old.texto
     or new.gatilho is distinct from old.gatilho
     or new.titulo is distinct from old.titulo then
    insert into modelos_historico (modelo_id, versao, titulo, gatilho, texto)
    values (old.id, old.versao, old.titulo, old.gatilho, old.texto);
    new.versao := old.versao + 1;
  end if;
  new.atualizado_em := now();
  return new;
end $$;
create trigger modelos_versao before update on public.modelos
for each row execute function public.trg_modelos_versao();

create table public.blocos (
  id serial primary key,
  ordem int not null,
  nome text not null,
  inicio time not null,
  fim time not null,
  foco text
);

-- ---------------------------------------------------------------------
-- Operação do dia
-- ---------------------------------------------------------------------
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  canal text not null check (canal in ('whatsapp','instagram')),
  contato text not null,           -- telefone (só dígitos) ou id da conversa no Direct
  nome text,
  origem text,                     -- campanha / anúncio de origem
  etapa_id uuid references public.etapas(id) on delete set null,
  temperatura text check (temperatura in ('quente','morno','frio')),
  resumo text,                     -- resumo acumulado da conversa (economiza token)
  proximo_passo text,
  status text not null default 'aberto' check (status in ('aberto','ganho','perdido')),
  ultima_msg_lead timestamptz,
  ultima_msg_vendedor timestamptz,
  primeira_resposta_seg int,
  ultima_captura timestamptz,
  analisado_em timestamptz,
  retomar_em timestamptz,
  criado_em timestamptz not null default now(),
  unique (cliente_id, canal, contato)
);
create index on public.leads (cliente_id, status);

create table public.mensagens (
  id bigserial primary key,
  lead_id uuid not null references public.leads(id) on delete cascade,
  autor text not null check (autor in ('lead','vendedor')),
  texto text not null,
  enviada_em timestamptz,
  chave text not null unique,      -- evita duplicar a mesma mensagem em capturas repetidas
  capturada_em timestamptz not null default now()
);
create index on public.mensagens (lead_id, capturada_em);

create table public.rondas (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  bloco text,
  iniciada_em timestamptz not null default now(),
  concluida_em timestamptz,
  leads_analisados int default 0,
  visao_geral text,
  tokens int default 0,
  erro text
);

create table public.tarefas (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete cascade,
  ronda_id uuid references public.rondas(id) on delete set null,
  tipo text not null default 'responder',
  titulo text not null,
  motivo text,
  rascunho text,
  modelo_id uuid references public.modelos(id) on delete set null,
  prioridade int not null default 3 check (prioridade between 1 and 5),
  status text not null default 'pendente' check (status in ('pendente','feita','pulada','substituida')),
  criado_em timestamptz not null default now(),
  concluida_em timestamptz,
  para_dia date                    -- tarefa agendada (manual); vazio = vale para hoje
);
create index on public.tarefas (cliente_id, status);

-- Diário: tudo o que acontece no dia vira evento
create table public.eventos (
  id bigserial primary key,
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  tipo text not null check (tipo in ('mensagem_enviada','tarefa_feita','ligou','agendou','compareceu',
                                     'faltou','pagou','perdido','retomar','nota','etapa','ronda')),
  detalhe text,
  autor uuid default auth.uid(),
  criado_em timestamptz not null default now()
);
create index on public.eventos (cliente_id, criado_em);

create table public.fechamentos (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  dia date not null,
  numeros jsonb,
  relatorio text,
  registros_crm jsonb,
  status text not null default 'rascunho' check (status in ('rascunho','confirmado')),
  criado_em timestamptz not null default now(),
  unique (cliente_id, dia)
);

-- ---------------------------------------------------------------------
-- Gatilhos que alimentam o Diário sozinhos
-- ---------------------------------------------------------------------
create or replace function public.trg_mensagem_nova() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_cliente uuid;
  v_quando timestamptz := coalesce(new.enviada_em, new.capturada_em);
  v_primeira_lead timestamptz;
begin
  select cliente_id into v_cliente from leads where id = new.lead_id;
  if new.autor = 'lead' then
    update leads set ultima_msg_lead = greatest(ultima_msg_lead, v_quando) where id = new.lead_id;
  else
    select min(coalesce(enviada_em, capturada_em)) into v_primeira_lead
      from mensagens where lead_id = new.lead_id and autor = 'lead';
    update leads set
      ultima_msg_vendedor = greatest(ultima_msg_vendedor, v_quando),
      primeira_resposta_seg = coalesce(primeira_resposta_seg,
        case when v_primeira_lead is not null and v_quando > v_primeira_lead
             then extract(epoch from v_quando - v_primeira_lead)::int end)
    where id = new.lead_id;
    if v_quando > now() - interval '1 day' then
      insert into eventos (cliente_id, lead_id, tipo, detalhe, autor)
      values (v_cliente, new.lead_id, 'mensagem_enviada', left(new.texto, 200), auth.uid());
    end if;
  end if;
  return new;
end $$;
create trigger mensagem_nova after insert on public.mensagens
for each row execute function public.trg_mensagem_nova();

create or replace function public.trg_tarefa_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('feita','pulada') and old.status = 'pendente' then
    new.concluida_em := now();
    if new.status = 'feita' then
      insert into eventos (cliente_id, lead_id, tipo, detalhe, autor)
      values (new.cliente_id, new.lead_id, 'tarefa_feita', new.titulo, auth.uid());
    end if;
  end if;
  return new;
end $$;
create trigger tarefa_status before update on public.tarefas
for each row execute function public.trg_tarefa_status();

create or replace function public.trg_evento_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.lead_id is not null then
    if new.tipo = 'pagou' then update leads set status = 'ganho' where id = new.lead_id;
    elsif new.tipo = 'perdido' then update leads set status = 'perdido' where id = new.lead_id;
    end if;
  end if;
  return new;
end $$;
create trigger evento_status after insert on public.eventos
for each row execute function public.trg_evento_status();

-- ---------------------------------------------------------------------
-- Captura vinda da extensão: cria o lead se precisar e grava as mensagens
-- ---------------------------------------------------------------------
create or replace function public.registrar_captura(
  p_cliente uuid, p_canal text, p_contato text, p_nome text, p_mensagens jsonb
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_lead uuid;
  v_novas int := 0;
  v_n int;
  m jsonb;
begin
  if not eh_equipe() then raise exception 'sem acesso'; end if;

  insert into leads (cliente_id, canal, contato, nome)
  values (p_cliente, p_canal, p_contato, nullif(p_nome, ''))
  on conflict (cliente_id, canal, contato)
  do update set nome = coalesce(leads.nome, excluded.nome)
  returning id into v_lead;

  for m in select value from jsonb_array_elements(coalesce(p_mensagens, '[]'::jsonb)) loop
    if coalesce(m->>'texto', '') = '' then continue; end if;
    insert into mensagens (lead_id, autor, texto, enviada_em, chave)
    values (
      v_lead,
      m->>'autor',
      m->>'texto',
      nullif(m->>'enviada_em', '')::timestamptz,
      md5(v_lead::text || '|' || coalesce(m->>'id',
          (m->>'autor') || '|' || coalesce(m->>'enviada_em', '') || '|' || (m->>'texto')))
    )
    on conflict (chave) do nothing;
    get diagnostics v_n = row_count;
    v_novas := v_novas + v_n;
  end loop;

  update leads set ultima_captura = now() where id = v_lead;

  return jsonb_build_object(
    'lead_id', v_lead,
    'novas', v_novas,
    'lead', (select to_jsonb(l) from leads l where l.id = v_lead),
    'tarefa', (select to_jsonb(t) from tarefas t
                where t.lead_id = v_lead and t.status = 'pendente'
                order by t.prioridade, t.criado_em desc limit 1)
  );
end $$;

-- ---------------------------------------------------------------------
-- Segurança (RLS)
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['perfis','clientes','etapas','modelos','modelos_historico','blocos',
                           'leads','mensagens','rondas','tarefas','eventos','fechamentos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy equipe_le on public.%I for select using (public.eh_equipe())', t);
  end loop;
  -- biblioteca: só o estrategista escreve
  foreach t in array array['clientes','etapas','modelos','blocos'] loop
    execute format('create policy estrategista_escreve on public.%I for all using (public.eh_estrategista()) with check (public.eh_estrategista())', t);
  end loop;
  -- operação: a equipe toda escreve
  foreach t in array array['leads','mensagens','rondas','tarefas','eventos','fechamentos'] loop
    execute format('create policy equipe_escreve on public.%I for all using (public.eh_equipe()) with check (public.eh_equipe())', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Dados iniciais
-- ---------------------------------------------------------------------
insert into public.clientes (nome, nicho, persona, cor, usa_whatsapp, usa_instagram, instagram) values
  ('Lucas Sousa',   'Nutrição',                  null,                                               '#16a34a', true,  true,  'nutrilucassousa'),
  ('Felipe Zidane', 'Fotografia',                 null,                                               '#7c3aed', false, true,  'studio.felipezidane'),
  ('Dr Fernandes',  'Ortopedia',                  null,                                               '#0284c7', true,  false, null),
  ('Suzanna Lima',  'Tricologia',                 null,                                               '#db2777', true,  false, null);

insert into public.etapas (cliente_id, ordem, nome, objetivo, criterio_saida, followup_horas)
select c.id, e.ordem, e.nome, e.objetivo, e.criterio, e.horas
from public.clientes c
cross join (values
  (1, 'Novo lead',    'Responder rápido e abrir a conversa',          'Lead respondeu à primeira mensagem', 2),
  (2, 'Qualificação', 'Entender a dor, o objetivo e o momento',       'Dor e objetivo claros',              20),
  (3, 'Apresentação', 'Apresentar a solução ligada à dor',            'Lead pediu valores ou condições',    20),
  (4, 'Negociação',   'Tratar objeções e conduzir ao agendamento',    'Data marcada ou pagamento feito',    20),
  (5, 'Agendado',     'Confirmar e garantir o comparecimento',        'Compareceu ou fechou',               24),
  (6, 'Cliente',      'Pós-venda e pedido de indicação',              null,                                 null)
) as e(ordem, nome, objetivo, criterio, horas);

insert into public.blocos (ordem, nome, inicio, fim, foco) values
  (1, 'Abertura',   '08:00', '08:30', 'Primeira ronda e leads que chegaram à noite'),
  (2, 'Manhã',      '08:30', '12:00', 'Primeiro atendimento e follow-ups do dia'),
  (3, 'Tarde',      '14:00', '17:00', 'Ronda da tarde, negociação e agendamentos'),
  (4, 'Fechamento', '17:00', '18:00', 'Retomadas, registros e fechar o dia');
