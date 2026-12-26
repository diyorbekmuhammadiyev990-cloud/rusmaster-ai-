-- Ruszabon AI suhbatdosh v2 — additive migration; existing learning and XP data is preserved.
begin;

alter table public.speaking_student_memory
  add column if not exists character_mode text not null default 'gentle',
  add column if not exists placement_completed boolean not null default false,
  add column if not exists placement_attempts smallint not null default 0,
  add column if not exists consecutive_successes smallint not null default 0,
  add column if not exists tone_softened boolean not null default false;
alter table public.speaking_student_memory drop constraint if exists speaking_student_memory_character_mode_check;
alter table public.speaking_student_memory add constraint speaking_student_memory_character_mode_check check(character_mode in ('gentle','funny','strict'));
alter table public.speaking_student_memory drop constraint if exists speaking_student_memory_placement_attempts_check;
alter table public.speaking_student_memory add constraint speaking_student_memory_placement_attempts_check check(placement_attempts between 0 and 20);
alter table public.speaking_student_memory drop constraint if exists speaking_student_memory_consecutive_successes_check;
alter table public.speaking_student_memory add constraint speaking_student_memory_consecutive_successes_check check(consecutive_successes between 0 and 20);

update public.speaking_session_reports set coaching_mode='gentle' where coaching_mode='soft';
alter table public.speaking_session_reports drop constraint if exists speaking_session_reports_coaching_mode_check;
alter table public.speaking_session_reports add constraint speaking_session_reports_coaching_mode_check check(coaching_mode in ('gentle','funny','strict'));
alter table public.speaking_session_reports add column if not exists vocabulary_score smallint;
alter table public.speaking_session_reports drop constraint if exists speaking_session_reports_vocabulary_score_check;
alter table public.speaking_session_reports add constraint speaking_session_reports_vocabulary_score_check check(vocabulary_score is null or vocabulary_score between 0 and 100);
alter table public.speaking_session_reports alter column coaching_mode set default 'gentle', alter column humor_enabled set default false;

create table if not exists public.speaking_tutor_sessions (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 character_mode text not null default 'gentle' check(character_mode in ('gentle','funny','strict')),
 level text not null default 'A1' check(level in ('A1','A2','B1','B2','C1')),
 session_type text not null default 'conversation' check(session_type in ('conversation','placement','roleplay','review')),
 scenario_key text, status text not null default 'active' check(status in ('active','completed','abandoned')),
 started_at timestamptz not null default now(), ended_at timestamptz, summary_uz text,
 scores jsonb not null default '{}'::jsonb, xp_awarded integer not null default 0 check(xp_awarded>=0),
 created_at timestamptz not null default now()
);
create table if not exists public.speaking_tutor_messages (
 id uuid primary key default gen_random_uuid(), session_id uuid not null references public.speaking_tutor_sessions(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade, role text not null check(role in ('user','assistant','system')),
 content text not null, message_kind text not null default 'conversation' check(message_kind in ('conversation','question','correction','hint','system')),
 analysis jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create table if not exists public.speaking_question_history (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 session_id uuid references public.speaking_tutor_sessions(id) on delete set null, question_text text not null,
 normalized_question text not null, topic text not null default 'general',
 level text not null default 'A1' check(level in ('A1','A2','B1','B2','C1')),
 question_type text not null default 'conversation' check(question_type in ('placement','conversation','roleplay','follow_up')),
 asked_at timestamptz not null default now(), constraint speaking_question_history_user_question_unique unique(user_id,normalized_question)
);
create index if not exists speaking_tutor_sessions_user_started_idx on public.speaking_tutor_sessions(user_id,started_at desc);
create index if not exists speaking_tutor_messages_session_created_idx on public.speaking_tutor_messages(session_id,created_at);
create index if not exists speaking_question_history_user_asked_idx on public.speaking_question_history(user_id,asked_at desc);

create table if not exists public.speaking_question_bank (
 id uuid primary key default gen_random_uuid(), question_key text not null unique, topic text not null,
 level text not null check(level in ('A1','A2','B1','B2','C1')),
 question_type text not null default 'conversation' check(question_type in ('placement','conversation','roleplay')),
 scenario_key text, question_ru text not null, learning_goal_uz text not null default '',
 is_active boolean not null default true, created_at timestamptz not null default now()
);
create index if not exists speaking_question_bank_level_topic_idx on public.speaking_question_bank(level,topic) where is_active=true;

create table if not exists public.speaking_daily_tasks (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 task_date date not null default (now() at time zone 'Asia/Tashkent')::date, task_key text not null,
 title_uz text not null, description_uz text not null default '', target_count integer not null default 1 check(target_count>0),
 progress integer not null default 0 check(progress>=0), xp_reward integer not null default 10 check(xp_reward>=0),
 completed_at timestamptz, created_at timestamptz not null default now(),
 constraint speaking_daily_tasks_user_date_key unique(user_id,task_date,task_key)
);
create index if not exists speaking_daily_tasks_user_date_idx on public.speaking_daily_tasks(user_id,task_date desc);

alter table public.speaking_tutor_sessions enable row level security;
alter table public.speaking_tutor_messages enable row level security;
alter table public.speaking_question_history enable row level security;
alter table public.speaking_question_bank enable row level security;
alter table public.speaking_daily_tasks enable row level security;

drop policy if exists "Users read own tutor sessions" on public.speaking_tutor_sessions;
create policy "Users read own tutor sessions" on public.speaking_tutor_sessions for select to authenticated using((select auth.uid())=user_id);
drop policy if exists "Users insert own tutor sessions" on public.speaking_tutor_sessions;
create policy "Users insert own tutor sessions" on public.speaking_tutor_sessions for insert to authenticated with check((select auth.uid())=user_id);
drop policy if exists "Users update own tutor sessions" on public.speaking_tutor_sessions;
create policy "Users update own tutor sessions" on public.speaking_tutor_sessions for update to authenticated using((select auth.uid())=user_id) with check((select auth.uid())=user_id);

drop policy if exists "Users read own tutor messages" on public.speaking_tutor_messages;
create policy "Users read own tutor messages" on public.speaking_tutor_messages for select to authenticated using((select auth.uid())=user_id);
drop policy if exists "Users insert own tutor messages" on public.speaking_tutor_messages;
create policy "Users insert own tutor messages" on public.speaking_tutor_messages for insert to authenticated with check((select auth.uid())=user_id);

drop policy if exists "Users read own question history" on public.speaking_question_history;
create policy "Users read own question history" on public.speaking_question_history for select to authenticated using((select auth.uid())=user_id);
drop policy if exists "Users insert own question history" on public.speaking_question_history;
create policy "Users insert own question history" on public.speaking_question_history for insert to authenticated with check((select auth.uid())=user_id);

drop policy if exists "Authenticated users read active speaking questions" on public.speaking_question_bank;
create policy "Authenticated users read active speaking questions" on public.speaking_question_bank for select to authenticated using(is_active=true);

drop policy if exists "Users read own speaking daily tasks" on public.speaking_daily_tasks;
create policy "Users read own speaking daily tasks" on public.speaking_daily_tasks for select to authenticated using((select auth.uid())=user_id);
drop policy if exists "Users update own speaking daily tasks" on public.speaking_daily_tasks;

revoke all on public.speaking_tutor_sessions,public.speaking_tutor_messages,public.speaking_question_history,public.speaking_daily_tasks,public.speaking_question_bank from anon;
grant select,insert,update on public.speaking_tutor_sessions to authenticated;
grant select,insert on public.speaking_tutor_messages to authenticated;
grant select,insert on public.speaking_question_history to authenticated;
grant select on public.speaking_question_bank to authenticated;
revoke update on public.speaking_daily_tasks from authenticated;
grant select on public.speaking_daily_tasks to authenticated;

insert into public.speaking_question_bank(question_key,topic,level,question_type,scenario_key,question_ru,learning_goal_uz) values
('place_a1_name','introduction','A1','placement',null,'Как тебя зовут?','O‘zini tanishtirish'),
('place_a1_city','introduction','A1','placement',null,'В каком городе ты живёшь?','Yashash joyini aytish'),
('place_a2_daily','daily_life','A2','placement',null,'Что ты обычно делаешь утром перед учёбой или работой?','Kundalik odatlar'),
('place_b1_past','experience','B1','placement',null,'Расскажи о событии, которое недавно произошло и запомнилось тебе.','O‘tgan zamon va hikoya qilish'),
('place_b2_opinion','opinions','B2','placement',null,'Как ты считаешь, что важнее для успеха: талант или дисциплина? Почему?','Fikr bildirish va asoslash'),
('place_c1_abstract','society','C1','placement',null,'Какие изменения в современном обществе ты считаешь наиболее значимыми и почему?','Murakkab fikrni asoslash'),
('family_a1','family','A1','conversation',null,'Сколько человек в твоей семье?','Oila haqida sodda gaplar'),
('work_a2','work','A2','conversation',null,'Кем ты хочешь работать в будущем и почему?','Kasb va sabab'),
('market_a2','shopping','A2','conversation',null,'Что ты обычно покупаешь на рынке?','Xarid va miqdor'),
('travel_b1','travel','B1','conversation',null,'Расскажи о поездке, которая тебе особенно понравилась.','Safar haqida o‘tgan zamonda gapirish'),
('doctor_a2','health','A2','roleplay','doctor','Здравствуйте. Что вас беспокоит?','Shifokor qabulida muammo aytish'),
('taxi_a1','transport','A1','roleplay','taxi','Здравствуйте! Куда вас отвезти?','Taksida manzil aytish'),
('cafe_a1','food','A1','roleplay','cafe','Добрый день! Что будете заказывать?','Kafeda buyurtma berish'),
('job_interview_b1','career','B1','roleplay','job_interview','Расскажите немного о себе и своём опыте.','Ish intervyusida tanishtirish'),
('travel_hotel_b1','travel','B1','roleplay','hotel','Добрый вечер! У вас забронирован номер?','Mehmonxonada muloqot')
on conflict(question_key) do update set topic=excluded.topic,level=excluded.level,question_type=excluded.question_type,scenario_key=excluded.scenario_key,question_ru=excluded.question_ru,learning_goal_uz=excluded.learning_goal_uz,is_active=true;

create or replace function public.rm_get_speaking_daily_task()
returns setof public.speaking_daily_tasks language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_today date:=(now() at time zone 'Asia/Tashkent')::date;
begin
 if v_user is null then raise exception 'Kunlik vazifani ko‘rish uchun tizimga kiring.' using errcode='42501'; end if;
 insert into public.speaking_daily_tasks(user_id,task_date,task_key,title_uz,description_uz,target_count,progress,xp_reward)
 values(v_user,v_today,'speaking_5_turns','Bugungi suhbat','Kamida 5 marta rus tilida javob bering.',5,0,15)
 on conflict(user_id,task_date,task_key) do nothing;
 return query select * from public.speaking_daily_tasks where user_id=v_user and task_date=v_today and task_key='speaking_5_turns' limit 1;
end; $$;
revoke all on function public.rm_get_speaking_daily_task() from public,anon;
grant execute on function public.rm_get_speaking_daily_task() to authenticated;

create or replace function public.rm_award_speaking_xp(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 v_user uuid:=auth.uid(); v_session public.speaking_tutor_sessions%rowtype; v_turns integer:=0;
 v_duration integer:=0; v_session_xp integer:=0; v_task_xp integer:=0; v_event_id uuid;
 v_task public.speaking_daily_tasks%rowtype; v_today date:=(now() at time zone 'Asia/Tashkent')::date;
begin
 if v_user is null then raise exception 'XP olish uchun tizimga kiring.' using errcode='42501'; end if;
 select * into v_session from public.speaking_tutor_sessions where id=p_session_id and user_id=v_user for update;
 if not found or v_session.status<>'completed' then raise exception 'Yakunlangan o‘zingizning suhbat sessiyangiz topilmadi.' using errcode='42501'; end if;
 select count(*)::integer into v_turns from public.speaking_tutor_messages where session_id=p_session_id and user_id=v_user and role='user';
 v_duration:=greatest(0,extract(epoch from(coalesce(v_session.ended_at,now())-v_session.started_at))::integer);
 if v_duration<30 or v_turns<2 then return jsonb_build_object('xp_awarded',0,'task_progress',null,'reason','Mashg‘ulot kamida 30 soniya va 2 ta javobdan iborat bo‘lishi kerak.'); end if;
 v_session_xp:=least(20,8+v_turns);
 insert into public.xp_transactions(user_id,event_key,event_type,source_id,xp_amount) values(v_user,'speaking-session:'||p_session_id::text,'speaking_session_completed',p_session_id::text,v_session_xp)
 on conflict(user_id,event_key) do nothing returning id into v_event_id;
 if v_event_id is null then return jsonb_build_object('xp_awarded',0,'already_awarded',true); end if;
 insert into public.user_xp(user_id,total_xp,updated_at) values(v_user,v_session_xp,now())
 on conflict(user_id) do update set total_xp=public.user_xp.total_xp+excluded.total_xp,updated_at=now();
 insert into public.speaking_daily_tasks(user_id,task_date,task_key,title_uz,description_uz,target_count,progress,xp_reward)
 values(v_user,v_today,'speaking_5_turns','Bugungi suhbat','Kamida 5 marta rus tilida javob bering.',5,0,15)
 on conflict(user_id,task_date,task_key) do nothing;
 select * into v_task from public.speaking_daily_tasks where user_id=v_user and task_date=v_today and task_key='speaking_5_turns' for update;
 if v_task.completed_at is null then
  update public.speaking_daily_tasks set progress=least(target_count,progress+v_turns),
   completed_at=case when least(target_count,progress+v_turns)>=target_count then now() else null end
   where id=v_task.id returning * into v_task;
  if v_task.completed_at is not null then
   insert into public.xp_transactions(user_id,event_key,event_type,source_id,xp_amount)
   values(v_user,'speaking-daily-task:'||v_today::text||':five-turns','speaking_daily_task_completed',v_task.id::text,v_task.xp_reward)
   on conflict(user_id,event_key) do nothing returning id into v_event_id;
   if v_event_id is not null then
    v_task_xp:=v_task.xp_reward;
    insert into public.user_xp(user_id,total_xp,updated_at) values(v_user,v_task_xp,now())
    on conflict(user_id) do update set total_xp=public.user_xp.total_xp+excluded.total_xp,updated_at=now();
   end if;
  end if;
 end if;
 update public.speaking_tutor_sessions set xp_awarded=v_session_xp+v_task_xp where id=p_session_id and user_id=v_user;
 return jsonb_build_object('xp_awarded',v_session_xp+v_task_xp,'session_xp',v_session_xp,'task_xp',v_task_xp,'task_progress',v_task.progress,'task_target',v_task.target_count,'task_completed',v_task.completed_at is not null);
end; $$;
revoke all on function public.rm_award_speaking_xp(uuid) from public,anon;
grant execute on function public.rm_award_speaking_xp(uuid) to authenticated;

comment on table public.speaking_question_history is 'Per-user record of AI tutor questions; normalized_question uniqueness prevents exact repeats.';
comment on table public.speaking_tutor_sessions is 'Persistent AI speaking practice sessions, placement checks and roleplays.';
comment on table public.speaking_tutor_messages is 'Per-session transcript and correction history for the authenticated student.';


-- Harden XP integrity: clients cannot forge session timestamps or edit daily-task rewards.
create or replace function public.rm_guard_speaking_session()
returns trigger language plpgsql set search_path=''
as $
begin
 if tg_op='INSERT' then
  new.started_at:=now(); new.created_at:=now(); new.ended_at:=null; new.xp_awarded:=0; new.status:='active';
  return new;
 end if;
 if new.user_id is distinct from old.user_id then raise exception 'Suhbat egasini o‘zgartirib bo‘lmaydi.' using errcode='42501'; end if;
 new.started_at:=old.started_at; new.created_at:=old.created_at; new.xp_awarded:=old.xp_awarded;
 if old.status='active' and new.status in ('completed','abandoned') then new.ended_at:=now();
 else new.status:=old.status; new.ended_at:=old.ended_at; end if;
 return new;
end; $;
drop trigger if exists trg_rm_guard_speaking_session on public.speaking_tutor_sessions;
create trigger trg_rm_guard_speaking_session before insert or update on public.speaking_tutor_sessions
for each row execute function public.rm_guard_speaking_session();

create or replace function public.rm_guard_speaking_message()
returns trigger language plpgsql set search_path=''
as $
begin
 if new.user_id is distinct from auth.uid() then raise exception 'Xabar faqat joriy foydalanuvchiga tegishli bo‘lishi mumkin.' using errcode='42501'; end if;
 new.created_at:=now(); return new;
end; $;
drop trigger if exists trg_rm_guard_speaking_message on public.speaking_tutor_messages;
create trigger trg_rm_guard_speaking_message before insert on public.speaking_tutor_messages
for each row execute function public.rm_guard_speaking_message();

create or replace function public.rm_award_speaking_xp(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $
declare
 v_user uuid:=auth.uid(); v_session public.speaking_tutor_sessions%rowtype; v_turns integer:=0;
 v_duration integer:=0; v_message_span integer:=0; v_session_xp integer:=0; v_task_xp integer:=0;
 v_event_id uuid; v_task public.speaking_daily_tasks%rowtype; v_today date:=(now() at time zone 'Asia/Tashkent')::date;
begin
 if v_user is null then raise exception 'XP olish uchun tizimga kiring.' using errcode='42501'; end if;
 select * into v_session from public.speaking_tutor_sessions where id=p_session_id and user_id=v_user for update;
 if not found or v_session.status<>'completed' then raise exception 'Yakunlangan o‘zingizning suhbat sessiyangiz topilmadi.' using errcode='42501'; end if;
 select count(*)::integer,greatest(0,extract(epoch from(coalesce(max(created_at),now())-coalesce(min(created_at),now())))::integer)
 into v_turns,v_message_span from public.speaking_tutor_messages where session_id=p_session_id and user_id=v_user and role='user';
 v_duration:=greatest(0,extract(epoch from(coalesce(v_session.ended_at,now())-v_session.started_at))::integer);
 if v_duration<30 or v_turns<2 or v_message_span<15 then return jsonb_build_object('xp_awarded',0,'task_progress',null,'reason','Mukofot uchun kamida 30 soniya va vaqt oralig‘i bilan 2 ta javob kerak.'); end if;
 v_session_xp:=least(20,8+v_turns);
 insert into public.xp_transactions(user_id,event_key,event_type,source_id,xp_amount)
 values(v_user,'speaking-session:'||p_session_id::text,'speaking_session_completed',p_session_id::text,v_session_xp)
 on conflict(user_id,event_key) do nothing returning id into v_event_id;
 if v_event_id is null then return jsonb_build_object('xp_awarded',0,'already_awarded',true); end if;
 insert into public.user_xp(user_id,total_xp,updated_at) values(v_user,v_session_xp,now())
 on conflict(user_id) do update set total_xp=public.user_xp.total_xp+excluded.total_xp,updated_at=now();
 insert into public.speaking_daily_tasks(user_id,task_date,task_key,title_uz,description_uz,target_count,progress,xp_reward)
 values(v_user,v_today,'speaking_5_turns','Bugungi suhbat','Kamida 5 marta rus tilida javob bering.',5,0,15)
 on conflict(user_id,task_date,task_key) do nothing;
 select * into v_task from public.speaking_daily_tasks where user_id=v_user and task_date=v_today and task_key='speaking_5_turns' for update;
 if v_task.completed_at is null then
  update public.speaking_daily_tasks set progress=least(target_count,progress+v_turns),
   completed_at=case when least(target_count,progress+v_turns)>=target_count then now() else null end
   where id=v_task.id returning * into v_task;
  if v_task.completed_at is not null then
   insert into public.xp_transactions(user_id,event_key,event_type,source_id,xp_amount)
   values(v_user,'speaking-daily-task:'||v_today::text||':five-turns','speaking_daily_task_completed',v_task.id::text,v_task.xp_reward)
   on conflict(user_id,event_key) do nothing returning id into v_event_id;
   if v_event_id is not null then
    v_task_xp:=v_task.xp_reward;
    insert into public.user_xp(user_id,total_xp,updated_at) values(v_user,v_task_xp,now())
    on conflict(user_id) do update set total_xp=public.user_xp.total_xp+excluded.total_xp,updated_at=now();
   end if;
  end if;
 end if;
 return jsonb_build_object('xp_awarded',v_session_xp+v_task_xp,'session_xp',v_session_xp,'task_xp',v_task_xp,
  'task_progress',v_task.progress,'task_target',v_task.target_count,'task_completed',v_task.completed_at is not null);
end; $;
revoke all on function public.rm_award_speaking_xp(uuid) from public,anon;
grant execute on function public.rm_award_speaking_xp(uuid) to authenticated;

commit;
