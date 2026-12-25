'use strict';
// Вхід через Google і синхронізація з Supabase. Ключ публічний за задумом: дані захищають вхід і правила в базі.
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
    name: (r.user.user_metadata || {}).fokus_name || '', hint: ((r.user.user_metadata || {}).full_name || '').split(' ')[0] });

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
      out: (x) => ({ id: x.id, name: x.gone ? '' : x.name, color: x.color || '', pos: x.pos || 0, deleted: !!x.gone, changed_at: x.at }),
      in: (r) => ({ id: r.id, name: r.name, color: r.color || '', pos: r.pos, at: r.changed_at, gone: r.deleted })
    },
    tasks: {
      // Для видаленої задачі в базі лишається тільки позначка, без тексту.
      out: (x) => (x.gone
        ? { id: x.id, body: '', place: 'next', project_id: '', due_date: null, due_time: '', note: '', repeat: '', done_at: 0, pos: 0, deleted: true, changed_at: x.at }
        : { id: x.id, body: x.text, place: x.place, project_id: x.project, due_date: x.date || null, due_time: x.time, note: x.note, repeat: x.repeat || '', done_at: x.doneAt, pos: x.pos, deleted: false, changed_at: x.at }),
      in: (r) => ({ id: r.id, text: r.body, place: r.place, project: r.project_id, date: r.due_date || '', time: r.due_time, note: r.note, repeat: r.repeat || '', doneAt: r.done_at, pos: r.pos, at: r.changed_at, gone: r.deleted })
    }
  };

  async function pull(kind) {
    const all = [];
    for (let offset = 0; ; offset += PAGE) {
      const part = await (await api(kind + '?select=*&order=id&limit=' + PAGE + '&offset=' + offset)).json();
      all.push(...part);
      if (part.length < PAGE) return all.map(rows[kind].in);
    }
  }
  async function push() {
    const list = store.pending();
    for (const kind of ['projects', 'tasks']) {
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
    const now = getSession();
    if (!now || now.user !== store.user) return;
    store.merge('projects', projects);
    store.merge('tasks', tasks);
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

  // Вхід через Google (OAuth з PKCE): ідемо на сторінку Google і повертаємося сюди з одноразовим кодом.
  const VERIFIER = 'fokus.verifier';
  const base64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  async function google() {
    try {
      const settings = await request('/auth/v1/settings');
      if (!settings.ok) return 'Сервер не відповідає. Спробуй пізніше.';
      if (!(await settings.json()).external.google) return 'Вхід через Google ще не ввімкнено в Supabase.';
      const verifier = base64(crypto.getRandomValues(new Uint8Array(48)));
      localStorage.setItem(VERIFIER, verifier);
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      location.assign(URL_ + '/auth/v1/authorize?' + new URLSearchParams({
        provider: 'google', redirect_to: location.origin + location.pathname.replace(/index\.html$/, ''),
        code_challenge: base64(new Uint8Array(hash)), code_challenge_method: 's256', prompt: 'select_account'
      }));
      return '';
    } catch { return 'Немає зв\'язку із сервером. Перевір інтернет.'; }
  }
  // Повертає null, якщо ми не щойно з Google; інакше { error } або { isNew }.
  async function comeBack() {
    const query = new URLSearchParams(location.search);
    const code = query.get('code');
    const failed = query.get('error') || new URLSearchParams(location.hash.slice(1)).get('error');
    if (!code && !failed) return null;
    history.replaceState(null, '', location.pathname);
    let verifier = null;
    try { verifier = localStorage.getItem(VERIFIER); localStorage.removeItem(VERIFIER); } catch { /* нижче */ }
    if (failed) return { error: failed === 'access_denied' ? 'Вхід скасовано або цей акаунт Google не допущено.' : 'Google не зміг завершити вхід. Спробуй ще раз.' };
    if (!verifier) return { error: 'Вхід почався в іншому вікні. Спробуй ще раз тут.' };
    try {
      const res = await request('/auth/v1/token?grant_type=pkce', { method: 'POST', body: JSON.stringify({ auth_code: code, code_verifier: verifier }) });
      if (!res.ok) return { error: 'Не вдалося завершити вхід. Спробуй ще раз.' };
      const s = toSession(await res.json());
      if (store.user && store.user !== s.user) return { error: 'На цьому пристрої є задачі іншого акаунта. Увійди з тим, що був раніше.' };
      setSession(s);
      return { isNew: !s.name };
    } catch { return { error: 'Немає зв\'язку із сервером. Перевір інтернет.' }; }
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
    return { signedIn: !!s, email: s ? s.email : '', name: s ? s.name || '' : '', hint: s ? s.hint || '' : '', text };
  }

  function start(theStore, onChange, onBack) {
    store = theStore;
    show = onChange;
    show();
    comeBack().then((back) => { if (back) onBack(back); run(); });
    addEventListener('online', run);
    addEventListener('offline', () => { if (getSession()) { status = 'offline'; show(); } });
    addEventListener('storage', (e) => { if (e.key === SESSION) run(); });
    document.addEventListener('visibilitychange', run);
    setInterval(() => { if (!document.hidden) run(); }, 30000);
  }
  return { start, run, soon, google, rename, logout, state };
})();
