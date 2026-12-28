-- Etapa 2: pedidos de leitura feitos pelo app (botão "Ler o DOU agora") e pasta de PDF manual
create table if not exists public.pedidos_leitura (
  id uuid primary key default gen_random_uuid(),
  data_dou date not null,
  pedido_por text default '',
  criado_em timestamptz default now(),
  atendido_em timestamptz
);
alter table public.pedidos_leitura enable row level security;
drop policy if exists acesso_permitidos on public.pedidos_leitura;
create policy acesso_permitidos on public.pedidos_leitura for all to authenticated using (public.eh_permitido()) with check (public.eh_permitido());
insert into storage.buckets (id, name, public) values ('dou-manual', 'dou-manual', false) on conflict (id) do nothing;
