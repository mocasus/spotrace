-- =========================================================================
-- SpotRace — Supabase Schema (Jalankan sekali di SQL Editor)
-- =========================================================================

create table if not exists public.rooms (
  code text primary key,
  name text not null default 'SpotRace Room',
  created_at timestamptz not null default now()
);

create table if not exists public.members (
  id text primary key,
  room_code text not null references public.rooms(code) on delete cascade,
  display_name text not null,
  is_playing boolean not null default false,
  is_online boolean not null default true,
  track_title text not null default '',
  track_artist text not null default '',
  track_album text not null default '',
  battery_pct integer not null default 100,
  battery_temp_c real not null default 30.0,
  is_charging boolean not null default false,
  minutes_today real not null default 0,
  minutes_week real not null default 0,
  minutes_total real not null default 0,
  streak_days integer not null default 0,
  today_key text not null default '',
  week_key text not null default '',
  last_heartbeat_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists members_room_code_idx on public.members (room_code);

create table if not exists public.track_logs (
  id text primary key,
  room_code text not null references public.rooms(code) on delete cascade,
  member_id text not null references public.members(id) on delete cascade,
  member_name text not null,
  track_title text not null,
  track_artist text not null default '',
  seconds_listened integer not null default 0,
  played_at_ms bigint not null,
  created_at timestamptz not null default now()
);

create index if not exists track_logs_room_played_idx on public.track_logs (room_code, played_at_ms desc);

-- RLS (Room Code casual leaderboard)
alter table public.rooms enable row level security;
alter table public.members enable row level security;
alter table public.track_logs enable row level security;

drop policy if exists "public_all_rooms" on public.rooms;
create policy "public_all_rooms" on public.rooms for all using (true) with check (true);

drop policy if exists "public_all_members" on public.members;
create policy "public_all_members" on public.members for all using (true) with check (true);

drop policy if exists "public_all_track_logs" on public.track_logs;
create policy "public_all_track_logs" on public.track_logs for all using (true) with check (true);

-- Realtime sync
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'members'
  ) then
    alter publication supabase_realtime add table public.members;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'track_logs'
  ) then
    alter publication supabase_realtime add table public.track_logs;
  end if;
end $$;
