-- =====================================================================
--  Theo AI: database setup for accounts and the creator dashboard
--  Paste this whole file into Supabase → SQL Editor → New query → Run.
--  Running it again is safe.
--
--  PRIVACY: this database stores only accounts, counts and things the
--  creator publishes. Chats, private messages and AI questions/answers
--  are never sent here: nobody (including the creator) can read them.
-- =====================================================================

-- ---------- Tables ----------
create table if not exists public.institutions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  join_code text not null unique,          -- students type this when they create an account
  created_at timestamptz not null default now()
);

create table if not exists public.admins (
  user_id uuid primary key references auth.users on delete cascade
);

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text,
  name text not null default '',
  title text not null default '',          -- Br., Fr., Sr., Dr. …
  institution_id uuid references public.institutions on delete set null,
  approved boolean not null default false,
  blocked boolean not null default false,  -- set by the creator; a blocked person cannot re-join
  app_version text,
  platform text,
  last_seen timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.usage (
  user_id uuid not null references auth.users on delete cascade,
  day date not null,
  questions int not null default 0,
  tools int not null default 0,
  primary key (user_id, day)
);

create table if not exists public.announcements (
  id bigint generated always as identity primary key,
  title text not null,
  body text not null default '',
  institution_id uuid references public.institutions on delete cascade,  -- empty = everyone
  created_at timestamptz not null default now()
);

create table if not exists public.shared_keys (
  id bigint generated always as identity primary key,
  provider text not null check (provider in ('gemini', 'groq', 'openrouter')),
  key text not null,
  model text not null default '',
  institution_id uuid references public.institutions on delete cascade,  -- empty = everyone
  note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.releases (
  id bigint generated always as identity primary key,
  version text not null,
  notes text not null default '',
  apk_url text not null default '',
  exe_url text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.materials (
  id bigint generated always as identity primary key,
  title text not null,
  description text not null default '',
  institution_id uuid references public.institutions on delete cascade,  -- empty = everyone
  path text not null unique,              -- file in the private "materials" storage bucket
  mime text not null default 'application/pdf',
  size bigint not null default 0,
  created_at timestamptz not null default now()
);

-- Church calendar: feast-day alert settings (one row for everyone, and optionally one per institution).
create table if not exists public.calendar_settings (
  id bigint generated always as identity primary key,
  institution_id uuid references public.institutions on delete cascade,  -- empty = everyone
  alerts boolean not null default true,
  level text not null default 'major' check (level in ('major', 'all')),
  rite text not null default 'both' check (rite in ('both', 'sm', 'latin')),
  unique nulls not distinct (institution_id)
);

-- Church calendar: extra days the creator adds (college feast, patron saint, ordination day...).
create table if not exists public.calendar_days (
  id bigint generated always as identity primary key,
  title text not null,
  note text not null default '',
  month int not null check (month between 1 and 12),
  day int not null check (day between 1 and 31),
  year int,                                                              -- empty = every year
  institution_id uuid references public.institutions on delete cascade,  -- empty = everyone
  created_at timestamptz not null default now()
);

alter table public.profiles add column if not exists blocked boolean not null default false;

-- ---------- Helper checks (run with owner rights, so policies don't loop) ----------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

create or replace function public.my_institution() returns uuid
language sql stable security definer set search_path = '' as $$
  select institution_id from public.profiles where id = auth.uid();
$$;

create or replace function public.is_approved() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select approved and not blocked from public.profiles where id = auth.uid()), false);
$$;

-- Something published for "everyone" or for my institution, and I am approved.
create or replace function public.can_see(inst uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() or (public.is_approved() and (inst is null or inst = public.my_institution()));
$$;

-- ---------- New account → profile ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, name, title)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data ->> 'name', ''),
          coalesce(new.raw_user_meta_data ->> 'title', ''))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- What the app may do (small, safe functions) ----------
-- My own profile with the institution name.
create or replace function public.get_me() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'id', p.id, 'email', p.email, 'name', p.name, 'title', p.title, 'approved', p.approved and not p.blocked,
    'institution', i.name, 'admin', public.is_admin())
  from public.profiles p left join public.institutions i on i.id = p.institution_id
  where p.id = auth.uid();
$$;

-- Update my name/title and tell the dashboard which app version I use. (Cannot change approval or institution.)
create or replace function public.update_me(p_name text, p_title text, p_version text, p_platform text) returns void
language sql security definer set search_path = '' as $$
  update public.profiles set
    name = coalesce(nullif(trim(p_name), ''), name),
    title = coalesce(p_title, title),
    app_version = left(p_version, 20), platform = left(p_platform, 20), last_seen = now()
  where id = auth.uid();
$$;

-- Join an institution with its code. A correct code approves the account straight away.
create or replace function public.join_institution(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare inst public.institutions;
begin
  select * into inst from public.institutions where upper(join_code) = upper(trim(p_code));
  if inst.id is null then return null; end if;
  update public.profiles set institution_id = inst.id, approved = true where id = auth.uid() and not blocked;
  if not found then return null; end if;
  return inst.name;
end $$;

-- Count questions and tool uses (numbers only, never the text).
create or replace function public.bump_usage(p_questions int, p_tools int) returns void
language sql security definer set search_path = '' as $$
  insert into public.usage (user_id, day, questions, tools)
  values (auth.uid(), current_date, greatest(0, least(p_questions, 500)), greatest(0, least(p_tools, 500)))
  on conflict (user_id, day) do update set
    questions = public.usage.questions + excluded.questions,
    tools = public.usage.tools + excluded.tools;
$$;

revoke execute on function public.get_me(), public.update_me(text, text, text, text), public.join_institution(text),
  public.bump_usage(int, int) from public, anon;
grant execute on function public.get_me(), public.update_me(text, text, text, text), public.join_institution(text),
  public.bump_usage(int, int) to authenticated;

-- ---------- Table access for the app (the row rules below still decide which rows each person sees) ----------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant select on public.releases to anon;

-- ---------- Row level security ----------
alter table public.institutions enable row level security;
alter table public.admins enable row level security;
alter table public.profiles enable row level security;
alter table public.usage enable row level security;
alter table public.announcements enable row level security;
alter table public.shared_keys enable row level security;
alter table public.releases enable row level security;
alter table public.materials enable row level security;
alter table public.calendar_settings enable row level security;
alter table public.calendar_days enable row level security;

do $$ declare t text; begin
  foreach t in array array['institutions','admins','profiles','usage','announcements','shared_keys','releases','materials','calendar_settings','calendar_days'] loop
    execute format('drop policy if exists "admin all" on public.%I', t);
    execute format('create policy "admin all" on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for select to authenticated using (id = auth.uid());
drop policy if exists "own usage" on public.usage;
create policy "own usage" on public.usage for select to authenticated using (user_id = auth.uid());
drop policy if exists "see announcements" on public.announcements;
create policy "see announcements" on public.announcements for select to authenticated using (public.can_see(institution_id));
drop policy if exists "see keys" on public.shared_keys;
create policy "see keys" on public.shared_keys for select to authenticated using (public.can_see(institution_id));
drop policy if exists "see materials" on public.materials;
create policy "see materials" on public.materials for select to authenticated using (public.can_see(institution_id));
drop policy if exists "see calendar settings" on public.calendar_settings;
create policy "see calendar settings" on public.calendar_settings for select to authenticated using (public.can_see(institution_id));
drop policy if exists "see calendar days" on public.calendar_days;
create policy "see calendar days" on public.calendar_days for select to authenticated using (public.can_see(institution_id));
drop policy if exists "see releases" on public.releases;
create policy "see releases" on public.releases for select to anon, authenticated using (true);

-- ---------- Private file storage for institution materials ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('materials', 'materials', false, 52428800)
on conflict (id) do update set public = false;

drop policy if exists "materials admin" on storage.objects;
create policy "materials admin" on storage.objects for all to authenticated
  using (bucket_id = 'materials' and public.is_admin()) with check (bucket_id = 'materials' and public.is_admin());
drop policy if exists "materials read" on storage.objects;
create policy "materials read" on storage.objects for select to authenticated
  using (bucket_id = 'materials' and exists (
    select 1 from public.materials m where m.path = storage.objects.name and public.can_see(m.institution_id)));

-- =====================================================================
--  LAST STEP (only once): make YOUR account the creator (admin).
--  1. First create your account in the Theo AI app (or on the dashboard page).
--  2. Replace YOUR-EMAIL below with that email, select the two lines, and Run.
-- =====================================================================
-- insert into public.admins select id from auth.users where email = 'YOUR-EMAIL' on conflict do nothing;
-- update public.profiles set approved = true where email = 'YOUR-EMAIL';
