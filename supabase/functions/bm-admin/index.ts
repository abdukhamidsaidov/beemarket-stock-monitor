// bm-admin — управление сотрудниками BeeMarket Stock Monitor прямо с сайта:
// создать аккаунт с временным паролем, сбросить пароль, удалить, показать список с датой последнего входа.
// Работает на стороне Supabase с секретным ключом — в браузер ключ не попадает.
// Вызывать может только вошедший пользователь с ролью admin в public.bm_members.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const ALLOWED_ORIGINS = ['https://abdukhamidsaidov.github.io'];
const corsHeaders = (origin: string | null) => ({
  'Access-Control-Allow-Origin': origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
});

// новый формат ключей (SUPABASE_SECRET_KEYS = {"default": "sb_secret_..."}), запасной — legacy service_role
const secretKey = (() => {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
    if (keys && keys.default) return String(keys.default);
  } catch (_) { /* нет нового ключа */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
})();
const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', secretKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PAGE = 200;

async function allUsers() {
  const out = [];
  for (let page = 1; page <= 25; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE });
    if (error) throw error;
    out.push(...data.users);
    if (data.users.length < PAGE) break;
  }
  return out;
}
async function findUser(email: string) {
  return (await allUsers()).find((u) => (u.email ?? '').toLowerCase() === email) ?? null;
}

Deno.serve(async (req) => {
  const headers = corsHeaders(req.headers.get('Origin'));
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });

  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return json({ error: 'Метод не поддерживается' }, 405);

  try {
    if (!secretKey) return json({ error: 'Функции не хватает секретного ключа проекта' }, 500);

    // кто вызывает: проверяем токен входа и роль
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: who, error: whoErr } = await admin.auth.getUser(token);
    if (whoErr || !who?.user?.email) return json({ error: 'Сессия истекла — войдите заново' }, 401);
    const me = who.user.email.toLowerCase();
    const { data: myRow, error: roleErr } = await admin.from('bm_members').select('role').eq('email', me).maybeSingle();
    if (roleErr) throw roleErr;
    if (myRow?.role !== 'admin') return json({ error: 'Это действие доступно только администратору' }, 403);

    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? '');
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    const role = body.role === 'admin' ? 'admin' : 'viewer';

    if (action === 'list_users') {
      const [users, members] = await Promise.all([
        allUsers(),
        admin.from('bm_members').select('email,role,created_at').order('created_at'),
      ]);
      if (members.error) throw members.error;
      const byEmail = new Map(users.map((u) => [(u.email ?? '').toLowerCase(), u]));
      return json({
        users: (members.data ?? []).map((r) => {
          const u = byEmail.get(r.email);
          return {
            email: r.email, role: r.role, created_at: r.created_at,
            has_login: !!u, last_sign_in_at: u?.last_sign_in_at ?? null,
            must_change: !!u?.user_metadata?.must_change_password,
          };
        }),
      });
    }

    if (!EMAIL_RE.test(email)) return json({ error: 'Введите почту полностью' }, 400);
    if ((action === 'create_user' || action === 'reset_password') && password.length < 10) {
      return json({ error: 'Временный пароль должен быть не короче 10 символов' }, 400);
    }

    if (action === 'create_user') {
      if (await findUser(email)) return json({ error: 'Аккаунт с такой почтой уже есть — используйте «Сбросить пароль»' }, 409);
      const { data, error } = await admin.auth.admin.createUser({
        email, password, email_confirm: true, user_metadata: { must_change_password: true },
      });
      if (error) throw error;
      // триггер уже добавил viewer; выставляем выбранную роль
      const { error: upErr } = await admin.from('bm_members').upsert({ email, role }, { onConflict: 'email' });
      if (upErr) throw upErr;
      return json({ ok: true, id: data.user?.id });
    }

    if (action === 'reset_password') {
      const u = await findUser(email);
      if (!u) return json({ error: 'Аккаунт не найден' }, 404);
      const { error } = await admin.auth.admin.updateUserById(u.id, {
        password, user_metadata: { ...(u.user_metadata ?? {}), must_change_password: true },
      });
      if (error) throw error;
      return json({ ok: true });
    }

    if (action === 'delete_user') {
      if (email === me) return json({ error: 'Нельзя удалить собственный аккаунт' }, 400);
      const u = await findUser(email);
      if (u) {
        const { error } = await admin.auth.admin.deleteUser(u.id);
        if (error) throw error;
      }
      await admin.from('bm_members').delete().eq('email', email);
      return json({ ok: true });
    }

    return json({ error: 'Неизвестное действие' }, 400);
  } catch (e) {
    console.error('bm-admin', e);
    return json({ error: (e as { message?: string })?.message ?? String(e) }, 500);
  }
});
