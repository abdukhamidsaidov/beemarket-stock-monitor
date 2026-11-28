/* Подключение к общей базе (Supabase).
   Пусто → сайт работает в локальном режиме: данные видит только тот, кто их загрузил.
   supabaseKey — это publishable/anon-ключ: он публичный по замыслу Supabase и виден в коде любого сайта.
   Данные защищает не он, а правила доступа в базе (Row Level Security, см. supabase/setup.sql).
   НИКОГДА не вставляйте сюда service_role / secret key. */
window.BM_CONFIG = {
  supabaseUrl: "https://cccbpfqrvddaahmnpyww.supabase.co",
  supabaseKey: "sb_publishable_mrilT5Zg1gGDVXsYdDjWww_yLHZDSSX"
};
