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
  on conflict (id) do update
  set role = case
    when lower(new.email) = 'itamar.zernitsky@gmail.com' then 'admin'
    else public.profiles.role
  end;

  return new;
end;
$$;

update public.profiles
set role = 'admin'
where public.is_manager_account(id);

update public.profiles
set role = 'user'
where role = 'admin'
  and not public.is_manager_account(id);

