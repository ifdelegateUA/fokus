'use strict';
// Вхід і синхронізація з Supabase. Ключ публічний за задумом: дані захищають вхід і правила в базі.
const Sync = (() => {
  const URL_ = 'https://roytiyoxbwasybtyvsym.supabase.co';
  const KEY = 'sb_publishable_HOoUl3IHAC32LPU3wVJO9w_QhMcG5yH';
  const SESSION = 'fokus.session';
  const PAGE = 500;
  let store;
  let show = () => {};
  let status = '';
  let running = null;
  let again = false;
  let timer = 0;

  class AuthError extends Error {}
  const getSession = () => { try { return JSON.parse(localStorage.getItem(SESSION)); } catch { return null; } };
  const setSession = (s) => { if (s) localStorage.setItem(SESSION, JSON.stringify(s)); else localStorage.removeItem(SESSION); };
  const request = (path, options = {}, token) => fetch(URL_ + path, {
    ...options, cache: 'no-store', signal: AbortSignal.timeout(20000),
    headers: { apikey: KEY, 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...options.headers }
  });
  const toSession = (r) => ({ access: r.access_token, refresh: r.refresh_token, expires: Date.now() + r.expires_in * 1000, user: r.user.id, email: r.user.email,
    name: (r.user.user_metadata || {}).fokus_name || r.user.email.split('@')[0] });

  // Ключ оновлення одноразовий, тому дві вкладки мають робити це по черзі.
  const locked = (fn) => (navigator.locks ? navigator.locks.request('fokus-session', fn) : fn());
  const token = (force) => locked(async () => {
    const s = getSession();
    if (!s) throw new AuthError();
    if (force ? s.access !== force : s.expires - Date.now() > 60000) return s.access;
    const res = await request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: s.refresh }) });
    if (res.status === 400 || res.status === 401 || res.status === 403) { setSession(null); throw new AuthError(); }
    if (!res.ok) throw new Error('refresh ' + res.status);
    const next = toSession(await res.json());
    setSession(next);
    return next.access;
  });
  async function api(path, options) {
    let access = await token();
    let res = await request('/rest/v1/' + path, options, access);
    if (res.status === 401) { access = await token(access); res = await request('/rest/v1/' + path, options, access); }
    if (res.status === 401) throw new AuthError();
    if (!res.ok) throw new Error(path + ' ' + res.status);
    return res;
  }

  const rows = {
    projects: {
      out: (x) => ({ id: x.id, name: x.gone ? '' : x.name, color: x.color || '', about: x.gone ? '' : x.about || '', pos: x.pos || 0, deleted: !!x.gone, changed_at: x.at }),
      in: (r) => ({ id: r.id, name: r.name, color: r.color || '', about: r.about || '', pos: r.pos, at: r.changed_at, gone: r.deleted })
    },
    links: {
      out: (x) => ({ id: x.id, name: x.gone ? '' : x.name, url: x.gone ? '' : x.url, color: x.color || '', pos: x.pos || 0, deleted: !!x.gone, changed_at: x.at }),
      in: (r) => ({ id: r.id, name: r.name, url: r.url, color: r.color, pos: r.pos, at: r.changed_at, gone: r.deleted })
    },
    tasks: {
      // Для видаленої задачі в базі лишається тільки позначка, без тексту.
      out: (x) => (x.gone
        ? { id: x.id, body: '', place: 'next', project_id: '', due_date: null, due_time: '', note: '', repeat: '', done_at: 0, pos: 0, deleted: true, changed_at: x.at }
        : { id: x.id, body: x.text, place: x.place, project_id: x.project, due_date: x.date || null, due_time: x.time, note: x.note, repeat: x.repeat || '', done_at: x.doneAt, pos: x.pos, deleted: false, changed_at: x.at }),
      in: (r) => ({ id: r.id, text: r.body, place: r.place, project: r.project_id, date: r.due_date || '', time: r.due_time, note: r.note, repeat: r.repeat || '', doneAt: r.done_at, pos: r.pos, at: r.changed_at, gone: r.deleted })
    }
  };

  // Завантажуємо лише те, що змінилося після попереднього разу. Пів хвилини запасу
  // на випадок, якщо інший пристрій саме тоді щось зберігав.
  async function pull(kind) {
    const mark = store.mark(kind);
    let from = mark ? new Date(Date.parse(mark.replace(/(\.\d{3})\d+/, '$1')) - 30000).toISOString() : '';
    let last = mark;
    const found = new Map();
    for (;;) {
      const part = await (await api(kind + '?select=*&order=synced_at,id&limit=' + PAGE + (from ? '&synced_at=gte.' + encodeURIComponent(from) : ''))).json();
      part.forEach((r) => found.set(r.id, rows[kind].in(r)));
      if (part.length) last = part[part.length - 1].synced_at;
      if (part.length < PAGE || last === from) return { list: [...found.values()], last };
      from = last;
    }
  }
  async function push() {
    const list = store.pending();
    for (const kind of ['projects', 'tasks', 'links']) {
      const mine = list.filter((x) => x.kind === kind);
      for (let i = 0; i < mine.length; i += PAGE) {
        const part = mine.slice(i, i + PAGE);
        await api(kind + '?on_conflict=user_id,id', {
          method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify(part.map((x) => rows[kind].out(x.item)))
        });
        store.sent(part);
      }
    }
  }

  async function cycle() {
    const s = getSession();
    if (!s) return;
    if (store.user !== s.user) {
      if (store.user) { setSession(null); return; }
      store.claim(s.user);
    }
    const projects = await pull('projects');
    const tasks = await pull('tasks');
    const links = await pull('links');
    const now = getSession();
    if (!now || now.user !== store.user) return;
    store.merge('projects', projects.list, projects.last);
    store.merge('tasks', tasks.list, tasks.last);
    store.merge('links', links.list, links.last);
    store.trimFocus();
    await push();
  }

  function run() {
    clearTimeout(timer);
    if (!getSession()) { show(); return Promise.resolve(false); }
    if (running) { again = true; return running; }
    status = 'busy';
    show();
    running = cycle().then(() => { status = 'ok'; return true; }, (e) => {
      status = e instanceof AuthError ? '' : navigator.onLine === false || e instanceof TypeError || e.name === 'TimeoutError' ? 'offline' : 'error';
      if (status === 'error') console.warn('Синхронізація:', e.message);
      return false;
    }).finally(() => {
      running = null;
      show();
      if (again) { again = false; soon(); }
    });
    return running;
  }
  function soon() {
    clearTimeout(timer);
    if (getSession()) timer = setTimeout(run, 1200);
    if (store) show();
  }

  // Логін без @ доповнюємо доменом: Supabase зберігає користувачів за email. Листів на цю адресу немає.
  // Пароль тут не зберігається, його перевіряє Supabase.
  async function login(name, password) {
    const email = name.includes('@') ? name : name.toLowerCase() + '@ifdelegateua.github.io';
    try {
      const res = await request('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) });
      if (res.status === 429) return 'Забагато спроб. Зачекай кілька хвилин.';
      if (res.status >= 500) return 'Сервер не відповідає. Спробуй пізніше.';
      const body = await res.json();
      if (body.error_code === 'email_not_confirmed') return 'Користувача ще не підтверджено в Supabase.';
      if (!res.ok) return 'Неправильний логін або пароль.';
      const s = toSession(body);
      if (store.user && store.user !== s.user) return 'На цьому пристрої є задачі іншого акаунта. Увійди з тим, що був раніше.';
      setSession(s);
    } catch { return 'Немає зв\'язку із сервером. Перевір інтернет.'; }
    run();
    return '';
  }
  // Реєстрація лише за одноразовим запрошенням: його перевіряє функція join у Supabase.
  async function join(code, name, password) {
    if (store.user) return 'На цьому пристрої є задачі іншого акаунта. Відкрий посилання на своєму.';
    try {
      const res = await request('/functions/v1/join', { method: 'POST', body: JSON.stringify({ code, login: name.toLowerCase(), password }) });
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({}));
        return {
          invite: 'Це запрошення вже використане або застаріле. Попроси нове посилання.',
          login: 'Логін: від 3 до 30 латинських літер, цифр, «-» або «_».',
          password: 'Пароль закороткий або надто простий. Потрібно від 8 символів.',
          taken: 'Такий логін уже є. Обери інший.'
        }[error] || 'Не вдалося створити акаунт. Спробуй ще раз.';
      }
    } catch { return 'Немає зв\'язку із сервером. Перевір інтернет.'; }
    return '';
  }
  async function rename(name) {
    try {
      const res = await request('/auth/v1/user', { method: 'PUT', body: JSON.stringify({ data: { fokus_name: name } }) }, await token());
      const s = getSession();
      if (!res.ok || !s) return 'Не вдалося зберегти ім\'я. Спробуй ще раз.';
      setSession({ ...s, name });
      show();
      return '';
    } catch { return 'Не вдалося зберегти ім\'я. Перевір інтернет.'; }
  }

  // Після виходу задачі зникають із пристрою, тому спершу все має бути надіслано.
  async function logout() {
    if (running) await running;
    if (!(await run()) || store.pending().length) return 'Не вдалося надіслати останні зміни. Щоб вийти, потрібен інтернет.';
    clearTimeout(timer);
    const s = getSession();
    if (s) request('/auth/v1/logout?scope=local', { method: 'POST' }, s.access).catch(() => {});
    setSession(null);
    store.wipe();
    status = '';
    show();
    return '';
  }

  function state() {
    const s = getSession();
    const waiting = store ? store.pending().length : 0;
    const tail = waiting ? ', чекають змін: ' + waiting : '';
    const text = !s ? (store && store.user ? 'Увійти знову' : 'Увійти')
      : status === 'offline' ? 'Немає зв\'язку' + tail
        : status === 'error' ? 'Помилка синхронізації' + tail
          : status === 'ok' && !waiting ? 'Синхронізовано' : 'Синхронізую…';
    return { signedIn: !!s, email: s ? s.email : '', name: s ? s.name || '' : '', text };
  }

  function start(theStore, onChange) {
    store = theStore;
    show = onChange;
    show();
    run();
    addEventListener('online', run);
    addEventListener('offline', () => { if (getSession()) { status = 'offline'; show(); } });
    addEventListener('storage', (e) => { if (e.key === SESSION) run(); });
    document.addEventListener('visibilitychange', run);
    setInterval(() => { if (!document.hidden) run(); }, 30000);
  }
  return { start, run, soon, login, join, rename, logout, state };
})();
