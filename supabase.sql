-- Pegar entero en Supabase > SQL Editor > New query > Run

create table if not exists public.lecturas (
  fecha       date        not null,
  maquina     text        not null,
  ini         bigint      check (ini >= 0),
  inicial     bigint      check (inicial >= 0),
  final       bigint      check (final >= 0),
  pasos       bigint      check (pasos >= 0),
  pruebas     integer     check (pruebas >= 0),
  obs         text,
  updated_by  text,
  updated_at  timestamptz not null default now(),
  primary key (fecha, maquina)
);

create table if not exists public.ajustes (
  id          integer primary key default 1 check (id = 1),
  estacion    text,
  equipo      text,
  iniciales   jsonb not null default '{}'::jsonb,
  reales      jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);
insert into public.ajustes (id) values (1) on conflict do nothing;

-- Solo usuarios con sesión iniciada pueden leer y escribir
-- (los proyectos nuevos no dan permisos automáticos a las tablas nuevas)
grant select, insert, update, delete on public.lecturas to authenticated;
grant select, insert, update, delete on public.ajustes  to authenticated;
alter table public.lecturas enable row level security;
alter table public.ajustes  enable row level security;

drop policy if exists "estacion lee y escribe lecturas" on public.lecturas;
create policy "estacion lee y escribe lecturas" on public.lecturas
  for all to authenticated using (true) with check (true);

drop policy if exists "estacion lee y escribe ajustes" on public.ajustes;
create policy "estacion lee y escribe ajustes" on public.ajustes
  for all to authenticated using (true) with check (true);

-- Cambios en directo entre móviles
alter publication supabase_realtime add table public.lecturas;
alter publication supabase_realtime add table public.ajustes;

-- Si creaste la tabla antes: alter table public.lecturas add column if not exists ini bigint;

-- Si ya habías creado la tabla antes:
alter table public.lecturas add column if not exists inicial bigint;
