-- =====================================================================
-- Ministerio de Evangelismo · Esquema de base de datos para Supabase
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run
-- Es seguro correrlo en un proyecto nuevo y vacío.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- Todo lo que se cree después NO queda abierto al público por defecto.
-- Solo se abre lo que se otorga de forma explícita más abajo.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Utilidades
-- ---------------------------------------------------------------------
-- "Hoy" según la hora de República Dominicana (el servidor trabaja en UTC)
create function public.today_rd() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Santo_Domingo')::date
$$;

-- ---------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------
create table public.teams (
  id        text primary key,            -- 'G1', 'G2', ...
  leader_id uuid                         -- se enlaza abajo a members
);

create table public.members (
  id           uuid primary key default gen_random_uuid(),
  full_name    text not null check (length(trim(full_name)) > 0),
  phone        text,
  joined_on    date not null default public.today_rd(),   -- tiempo en la iglesia = hoy - joined_on
  mentors      text,
  ministries   text,
  team_id      text references public.teams(id) on delete set null,
  role         text not null default 'evangelist' check (role in ('evangelist','admin')),
  auth_user_id uuid unique references auth.users(id) on delete set null,  -- solo admin y líderes
  updated_at   timestamptz not null default now()
);

alter table public.teams
  add constraint teams_leader_fk foreign key (leader_id) references public.members(id) on delete set null;

-- PIN de seguimiento en tabla aparte: nadie con sesión puede leerla, ni siquiera un líder.
create table public.member_pins (
  member_id    uuid primary key references public.members(id) on delete cascade,
  pin_hash     text not null,
  failures     int  not null default 0,
  locked_until timestamptz
);

create table public.outings (               -- calendario de salidas
  id          uuid primary key default gen_random_uuid(),
  outing_date date not null,
  outing_time time not null default '16:00',
  place       text not null check (length(trim(place)) > 0),
  created_at  timestamptz not null default now()
);

create table public.activities (            -- servicios/actividades a las que se confirma una visita
  id     uuid primary key default gen_random_uuid(),
  name   text not null unique,
  active boolean not null default true
);

create table public.souls (
  id                    uuid primary key default gen_random_uuid(),
  full_name             text not null check (length(trim(full_name)) > 0),
  phone                 text not null,
  phone_key             text generated always as (right(regexp_replace(phone, '\D', '', 'g'), 10)) stored,
  email                 text,
  address               text,
  owner_id              uuid not null references public.members(id),   -- evangelista responsable
  outing_id             uuid references public.outings(id) on delete set null,
  place                 text not null,
  evangelized_on        date not null default public.today_rd(),
  confessed             boolean not null default false,                -- ¿confesó a Jesús ese día?
  -- Etapa: 0 Nueva · 1 Contactada · 2 Visita confirmada · 3 Visitó · 4 En la visión
  level                 int  not null default 0 check (level between 0 and 4),
  current_step          text,
  confirmed_activity_id uuid references public.activities(id) on delete set null,
  confirmed_for         date,
  created_at            timestamptz not null default now()
);
create index souls_owner_idx     on public.souls(owner_id);
create index souls_phone_idx     on public.souls(phone_key);
create index souls_confirmed_idx on public.souls(confirmed_for) where confirmed_for is not null;

create table public.followups (             -- historial de seguimiento con fechas
  id          uuid primary key default gen_random_uuid(),
  soul_id     uuid not null references public.souls(id) on delete cascade,
  member_id   uuid references public.members(id) on delete set null,  -- quién lo hizo
  kind        text not null check (kind in ('registro','llamada','whatsapp','visita','paso','reasignacion')),
  occurred_on date not null default public.today_rd(),
  comment     text,
  confirmed   boolean,                      -- llamada/whatsapp: ¿confirmó visita?
  activity_id uuid references public.activities(id) on delete set null,
  planned_for date,                         -- fecha confirmada para venir
  step        text check (step in ('Escuela de nuevos creyentes','Bautismo','Con mentor',
                                   'Instituto de liderazgo','Retiro de liberación','Comenzó a servir')),
  created_at  timestamptz not null default now()
);
create index followups_soul_idx on public.followups(soul_id, occurred_on);
-- Un paso en la visión NO se puede repetir en la misma alma (lo garantiza la base de datos)
create unique index followups_one_step_per_soul on public.followups(soul_id, step) where kind = 'paso';

create table public.testimonies (
  id         uuid primary key default gen_random_uuid(),
  soul_id    uuid not null references public.souls(id) on delete cascade,
  member_id  uuid references public.members(id) on delete set null,
  type       text not null check (type in ('Sanidad','Liberación','Milagro','Palabra de ciencia','Palabra de sabiduría','Señal')),
  body       text not null check (length(trim(body)) > 0),
  created_on date not null default public.today_rd()
);
create index testimonies_soul_idx on public.testimonies(soul_id);

-- Datos iniciales
insert into public.teams(id) values ('G1'),('G2'),('G3'),('G4'),('G5'),('G6');
insert into public.activities(name) values ('Servicio de Jóvenes'),('Servicio de Domingo');

-- ---------------------------------------------------------------------
-- Quién es quién (para la seguridad por filas)
-- ---------------------------------------------------------------------
create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members where auth_user_id = auth.uid() and role = 'admin')
$$;

create function public.my_led_team() returns text      -- equipo que lidera la persona con sesión (o null)
language sql stable security definer set search_path = '' as $$
  select t.id from public.teams t
  join public.members m on m.id = t.leader_id
  where m.auth_user_id = auth.uid() limit 1
$$;

create function public.team_of(p_member uuid) returns text
language sql stable security definer set search_path = '' as $$
  select team_id from public.members where id = p_member
$$;

-- ---------------------------------------------------------------------
-- Seguridad por filas: el administrador ve todo, el líder solo su equipo.
-- Quien no inicia sesión (portal) no puede leer ninguna tabla directamente.
-- ---------------------------------------------------------------------
alter table public.teams        enable row level security;
alter table public.members      enable row level security;
alter table public.member_pins  enable row level security;   -- sin políticas: inaccesible
alter table public.outings      enable row level security;
alter table public.activities   enable row level security;
alter table public.souls        enable row level security;
alter table public.followups    enable row level security;
alter table public.testimonies  enable row level security;

create policy teams_read   on public.teams for select to authenticated using (true);
create policy teams_admin  on public.teams for all    to authenticated using (public.is_admin()) with check (public.is_admin());

create policy members_read  on public.members for select to authenticated
  using (public.is_admin() or team_id = public.my_led_team() or auth_user_id = auth.uid());
create policy members_admin on public.members for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy outings_read  on public.outings for select to authenticated using (true);
create policy outings_admin on public.outings for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy activities_read  on public.activities for select to authenticated using (true);
create policy activities_admin on public.activities for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy souls_read  on public.souls for select to authenticated
  using (public.is_admin() or public.team_of(owner_id) = public.my_led_team());
create policy souls_admin on public.souls for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy followups_read on public.followups for select to authenticated
  using (exists (select 1 from public.souls s where s.id = soul_id));
create policy followups_admin on public.followups for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy testimonies_read on public.testimonies for select to authenticated
  using (exists (select 1 from public.souls s where s.id = soul_id));
create policy testimonies_admin on public.testimonies for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------
-- PIN: verificación con bloqueo (5 fallos = 15 minutos). Uso interno.
-- ---------------------------------------------------------------------
create function public.check_pin(p_member uuid, p_pin text) returns text
language plpgsql security definer set search_path = '' as $$
declare r public.member_pins%rowtype;
begin
  select * into r from public.member_pins where member_id = p_member;
  if not found then return 'nopin'; end if;
  if r.locked_until is not null and r.locked_until > now() then return 'locked'; end if;
  if r.pin_hash = extensions.crypt(coalesce(p_pin, ''), r.pin_hash) then
    update public.member_pins set failures = 0, locked_until = null where member_id = p_member;
    return 'ok';
  end if;
  update public.member_pins
     set failures     = case when failures + 1 >= 5 then 0 else failures + 1 end,
         locked_until = case when failures + 1 >= 5 then now() + interval '15 minutes' else null end
   where member_id = p_member;
  return 'bad';
end $$;

-- ---------------------------------------------------------------------
-- PORTAL DEL EVANGELISTA (sin iniciar sesión). Solo estas funciones están abiertas.
-- ---------------------------------------------------------------------
create function public.portal_teams() returns table(id text)
language sql stable security definer set search_path = '' as $$
  select t.id from public.teams t order by t.id
$$;

create function public.portal_members(p_team text) returns table(id uuid, full_name text)
language sql stable security definer set search_path = '' as $$
  select m.id, m.full_name from public.members m where m.team_id = p_team order by m.full_name
$$;

create function public.portal_outings() returns table(id uuid, outing_date date, outing_time time, place text)
language sql stable security definer set search_path = '' as $$
  select o.id, o.outing_date, o.outing_time, o.place from public.outings o
  where o.outing_date >= public.today_rd() order by o.outing_date, o.outing_time
$$;

create function public.portal_activities() returns table(id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select a.id, a.name from public.activities a where a.active order by a.name
$$;

-- Aviso de alma repetida (por teléfono)
create function public.portal_check_phone(p_phone text)
returns table(registered_on date, owner_name text, team_id text)
language sql stable security definer set search_path = '' as $$
  select s.evangelized_on, m.full_name, m.team_id
  from public.souls s join public.members m on m.id = s.owner_id
  where length(regexp_replace(p_phone, '\D', '', 'g')) >= 10
    and s.phone_key = right(regexp_replace(p_phone, '\D', '', 'g'), 10)
  order by s.evangelized_on desc limit 1
$$;

-- Registrar nueva alma (con testimonio opcional). No pide PIN, como se definió.
create function public.portal_register_soul(
  p_member uuid, p_name text, p_phone text, p_email text, p_address text,
  p_place text, p_outing uuid, p_confessed boolean,
  p_testimony_type text default null, p_testimony text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not exists (select 1 from public.members where id = p_member) then
    return jsonb_build_object('status', 'invalid', 'detail', 'evangelista no encontrado');
  end if;
  if length(trim(coalesce(p_name, ''))) = 0 or length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) < 10 then
    return jsonb_build_object('status', 'invalid', 'detail', 'nombre o teléfono incompletos');
  end if;
  if p_testimony_type is not null and length(trim(coalesce(p_testimony, ''))) = 0 then
    return jsonb_build_object('status', 'invalid', 'detail', 'falta describir el testimonio');
  end if;

  insert into public.souls(full_name, phone, email, address, owner_id, outing_id, place, confessed)
  values (trim(p_name), p_phone, nullif(trim(p_email), ''), nullif(trim(p_address), ''),
          p_member, p_outing, coalesce(nullif(trim(p_place), ''), 'Sin lugar'), coalesce(p_confessed, false))
  returning id into v_id;

  insert into public.followups(soul_id, member_id, kind, comment)
  values (v_id, p_member, 'registro', 'Registrada en el evangelismo');

  if p_testimony_type is not null then
    insert into public.testimonies(soul_id, member_id, type, body) values (v_id, p_member, p_testimony_type, trim(p_testimony));
  end if;
  return jsonb_build_object('status', 'ok', 'soul_id', v_id);
end $$;

-- Mis almas (requiere PIN). Devuelve estado: ok | bad | locked | nopin
create function public.portal_my_souls(p_member uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_status text := public.check_pin(p_member, p_pin);
begin
  if v_status <> 'ok' then return jsonb_build_object('status', v_status); end if;
  return jsonb_build_object('status', 'ok', 'souls', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id, 'full_name', s.full_name, 'phone', s.phone, 'email', s.email, 'address', s.address,
      'place', s.place, 'evangelized_on', s.evangelized_on, 'level', s.level, 'current_step', s.current_step,
      'steps', coalesce((select jsonb_agg(f.step order by f.occurred_on) from public.followups f where f.soul_id = s.id and f.kind = 'paso'), '[]'::jsonb),
      'confirmed_for', s.confirmed_for,
      'confirmed_activity', (select a.name from public.activities a where a.id = s.confirmed_activity_id)
    ) order by s.full_name)
    from public.souls s where s.owner_id = p_member
  ), '[]'::jsonb));
end $$;

-- Historial y testimonios de una de mis almas (requiere PIN)
create function public.portal_soul_detail(p_member uuid, p_pin text, p_soul uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_status text := public.check_pin(p_member, p_pin);
begin
  if v_status <> 'ok' then return jsonb_build_object('status', v_status); end if;
  if not exists (select 1 from public.souls where id = p_soul and owner_id = p_member) then
    return jsonb_build_object('status', 'not_yours');
  end if;
  return jsonb_build_object('status', 'ok',
    'history', coalesce((select jsonb_agg(jsonb_build_object('date', f.occurred_on, 'kind', f.kind, 'comment', f.comment,
        'confirmed', f.confirmed, 'planned_for', f.planned_for, 'step', f.step,
        'activity', (select a.name from public.activities a where a.id = f.activity_id)) order by f.occurred_on, f.created_at)
      from public.followups f where f.soul_id = p_soul), '[]'::jsonb),
    'testimonies', coalesce((select jsonb_agg(jsonb_build_object('date', t.created_on, 'type', t.type, 'body', t.body) order by t.created_on)
      from public.testimonies t where t.soul_id = p_soul), '[]'::jsonb));
end $$;

-- Actualizar seguimiento (requiere PIN): llamada | whatsapp | visita | paso
create function public.portal_add_followup(
  p_member uuid, p_pin text, p_soul uuid, p_kind text,
  p_comment text default null, p_confirmed boolean default null,
  p_activity uuid default null, p_date date default null, p_step text default null,
  p_testimony_type text default null, p_testimony text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_status text := public.check_pin(p_member, p_pin);
begin
  if v_status <> 'ok' then return jsonb_build_object('status', v_status); end if;
  if not exists (select 1 from public.souls where id = p_soul and owner_id = p_member) then
    return jsonb_build_object('status', 'not_yours');
  end if;
  if p_testimony_type is not null and length(trim(coalesce(p_testimony, ''))) = 0 then
    return jsonb_build_object('status', 'invalid', 'detail', 'falta describir el testimonio');
  end if;

  if p_kind in ('llamada', 'whatsapp') then
    if p_confirmed is null then return jsonb_build_object('status', 'invalid', 'detail', 'indica si confirmó la visita'); end if;
    if p_confirmed and (p_activity is null or p_date is null) then
      return jsonb_build_object('status', 'invalid', 'detail', 'falta el servicio o la fecha');
    end if;
    insert into public.followups(soul_id, member_id, kind, comment, confirmed, activity_id, planned_for)
    values (p_soul, p_member, p_kind, p_comment, p_confirmed, case when p_confirmed then p_activity end, case when p_confirmed then p_date end);
    update public.souls set
      level = greatest(level, case when p_confirmed then 2 else 1 end),
      confirmed_activity_id = case when p_confirmed then p_activity end,
      confirmed_for         = case when p_confirmed then p_date end
    where id = p_soul;

  elsif p_kind = 'visita' then
    if p_date is null then return jsonb_build_object('status', 'invalid', 'detail', 'falta la fecha de la visita'); end if;
    insert into public.followups(soul_id, member_id, kind, comment, activity_id, occurred_on)
    values (p_soul, p_member, 'visita', p_comment, p_activity, p_date);
    update public.souls set level = greatest(level, 3), confirmed_activity_id = null, confirmed_for = null where id = p_soul;

  elsif p_kind = 'paso' then
    if p_step is null then return jsonb_build_object('status', 'invalid', 'detail', 'elige el paso'); end if;
    if exists (select 1 from public.followups where soul_id = p_soul and kind = 'paso' and step = p_step) then
      return jsonb_build_object('status', 'step_repeated', 'step', p_step);   -- "Esta alma ya se bautizó"
    end if;
    insert into public.followups(soul_id, member_id, kind, comment, step) values (p_soul, p_member, 'paso', p_comment, p_step);
    update public.souls set level = greatest(level, 4), current_step = p_step where id = p_soul;

  else
    return jsonb_build_object('status', 'invalid', 'detail', 'tipo de seguimiento desconocido');
  end if;

  if p_testimony_type is not null then
    insert into public.testimonies(soul_id, member_id, type, body) values (p_soul, p_member, p_testimony_type, trim(p_testimony));
  end if;
  return jsonb_build_object('status', 'ok');
end $$;

-- ---------------------------------------------------------------------
-- ADMINISTRADOR Y LÍDERES (con sesión de Supabase Auth)
-- ---------------------------------------------------------------------
create function public.admin_set_pin(p_member uuid, p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Solo el administrador puede asignar PIN'; end if;
  if p_pin !~ '^\d{4}$' then raise exception 'El PIN debe tener 4 dígitos'; end if;
  insert into public.member_pins(member_id, pin_hash) values (p_member, extensions.crypt(p_pin, extensions.gen_salt('bf')))
  on conflict (member_id) do update set pin_hash = excluded.pin_hash, failures = 0, locked_until = null;
end $$;

-- Enlaza un usuario creado en Authentication → Users con un integrante (para líderes y admin)
create function public.admin_link_auth_user(p_member uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  if not public.is_admin() then raise exception 'Solo el administrador puede enlazar usuarios'; end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then raise exception 'No existe un usuario con ese correo. Créalo primero en Authentication → Users'; end if;
  update public.members set auth_user_id = v_user, updated_at = now() where id = p_member;
end $$;

-- Reasignar un alma a otro integrante. Admin: cualquiera. Líder: solo dentro de su equipo.
create function public.reassign_soul(p_soul uuid, p_new_owner uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old uuid; v_old_name text; v_new_name text;
begin
  select owner_id into v_old from public.souls where id = p_soul;
  if v_old is null then raise exception 'Alma no encontrada'; end if;
  if not public.is_admin() then
    if public.my_led_team() is null
       or public.team_of(v_old) is distinct from public.my_led_team()
       or public.team_of(p_new_owner) is distinct from public.my_led_team() then
      raise exception 'Solo puedes reasignar almas entre integrantes de tu equipo';
    end if;
  end if;
  select full_name into v_old_name from public.members where id = v_old;
  select full_name into v_new_name from public.members where id = p_new_owner;
  update public.souls set owner_id = p_new_owner where id = p_soul;
  insert into public.followups(soul_id, kind, comment) values (p_soul, 'reasignacion', 'Reasignada de ' || v_old_name || ' a ' || v_new_name);
end $$;

-- Métricas por evangelista en un periodo (90 = últimos 3 meses). Respeta la seguridad:
-- el líder solo recibe a su equipo, el admin recibe todos.
--   Contacto    = contacted ÷ souls
--   Conexión    = visited   ÷ contacted
--   Afirmación  = aff_done  ÷ aff_base   (almas que visitaron hace más de 30 días)
create function public.member_metrics(p_days int default 90)
returns table(member_id uuid, full_name text, team_id text, souls int, contacted int, visited int, aff_base int, aff_done int)
language sql stable security invoker set search_path = '' as $$
  select m.id, m.full_name, m.team_id,
         count(s.id)::int,
         count(s.id) filter (where s.level >= 1)::int,
         count(s.id) filter (where s.level >= 3)::int,
         count(s.id) filter (where s.level >= 3 and coalesce(v.first_visit, s.evangelized_on) < public.today_rd() - 30)::int,
         count(s.id) filter (where s.level >= 4 and coalesce(v.first_visit, s.evangelized_on) < public.today_rd() - 30)::int
  from public.members m
  left join public.souls s on s.owner_id = m.id and s.evangelized_on >= public.today_rd() - p_days
  left join lateral (select min(f.occurred_on) as first_visit from public.followups f
                     where f.soul_id = s.id and f.kind = 'visita') v on true
  group by m.id, m.full_name, m.team_id
$$;

-- Resumen por evangelismo (fecha + lugar): datos tomados, confesaron, con testimonio.
-- Los nombres y testimonios se consultan aparte desde souls y testimonies.
create function public.evangelism_summary()
returns table(evangelized_on date, place text, taken int, confessed int, with_testimony int)
language sql stable security invoker set search_path = '' as $$
  select s.evangelized_on, s.place, count(*)::int,
         count(*) filter (where s.confessed)::int,
         count(*) filter (where exists (select 1 from public.testimonies t where t.soul_id = s.id))::int
  from public.souls s group by s.evangelized_on, s.place order by s.evangelized_on desc
$$;

-- Almas confirmadas para próximos servicios/actividades
create view public.v_confirmed with (security_invoker = true) as
  select s.id as soul_id, s.full_name, s.phone, m.full_name as owner_name, m.team_id,
         a.name as activity, s.confirmed_for
  from public.souls s
  join public.members m on m.id = s.owner_id
  left join public.activities a on a.id = s.confirmed_activity_id
  where s.confirmed_for >= public.today_rd();

-- ---------------------------------------------------------------------
-- Permisos: qué puede ejecutar cada quien
-- ---------------------------------------------------------------------
grant execute on function
  public.portal_teams(), public.portal_members(text), public.portal_outings(), public.portal_activities(),
  public.portal_check_phone(text),
  public.portal_register_soul(uuid, text, text, text, text, text, uuid, boolean, text, text),
  public.portal_my_souls(uuid, text), public.portal_soul_detail(uuid, text, uuid),
  public.portal_add_followup(uuid, text, uuid, text, text, boolean, uuid, date, text, text, text)
  to anon, authenticated;

grant execute on function
  public.today_rd(), public.is_admin(), public.my_led_team(), public.team_of(uuid),
  public.admin_set_pin(uuid, text), public.admin_link_auth_user(uuid, text),
  public.reassign_soul(uuid, uuid), public.member_metrics(int), public.evangelism_summary()
  to authenticated;
grant execute on function public.today_rd() to anon;   -- los valores por defecto de las tablas lo usan

grant select on public.v_confirmed to authenticated;

-- =====================================================================
-- DESPUÉS DE CORRER ESTO (una sola vez), crea al primer administrador:
--   1) Authentication → Users → Add user (tu correo y contraseña)
--   2) Corre esto con tu nombre y tu correo:
--
--   insert into public.members(full_name, role, auth_user_id)
--   values ('TU NOMBRE COMPLETO', 'admin', (select id from auth.users where email = 'tucorreo@ejemplo.com'));
-- =====================================================================
