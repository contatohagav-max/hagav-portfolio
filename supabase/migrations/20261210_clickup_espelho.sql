-- Espelho do ClickUp em Demandas.
--
-- Cada tarefa do espaco "Clientes" no ClickUp vira uma demanda (production_jobs com origem 'clickup').
-- O contrato aprovado continua criando a demanda principal do cliente (origem 'contrato'), uma por deal.
-- Rodar uma vez no SQL Editor do Supabase. Pode rodar de novo sem estragar nada.

-- 1) Varias demandas por cliente ----------------------------------------------------------

alter table public.production_jobs
  alter column deal_id drop not null;

alter table public.production_jobs
  drop constraint if exists production_jobs_deal_id_key;

alter table public.production_jobs
  add column if not exists origem text not null default 'contrato',
  add column if not exists codigo text,
  add column if not exists apoio boolean not null default false,
  add column if not exists clickup_list_id text,
  add column if not exists clickup_list_nome text,
  add column if not exists clickup_folder_id text,
  add column if not exists clickup_status text,
  add column if not exists clickup_status_cor text,
  add column if not exists clickup_criado_em timestamptz,
  add column if not exists clickup_atualizado_em timestamptz,
  add column if not exists quantidade integer,
  add column if not exists links jsonb not null default '[]'::jsonb,
  add column if not exists descricao text;

alter table public.production_jobs
  drop constraint if exists production_jobs_origem_check;
alter table public.production_jobs
  add constraint production_jobs_origem_check check (origem in ('contrato', 'clickup', 'manual'));

-- Uma demanda principal por contrato (o gatilho de aprovacao depende disso).
create unique index if not exists production_jobs_contrato_deal_uidx
  on public.production_jobs(deal_id)
  where origem = 'contrato';

-- Uma demanda por tarefa do ClickUp. Antes, limpa ids repetidos que tenham sido digitados a mao.
update public.production_jobs pj
set clickup_task_id = null
from (
  select id, row_number() over (partition by clickup_task_id order by created_at) as n
  from public.production_jobs
  where clickup_task_id is not null
) repetidos
where pj.id = repetidos.id and repetidos.n > 1;

drop index if exists public.idx_production_jobs_clickup_task_id;
create unique index if not exists production_jobs_clickup_task_uidx
  on public.production_jobs(clickup_task_id);

create index if not exists idx_production_jobs_deal
  on public.production_jobs(deal_id);
create index if not exists idx_production_jobs_clickup_folder
  on public.production_jobs(clickup_folder_id);

comment on column public.production_jobs.origem is
  'contrato: criada ao aprovar o orcamento; clickup: espelho de uma tarefa do ClickUp; manual: criada no painel.';
comment on column public.production_jobs.codigo is
  'Codigo da demanda (sigla do cliente + numero, ex.: AL-03). Liga ClickUp, Drive, Premiere e Financeiro.';
comment on column public.production_jobs.apoio is
  'Tarefa de apoio do ClickUp (briefing, upload de brutos, links). Aparece na ficha do cliente, nao no quadro.';
comment on column public.production_jobs.links is
  'Links lidos da descricao da tarefa: [{rotulo, url, tipo}] com tipo brutos, editados, entrega, referencia ou outro.';

-- 2) Cliente ligado a uma pasta do ClickUp ----------------------------------------------

alter table public.deals
  add column if not exists clickup_folder_id text,
  add column if not exists sigla text;

create index if not exists idx_deals_clickup_folder
  on public.deals(clickup_folder_id)
  where clickup_folder_id is not null;

comment on column public.deals.clickup_folder_id is 'Pasta do cliente no espaco Clientes do ClickUp.';
comment on column public.deals.sigla is 'Sigla curta do cliente (ex.: AL) usada nos codigos das demandas.';

-- 3) Estado das integracoes (so o servidor le e escreve) ---------------------------------

create table if not exists public.integracoes_estado (
  chave text primary key,
  valor jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);

alter table public.integracoes_estado enable row level security;
revoke all on public.integracoes_estado from anon, authenticated;
grant all on public.integracoes_estado to service_role;

-- 4) Gatilho de aprovacao: continua criando so a demanda principal do contrato -----------

create or replace function hagav_private.sync_approved_deal()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  job_id uuid;
  deal_value numeric(12,2);
begin
  if new.status not in ('aprovado', 'fechado') then
    return new;
  end if;

  deal_value := greatest(
    coalesce(new.valor_fechado, new.preco_final, new.valor_sugerido, new.valor_estimado, 0),
    0
  );

  insert into public.production_jobs (
    deal_id,
    origem,
    titulo,
    cliente_nome,
    servico,
    prioridade,
    responsavel,
    proxima_acao,
    prazo_em
  )
  values (
    new.id,
    'contrato',
    coalesce(nullif(new.servico, ''), 'Projeto HAGAV') || ' - ' || new.nome,
    new.nome,
    new.servico,
    case when new.prioridade in ('baixa', 'media', 'alta') then new.prioridade else 'media' end,
    new.responsavel,
    coalesce(nullif(new.proxima_acao, ''), 'Confirmar materiais e preparar projeto'),
    new.proximo_followup_em
  )
  on conflict (deal_id) where origem = 'contrato' do update
  set
    cliente_nome = excluded.cliente_nome,
    servico = excluded.servico,
    titulo = excluded.titulo
  returning id into job_id;

  insert into public.financial_entries (
    deal_id,
    production_job_id,
    origin_key,
    tipo,
    categoria,
    descricao,
    cliente_fornecedor,
    valor,
    status,
    vencimento
  )
  values (
    new.id,
    job_id,
    'deal:' || new.id::text || ':receber',
    'receber',
    'projeto',
    'Projeto aprovado - ' || new.nome,
    new.nome,
    deal_value,
    'pendente',
    current_date + 7
  )
  on conflict (origin_key) do update
  set
    production_job_id = excluded.production_job_id,
    cliente_fornecedor = excluded.cliente_fornecedor,
    descricao = excluded.descricao,
    valor = case
      when public.financial_entries.status in ('pago', 'cancelado')
        then public.financial_entries.valor
      else excluded.valor
    end;

  return new;
end;
$$;

revoke all on function hagav_private.sync_approved_deal() from public, anon, authenticated;
