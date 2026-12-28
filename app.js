'use strict';
/* global Notes, Sync, Theme, Words */
(() => {
  const FOCUS_LIMIT = 5;
  const KEY = 'fokus.v1';
  const PLACES = ['focus', 'next', 'wait', 'done'];
  const COLORS = ['sky', 'pink', 'lime', 'orange', 'violet', 'mint', 'yellow'];
  const COLOR_NAMES = { sky: 'Блакитний', pink: 'Рожевий', lime: 'Салатовий', orange: 'Помаранчевий', violet: 'Бузковий', mint: 'М\'ятний', yellow: 'Жовтий' };
  const isCustom = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/.test(c);
  const PLAN_KEY = 'fokus.plan';
  const $ = (id) => document.getElementById(id);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  // ---------- Дані ----------
  // at: коли змінено; dirty: зміну ще не надіслано; pos: порядок; gone: видалене, про що мають дізнатися інші пристрої.
  const KINDS = ['tasks', 'projects', 'links', 'notes'];
  const blank = () => ({ projects: [], tasks: [], links: [], notes: [], gone: [], user: '', marks: {} });
  const num = (v, other) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : other);
  const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(new Date(v + 'T00:00'));
  const isTime = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

  // Адреса посилання: https:// можна не писати. Приймаємо лише http і https.
  function toUrl(text) {
    const typed = typeof text === 'string' ? text.trim() : '';
    if (!typed || /\s/.test(typed)) return '';
    try {
      const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : 'https://' + typed);
      return /^https?:$/.test(url.protocol) && url.hostname.includes('.') && !url.username && url.href.length <= 2000 ? url.href : '';
    } catch { return ''; }
  }

  // Приводить будь-які збережені чи імпортовані дані до відомого вигляду.
  function clean(raw) {
    if (!raw || !Array.isArray(raw.tasks) || !Array.isArray(raw.projects)) return null;
    const ids = new Set();
    const id = (v) => {
      const out = typeof v === 'string' && v && !ids.has(v) ? v : uid();
      ids.add(out);
      return out;
    };
    const projects = raw.projects
      .filter((p) => p && typeof p.name === 'string' && p.name.trim())
      .map((p, i) => ({ id: id(p.id), name: p.name.trim().slice(0, 60), color: COLORS.includes(p.color) || isCustom(p.color) ? p.color : '', about: typeof p.about === 'string' ? p.about.slice(0, 1000) : '', pos: num(p.pos, i), at: num(p.at, 0), dirty: !!p.dirty }));
    const known = new Set(projects.map((p) => p.id));
    const tasks = raw.tasks
      .filter((t) => t && typeof t.text === 'string' && t.text.trim())
      .map((t, i) => {
        const place = PLACES.includes(t.place) ? t.place : 'next';
        const date = isDate(t.date) ? t.date : '';
        return {
          id: id(t.id), text: t.text.trim().slice(0, 300), place,
          project: known.has(t.project) ? t.project : '',
          date, time: date && isTime(t.time) ? t.time : '',
          note: typeof t.note === 'string' ? t.note.slice(0, 2000) : '',
          repeat: date && Words.isRepeat(t.repeat) ? t.repeat : '',
          doneAt: place === 'done' ? num(t.doneAt, Date.now()) : 0,
          pos: num(t.pos, i), at: num(t.at, 0), dirty: !!t.dirty
        };
      });
    tasks.filter((t) => t.place === 'focus').sort((a, b) => a.pos - b.pos).slice(FOCUS_LIMIT).forEach((t) => { t.place = 'next'; });
    const links = (Array.isArray(raw.links) ? raw.links : [])
      .map((l) => ({ l, url: l && toUrl(l.url) }))
      .filter(({ l, url }) => url && typeof l.name === 'string' && l.name.trim())
      .map(({ l, url }, i) => ({ id: id(l.id), name: l.name.trim().slice(0, 60), url, color: COLORS.includes(l.color) || isCustom(l.color) ? l.color : COLORS[0], pos: num(l.pos, i), at: num(l.at, 0), dirty: !!l.dirty }));
    const notes = (Array.isArray(raw.notes) ? raw.notes : [])
      .filter((n) => n && typeof n.title === 'string')
      // Без поля color нотатку зберегла старіша версія: at 0, щоб узяти колір із бази.
      .map((n) => ({ id: id(n.id), title: n.title.slice(0, 120), body: Notes.clean(n.body), color: COLORS.includes(n.color) || isCustom(n.color) ? n.color : '', at: 'color' in n || n.dirty ? num(n.at, 0) : 0, dirty: !!n.dirty }));
    const gone = (Array.isArray(raw.gone) ? raw.gone : [])
      .filter((g) => g && typeof g.id === 'string' && !ids.has(g.id) && KINDS.includes(g.kind))
      .map((g) => ({ kind: g.kind, id: g.id, at: num(g.at, 0), dirty: !!g.dirty }));
    const marks = {};
    KINDS.forEach((k) => { const m = raw.marks && raw.marks[k]; if (typeof m === 'string' && !isNaN(Date.parse(m))) marks[k] = m; });
    if (notes.some((n) => !n.at)) delete marks.notes;
    return { projects, tasks, links, notes, gone, user: typeof raw.user === 'string' ? raw.user : '', marks };
  }

  function load() {
    try {
      return clean(JSON.parse(localStorage.getItem(KEY))) || blank();
    } catch { return blank(); }
  }

  let data = load();
  let filter = ''; // проєкт, обраний на вкладці «Tasks»
  let view = 'focus';
  let opened = ''; // проєкт, чию сторінку відкрито
  const current = () => (view === 'project' ? opened : view === 'all' ? filter : '');
  let query = '';
  const folded = new Map();
  let editing = null;
  let undoList = null;
  let toastTimer = 0;

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); return true; }
    catch { return false; }
  }

  const content = ({ at, dirty, ...rest }) => JSON.stringify(Object.entries(rest).sort());
  const clone = (x) => JSON.parse(JSON.stringify(x));

  // Кожна зміна йде через commit: він сам знаходить, що змінилося, позначає це для
  // синхронізації, зберігає й пам'ятає попередній стан лише змінених записів.
  function commit(change, message, canUndo) {
    const before = {};
    KINDS.forEach((k) => { before[k] = new Map(data[k].map((x) => [x.id, clone(x)])); });
    change();
    const undo = [];
    KINDS.forEach((kind) => {
      const left = before[kind];
      data[kind].forEach((x) => {
        const old = left.get(x.id);
        left.delete(x.id);
        if (old && content(old) === content(x)) { x.at = old.at; x.dirty = old.dirty; return; }
        const tomb = data.gone.find((g) => g.kind === kind && g.id === x.id);
        x.at = Math.max(Date.now(), (old || tomb || { at: 0 }).at + 1);
        x.dirty = true;
        if (tomb) data.gone = data.gone.filter((g) => g !== tomb);
        undo.push({ kind, id: x.id, old: old || null });
      });
      left.forEach((old, id) => {
        data.gone.push({ kind, id, at: Math.max(Date.now(), old.at + 1), dirty: true });
        undo.push({ kind, id, old });
      });
    });
    const saved = save();
    render();
    if (!saved) toast('Не вдалося зберегти. Перевір, чи не вимкнено сховище браузера.');
    else if (message) toast(message, canUndo ? undo : null);
    if (undo.length) Sync.soon();
  }

  // ---------- Дати ----------
  const { ymd } = Words;
  const today = () => ymd(new Date());
  const dayFormat = new Intl.DateTimeFormat('uk', { weekday: 'short', day: 'numeric', month: 'long' });
  const shortDay = new Intl.DateTimeFormat('uk', { day: 'numeric', month: 'long' });
  const isLate = (t) => {
    if (!t.date) return false;
    const now = new Date();
    if (t.date !== ymd(now)) return t.date < ymd(now);
    return !!t.time && new Date(t.date + 'T' + t.time) < now;
  };
  function dueText(t) {
    if (!t.date) return '';
    const days = Math.round((new Date(t.date + 'T12:00') - new Date(today() + 'T12:00')) / 864e5);
    const day = days === 0 ? 'сьогодні' : days === 1 ? 'завтра' : days === -1 ? 'вчора' : dayFormat.format(new Date(t.date + 'T12:00'));
    return (isLate(t) ? 'прострочено: ' : '') + day + (t.time ? ', ' + t.time : '');
  }
  const byDue = (a, b) => ((a.date || '9999') + (a.time || '99')).localeCompare((b.date || '9999') + (b.time || '99'));

  // ---------- Дії ----------
  const find = (id) => data.tasks.find((t) => t.id === id);
  const inPlace = (place) => data.tasks.filter((t) => t.place === place).sort((a, b) => a.pos - b.pos);
  const isFull = () => inPlace('focus').length >= FOCUS_LIMIT;

  const lastPos = () => Math.max(0, ...data.tasks.map((t) => t.pos)) + 1;
  function place(t, where, first) {
    t.pos = first ? Math.min(0, ...data.tasks.map((x) => x.pos)) - 1 : lastPos();
    t.place = where;
    t.doneAt = where === 'done' ? Date.now() : 0;
  }
  // Повторювана задача після завершення одразу отримує наступну дату. Ідентифікатор складено
  // з дати, тож два пристрої не створять її двічі.
  const nextId = (t, date) => t.id.split('~')[0] + '~' + date;
  function finish(id) {
    const t = find(id);
    if (!t) return;
    const date = t.repeat ? Words.next(t.repeat, t.date, today()) : '';
    commit(() => {
      place(t, 'done');
      if (date && !find(nextId(t, date))) data.tasks.push({ ...clone(t), id: nextId(t, date), date, place: 'next', doneAt: 0, pos: lastPos(), at: 0 });
    }, date ? 'Зроблено. Наступна: ' + dueText({ date }) : 'Зроблено', true);
  }
  // Якщо завершену повторювану задачу повернуто, її нечіпана наступна копія зайва.
  function undone(id) {
    const t = find(id);
    commit(() => {
      if (t.repeat) {
        const date = Words.next(t.repeat, t.date, ymd(new Date(t.doneAt)));
        data.tasks = data.tasks.filter((x) => !(x.id === nextId(t, date) && x.place === 'next' && x.text === t.text && x.note === t.note));
      }
      place(t, 'next');
    }, 'Задача знову в «Далі»', true);
  }
  const later = (id) => commit(() => place(find(id), 'next'), 'Відкладено в «Далі»', true);
  const start = (id) => commit(() => place(find(id), 'focus', true));
  const reopen = (id) => commit(() => place(find(id), 'next'), 'Задача знову в «Далі»', true);
  function focusOn(id) {
    if (isFull()) return openSwap(id);
    commit(() => place(find(id), 'focus'), 'Додано в «Just do it»', true);
  }
  // Фокус повний: питаємо, що замінити. Нова задача стає на місце старої.
  function openSwap(id) {
    $('swap-text').textContent = '«' + find(id).text + '» стане на місце задачі, яку обереш. Та повернеться в «Далі».';
    $('swap-list').replaceChildren(...inPlace('focus').map((old) => h('button', {
      class: 'plan-row pick', 'data-color': colorOf(old.project),
      onclick: () => {
        $('swap-dialog').close();
        const fresh = find(id);
        const out = find(old.id);
        if (!fresh || !out || out.place !== 'focus') return;
        commit(() => { const { pos } = out; place(out, 'next'); place(fresh, 'focus'); fresh.pos = pos; }, 'Замінено в «Just do it»', true);
      }
    }, h('span', { class: 'open' }, h('span', { class: 't' }, old.text), meta(old, true)))));
    $('swap-dialog').showModal();
  }
  // Перенести на інший день двома дотиками.
  function openMove(id) {
    const t = find(id);
    const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
    const monday = (8 - new Date().getDay()) % 7 || 7;
    const days = [['Сьогодні', 0], ['Завтра', 1], ...(monday > 1 ? [['Понеділок', monday]] : []), ...(monday < 7 ? [['Через тиждень', 7]] : [])];
    const go = (date) => {
      $('move-dialog').close();
      const now = find(id);
      if (now) commit(() => { now.date = date; if (!date) now.time = ''; }, date ? 'Перенесено: ' + dueText(now.date === date ? now : { date }) : 'Термін знято', true);
    };
    $('move-text').textContent = t.text;
    $('move-list').replaceChildren(
      ...days.map(([name, n]) => h('button', { class: 'btn quiet day', onclick: () => go(plus(n)) }, name, n > 1 ? h('span', null, shortDay.format(new Date(plus(n) + 'T12:00'))) : '')),
      ...(t.date && !t.repeat ? [h('button', { class: 'btn quiet day', onclick: () => go('') }, 'Без терміну')] : []),
      h('button', { class: 'btn quiet day', onclick: () => { $('move-dialog').close(); openTask(id); $('f-date').focus(); } }, 'Інша дата'));
    $('move-dialog').showModal();
  }

  // ---------- Малювання ----------
  // Текст на своєму кольорі темний або білий, залежно від того, що краще читається.
  function inkOn(color) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return (light + 0.05) / 0.05 > 1.05 / (light + 0.05) ? '#000000' : '#ffffff';
  }
  function paint(el, color) {
    const own = isCustom(color);
    el.dataset.color = own ? 'custom' : color;
    if (own) { el.style.setProperty('--c', color); el.style.setProperty('--oc', inkOn(color)); }
    else { el.style.removeProperty('--c'); el.style.removeProperty('--oc'); }
  }
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (tag === 'button') el.type = 'button';
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'onclick') el.addEventListener('click', v);
      else if (k === 'class') el.className = v;
      else if (k === 'disabled') el.disabled = v;
      else if (k === 'data-color') paint(el, v);
      else el.setAttribute(k, v);
    }
    el.append(...kids.filter((x) => x !== null && x !== ''));
    return el;
  }
  const btn = (label, cls, onclick, task) => h('button', { class: 'btn ' + cls, onclick, ...(task ? { 'aria-label': label + ': ' + task.text } : {}) }, label);
  const sortedProjects = () => [...data.projects].sort((a, b) => a.pos - b.pos);
  const projectName = (id) => (data.projects.find((p) => p.id === id) || {}).name || '';

  // Колір обирають у налаштуваннях; доки не обрано, береться за порядком.
  const colorOf = (id) => {
    const list = sortedProjects();
    const i = list.findIndex((p) => p.id === id);
    return i < 0 ? 'none' : list[i].color || COLORS[i % COLORS.length];
  };
  const freeColor = () => {
    const used = data.projects.map((p) => colorOf(p.id));
    return COLORS.reduce((best, c) => (used.filter((x) => x === c).length < used.filter((x) => x === best).length ? c : best));
  };

  function meta(t, withProject) {
    const due = dueText(t);
    const parts = [withProject && projectName(t.project), due && h('span', { class: isLate(t) ? 'is-late' : '' }, due), t.repeat && Words.repeatName(t.repeat)].filter(Boolean);
    const el = h('span', { class: 'm' });
    parts.forEach((p, i) => { if (i) el.append(', '); el.append(p); });
    return el;
  }
  const opener = (t, ...extra) => h('button', { class: 'open', onclick: () => openTask(t.id) }, ...extra, h('span', { class: 't' }, t.text), meta(t, true));

  const ICONS = {
    done: 'M4 10.5l4 4 8-9',
    focus: 'M10 2.5a7.5 7.5 0 1 0 0 15a7.5 7.5 0 1 0 0-15M10 7a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
    edit: 'M4 16l.8-3.4L13.2 4.2a1.6 1.6 0 0 1 2.3 0l.3.3a1.6 1.6 0 0 1 0 2.3L7.4 15.2z',
    move: 'M3.5 5h13v11.5h-13zM3.5 8.5h13M7 2.8v3.4M13 2.8v3.4',
    back: 'M8 4.5L3.5 9L8 13.5M3.5 9h8a5 5 0 0 1 5 5v2'
  };
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }
  // На комп'ютері кнопка з написом, на телефоні лишається значок.
  const act = (name, label, onclick, t) => h('button', { class: 'btn quiet act', 'aria-label': label + ': ' + t.text, title: label, onclick }, icon(name), h('span', null, label));
  const moveBtn = (t) => act('move', 'Перенести', () => openMove(t.id), t);

  // Коротка дата для телефона, де задача займає один рядок.
  const weekDay = new Intl.DateTimeFormat('uk', { weekday: 'short' });
  function shortDue(t) {
    if (!t.date) return '';
    const d = new Date(t.date + 'T12:00');
    const days = Math.round((d - new Date(today() + 'T12:00')) / 864e5);
    const near = { '-1': 'вчора', 0: 'сьогодні', 1: 'завтра' }[days];
    const two = (n) => String(n).padStart(2, '0');
    const day = near || (days > 0 && days < 14 ? weekDay.format(d) + ' ' + d.getDate() : two(d.getDate()) + '.' + two(d.getMonth() + 1));
    return day + (t.time ? ', ' + t.time : '');
  }

  // У спільному списку кожна задача підписана кольоровою назвою проєкту; на телефоні це крапка.
  function rowMeta(t) {
    const full = meta(t, false);
    full.className = 'full';
    const el = h('span', { class: 'm' }, full, h('span', { class: 'short' + (isLate(t) ? ' is-late' : '') }, shortDue(t)));
    const name = view === 'project' ? '' : projectName(t.project);
    if (name) el.prepend(h('span', { class: 'tag', 'data-color': colorOf(t.project) }, name));
    return el;
  }
  function item(t, ...actions) {
    return h('div', { class: 'item' + (t.place === 'done' ? ' done' : ''), 'data-id': t.id },
      t.place === 'done' ? null : h('button', { class: 'check', 'aria-label': 'Готово: ' + t.text, title: 'Готово', onclick: () => finish(t.id) }),
      h('button', { class: 'open', onclick: () => openTask(t.id) }, h('span', { class: 't' }, t.text), rowMeta(t)), ...actions);
  }
  const fill = (el, nodes, empty) => el.replaceChildren(...(nodes.length ? nodes : [h('p', { class: 'empty' }, empty)]));

  function render() {
    if (filter && !data.projects.some((p) => p.id === filter)) filter = '';
    const focus = inPlace('focus');
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const only = current();
    const seen = (t) => (!only || t.project === only)
      && (!words.length || words.every((w) => (t.text + ' ' + t.note + ' ' + projectName(t.project)).toLowerCase().includes(w)));
    const doneToday = inPlace('done').filter((t) => ymd(new Date(t.doneAt)) === today()).sort((a, b) => b.doneAt - a.doneAt);
    const open = data.tasks.filter((t) => t.place !== 'done');

    $('focus-note').textContent = focus.length + ' з ' + FOCUS_LIMIT;
    const cards = focus.map((t, i) => i === 0
      ? h('article', { class: 'card now', 'data-color': colorOf(t.project) }, opener(t, h('span', { class: 'm' }, 'Зараз')),
        h('div', { class: 'buttons' }, btn('Готово', 'ink', () => finish(t.id), t), btn('Відкласти', 'white', () => later(t.id), t)))
      : h('article', { class: 'card', 'data-color': colorOf(t.project) }, opener(t),
        h('div', { class: 'pair' }, h('button', { class: 'round', 'aria-label': 'Готово: ' + t.text, title: 'Готово', onclick: () => finish(t.id) }, icon('done')),
          h('button', { class: 'round go', 'aria-label': 'Почати: ' + t.text, title: 'Почати зараз', onclick: () => start(t.id) }))));
    if (!focus.length) cards.push(h('div', { class: 'slot wide' }, data.tasks.length
      ? 'Тут порожньо. Візьми задачу зі списку «Далі».'
      : 'Тут будуть до 5 задач, над якими працюєш зараз. Додай першу.'));
    else if (!isFull()) cards.push(h('div', { class: 'slot' }, 'Вільних місць: ' + (FOCUS_LIMIT - focus.length)));
    $('focus').replaceChildren(...cards);

    const missed = open.filter((t) => t.place !== 'focus' && isLate(t)).sort(byDue);
    $('late').hidden = !missed.length;
    if (missed.length) {
      $('late').textContent = 'Не загуби: ' + missed[0].text + (missed.length > 1 ? ' і ще ' + (missed.length - 1) : '') + ' (прострочено)';
      $('late').onclick = () => {
        if (missed.length === 1) return openTask(missed[0].id);
        filter = '';
        query = $('search').value = '';
        folded.delete('late');
        go('all');
        $('next').scrollIntoView({ block: 'center' });
      };
    }

    // «Далі» за групами. Далекі групи довгого списку згорнуто, доки їх не відкрито.
    const inProject = view === 'project';
    const narrowed = !!only || words.length > 0;
    const now = new Date();
    const sunday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ((7 - now.getDay()) % 7), 12);
    const groupOf = (t) => (!t.date ? 'none' : isLate(t) ? 'late' : t.date === today() ? 'today' : t.date <= ymd(sunday) ? 'week' : 'later');
    const queue = inPlace('next').filter(seen).sort(byDue);
    const toRow = (t) => item(t, moveBtn(t), act('focus', 'Just do it', () => focusOn(t.id), t));
    const groups = [
      ['focus', 'Just do it', focus.filter(seen).map((t) => item(t, moveBtn(t), act('back', 'Відкласти', () => later(t.id), t)))],
      ...[['late', 'Прострочено'], ['today', 'Сьогодні'], ['week', 'Цей тиждень'], ['later', 'Пізніше'], ['none', 'Без терміну']]
        .map(([key, name]) => [key, name, queue.filter((t) => groupOf(t) === key).map(toRow)])
    ].filter(([, , rows]) => rows.length).map(([key, name, rows]) => {
      const far = queue.length > 8 && (key === 'later' || key === 'none');
      const box = h('details', { class: 'group', 'data-group': key },
        h('summary', null, name, h('span', null, String(rows.length))), ...rows);
      box.open = narrowed || !(folded.has(key) ? folded.get(key) : far);
      box.querySelector('summary').addEventListener('click', () => { if (!narrowed) folded.set(key, box.open); });
      return box;
    });
    const nothing = words.length ? 'Нічого не знайдено.' : '';
    $('next').replaceChildren(...groups, ...(queue.length ? [] : [h('p', { class: 'empty' }, nothing || 'Черга порожня.')]));
    fill($('wait'), inPlace('wait').filter(seen).sort(byDue).map((t) => item(t, moveBtn(t), act('back', 'Є відповідь', () => reopen(t.id), t))), nothing || 'Ні на кого не чекаєш.');
    // Пошук бачить і давно зроблене.
    const done = (words.length || inProject ? inPlace('done').sort((x, y) => y.doneAt - x.doneAt) : doneToday).filter(seen).slice(0, 100);
    $('done-title').textContent = words.length || inProject ? 'Зроблено' : 'Зроблено сьогодні';
    $('done-box').hidden = !done.length;
    fill($('done'), done.map((t) => item(t, act('back', 'Повернути', () => undone(t.id), t))), '');

    const entries = [{ id: '', name: 'Усі задачі' }, ...sortedProjects()];
    document.querySelectorAll('[data-projects]').forEach((box) => {
      const scroll = box.scrollLeft;
      box.replaceChildren(...entries.map((p) => h('button', {
        'data-color': p.id ? colorOf(p.id) : 'all', 'aria-pressed': String(filter === p.id), onclick: () => { filter = p.id; render(); }
      }, h('span', null, p.name), h('span', null, String(open.filter((t) => !p.id || t.project === p.id).length)))));
      box.scrollLeft = scroll;
    });

    const waiting = inPlace('next').length;
    $('more').hidden = !waiting;
    $('more').textContent = 'У черзі ще задач: ' + waiting;
    renderProjects(open);
    renderLinks();
    renderNotes();

    const plan = candidates();
    let seenDay = '';
    try { seenDay = localStorage.getItem(PLAN_KEY); } catch { /* без позначки */ }
    $('plan-open').hidden = !plan.length;
    $('morning').hidden = !plan.length || seenDay === today();
    const lateCount = plan.filter(isLate).length;
    $('morning-text').textContent = (Sync.state().name ? Sync.state().name + ', що' : 'Що') + ' сьогодні головне?' + (focus.length ? ' У «Just do it» лишилося: ' + focus.length + '.' : '') + (lateCount ? ' Прострочено: ' + lateCount + '.' : '');
  }

  // ---------- План на день ----------
  // Спершу незавершене у фокусі, далі прострочене, сьогоднішнє й решта за терміном.
  function candidates() {
    const rank = (t) => (t.place === 'focus' ? 0 : isLate(t) ? 1 : t.date === today() ? 2 : 3);
    return data.tasks.filter((t) => t.place === 'focus' || t.place === 'next' || (t.place === 'wait' && isLate(t)))
      .sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? a.pos - b.pos : byDue(a, b)));
  }
  function planned() {
    try { localStorage.setItem(PLAN_KEY, today()); } catch { /* запитаємо ще раз */ }
  }
  function openPlan() {
    $('plan-list').replaceChildren(...candidates().map((t) => {
      const box = h('input', { type: 'checkbox', value: t.id });
      box.checked = t.place === 'focus';
      const info = meta(t, true);
      if (t.place === 'wait') info.append(', чекаю на інших');
      return h('label', { class: 'plan-row', 'data-color': colorOf(t.project) }, box, h('span', { class: 'open' }, h('span', { class: 't' }, t.text), info));
    }));
    countPlan();
    $('plan-dialog').showModal();
  }
  function countPlan() {
    const boxes = [...$('plan-list').querySelectorAll('input')];
    const n = boxes.filter((b) => b.checked).length;
    $('plan-count').textContent = n + ' з ' + FOCUS_LIMIT;
    boxes.forEach((b) => { b.disabled = !b.checked && n >= FOCUS_LIMIT; });
  }
  $('plan-list').addEventListener('change', countPlan);
  $('plan-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const chosen = [...$('plan-list').querySelectorAll('input:checked')].map((b) => b.value).filter(find);
    planned();
    $('plan-dialog').close();
    commit(() => {
      inPlace('focus').forEach((t) => { if (!chosen.includes(t.id)) place(t, 'next'); });
      chosen.forEach((id) => { if (find(id).place !== 'focus' && !isFull()) place(find(id), 'focus'); });
    }, 'План на день готовий', true);
  });
  $('plan-open').addEventListener('click', openPlan);
  $('morning-go').addEventListener('click', openPlan);
  $('morning-skip').addEventListener('click', () => { planned(); render(); });

  // Вкладка живе в адресі (#projects, #project-…, #all), тож працює кнопка «Назад».
  function go(name, id) {
    const hash = name === 'focus' ? '' : '#' + name + (id ? '-' + encodeURIComponent(id) : '');
    if (hash !== location.hash) history.pushState(null, '', hash || location.pathname);
    route();
  }
  function route() {
    let hash = '';
    try { hash = decodeURIComponent(location.hash.slice(1)); } catch { /* хибна адреса */ }
    const id = hash.startsWith('project-') ? hash.slice(8) : '';
    const was = view + opened;
    view = id ? 'project' : ['projects', 'all', 'tools', 'notes'].includes(hash) ? hash : 'focus';
    opened = id;
    const moved = view + opened !== was;
    if (moved) { query = $('search').value = ''; $('project-about').setAttribute('aria-expanded', 'false'); }
    document.body.dataset.view = view;
    const tab = view === 'project' ? 'projects' : view;
    document.querySelector('.tabs .plus').setAttribute('aria-label', { tools: 'Додати посилання', notes: 'Нова нотатка', projects: 'Новий проєкт' }[view] || 'Додати задачу');
    document.querySelectorAll('.nav [data-tab], .tabs [data-tab]').forEach((b) => {
      if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    render();
    if (moved) window.scrollTo(0, 0);
  }
  addEventListener('popstate', route);

  function toast(text, undo) {
    clearTimeout(toastTimer);
    undoList = undo || null;
    $('toast-text').textContent = text;
    $('toast-undo').hidden = !undoList;
    $('toast').hidden = false;
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000);
  }
  $('toast-undo').addEventListener('click', () => {
    const list = undoList;
    undoList = null;
    if (list) {
      commit(() => list.forEach(({ kind, id, old }) => {
        data[kind] = data[kind].filter((x) => x.id !== id);
        if (old) data[kind].push(clone(old));
      }));
    }
    $('toast').hidden = true;
  });

  // ---------- Вікно задачі ----------
  function openTask(id) {
    const t = id ? find(id) : null;
    if (id && !t) return;
    editing = t ? t.id : null;
    const where = t ? t.place : 'next';
    $('task-title').textContent = t ? (t.repeat ? 'Повторювана задача' : 'Задача') : 'Нова задача';
    $('f-text').value = t ? t.text : '';
    touched = false;
    chooseProject(t ? t.project : current());
    $('f-date').value = t ? t.date : '';
    $('f-time').value = t ? t.time : '';
    $('f-note').value = t ? t.note : '';
    $('f-repeat').value = t ? t.repeat.split(':')[0] : '';
    setDays(t && t.repeat.startsWith('week') ? Words.daysOf(Words.anchor(t.repeat, t.date)) : []);
    showDays();
    $('task-hint').hidden = true;
    $('f-done').hidden = !t || where === 'done';
    const blocked = isFull() && where !== 'focus';
    document.querySelectorAll('[name=place]').forEach((r) => {
      r.checked = r.value === where || (where === 'done' && r.value === 'next');
      if (r.value === 'focus') r.disabled = blocked;
    });
    $('f-full').hidden = !blocked;
    $('f-delete').hidden = !t;
    $('task-dialog').showModal();
    $('task-form').scrollTop = 0;
    ['f-text', 'f-note'].forEach((x) => grow($(x)));
    showChosen();
    if (!t) $('f-text').focus();
  }

  // Поле росте разом із текстом.
  function grow(el) {
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
  }
  ['f-text', 'f-note'].forEach((x) => $(x).addEventListener('input', () => grow($(x))));

  // На телефоні дата, час і повтор стоять в один ряд: замість системного поля видно короткий підпис.
  function showWhen() {
    const texts = { 'f-date': shortDue({ date: $('f-date').value }), 'f-time': $('f-time').value, 'f-repeat': $('f-repeat').value && $('f-repeat').selectedOptions[0].textContent };
    for (const [id, text] of Object.entries(texts)) {
      const box = $(id).parentElement;
      box.classList.toggle('set', !!text);
      box.querySelector('.val').textContent = text || box.querySelector('.cap').textContent;
    }
  }
  $('f-time').addEventListener('change', showWhen);
  ['f-date', 'f-time'].forEach((x) => $(x).addEventListener('click', () => {
    if (matchMedia('(max-width:760px) and (pointer:fine)').matches) try { $(x).showPicker(); } catch { /* відкриється саме */ }
  }));

  // iPhone не зменшує сторінку, коли з'являється клавіатура, тож видиму частину рахуємо самі.
  const seenPart = window.visualViewport;
  function fitWindow() {
    const zoomed = seenPart.scale > 1.01;
    const top = zoomed ? 0 : Math.max(0, Math.round(seenPart.offsetTop));
    const keys = zoomed ? 0 : Math.max(0, Math.round(innerHeight - seenPart.height - seenPart.offsetTop));
    document.documentElement.style.setProperty('--vt', top + 'px');
    document.documentElement.style.setProperty('--kb', keys + 'px');
  }
  if (seenPart) ['resize', 'scroll'].forEach((x) => seenPart.addEventListener(x, fitWindow));

  // Дні для «Щотижня». Дата задачі завжди припадає на один з обраних днів.
  const dayBoxes = () => [...document.querySelectorAll('[name=day]')];
  const pickedDays = () => dayBoxes().filter((b) => b.checked).map((b) => Number(b.value));
  const setDays = (days) => dayBoxes().forEach((b) => { b.checked = days.includes(Number(b.value)); });
  function showDays() {
    const weekly = $('f-repeat').value === 'week';
    $('f-days').hidden = !weekly;
    if (weekly) $('f-first').textContent = 'Найближча: ' + dueText({ date: $('f-date').value || today() });
    showWhen();
  }
  let guessed = false; // день запропоновано нами: перший дотик до іншого його замінить
  let ownDate = false; // дату обрано вручну: дні шукаємо від неї, а не від сьогодні
  $('f-repeat').addEventListener('change', () => {
    if ($('f-repeat').value === 'week') {
      guessed = !$('f-date').value;
      if (guessed) $('f-date').value = today();
      setDays([Words.iso($('f-date').value)]);
    }
    showDays();
  });
  $('f-days').addEventListener('change', (e) => {
    if (guessed && e.target.checked) setDays([Number(e.target.value)]);
    guessed = false;
    if (!pickedDays().length) e.target.checked = true; // хоча б один день
    const from = ownDate && $('f-date').value > today() ? $('f-date').value : today();
    $('f-date').value = Words.align(Words.weekly(pickedDays()), from);
    showDays();
  });
  $('f-date').addEventListener('change', () => {
    const date = $('f-date').value;
    ownDate = !!date;
    guessed = false;
    if ($('f-repeat').value !== 'week') { showWhen(); return; }
    const days = pickedDays();
    if (date && days.length === 1) setDays([Words.iso(date)]);
    else if (date) $('f-date').value = Words.align(Words.weekly(days), date);
    showDays();
  });

  // Що розпізнано в рядку. Показуємо до збереження, щоб не було несподіванок.
  function heard(el, text) {
    const p = Words.parse(text, data.projects, new Date());
    const parts = [p.date && dueText(p), Words.repeatName(p.repeat), p.project && projectName(p.project)].filter(Boolean);
    el.textContent = parts.length ? '«' + p.text + '»: ' + parts.join(', ') : '';
    el.hidden = !parts.length;
    return p;
  }
  $('quick-text').addEventListener('input', () => heard($('quick-hint'), $('quick-text').value));
  $('f-text').addEventListener('input', () => {
    if (editing) return;
    const p = heard($('task-hint'), $('f-text').value);
    if (!touched) chooseProject(p.project || current());
  });

  // Enter зберігає, Shift+Enter починає новий рядок.
  $('f-text').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('task-form').requestSubmit(); }
  });
  $('search').addEventListener('input', () => { query = $('search').value.trim(); render(); });

  $('task-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const typed = $('f-text').value.trim();
    if (!typed) { $('f-text').value = ''; $('f-text').focus(); return; }
    const t = editing && find(editing);
    // Поля, заповнені вручну, важливіші за розпізнане в тексті.
    const p = editing ? { text: typed, date: '', time: '', project: '', repeat: '' } : Words.parse(typed, data.projects, new Date());
    const where = document.querySelector('[name=place]:checked').value;
    const time = $('f-time').value || p.time;
    const pick = $('f-repeat').value || p.repeat.split(':')[0];
    const date = $('f-date').value || p.date || ($('f-repeat').value === 'week' ? Words.align(Words.weekly(pickedDays()), today()) : time || pick ? today() : '');
    const repeat = $('f-repeat').value === 'week' ? Words.weekly(pickedDays())
      : pick === 'week' ? p.repeat
        : t && t.date === date && t.repeat.split(':')[0] === pick ? t.repeat : Words.anchor(pick, date);
    const picked = document.querySelector('[name=project]:checked');
    const project = picked ? picked.value : '';
    const values = { text: p.text, project, date, time, repeat, note: $('f-note').value.trim() };
    const id = t ? t.id : uid();
    commit(() => {
      if (t) { Object.assign(t, values); if (t.place !== where && !(t.place === 'done' && where === 'next')) place(t, where); }
      else data.tasks.push({ id, place: where, doneAt: 0, pos: lastPos(), ...values });
    }, t ? '' : addedText({ ...values, date: '' }));
    $('task-dialog').close();
    if (!t) reveal(id);
    if (t && thenFinish) finish(t.id);
  });
  // «Готово» спершу зберігає правки, а тоді завершує задачу.
  let thenFinish = false;
  $('f-done').addEventListener('click', () => { thenFinish = true; $('task-form').requestSubmit(); thenFinish = false; });
  $('f-delete').addEventListener('click', () => {
    const id = editing;
    $('task-dialog').close();
    commit(() => { data.tasks = data.tasks.filter((t) => t.id !== id); }, 'Задачу видалено', true);
  });

  // Показати щойно додану задачу: зняти пошук чи фільтр, що її ховає, і розгорнути її групу.
  function reveal(id) {
    const t = find(id);
    if (!t || !['all', 'project'].includes(view)) return;
    query = $('search').value = '';
    if (view === 'all' && filter && t.project !== filter) filter = '';
    render();
    const row = [...document.querySelectorAll('.all-section .item')].find((x) => x.dataset.id === id);
    if (!row) return;
    const group = row.closest('details');
    if (group && !group.open) { folded.set(group.dataset.group, false); group.open = true; }
    row.scrollIntoView({ block: 'center' });
    row.classList.add('fresh');
  }
  const addedText = (t) => (view === 'project' && t.project !== opened
    ? 'Додано ' + (t.project ? 'в проєкт «' + projectName(t.project) + '»' : 'без проєкту') : 'Додано' + (t.date ? ': ' + dueText(t) : ''));

  $('quick').addEventListener('submit', (e) => {
    e.preventDefault();
    const typed = $('quick-text').value.trim();
    if (!typed) return openTask();
    const p = Words.parse(typed, data.projects, new Date());
    const fresh = { id: uid(), place: 'next', note: '', doneAt: 0, pos: lastPos(), ...p, project: p.project || current() };
    commit(() => data.tasks.push(fresh), addedText(fresh), true);
    reveal(fresh.id);
    $('quick-text').value = '';
    $('quick-hint').hidden = true;
  });

  // ---------- Проєкти й копія ----------
  const plural = (n, one, few, many) => {
    const d = n % 10;
    const dd = n % 100;
    return n + ' ' + (d === 1 && dd !== 11 ? one : d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? few : many);
  };
  function counts(id, open) {
    const mine = open.filter((t) => t.project === id);
    const late = mine.filter(isLate).length;
    return mine.length ? plural(mine.length, 'відкрита задача', 'відкриті задачі', 'відкритих задач') + (late ? ', прострочено: ' + late : '') : 'Відкритих задач немає';
  }
  function renderProjects(open) {
    const list = sortedProjects();
    $('project-grid').replaceChildren(...(list.length ? list.map((p) => h('button', { class: 'project-card', 'data-color': colorOf(p.id), onclick: () => go('project', p.id) },
      h('span', { class: 't' }, p.name), p.about ? h('span', { class: 'about' }, p.about) : '', h('span', { class: 'm' }, counts(p.id, open))))
      : [h('div', { class: 'slot wide' }, 'Проєктів ще немає. Створи перший: назва, суть і колір.')]));
    if (view !== 'project') return;
    const p = data.projects.find((x) => x.id === opened);
    paint($('project-head'), p ? colorOf(p.id) : 'none');
    $('project-name').textContent = p ? p.name : 'Проєкт не знайдено';
    $('project-about').textContent = p ? p.about || '' : '';
    $('project-about').hidden = !p || !p.about;
    const mine = open.filter((t) => t.project === opened);
    const lateHere = mine.filter(isLate).length;
    $('project-count').textContent = !p ? '' : (mine.length ? plural(mine.length, 'задача', 'задачі', 'задач') : 'Задач немає') + (lateHere ? ', прострочено: ' + lateHere : '');
    $('project-edit').hidden = !p;
  }

  // Вибір проєкту в задачі.
  let touched = false;
  function chooseProject(id) {
    const option = (value, name, color) => {
      const input = h('input', { type: 'radio', name: 'project', value });
      input.checked = value === id;
      return h('label', { 'data-color': color }, input, h('span', null, name));
    };
    $('f-projects').replaceChildren(option('', 'Без проєкту', 'none'), ...sortedProjects().map((p) => option(p.id, p.name, colorOf(p.id))),
      h('button', { class: 'add', onclick: () => openProject('', (fresh) => { touched = true; chooseProject(fresh); }) }, 'Новий проєкт'));
    showChosen();
  }
  // На телефоні проєкти стоять в один ряд: прокручуємо його до обраного.
  function showChosen() {
    const row = $('f-projects');
    const mark = row.querySelector(':checked');
    if (mark) row.scrollLeft = mark.value ? mark.parentElement.offsetLeft - row.offsetLeft - 40 : 0;
  }
  $('f-projects').addEventListener('change', () => { touched = true; });

  // Готові кольори й палітра для свого.
  function drawColors(color, where = 'p-colors') {
    chosen = color;
    ['p-colors', 'l-colors', 'c-colors'].forEach((x) => $(x).replaceChildren());
    const any = h('input', { type: 'color', id: 'p-palette', 'aria-label': 'Свій колір з палітри' });
    const box = h('label', { class: 'palette', title: 'Свій колір з палітри' }, any, h('span', { 'aria-hidden': 'true' }));
    const own = (value) => { any.value = value; paint(box, value); box.classList.add('on'); };
    const pick = () => {
      chosen = any.value.toLowerCase();
      own(chosen);
      document.querySelectorAll('[name=color]').forEach((r) => { r.checked = false; });
    };
    any.addEventListener('input', pick);
    any.addEventListener('change', pick);
    if (isCustom(color)) own(color); else any.value = '#7c5cff';
    // Нотатка може бути й без кольору.
    $(where).replaceChildren(...(where === 'c-colors' ? ['', ...COLORS] : COLORS).map((c) => {
      const name = COLOR_NAMES[c] || 'Без кольору';
      const input = h('input', { type: 'radio', name: 'color', value: c, 'aria-label': name });
      input.checked = c === color;
      input.addEventListener('change', () => { chosen = c; box.classList.remove('on'); });
      return h('label', { 'data-color': c || 'none', title: name }, input, h('span', { 'aria-hidden': 'true' }));
    }), box);
  }

  // Вікно проєкту: назва, суть, колір.
  let project = '';
  let created = null;
  let chosen = '';
  function openProject(id, then) {
    const p = id ? data.projects.find((x) => x.id === id) : null;
    project = p ? p.id : '';
    created = then || null;
    $('project-title').textContent = p ? 'Проєкт' : 'Новий проєкт';
    $('p-name').value = p ? p.name : '';
    $('p-about').value = p ? p.about || '' : '';
    drawColors(p ? colorOf(p.id) : freeColor());
    $('p-delete').hidden = !p;
    $('project-dialog').showModal();
    if (!p) $('p-name').focus();
  }
  $('project-about').addEventListener('click', () => {
    $('project-about').setAttribute('aria-expanded', String($('project-about').getAttribute('aria-expanded') !== 'true'));
  });
  $('project-edit').addEventListener('click', () => openProject(opened));
  $('project-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('p-name').value.trim();
    if (!name) { $('p-name').value = ''; $('p-name').focus(); return; }
    const values = { name, about: $('p-about').value.trim(), color: chosen };
    const p = data.projects.find((x) => x.id === project);
    const id = p ? p.id : uid();
    commit(() => {
      if (p) Object.assign(p, values);
      else data.projects.push({ id, ...values, pos: Math.max(0, ...data.projects.map((x) => x.pos)) + 1 });
    }, p ? '' : 'Проєкт створено');
    $('project-dialog').close();
    if (created) created(id);
    else if (!p) go('project', id);
  });
  $('p-delete').addEventListener('click', () => {
    const id = project;
    $('project-dialog').close();
    commit(() => {
      data.projects = data.projects.filter((x) => x.id !== id);
      data.tasks.forEach((t) => { if (t.project === id) t.project = ''; });
    }, 'Проєкт видалено, його задачі лишилися без проєкту', true);
    go('projects');
  });

  // ---------- Tools: корисні посилання ----------
  // Застосунок з екрана iPhone відкриває чужі сайти у власному віконці. Адреса x-safari-https://
  // передає їх у Safari; способу назвати саме «браузер за замовчуванням» iPhone сайтам не дає.
  const onIphoneScreen = () => navigator.standalone === true && navigator.maxTouchPoints > 1;
  function openLink(e, url) {
    if (!onIphoneScreen()) return; // звичайне посилання: нова вкладка браузера
    e.preventDefault();
    location.assign('x-safari-' + url);
  }
  const siteOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
  function renderLinks() {
    const list = [...data.links].sort((a, b) => a.pos - b.pos);
    $('link-grid').replaceChildren(...(list.length ? list.map((l) => h('div', { class: 'link-card', 'data-color': l.color },
      h('a', { class: 'project-card', href: l.url, target: '_blank', rel: 'noopener noreferrer', onclick: (e) => openLink(e, l.url) },
        h('span', { class: 't' }, l.name), h('span', { class: 'm' }, siteOf(l.url))),
      h('button', { class: 'link-edit', 'aria-label': 'Редагувати: ' + l.name, title: 'Редагувати', onclick: () => openLinkForm(l.id) }, icon('edit'))))
      : [h('div', { class: 'slot wide' }, 'Посилань ще немає. Додай перше: назва, адреса і колір.')]));
  }
  let link = '';
  function openLinkForm(id) {
    const l = id ? data.links.find((x) => x.id === id) : null;
    link = l ? l.id : '';
    $('link-title').textContent = l ? 'Посилання' : 'Нове посилання';
    $('l-name').value = l ? l.name : '';
    $('l-url').value = l ? l.url : '';
    $('l-error').hidden = true;
    const used = data.links.map((x) => x.color);
    const times = (c) => used.filter((x) => x === c).length;
    drawColors(l ? l.color : COLORS.reduce((best, c) => (times(c) < times(best) ? c : best)), 'l-colors');
    $('l-delete').hidden = !l;
    $('link-dialog').showModal();
    if (!l) $('l-name').focus();
  }
  $('l-url').addEventListener('input', () => { $('l-error').hidden = true; });
  $('link-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('l-name').value.trim();
    if (!name) { $('l-name').value = ''; $('l-name').focus(); return; }
    const url = toUrl($('l-url').value);
    if (!url) { $('l-error').hidden = false; $('l-url').focus(); return; }
    const values = { name, url, color: chosen };
    const l = data.links.find((x) => x.id === link);
    commit(() => {
      if (l) Object.assign(l, values);
      else data.links.push({ id: uid(), ...values, pos: Math.max(0, ...data.links.map((x) => x.pos)) + 1 });
    }, l ? '' : 'Посилання додано');
    $('link-dialog').close();
  });
  $('l-delete').addEventListener('click', () => {
    const id = link;
    $('link-dialog').close();
    commit(() => { data.links = data.links.filter((x) => x.id !== id); }, 'Посилання видалено', true);
  });

  // ---------- Notes: нотатки ----------
  // Нотатка зберігається сама: через мить після зміни, при закритті вікна й коли застосунок згорнуто.
  let note = ''; // відкрита нотатка
  let noteFresh = false; // створена в цьому вікні: порожню не лишаємо
  let noteTouched = false;
  let noteSeen = ''; // що показано в редакторі, щоб помітити зміни з іншого пристрою
  let noteUser = '';
  let noteTimer = 0;
  let noteRange = null; // виділення, яке не має губитися від дотику до кнопок
  const editor = $('n-body');
  const findNote = () => data.notes.find((n) => n.id === note);
  const look = (n) => (n ? JSON.stringify([n.title, n.body, n.color]) : '');

  function renderNotes() {
    const list = [...data.notes].sort((a, b) => b.at - a.at);
    $('note-grid').replaceChildren(...(list.length ? list.map((n) => {
      const lines = Notes.text(n.body).split('\n').map((x) => x.trim()).filter(Boolean);
      const title = n.title || lines.shift() || 'Без назви';
      return h('button', { class: 'project-card note-card', 'data-color': n.color || 'none', onclick: () => openNote(n.id) },
        h('span', { class: 't' }, title), lines.length ? h('span', { class: 'about' }, lines.join(' ').slice(0, 300)) : '');
    }) : [h('div', { class: 'slot wide' }, 'Нотаток ще немає. Додай першу: назва і текст.')]));
    const n = note && findNote();
    if (n && !noteTouched && look(n) !== noteSeen) fillNote(n);
  }
  function fillNote(n) {
    $('n-title').value = n ? n.title : '';
    Notes.draw(editor, n ? n.body : []);
    drawColors(n ? n.color : '', 'c-colors');
    showNoteColor();
    noteSeen = look(n);
    noteTouched = false;
    noteRange = null;
    $('n-full').hidden = true;
    showEmpty();
    showMarks();
  }
  const showNoteColor = () => paint($('n-color'), chosen || 'none');
  function openColors(open) {
    $('c-colors').hidden = !open;
    $('n-color').setAttribute('aria-expanded', String(open));
  }
  $('n-color').addEventListener('click', () => openColors($('c-colors').hidden));
  ['input', 'change'].forEach((x) => $('c-colors').addEventListener(x, () => { showNoteColor(); noteChanged(); }));
  const showEmpty = () => editor.classList.toggle('blank', !editor.textContent && editor.querySelectorAll('br').length < 2);
  function openNote(id) {
    note = id || uid();
    noteFresh = !id;
    noteUser = data.user;
    $('note-title').textContent = id ? 'Нотатка' : 'Нова нотатка';
    fillNote(findNote());
    openColors(false);
    $('note-dialog').showModal();
    editor.scrollTop = 0;
    if (!id) $('n-title').focus();
  }
  function saveNote() {
    clearTimeout(noteTimer);
    // Після виходу з акаунта в іншій вкладці нотатка не має потрапити до чужих даних.
    if (!note || !noteTouched || (noteUser && data.user !== noteUser)) return;
    noteTouched = false;
    const values = { title: $('n-title').value.trim(), body: Notes.read(editor), color: chosen };
    const n = findNote();
    if (!n && !values.title && !Notes.text(values.body).trim()) return;
    noteSeen = look(values);
    commit(() => { if (n) Object.assign(n, values); else data.notes.push({ id: note, ...values }); });
  }
  function noteChanged() {
    noteTouched = true;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(saveNote, 800);
  }
  $('n-title').addEventListener('input', noteChanged);
  $('n-title').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); editor.focus(); }
  });
  editor.addEventListener('input', () => { showEmpty(); showMarks(); noteChanged(); });
  // Лише те оформлення, яке є на кнопках. Вставляємо текст без чужих стилів і картинок.
  const roomLeft = () => Notes.LIMIT - editor.textContent.length + String(getSelection()).length;
  // Увесь текст лишається в одному блоці, див. Notes.draw.
  function newLine() {
    document.execCommand('insertLineBreak');
    const caret = getSelection().rangeCount && getSelection().getRangeAt(0).getBoundingClientRect();
    if (caret && caret.bottom > editor.getBoundingClientRect().bottom - 12) editor.scrollTop += caret.height + 12;
  }
  editor.addEventListener('beforeinput', (e) => {
    if (/^format/.test(e.inputType) && !/^format(Bold|Underline|FontColor|Remove)$/.test(e.inputType)) e.preventDefault();
    if (e.inputType === 'insertFromDrop') e.preventDefault();
    if (!/^insert/.test(e.inputType) || e.isComposing) return;
    const full = roomLeft() < (e.data || ' ').length;
    $('n-full').hidden = !full;
    if (full) e.preventDefault();
    else if (e.inputType === 'insertParagraph') { e.preventDefault(); newLine(); }
  });
  editor.addEventListener('paste', (e) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
    const fits = text.slice(0, Math.max(0, roomLeft()));
    fits.split('\n').forEach((line, i) => {
      if (i) newLine();
      if (line) document.execCommand('insertText', false, line);
    });
    $('n-full').hidden = fits.length === text.length;
  });

  // Кнопки оформлення.
  const rgbOf = (color) => (String(color).match(/\d+/g) || []).slice(0, 3).join();
  const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join();
  function showMarks() {
    const mark = (name) => document.activeElement === editor && document.queryCommandState(name);
    $('n-bold').setAttribute('aria-pressed', String(mark('bold')));
    $('n-under').setAttribute('aria-pressed', String(mark('underline')));
    const now = document.activeElement === editor ? rgbOf(document.queryCommandValue('foreColor')) : '';
    const buttons = [...$('n-colors').children];
    const same = buttons.find((b) => now && (hexRgb(b.value) === now || rgbOf(getComputedStyle(b).color) === now)) || buttons[0];
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === same)));
  }
  function format(command, value) {
    editor.focus();
    if (noteRange && !editor.contains(getSelection().anchorNode)) {
      getSelection().removeAllRanges();
      getSelection().addRange(noteRange);
    }
    document.execCommand('styleWithCSS', false, false);
    document.execCommand(command, false, value);
    showMarks();
  }
  const INK_NAMES = { red: 'Червоний', orange: 'Помаранчевий', green: 'Зелений', blue: 'Синій', violet: 'Фіолетовий' };
  $('n-colors').replaceChildren(...[['', Notes.PLAIN], ...Object.entries(Notes.COLORS)].map(([name, hex]) => {
    const label = name ? INK_NAMES[name] + ' текст' : 'Звичайний колір тексту';
    return h('button', { class: 'ink-dot', value: hex, 'data-ink': name, 'aria-label': label, title: label, onclick: () => format('foreColor', hex) });
  }));
  $('n-bold').addEventListener('click', () => format('bold'));
  $('n-under').addEventListener('click', () => format('underline'));
  $('n-tools').addEventListener('mousedown', (e) => e.preventDefault()); // курсор лишається в тексті
  document.addEventListener('selectionchange', () => {
    const s = getSelection();
    if (!note || !s.rangeCount || !editor.contains(s.anchorNode)) return;
    noteRange = s.getRangeAt(0).cloneRange();
    showMarks();
  });

  $('note-form').addEventListener('submit', (e) => { e.preventDefault(); $('note-dialog').close(); });
  $('note-dialog').addEventListener('close', () => {
    saveNote();
    const n = findNote();
    if (n && noteFresh && !n.title && !Notes.text(n.body).trim()) commit(() => { data.notes = data.notes.filter((x) => x !== n); });
    note = '';
  });
  addEventListener('pagehide', saveNote);
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveNote(); });
  $('n-delete').addEventListener('click', () => {
    saveNote(); // щоб «Повернути» віддало й останні правки
    const n = findNote();
    note = '';
    $('note-dialog').close();
    if (n) commit(() => { data.notes = data.notes.filter((x) => x.id !== n.id); }, 'Нотатку видалено', true);
  });

  $('export').addEventListener('click', async () => {
    const name = 'fokus-' + today() + '.json';
    const file = new File([JSON.stringify({ projects: data.projects, tasks: data.tasks, links: data.links, notes: data.notes }, null, 2)], name, { type: 'application/json' });
    // На iPhone зручніше через «Поділитися», на комп'ютері через завантаження.
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; }
      catch (err) { if (err.name === 'AbortError') return; }
    }
    const a = h('a', { href: URL.createObjectURL(file), download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  });
  $('import').addEventListener('click', () => $('import-file').click());
  $('import-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    let next = null;
    let has = {}; // у старих копіях посилань і нотаток немає: тоді лишаємо теперішні
    try { const raw = JSON.parse(await file.text()); next = clean(raw); has = { links: Array.isArray(raw.links), notes: Array.isArray(raw.notes) }; } catch { /* повідомлення нижче */ }
    e.target.value = '';
    $('settings-dialog').close();
    if (!next) return toast('Це не схоже на копію «Just do iT». Нічого не змінено.');
    commit(() => { data.tasks = next.tasks; data.projects = next.projects; if (has.links) data.links = next.links; if (has.notes) data.notes = next.notes; }, 'Відновлено з копії. Задач: ' + next.tasks.length, true);
  });

  // ---------- Синхронізація ----------
  const sameItem = (kind, id) => data[kind].find((x) => x.id === id) || data.gone.find((g) => g.kind === kind && g.id === id);
  const store = {
    get user() { return data.user; },
    hasTasks: () => data.tasks.length > 0,
    // Перший вхід: усе, що є на пристрої, треба надіслати.
    claim(user) {
      data.user = user;
      KINDS.forEach((k) => data[k].forEach((x) => { x.at = x.at || Date.now(); x.dirty = true; }));
      save();
    },
    wipe() { data = blank(); filter = opened = ''; query = $('search').value = ''; undoList = null; $('toast').hidden = true; save(); render(); },
    pending: () => [...KINDS.flatMap((kind) => data[kind].filter((x) => x.dirty).map((item) => ({ kind, item }))),
      ...data.gone.filter((g) => g.dirty).map((g) => ({ kind: g.kind, item: { id: g.id, at: g.at, gone: true } }))].map(clone),
    sent(list) {
      list.forEach(({ kind, item }) => { const x = sameItem(kind, item.id); if (x && x.at === item.at) x.dirty = false; });
      save();
    },
    // Новіша зміна перемагає.
    mark: (kind) => data.marks[kind] || '',
    merge(kind, rows, mark) {
      let changed = false;
      rows.forEach(({ gone, ...row }) => {
        const mine = sameItem(kind, row.id);
        if (mine && mine.at >= row.at) return;
        changed = true;
        data[kind] = data[kind].filter((x) => x.id !== row.id);
        data.gone = data.gone.filter((g) => !(g.kind === kind && g.id === row.id));
        if (gone) data.gone.push({ kind, id: row.id, at: row.at, dirty: false });
        else data[kind].push({ ...row, dirty: false });
      });
      const moved = mark && mark !== data.marks[kind];
      if (moved) data.marks[kind] = mark;
      if (changed || moved) save();
      if (changed) render();
    },
    // Два пристрої могли разом набрати понад 5 задач у фокусі.
    trimFocus() {
      const extra = inPlace('focus').slice(FOCUS_LIMIT);
      if (extra.length) commit(() => extra.forEach((t) => place(t, 'next')), 'У «Just do it» було понад 5 задач. Зайві перенесено в «Далі».');
    }
  };

  // До входу видно лендінг, а вхід спливає віконцем поверх нього. Хто відкрив іконку з екрана телефона
  // або вже має тут задачі, бачить віконце одразу.
  // Посилання-запрошення #join=код відкриває в тому самому віконці реєстрацію.
  const inviteIn = () => (/^#join=([\w-]+)$/.exec(location.hash) || ['', ''])[1];
  let invite = inviteIn();
  let forgetting = false;
  let entering = !!invite || !!Sync.state().recovery || Sync.state().badLink || location.hash === '#login';
  const isRegular = () => !!data.user || navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  document.querySelectorAll('[data-enter]').forEach((b) => b.addEventListener('click', () => {
    history.pushState(null, '', '#login');
    entering = true;
    showSync();
  }));
  $('gate').addEventListener('close', () => {
    $('login-error').hidden = true;
    $('l-password').value = '';
    $('join-error').hidden = true;
    $('j-password').value = '';
    $('n-password').value = '';
    $('reset-error').hidden = true;
    forgetting = false;
    Sync.dropLink();
    if (!entering) return;
    entering = false;
    invite = '';
    history.replaceState(null, '', location.pathname);
  });
  // Дотик повз віконце закриває його.
  $('gate').addEventListener('pointerdown', (e) => { if (e.target === $('gate')) $('gate').close(); });
  addEventListener('popstate', () => {
    invite = inviteIn();
    if (Sync.state().signedIn && !invite) return;
    entering = !!invite || !!Sync.state().recovery || location.hash === '#login';
    showSync();
  });
  function showSync() {
    const s = Sync.state();
    // Самі дані в базі захищають її правила, а не цей екран.
    if (s.signedIn && !s.recovery) {
      Sync.dropLink();
      entering = false;
      if (location.hash === '#login' || inviteIn()) history.replaceState(null, '', location.pathname);
      if (invite) toast('Ти вже маєш акаунт. Це посилання для того, кого запрошуєш.');
      invite = '';
    }
    if ($(s.signedIn ? 'app' : 'land').hidden) {
      $('app').hidden = !s.signedIn;
      $('land').hidden = s.signedIn;
      window.scrollTo(0, 0);
      if (!s.signedIn) {
        if (isRegular()) entering = true;
        document.querySelectorAll('dialog[open]').forEach((d) => d.close());
        $('toast').hidden = true;
        history.replaceState(null, '', location.pathname + (invite ? '#join=' + invite : entering ? '#login' : ''));
        route();
      }
    }
    const joining = !!invite;
    const form = s.recovery ? 'reset' : joining ? 'join' : forgetting ? 'forgot' : 'login';
    ['login', 'join', 'forgot', 'reset'].forEach((id) => { $(id).hidden = id !== form; });
    $('gate').setAttribute('aria-labelledby', form === 'login' ? 'gate-title' : form + '-title');
    if (s.recovery) $('n-login').value = s.recovery.email;
    if (entering && !$('gate').open) {
      $('gate').showModal();
      if (form === 'join') $('j-login').focus();
      if (form === 'reset') $('n-password').focus();
      if (form === 'login' && s.badLink) {
        $('login-error').textContent = 'Посилання з листа вже використане або застаріле. Натисни «Забув пароль?», щоб отримати нове.';
        $('login-error').hidden = false;
      }
    }
    if (!entering && $('gate').open) $('gate').close();
    document.querySelectorAll('[data-sync-status]').forEach((el) => {
      el.textContent = s.signedIn ? s.name + (s.text === 'Синхронізовано' ? '' : ': ' + s.text.toLowerCase()) : s.text;
      el.title = s.signedIn ? s.text : '';
      // На телефоні рядок потрібен лише тоді, коли щось не так.
      if (el.classList.contains('sync-line')) el.hidden = s.text === 'Синхронізовано' || s.text === 'Синхронізую…';
    });
    $('account-text').textContent = 'Логін: ' + s.email.replace('@ifdelegateua.github.io', '') + '. ' + s.text + '.';
    $('p-login').value = s.email;
    if (document.activeElement !== $('a-name')) $('a-name').value = s.name;
  }
  $('login').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('login-go').disabled = true;
    const error = await Sync.login($('l-login').value.trim(), $('l-password').value);
    $('login-go').disabled = false;
    $('l-password').value = '';
    $('login-error').textContent = error;
    $('login-error').hidden = !error;
    if (error) { $('l-password').focus(); return; }
    render();
    window.scrollTo(0, 0);
  });
  const FORGOT = 'Надішлемо на пошту посилання, за яким можна задати новий пароль.';
  $('to-forgot').addEventListener('click', () => {
    forgetting = true;
    $('r-login').value = $('l-login').value;
    $('forgot-hint').textContent = FORGOT;
    $('forgot-error').hidden = true;
    showSync();
    $('r-login').focus();
  });
  $('to-login').addEventListener('click', () => {
    forgetting = false;
    $('login-error').hidden = true;
    showSync();
    $('l-login').focus();
  });
  $('forgot').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('forgot-go').disabled = true;
    const error = await Sync.forgot($('r-login').value.trim());
    $('forgot-go').disabled = false;
    $('forgot-error').textContent = error;
    $('forgot-error').hidden = !error;
    $('forgot-hint').textContent = error ? FORGOT : 'Якщо такий акаунт є, лист уже в дорозі. Перевір також «Спам» і відкрий посилання з листа.';
  });
  $('reset').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('reset-go').disabled = true;
    const error = await Sync.setPassword($('n-password').value);
    $('reset-go').disabled = false;
    $('reset-error').textContent = error;
    $('reset-error').hidden = !error;
    if (error) return;
    showSync();
    render();
    window.scrollTo(0, 0);
    toast('Новий пароль збережено.');
  });
  $('new-password').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('p-go').disabled = true;
    const error = await Sync.setPassword($('p-password').value);
    $('p-go').disabled = false;
    if (!error) $('p-password').value = '';
    $('p-text').textContent = error || 'Пароль змінено. На інших пристроях увійди з новим.';
    $('p-text').hidden = false;
  });
  $('join').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('j-login').value.trim();
    const password = $('j-password').value;
    $('join-go').disabled = true;
    let error = await Sync.join(invite, name, password);
    if (error) {
      $('join-go').disabled = false;
      $('join-error').textContent = error;
      $('join-error').hidden = false;
      return;
    }
    // Акаунт уже є, запрошення використане. Далі звичайний вхід.
    invite = '';
    history.replaceState(null, '', location.pathname + '#login');
    error = await Sync.login(name, password);
    $('join-go').disabled = false;
    $('j-password').value = '';
    showSync();
    if (error) {
      $('l-login').value = name;
      $('login-error').textContent = 'Акаунт створено, але увійти не вдалося. ' + error;
      $('login-error').hidden = false;
      return;
    }
    render();
    window.scrollTo(0, 0);
  });
  $('a-name').addEventListener('change', async () => {
    const name = $('a-name').value.trim();
    const error = name ? await Sync.rename(name) : '';
    $('account-text').textContent = error || $('account-text').textContent;
    if (!name) $('a-name').value = Sync.state().name;
  });
  $('sync-now').addEventListener('click', () => Sync.run());
  $('logout').addEventListener('click', async () => {
    const error = await Sync.logout();
    if (error) { $('settings-dialog').close(); toast(error); }
  });

  // ---------- Тема ----------
  $('themes').addEventListener('change', (e) => Theme.choose(e.target.value));
  Theme.apply();

  // ---------- Розмір тексту ----------
  // Окремо для кожного пристрою: на телефоні й комп'ютері зручно по-різному.
  const SIZE_KEY = 'fokus.size';
  function applySize() {
    let size = '';
    try { size = localStorage.getItem(SIZE_KEY) || ''; } catch { /* звичайний */ }
    if (!['small', 'large', 'huge'].includes(size)) size = '';
    document.documentElement.dataset.size = size;
    document.querySelectorAll('[name=size]').forEach((r) => { r.checked = r.value === size; });
  }
  $('sizes').addEventListener('change', (e) => {
    try { localStorage.setItem(SIZE_KEY, e.target.value); } catch { /* лише до перезавантаження */ }
    document.documentElement.dataset.size = e.target.value;
  });
  applySize();

  // ---------- Навігація ----------
  document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => go(b.dataset.tab)));
  document.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.open === 'note' || (b.dataset.open === 'task' && view === 'notes')) openNote();
    else if (b.dataset.open === 'link' || (b.dataset.open === 'task' && view === 'tools')) openLinkForm();
    else if (b.dataset.open === 'project' || (b.dataset.open === 'task' && view === 'projects')) openProject();
    else if (b.dataset.open === 'task') openTask();
    else $('settings-dialog').showModal();
  }));
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

  // На телефоні дії відкриваються свайпом рядка вліво. Відкритим лишається тільки один.
  document.querySelector('.columns').addEventListener('scroll', (e) => {
    const row = e.target;
    if (!row.classList || !row.classList.contains('item') || row.scrollLeft < 40) return;
    document.querySelectorAll('.item').forEach((x) => { if (x !== row && x.scrollLeft && !x.dataset.closing) { x.dataset.closing = '1'; x.scrollTo({ left: 0, behavior: 'smooth' }); setTimeout(() => delete x.dataset.closing, 400); } });
  }, true);

  // Зміни в іншій вкладці та перехід через північ.
  addEventListener('storage', (e) => { if (e.key === SIZE_KEY) applySize(); if (e.key === KEY) { data = load(); render(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
  setInterval(() => { if (!document.querySelector('dialog[open]') && !document.activeElement.closest('#focus, .panel')) render(); }, 60000);

  route();
  Sync.start(store, showSync);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && document.querySelector('link[rel=manifest]')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
