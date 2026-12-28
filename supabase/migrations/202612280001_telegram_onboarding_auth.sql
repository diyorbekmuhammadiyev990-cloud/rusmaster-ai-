alter table public.profiles
  add column if not exists learning_goal text,
  add column if not exists current_level text,
  add column if not exists daily_minutes smallint,
  add column if not exists privacy_accepted_at timestamptz;

alter table public.profiles
  drop constraint if exists profiles_learning_goal_check,
  add constraint profiles_learning_goal_check
    check (learning_goal is null or learning_goal in ('work','study','travel','communication')),
  drop constraint if exists profiles_current_level_check,
  add constraint profiles_current_level_check
    check (current_level is null or current_level in ('unknown','A1','A2','B1','B2','C1')),
  drop constraint if exists profiles_daily_minutes_check,
  add constraint profiles_daily_minutes_check
    check (daily_minutes is null or daily_minutes in (5,10,15));

alter table public.telegram_bot_users
  add column if not exists shared_phone text,
  add column if not exists contact_shared_at timestamptz;

create unique index if not exists telegram_bot_users_app_user_id_unique
  on public.telegram_bot_users(app_user_id)
  where app_user_id is not null;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_goal text;
  v_level text;
  v_minutes smallint;
  v_privacy_at timestamptz;
begin
  v_goal := case when new.raw_user_meta_data->>'learning_goal' in ('work','study','travel','communication')
    then new.raw_user_meta_data->>'learning_goal' else null end;
  v_level := case when new.raw_user_meta_data->>'current_level' in ('unknown','A1','A2','B1','B2','C1')
    then new.raw_user_meta_data->>'current_level' else null end;
  v_minutes := case when new.raw_user_meta_data->>'daily_minutes' in ('5','10','15')
    then (new.raw_user_meta_data->>'daily_minutes')::smallint else null end;
  v_privacy_at := case when new.raw_user_meta_data->>'privacy_accepted' = 'true'
    then now() else null end;

  insert into public.profiles (
    id, display_name, role, phone,
    learning_goal, current_level, daily_minutes, privacy_accepted_at
  )
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(coalesce(new.email, ''), '@', 1)),
    'learner',
    nullif(trim(new.raw_user_meta_data->>'phone'), ''),
    v_goal, v_level, v_minutes, v_privacy_at
  )
  on conflict (id) do update
    set display_name = coalesce(nullif(trim(excluded.display_name), ''), profiles.display_name),
        phone = coalesce(nullif(trim(excluded.phone), ''), profiles.phone),
        learning_goal = coalesce(excluded.learning_goal, profiles.learning_goal),
        current_level = coalesce(excluded.current_level, profiles.current_level),
        daily_minutes = coalesce(excluded.daily_minutes, profiles.daily_minutes),
        privacy_accepted_at = coalesce(excluded.privacy_accepted_at, profiles.privacy_accepted_at);

  return new;
end;
$function$;

create or replace function public.rm_find_profile_by_phone(p_phone text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_phone text;
  v_ids uuid[];
begin
  v_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  if v_phone = '' then
    return null;
  end if;
  if length(v_phone) = 9 then
    v_phone := '998' || v_phone;
  end if;

  select array_agg(p.id order by p.created_at nulls first)
    into v_ids
  from public.profiles p
  where case
    when length(regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g')) = 9
      then '998' || regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g')
    else regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g')
  end = v_phone;

  if coalesce(array_length(v_ids, 1), 0) > 1 then
    raise exception 'PHONE_NOT_UNIQUE';
  end if;

  return v_ids[1];
end;
$function$;

create or replace function public.rm_find_telegram_auth_user(p_telegram_user_id bigint)
returns uuid
language sql
security definer
set search_path = ''
as $function$
  select u.id
  from auth.users u
  where u.email = ('tg-' || p_telegram_user_id::text || '@accounts.ruszabon.app')
  limit 1;
$function$;

revoke all on function public.rm_find_profile_by_phone(text) from public, anon, authenticated;
grant execute on function public.rm_find_profile_by_phone(text) to service_role;
revoke all on function public.rm_find_telegram_auth_user(bigint) from public, anon, authenticated;
grant execute on function public.rm_find_telegram_auth_user(bigint) to service_role;
