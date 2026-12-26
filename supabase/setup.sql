-- =====================================================================
-- BeeMarket Stock Monitor — схема общей базы и правила доступа (Supabase)
-- Запускается: Supabase → SQL Editor → New query → вставить → Run.
-- Скрипт идемпотентный: повторный запуск ничего не ломает (так же обновляется схема до новой версии).
--
-- Обновление до 2.0.0 только добавляет: сохранённые снимки, история, планы, комментарии, решения, расходы и роли
-- сотрудников остаются на месте. Если скрипт ещё не выполнен, сайт работает как раньше, без новых таблиц.
--
-- Модель доступа:
--   * свободная регистрация на сайте выключена (Authentication → Sign In / Providers);
--   * аккаунты создаёт администратор на сайте (раздел «Сотрудники и доступ») или в Authentication → Users;
--   * новый аккаунт автоматически получает роль viewer (Наблюдатель);
--   * без строки в bm_members пользователь не видит НИЧЕГО, даже если сможет войти.
--
-- Роли:
--   admin    Администратор         — всё, включая сотрудников и удаление отметок
--   analyst  Аналитик              — всё видит, загружает выгрузки ERP, меняет параметры, скачивает, отмечает решения
--   manager  Менеджер              — всё видит и скачивает Excel; ничего не меняет
--   catman   Категорийный менеджер — видит ТОЛЬКО свои категории/бренды (фильтр делает база), скачивает и
--                                    отмечает решения по ним; параметры, планы и историю по компании не видит
--   viewer   Наблюдатель           — всё видит, ничего не меняет и не скачивает
--   branch   Филиал                — видит продажи, план и остатки ТОЛЬКО своих филиалов (bm_members.branches)
-- Себестоимость и маржа, продавцы, Оила и сверки: кому их видно, администратор выбирает на сайте (таблица bm_access).
--   Пока он ничего не менял, маржу видят те же роли, что и раньше, а новые данные — только admin и analyst.
--   Закрытые колонки база убирает из снимка до отправки в браузер.
-- Область категорийного менеджера: bm_members.cats (категории 2 уровня) и bm_members.brands.
--   Заданы только категории → все бренды в них; только бренды → все категории этих брендов;
--   и то и другое → пересечение (например, «Смартфоны» × «Apple»); пусто → не видит ничего.
-- =====================================================================

-- ---------- таблицы ----------
create table if not exists public.bm_members (
  email      text primary key check (email = lower(email)),
  role       text not null default 'viewer',
  created_at timestamptz not null default now()
);
alter table public.bm_members add column if not exists cats   text[] not null default '{}';
alter table public.bm_members add column if not exists brands text[] not null default '{}';
alter table public.bm_members add column if not exists branches text[] not null default '{}';

-- допустимые роли и размер области (пересоздаём проверки, чтобы повторный запуск обновлял список ролей)
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.bm_members'::regclass and contype = 'c'
             and (pg_get_constraintdef(oid) ilike '%role%' or pg_get_constraintdef(oid) ilike '%cardinality%')
  loop
    execute format('alter table public.bm_members drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.bm_members add constraint bm_members_role_check
  check (role in ('admin','analyst','manager','catman','viewer','branch'));
alter table public.bm_members add constraint bm_members_scope_check
  check (cardinality(cats) <= 500 and cardinality(brands) <= 500 and cardinality(branches) <= 500);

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

-- отметки решений во вкладке «Действия»: журнал, последняя запись по SKU — текущее решение
create table if not exists public.bm_actions (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  created_by text not null default lower(coalesce(auth.jwt() ->> 'email', '')),
  sku        text not null check (char_length(sku) between 1 and 300),
  decision   text not null check (decision in ('markdown','promo','move','return','stop','order','keep','clear')),
  comment    text check (comment is null or char_length(comment) <= 300),
  sku_name   text,
  brand      text,
  cat        text
);
create index if not exists bm_actions_sku_idx on public.bm_actions (sku, id desc);

-- постоянные расходы филиалов по месяцам для P&L филиалов (аренда, ФОТ и прочее одной суммой) — видят только admin и analyst
create table if not exists public.bm_costs (
  month      text not null check (month ~ '^[0-9]{4}-[0-9]{2}$'),
  branch     text not null check (char_length(branch) between 1 and 200),
  fixed      numeric not null check (fixed >= 0 and fixed < 1e15),
  updated_at timestamptz not null default now(),
  updated_by text not null default lower(coalesce(auth.jwt() ->> 'email', '')),
  primary key (month, branch)
);

-- 2.0.0: срок, ответственный и отметка «выполнено» у решений
alter table public.bm_actions add column if not exists due   date;
alter table public.bm_actions add column if not exists owner text;
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.bm_actions'::regclass and contype = 'c'
             and (pg_get_constraintdef(oid) ilike '%decision%' or pg_get_constraintdef(oid) ilike '%owner%')
  loop
    execute format('alter table public.bm_actions drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.bm_actions add constraint bm_actions_decision_check
  check (decision in ('markdown','promo','move','return','stop','order','keep','clear','done'));
alter table public.bm_actions add constraint bm_actions_owner_check
  check (owner is null or char_length(owner) <= 120);

-- 2.0.0: что видит роль сверх обычного. Нет строки — действуют значения из функции bm_flag()
create table if not exists public.bm_access (
  role       text primary key check (role in ('manager','catman','viewer','branch')),
  margin     boolean not null,
  sellers    boolean not null default false,
  oila       boolean not null default false,
  control    boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by text not null default lower(coalesce(auth.jwt() ->> 'email', ''))
);

-- 2.0.0: дополнительные данные, по одной строке на вид. Персональных данных покупателей здесь нет: только итоги и справочники
--   oila — активации Оила; company — общие расходы, доходы и условия оплаты; checks — итоги сверок;
--   traffic — посетители; prices — цены конкурентов
create table if not exists public.bm_docs (
  kind       text primary key check (kind in ('oila','company','checks','traffic','prices')),
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text not null default lower(coalesce(auth.jwt() ->> 'email', ''))
);

-- ---------- роль и область текущего пользователя ----------
-- security definer: функции читают bm_members в обход RLS, иначе политики зациклятся
create or replace function public.bm_role()
returns text
language sql stable security definer
set search_path = ''
as $$
  select m.role from public.bm_members m
  where m.email = lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

-- видит ли текущий пользователь товар с такой категорией и брендом
create or replace function public.bm_can_see(p_cat text, p_brand text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((
    select case
      when m.role in ('admin','analyst','manager','viewer') then true
      when m.role = 'catman' then
        cardinality(m.cats) + cardinality(m.brands) > 0
        and (cardinality(m.cats)   = 0 or p_cat   = any(m.cats))
        and (cardinality(m.brands) = 0 or p_brand = any(m.brands))
      else false end
    from public.bm_members m
    where m.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  ), false)
$$;

-- 2.0.0: флаги доступа. admin и analyst видят всё; остальным — как решил администратор в bm_access,
-- а пока он не решил: маржа как раньше (всем, кроме новой роли «Филиал»), новые данные закрыты
create or replace function public.bm_flag(p text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select case
    when m.role in ('admin','analyst') then true
    when m.role in ('manager','catman','viewer','branch') then coalesce(
      (select case p when 'margin' then a.margin when 'sellers' then a.sellers when 'oila' then a.oila when 'control' then a.control else false end
       from public.bm_access a where a.role = m.role),
      p = 'margin' and m.role <> 'branch')
    else false end
  from public.bm_members m
  where m.email = lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

-- кто я и что мне видно; по наличию этой функции сайт понимает, что база обновлена до 2.0.0
create or replace function public.bm_me()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object('v', 2, 'role', m.role, 'branches', to_jsonb(m.branches),
    'margin', public.bm_flag('margin'), 'sellers', public.bm_flag('sellers'),
    'oila', public.bm_flag('oila'), 'control', public.bm_flag('control'))
  from public.bm_members m
  where m.email = lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

-- снимок без себестоимости и маржи и/или без продавцов
create or replace function public.bm_strip_data(d jsonb, p_margin boolean, p_sellers boolean)
returns jsonb
language plpgsql immutable
set search_path = ''
as $$
begin
  if not p_margin then
    d := d || jsonb_build_object(
      'stock', coalesce((select jsonb_agg(jsonb_set(t.r, '{3}', '0'::jsonb) order by t.o)
                         from jsonb_array_elements(coalesce(d -> 'stock', '[]'::jsonb)) with ordinality as t(r, o)), '[]'::jsonb),
      'sales', coalesce((select jsonb_agg(jsonb_set(jsonb_set(t.r, '{10}', '0'::jsonb), '{11}', '0'::jsonb) order by t.o)
                         from jsonb_array_elements(coalesce(d -> 'sales', '[]'::jsonb)) with ordinality as t(r, o)), '[]'::jsonb),
      'meta', coalesce(d -> 'meta', '{}'::jsonb) || '{"noCost": true}'::jsonb);
  end if;
  if not p_sellers and jsonb_array_length(coalesce(d -> 'lists' -> 'sel', '[]'::jsonb)) > 0 then
    d := d || jsonb_build_object(
      'sales', coalesce((select jsonb_agg(case when jsonb_array_length(t.r) > 16 then jsonb_set(t.r, '{16}', '-1'::jsonb) else t.r end order by t.o)
                         from jsonb_array_elements(coalesce(d -> 'sales', '[]'::jsonb)) with ordinality as t(r, o)), '[]'::jsonb),
      'lists', (d -> 'lists') || '{"sel": []}'::jsonb);
  end if;
  return d;
end $$;

-- все названия тех же точек: старые из ERP и как в 1С (список bm_settings.params.brNames, правится в «Настройках»)
create or replace function public.bm_branch_names(p_branches text[])
returns text[]
language sql stable security definer
set search_path = ''
as $$
  with l as (
    select lower(btrim(v ->> 0)) as o, lower(btrim(v ->> 1)) as n
    from public.bm_settings s
    cross join lateral jsonb_array_elements(case when jsonb_typeof(s.params -> 'brNames') = 'array' then s.params -> 'brNames' else '[]'::jsonb end) as v
    where s.id = 1 and jsonb_typeof(v) = 'array' and btrim(v ->> 0) <> '' and btrim(v ->> 1) <> ''
  ),
  me as (select lower(btrim(x)) as k from unnest(coalesce(p_branches, '{}')) as x),
  now_name as (select coalesce((select l.n from l where l.o = me.k limit 1), me.k) as n from me)
  select coalesce(array_agg(z.k), '{}') from (
    select me.k from me union select now_name.n from now_name union select l.o from l join now_name on now_name.n = l.n
  ) z
$$;

-- снимок только по филиалам p_branches: остатки и продажи остальных филиалов в браузер не попадают
create or replace function public.bm_branch_data(d jsonb, p_branches text[])
returns jsonb
language sql immutable
set search_path = ''
as $$
with
br as (
  select (t.o - 1)::int as i, t.v,
         lower(btrim(t.v #>> '{}')) = any (select lower(btrim(x)) from unnest(p_branches) as x) as ok
  from jsonb_array_elements(coalesce(d -> 'branches', '[]'::jsonb)) with ordinality as t(v, o)
),
kb as (select br.i, br.v, (row_number() over (order by br.i) - 1)::int as n from br where br.ok),
st as (
  select t.o, jsonb_set(t.r, '{0}', to_jsonb(kb.n)) as r, (t.r ->> 1)::int as s
  from jsonb_array_elements(coalesce(d -> 'stock', '[]'::jsonb)) with ordinality as t(r, o)
  join kb on kb.i = (t.r ->> 0)::int
),
sa as (
  select t.o, jsonb_set(t.r, '{1}', to_jsonb(kb.n)) as r, (t.r ->> 2)::int as s
  from jsonb_array_elements(coalesce(d -> 'sales', '[]'::jsonb)) with ordinality as t(r, o)
  join kb on kb.i = (t.r ->> 1)::int
),
ks as (
  select (t.o - 1)::int as i, t.v, (row_number() over (order by t.o) - 1)::int as n
  from jsonb_array_elements(coalesce(d -> 'skus', '[]'::jsonb)) with ordinality as t(v, o)
  where (t.o - 1)::int in (select s from st union select s from sa)
)
select d || jsonb_build_object(
  'branches', coalesce((select jsonb_agg(kb.v order by kb.n) from kb), '[]'::jsonb),
  'city',  coalesce((select jsonb_agg(coalesce(d -> 'city' -> kb.i, '""'::jsonb) order by kb.n) from kb), '[]'::jsonb),
  'skus',  coalesce((select jsonb_agg(ks.v order by ks.n) from ks), '[]'::jsonb),
  'stock', coalesce((select jsonb_agg(jsonb_set(st.r, '{1}', to_jsonb(ks.n)) order by st.o) from st join ks on ks.i = st.s), '[]'::jsonb),
  'sales', coalesce((select jsonb_agg(jsonb_set(sa.r, '{2}', to_jsonb(ks.n)) order by sa.o) from sa join ks on ks.i = sa.s), '[]'::jsonb),
  -- названия строк и продавцы чужих филиалов стираются, индексы сохраняются
  'lists', coalesce(d -> 'lists', '{}'::jsonb) || jsonb_build_object(
    'pn',  coalesce((select jsonb_agg(case when exists (select 1 from sa where (sa.r ->> 14)::int = t.o - 1) then t.v else '""'::jsonb end order by t.o)
                     from jsonb_array_elements(coalesce(d -> 'lists' -> 'pn', '[]'::jsonb)) with ordinality as t(v, o)), '[]'::jsonb),
    'sel', coalesce((select jsonb_agg(case when exists (select 1 from sa where (sa.r ->> 16)::int = t.o - 1) then t.v else '""'::jsonb end order by t.o)
                     from jsonb_array_elements(coalesce(d -> 'lists' -> 'sel', '[]'::jsonb)) with ordinality as t(v, o)), '[]'::jsonb)),
  'meta', coalesce(d -> 'meta', '{}'::jsonb) || jsonb_build_object(
    'stockRows', (select count(*) from st),
    'salesRows', coalesce((select sum((sa.r ->> 8)::numeric) from sa), 0),
    'scope', jsonb_build_object('branches', to_jsonb(p_branches)))
)
$$;

-- ---------- снимок, урезанный до области категорийного менеджера ----------
-- Формат снимка (compact, см. assets/js/core.js):
--   skus  [ключ, название, бренд, категория, матрица]
--   stock [филиал, sku, шт, себестоимость, тип поставщика]
--   sales [дата, филиал, sku, статус, оплата, источник, тип поставщика, кат.1 ур., заказов, сумма, маржа,
--          есть маржа, сумма>0, бренд строки (индекс lists.br или -1), название строки (lists.pn или -1),
--          номер заказа, продавец (lists.sel или -1), есть чек] — последние три появились в 2.0.0
-- Чужие SKU удаляются целиком, индексы перенумеровываются — в браузер не попадает ничего лишнего.
create or replace function public.bm_scope_data(d jsonb, p_cats text[], p_brands text[])
returns jsonb
language sql immutable
set search_path = ''
as $$
with
sk as (
  select (t.ord - 1)::int as i, t.v
  from jsonb_array_elements(coalesce(d -> 'skus', '[]'::jsonb)) with ordinality as t(v, ord)
),
brl as (
  select (t.ord - 1)::int as i, t.v #>> '{}' as b
  from jsonb_array_elements(coalesce(d -> 'lists' -> 'br', '[]'::jsonb)) with ordinality as t(v, ord)
),
ok_sku as (
  select sk.i from sk
  where cardinality(p_cats) + cardinality(p_brands) > 0
    and (cardinality(p_cats)   = 0 or (sk.v ->> 3) = any(p_cats))
    and (cardinality(p_brands) = 0 or (sk.v ->> 2) = any(p_brands))
),
st as (
  select (t.ord - 1) as o, t.r
  from jsonb_array_elements(coalesce(d -> 'stock', '[]'::jsonb)) with ordinality as t(r, ord)
  where (t.r ->> 1)::int in (select i from ok_sku)
),
sa as (
  -- бренд строки продаж может отличаться от бренда SKU (переименование в ERP) — сверяем по бренду строки
  select (t.ord - 1) as o, t.r
  from jsonb_array_elements(coalesce(d -> 'sales', '[]'::jsonb)) with ordinality as t(r, ord)
  join sk on sk.i = (t.r ->> 2)::int
  left join brl on brl.i = (t.r ->> 13)::int
  where cardinality(p_cats) + cardinality(p_brands) > 0
    and (cardinality(p_cats)   = 0 or (sk.v ->> 3) = any(p_cats))
    and (cardinality(p_brands) = 0 or coalesce(brl.b, sk.v ->> 2) = any(p_brands))
),
keep as (
  select sk.i as old_i, sk.v, (row_number() over (order by sk.i) - 1)::int as new_i
  from sk
  where sk.i in (select i from ok_sku) or sk.i in (select (sa.r ->> 2)::int from sa)
)
select d || jsonb_build_object(
  'skus',  coalesce((select jsonb_agg(k.v order by k.new_i) from keep k), '[]'::jsonb),
  'stock', coalesce((select jsonb_agg(jsonb_set(st.r, '{1}', to_jsonb(k.new_i)) order by st.o)
                     from st join keep k on k.old_i = (st.r ->> 1)::int), '[]'::jsonb),
  'sales', coalesce((select jsonb_agg(jsonb_set(sa.r, '{2}', to_jsonb(k.new_i)) order by sa.o)
                     from sa join keep k on k.old_i = (sa.r ->> 2)::int), '[]'::jsonb),
  'lists', coalesce(d -> 'lists', '{}'::jsonb) || jsonb_build_object(
     -- бренды и названия строк, которых нет в видимых продажах, стираем (индексы сохраняются)
     'br', coalesce((select jsonb_agg(case when exists (select 1 from sa where (sa.r ->> 13)::int = t.ord - 1)
                                           then t.v else '""'::jsonb end order by t.ord)
                     from jsonb_array_elements(coalesce(d -> 'lists' -> 'br', '[]'::jsonb)) with ordinality as t(v, ord)), '[]'::jsonb),
     'pn', coalesce((select jsonb_agg(case when exists (select 1 from sa where (sa.r ->> 14)::int = t.ord - 1)
                                           then t.v else '""'::jsonb end order by t.ord)
                     from jsonb_array_elements(coalesce(d -> 'lists' -> 'pn', '[]'::jsonb)) with ordinality as t(v, ord)), '[]'::jsonb),
     'sel', coalesce((select jsonb_agg(case when exists (select 1 from sa where (sa.r ->> 16)::int = t.ord - 1)
                                           then t.v else '""'::jsonb end order by t.ord)
                     from jsonb_array_elements(coalesce(d -> 'lists' -> 'sel', '[]'::jsonb)) with ordinality as t(v, ord)), '[]'::jsonb)),
  'meta', coalesce(d -> 'meta', '{}'::jsonb) || jsonb_build_object(
     'stockRows', (select count(*) from st),
     'salesRows', coalesce((select sum((sa.r ->> 8)::numeric) from sa), 0),
     'scope', jsonb_build_object('cats', to_jsonb(p_cats), 'brands', to_jsonb(p_brands)))
)
$$;

-- последний снимок для текущего пользователя: catman — свои категории и бренды, branch — свои филиалы,
-- остальные — вся компания; себестоимость и продавцы — по флагам доступа
create or replace function public.bm_snapshot()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_role text; v_cats text[]; v_brands text[]; v_branches text[];
  s record; d jsonb;
begin
  select m.role, m.cats, m.brands, m.branches into v_role, v_cats, v_brands, v_branches
  from public.bm_members m
  where m.email = lower(coalesce(auth.jwt() ->> 'email', ''));
  if v_role is null then return null; end if;

  select x.id, x.created_at, x.stock_date, x.uploaded_by, x.data into s
  from public.bm_snapshots x order by x.id desc limit 1;
  if not found then return null; end if;

  d := s.data;
  if v_role = 'catman' then
    d := public.bm_scope_data(d, coalesce(v_cats, '{}'), coalesce(v_brands, '{}'));
  elsif v_role = 'branch' then
    d := public.bm_branch_data(d, public.bm_branch_names(v_branches));
    d := jsonb_set(d, '{meta,scope}', jsonb_build_object('branches', to_jsonb(coalesce(v_branches, '{}'::text[]))));
  elsif v_role not in ('admin','analyst','manager','viewer') then
    return null;
  end if;
  if v_role not in ('admin','analyst') then
    d := public.bm_strip_data(d, public.bm_flag('margin'), public.bm_flag('sellers'));
  end if;
  return jsonb_build_object(
    'id', s.id, 'created_at', s.created_at, 'stock_date', s.stock_date,
    'uploaded_by', case when v_role in ('catman','branch') then null else s.uploaded_by end,
    'data', d);
end $$;

-- план для роли «Филиал»: только его филиалы, итог месяца — их сумма
create or replace function public.bm_branch_plans(p jsonb, p_branches text[])
returns jsonb
language sql immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(x.mk, jsonb_build_object('total', x.t, 'branches', x.b)), '{}'::jsonb)
  from (
    select m.key as mk, sum((b.value #>> '{}')::numeric) as t, jsonb_object_agg(b.key, b.value) as b
    from jsonb_each(case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end) as m
    cross join lateral jsonb_each(case when jsonb_typeof(m.value -> 'branches') = 'object' then m.value -> 'branches' else '{}'::jsonb end) as b
    where jsonb_typeof(b.value) = 'number'
      and lower(btrim(b.key)) = any (select lower(btrim(x)) from unnest(p_branches) as x)
    group by m.key
  ) x
$$;

-- параметры расчёта; категорийному менеджеру — без планов и комментариев по всей компании
create or replace function public.bm_params()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select case
    when public.bm_role() in ('admin','analyst') then s.params
    when public.bm_role() in ('manager','viewer') then (s.params - 'fees') #- '{purchase,budget}'   -- ставки комиссий видят только admin и analyst
    when public.bm_role() = 'catman' then (s.params - 'salesPlans' - 'salesNotes' - 'fees') #- '{purchase,budget}'
    when public.bm_role() = 'branch' then (s.params - 'salesPlans' - 'salesNotes' - 'fees' - 'purchase' - 'brNames')
      || (select jsonb_build_object(
            'salesPlans', public.bm_branch_plans(s.params -> 'salesPlans', b.names),
            'brNames', coalesce((select jsonb_agg(v) from jsonb_array_elements(case when jsonb_typeof(s.params -> 'brNames') = 'array' then s.params -> 'brNames' else '[]'::jsonb end) as v
                                 where jsonb_typeof(v) = 'array' and lower(btrim(v ->> 1)) = any (b.names)), '[]'::jsonb))
          from (select public.bm_branch_names((select m.branches from public.bm_members m where m.email = lower(coalesce(auth.jwt() ->> 'email', '')))) as names) b)
    else null end
  from public.bm_settings s where s.id = 1
$$;

-- номер последнего снимка — сайт раз в 5 минут проверяет, не появились ли новые данные
create or replace function public.bm_latest_id()
returns bigint
language sql stable security definer
set search_path = ''
as $$
  select case when public.bm_role() is null then null
              else (select max(x.id) from public.bm_snapshots x) end
$$;

-- отметка решения: товар, бренд и категорию берём из последнего снимка, автора и время — из сессии
-- (подставить чужую категорию или чужое имя нельзя)
create or replace function public.bm_actions_fill()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare e jsonb;
begin
  select v into e
  from public.bm_snapshots s
  cross join lateral jsonb_array_elements(s.data -> 'skus') as v
  where s.id = (select max(x.id) from public.bm_snapshots x)
    and v ->> 0 = new.sku
  limit 1;
  if e is null then
    raise exception 'Товара % нет в последнем снимке', new.sku using errcode = '22023';
  end if;
  new.sku_name   := e ->> 1;
  new.brand      := e ->> 2;
  new.cat        := e ->> 3;
  new.created_by := lower(coalesce(auth.jwt() ->> 'email', ''));
  new.created_at := now();
  new.comment    := nullif(btrim(new.comment), '');
  new.owner      := nullif(btrim(new.owner), '');
  return new;
end $$;

drop trigger if exists bm_actions_fill on public.bm_actions;
create trigger bm_actions_fill before insert on public.bm_actions
  for each row execute function public.bm_actions_fill();

-- ---------- RLS: включаем на всех таблицах ----------
alter table public.bm_members   enable row level security;
alter table public.bm_snapshots enable row level security;
alter table public.bm_history   enable row level security;
alter table public.bm_settings  enable row level security;
alter table public.bm_actions   enable row level security;
alter table public.bm_costs     enable row level security;
alter table public.bm_access    enable row level security;
alter table public.bm_docs      enable row level security;

-- пересоздаём политики, чтобы повторный запуск не падал
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies
           where schemaname = 'public' and tablename in ('bm_members','bm_snapshots','bm_history','bm_settings','bm_actions','bm_costs','bm_access','bm_docs')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- участники: каждый видит свою строку, администратор — всех и управляет списком
create policy bm_members_read  on public.bm_members for select to authenticated
  using (email = lower(coalesce(auth.jwt() ->> 'email', '')) or public.bm_role() = 'admin');
create policy bm_members_write on public.bm_members for all to authenticated
  using (public.bm_role() = 'admin') with check (public.bm_role() = 'admin');

-- снимки напрямую читают администратор и аналитик; остальные роли получают снимок через bm_snapshot(),
-- которая оставляет только то, что им открыто;
-- публикуют и чистят старые — администратор и аналитик
create policy bm_snapshots_read   on public.bm_snapshots for select to authenticated
  using (public.bm_role() in ('admin','analyst'));
create policy bm_snapshots_insert on public.bm_snapshots for insert to authenticated
  with check (public.bm_role() in ('admin','analyst'));
create policy bm_snapshots_delete on public.bm_snapshots for delete to authenticated
  using (public.bm_role() in ('admin','analyst'));

-- история загрузок (итоги по всей компании и сток по себестоимости: catman и branch не видят,
-- менеджер и наблюдатель — если им открыта маржа)
create policy bm_history_read  on public.bm_history for select to authenticated
  using (public.bm_role() in ('admin','analyst') or (public.bm_role() in ('manager','viewer') and public.bm_flag('margin')));
create policy bm_history_write on public.bm_history for all to authenticated
  using (public.bm_role() in ('admin','analyst')) with check (public.bm_role() in ('admin','analyst'));

-- параметры расчёта, планы и комментарии раздела «Продажи»
-- (напрямую — только admin и analyst; остальным сайт отдаёт параметры через bm_params() без ставок комиссий)
create policy bm_settings_read  on public.bm_settings for select to authenticated
  using (public.bm_role() in ('admin','analyst'));
create policy bm_settings_write on public.bm_settings for all to authenticated
  using (public.bm_role() in ('admin','analyst')) with check (public.bm_role() in ('admin','analyst'));

-- отметки решений: видят все в пределах своей области; ставят admin, analyst и catman (по своим);
-- запись нельзя изменить; удалить может только администратор
create policy bm_actions_read   on public.bm_actions for select to authenticated
  using (public.bm_can_see(cat, brand));
create policy bm_actions_insert on public.bm_actions for insert to authenticated
  with check (public.bm_role() in ('admin','analyst','catman') and public.bm_can_see(cat, brand));
create policy bm_actions_delete on public.bm_actions for delete to authenticated
  using (public.bm_role() = 'admin');

-- расходы филиалов (ФОТ, аренда): только администратор и аналитик
create policy bm_costs_all on public.bm_costs for all to authenticated
  using (public.bm_role() in ('admin','analyst')) with check (public.bm_role() in ('admin','analyst'));

-- доступ ролей: меняет только администратор
create policy bm_access_read  on public.bm_access for select to authenticated using (public.bm_role() = 'admin');
create policy bm_access_write on public.bm_access for all to authenticated
  using (public.bm_role() = 'admin') with check (public.bm_role() = 'admin');

-- дополнительные данные: загружают администратор и аналитик; расходы компании видят только они;
-- Оила и итоги сверок — по флагам доступа; посетители и цены рынка — все, кроме роли «Филиал»
create policy bm_docs_read on public.bm_docs for select to authenticated
  using (case kind when 'company' then public.bm_role() in ('admin','analyst')
                   when 'oila'    then public.bm_flag('oila')
                   when 'checks'  then public.bm_flag('control')
                   else public.bm_role() in ('admin','analyst','manager','catman','viewer') end);
create policy bm_docs_write on public.bm_docs for all to authenticated
  using (public.bm_role() in ('admin','analyst')) with check (public.bm_role() in ('admin','analyst'));

-- ---------- права для API ----------
-- аноним (без входа) не получает доступа ни к чему; вошедшим — только нужные операции
-- (по умолчанию Supabase выдаёт ещё TRUNCATE/TRIGGER/REFERENCES — убираем: TRUNCATE не подчиняется RLS)
revoke all on public.bm_members, public.bm_snapshots, public.bm_history, public.bm_settings, public.bm_actions, public.bm_costs, public.bm_access, public.bm_docs from anon, authenticated;
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.bm_members, public.bm_history, public.bm_settings, public.bm_costs, public.bm_access, public.bm_docs to authenticated;
grant select, insert, delete on public.bm_snapshots, public.bm_actions to authenticated;

revoke execute on function public.bm_role(), public.bm_can_see(text, text), public.bm_snapshot(),
  public.bm_params(), public.bm_latest_id(), public.bm_flag(text), public.bm_me() from anon, public;
grant execute on function public.bm_role(), public.bm_can_see(text, text), public.bm_snapshot(),
  public.bm_params(), public.bm_latest_id(), public.bm_flag(text), public.bm_me() to authenticated;
-- служебные: вызываются только изнутри базы
revoke execute on function public.bm_scope_data(jsonb, text[], text[]), public.bm_strip_data(jsonb, boolean, boolean),
  public.bm_branch_data(jsonb, text[]), public.bm_branch_names(text[]), public.bm_branch_plans(jsonb, text[]), public.bm_actions_fill()
  from anon, authenticated, public;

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
