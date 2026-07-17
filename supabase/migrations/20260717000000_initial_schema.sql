create extension if not exists btree_gist;
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(trim(display_name)) between 1 and 80),
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

create or replace function public.is_manager_account(user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from auth.users
    where id = user_id
      and lower(email) = 'itamar.zernitsky@gmail.com'
  );
$$;

revoke all on function public.is_manager_account(uuid) from public;
grant execute on function public.is_manager_account(uuid) to authenticated;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_manager_account(auth.uid());
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

create or replace function public.prevent_profile_role_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.id is distinct from old.id then
    raise exception 'profile id cannot be changed';
  end if;

  if public.is_manager_account(new.id) then
    new.role := 'admin';
  elsif new.role = 'admin' then
    raise exception 'only itamar.zernitsky@gmail.com can be manager';
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_prevent_role_escalation on public.profiles;
create trigger profiles_prevent_role_escalation
before update on public.profiles
for each row execute function public.prevent_profile_role_escalation();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_name text;
begin
  requested_name := nullif(trim(new.raw_user_meta_data->>'display_name'), '');

  insert into public.profiles (id, display_name, role)
  values (
    new.id,
    coalesce(requested_name, split_part(new.email, '@', 1), 'משתמש חדש'),
    case
      when lower(new.email) = 'itamar.zernitsky@gmail.com' then 'admin'
      else 'user'
    end
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

create table if not exists public.schedule_slots (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  category text not null check (
    category in (
      'friday_hosting',
      'hospital_accompaniment',
      'random_weekday_visit'
    )
  ),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  description text not null default '' check (char_length(description) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint schedule_slot_time_order check (ends_at > starts_at),
  constraint schedule_slots_no_overlap exclude using gist (
    tstzrange(starts_at, ends_at, '[)') with &&
  )
);

create index if not exists schedule_slots_owner_id_idx on public.schedule_slots(owner_id);
create index if not exists schedule_slots_starts_at_idx on public.schedule_slots(starts_at);
create index if not exists schedule_slots_category_idx on public.schedule_slots(category);

drop trigger if exists schedule_slots_set_updated_at on public.schedule_slots;
create trigger schedule_slots_set_updated_at
before update on public.schedule_slots
for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;
alter table public.schedule_slots enable row level security;

drop policy if exists "Profiles are readable by authenticated users" on public.profiles;
create policy "Profiles are readable by authenticated users"
on public.profiles for select
to authenticated
using (true);

drop policy if exists "Users can insert their own profile" on public.profiles;
create policy "Users can insert their own profile"
on public.profiles for insert
to authenticated
with check (id = auth.uid());

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
on public.profiles for update
to authenticated
using (id = auth.uid())
with check (id = auth.uid());

drop policy if exists "Admins can update all profiles" on public.profiles;
create policy "Admins can update all profiles"
on public.profiles for update
to authenticated
using (public.is_admin())
with check (true);

drop policy if exists "Slots are readable by authenticated users" on public.schedule_slots;
create policy "Slots are readable by authenticated users"
on public.schedule_slots for select
to authenticated
using (true);

drop policy if exists "Users can create their own slots" on public.schedule_slots;
create policy "Users can create their own slots"
on public.schedule_slots for insert
to authenticated
with check (owner_id = auth.uid());

drop policy if exists "Users and admins can update slots" on public.schedule_slots;
create policy "Users and admins can update slots"
on public.schedule_slots for update
to authenticated
using (owner_id = auth.uid() or public.is_admin())
with check (owner_id = auth.uid() or public.is_admin());

drop policy if exists "Users and admins can delete slots" on public.schedule_slots;
create policy "Users and admins can delete slots"
on public.schedule_slots for delete
to authenticated
using (owner_id = auth.uid() or public.is_admin());

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'schedule_slots'
    )
  then
    execute 'alter publication supabase_realtime add table public.schedule_slots';
  end if;
end;
$$;
