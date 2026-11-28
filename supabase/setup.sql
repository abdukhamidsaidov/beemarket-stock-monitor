-- =====================================================================
-- BeeMarket Stock Monitor — схема общей базы и правила доступа (Supabase)
-- Запускается один раз: Supabase → SQL Editor → New query → вставить → Run.
-- Скрипт идемпотентный: повторный запуск ничего не ломает.
--
-- Модель доступа:
--   * свободная регистрация на сайте выключена (Authentication → Sign In / Providers);
--   * аккаунты создаёт администратор: Authentication → Users → Add user;
--   * каждый созданный аккаунт автоматически получает роль viewer (только просмотр);
--   * admin загружает данные, меняет параметры и управляет доступом;
--   * без строки в bm_members пользователь не видит НИЧЕГО, даже если сможет войти.
-- =====================================================================

-- ---------- таблицы ----------
create table if not exists public.bm_members (
  email      text primary key check (email = lower(email)),
  role       text not null default 'viewer' check (role in ('admin','viewer')),
  created_at timestamptz not null default now()
);

create table if not exists public.bm_snapshots (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  stock_date  date not null,
  uploaded_by text not null default lower(coalesce(auth.jwt() ->> 'email', '')),
  meta        jsonb not null default '{}'::jsonb,
  data        jsonb not null
);
create index if not exists bm_snapshots_created_idx on public.bm_snapshots (id desc);

create table if not exists public.bm_history (
  stock_date date primary key,
  summary    jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.bm_settings (
  id         int primary key default 1 check (id = 1),
  params     jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- ---------- роль текущего пользователя ----------
-- security definer: функция читает bm_members в обход RLS, иначе политики зациклятся
create or replace function public.bm_role()
returns text
language sql stable security definer
set search_path = ''
as $$
  select m.role from public.bm_members m
  where m.email = lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

-- ---------- RLS: включаем на всех таблицах ----------
alter table public.bm_members   enable row level security;
alter table public.bm_snapshots enable row level security;
alter table public.bm_history   enable row level security;
alter table public.bm_settings  enable row level security;

-- пересоздаём политики, чтобы повторный запуск не падал
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies
           where schemaname = 'public' and tablename in ('bm_members','bm_snapshots','bm_history','bm_settings')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- участники: каждый видит свою строку, администратор — всех и управляет списком
create policy bm_members_read  on public.bm_members for select to authenticated
  using (email = lower(coalesce(auth.jwt() ->> 'email', '')) or public.bm_role() = 'admin');
create policy bm_members_write on public.bm_members for all to authenticated
  using (public.bm_role() = 'admin') with check (public.bm_role() = 'admin');

-- снимки: читают участники, пишут и удаляют только администраторы
create policy bm_snapshots_read   on public.bm_snapshots for select to authenticated
  using (public.bm_role() in ('admin','viewer'));
create policy bm_snapshots_insert on public.bm_snapshots for insert to authenticated
  with check (public.bm_role() = 'admin');
create policy bm_snapshots_delete on public.bm_snapshots for delete to authenticated
  using (public.bm_role() = 'admin');

-- история загрузок
create policy bm_history_read  on public.bm_history for select to authenticated
  using (public.bm_role() in ('admin','viewer'));
create policy bm_history_write on public.bm_history for all to authenticated
  using (public.bm_role() = 'admin') with check (public.bm_role() = 'admin');

-- параметры расчёта
create policy bm_settings_read  on public.bm_settings for select to authenticated
  using (public.bm_role() in ('admin','viewer'));
create policy bm_settings_write on public.bm_settings for all to authenticated
  using (public.bm_role() = 'admin') with check (public.bm_role() = 'admin');

-- ---------- права для API ----------
-- аноним (без входа) не получает доступа ни к чему; вошедшим — только нужные операции
-- (по умолчанию Supabase выдаёт ещё TRUNCATE/TRIGGER/REFERENCES — убираем: TRUNCATE не подчиняется RLS)
revoke all on public.bm_members, public.bm_snapshots, public.bm_history, public.bm_settings from anon, authenticated;
revoke execute on function public.bm_role() from anon, public;
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.bm_members, public.bm_history, public.bm_settings to authenticated;
grant select, insert, delete on public.bm_snapshots to authenticated;
grant execute on function public.bm_role() to authenticated;

-- ---------- новый аккаунт → роль viewer; удалённый аккаунт → доступ снимается ----------
create or replace function public.bm_on_user_created()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email is not null then
    insert into public.bm_members (email, role) values (lower(new.email), 'viewer')
    on conflict (email) do nothing;
  end if;
  return new;
end $$;

create or replace function public.bm_on_user_deleted()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.bm_members where email = lower(old.email);
  return old;
end $$;

revoke execute on function public.bm_on_user_created(), public.bm_on_user_deleted() from anon, authenticated, public;

drop trigger if exists bm_on_auth_user_created on auth.users;
create trigger bm_on_auth_user_created after insert on auth.users
  for each row execute function public.bm_on_user_created();

drop trigger if exists bm_on_auth_user_deleted on auth.users;
create trigger bm_on_auth_user_deleted after delete on auth.users
  for each row execute function public.bm_on_user_deleted();

-- ---------- аккаунты, созданные ДО запуска скрипта, тоже получают роль viewer ----------
insert into public.bm_members (email, role)
select lower(u.email), 'viewer' from auth.users u where u.email is not null
on conflict (email) do nothing;

-- ---------- администратор ----------
-- Замените адрес на свою рабочую почту (ту же, что в Authentication → Users):
insert into public.bm_members (email, role) values (lower('ADMIN_EMAIL@example.com'), 'admin')
on conflict (email) do update set role = 'admin';
-- Если по ошибке остался пример — удалите его:
delete from public.bm_members where email = 'admin_email@example.com';
