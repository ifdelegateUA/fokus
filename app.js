'use strict';
/* global Sync, Words */
(() => {
  const FOCUS_LIMIT = 5;
  const KEY = 'fokus.v1';
  const PLACES = ['focus', 'next', 'wait', 'done'];
  const COLORS = ['sky', 'pink', 'lime', 'orange', 'violet', 'mint', 'yellow'];
  const PLAN_KEY = 'fokus.plan';
  const $ = (id) => document.getElementById(id);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  // ---------- Дані ----------
  // at: коли змінено; dirty: зміну ще не надіслано; pos: порядок; gone: видалене, про що мають дізнатися інші пристрої.
  const KINDS = ['tasks', 'projects'];
  const blank = () => ({ projects: [], tasks: [], gone: [], user: '' });
  const num = (v, other) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : other);
  const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(new Date(v + 'T00:00'));
  const isTime = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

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
      .map((p, i) => ({ id: id(p.id), name: p.name.trim().slice(0, 60), color: COLORS.includes(p.color) ? p.color : '', pos: num(p.pos, i), at: num(p.at, 0), dirty: !!p.dirty }));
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
    const gone = (Array.isArray(raw.gone) ? raw.gone : [])
      .filter((g) => g && typeof g.id === 'string' && !ids.has(g.id) && KINDS.includes(g.kind))
      .map((g) => ({ kind: g.kind, id: g.id, at: num(g.at, 0), dirty: !!g.dirty }));
    return { projects, tasks, gone, user: typeof raw.user === 'string' ? raw.user : '' };
  }

  function load() {
    try {
      return clean(JSON.parse(localStorage.getItem(KEY))) || blank();
    } catch { return blank(); }
  }

  let data = load();
  let filter = '';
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
    return (isLate(t) ? 'прострочено: ' : '') + day + (t.time ? ' до ' + t.time : '');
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
    if (isFull()) return toast('У фокусі вже 5 задач. Спершу заверши або відклади одну.');
    commit(() => place(find(id), 'focus'), 'Додано у фокус', true);
  }

  // ---------- Малювання ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (tag === 'button') el.type = 'button';
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'onclick') el.addEventListener('click', v);
      else if (k === 'class') el.className = v;
      else if (k === 'disabled') el.disabled = v;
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

  function item(t, action) {
    return h('div', { class: 'item' + (t.place === 'done' ? ' done' : '') },
      t.place === 'done' ? null : h('button', { class: 'check', 'aria-label': 'Готово: ' + t.text, title: 'Готово', onclick: () => finish(t.id) }),
      h('span', { class: 'dot', 'data-color': colorOf(t.project), 'aria-hidden': 'true' }), opener(t), action);
  }
  const fill = (el, nodes, empty) => el.replaceChildren(...(nodes.length ? nodes : [h('p', { class: 'empty' }, empty)]));

  function render() {
    if (filter && !data.projects.some((p) => p.id === filter)) filter = '';
    const focus = inPlace('focus');
    const seen = (t) => !filter || t.project === filter;
    const doneToday = inPlace('done').filter((t) => ymd(new Date(t.doneAt)) === today()).sort((a, b) => b.doneAt - a.doneAt);
    const open = data.tasks.filter((t) => t.place !== 'done');

    $('focus-note').textContent = focus.length + ' з ' + FOCUS_LIMIT;
    const cards = focus.map((t, i) => i === 0
      ? h('article', { class: 'card now', 'data-color': colorOf(t.project) }, opener(t, h('span', { class: 'm' }, 'Зараз')),
        h('div', { class: 'buttons' }, btn('Готово', 'ink', () => finish(t.id), t), btn('Відкласти', 'white', () => later(t.id), t)))
      : h('article', { class: 'card', 'data-color': colorOf(t.project) }, opener(t),
        h('button', { class: 'round go', 'aria-label': 'Почати: ' + t.text, title: 'Почати зараз', onclick: () => start(t.id) })));
    if (!focus.length) cards.push(h('div', { class: 'slot wide' }, data.tasks.length
      ? 'Фокус порожній. Візьми задачу зі списку «Далі».'
      : 'Тут будуть до 5 задач, над якими працюєш зараз. Додай першу.'));
    else if (!isFull()) cards.push(h('div', { class: 'slot' }, 'Вільних місць: ' + (FOCUS_LIMIT - focus.length)));
    $('focus').replaceChildren(...cards);

    const missed = open.filter((t) => t.place !== 'focus' && isLate(t)).sort(byDue);
    $('late').hidden = !missed.length;
    if (missed.length) {
      $('late').textContent = 'Не загуби: ' + missed[0].text + (missed.length > 1 ? ' і ще ' + (missed.length - 1) : '') + ' (прострочено)';
      $('late').onclick = () => openTask(missed[0].id);
    }

    const full = isFull();
    fill($('next'), inPlace('next').filter(seen).sort(byDue).map((t) => {
      const b = btn('У фокус', 'quiet', () => focusOn(t.id), t);
      b.disabled = full;
      if (full) b.title = 'У фокусі вже 5 задач';
      return item(t, b);
    }), 'Черга порожня.');
    fill($('wait'), inPlace('wait').filter(seen).sort(byDue).map((t) => item(t, btn('Є відповідь', 'quiet', () => reopen(t.id), t))), 'Ні на кого не чекаєш.');
    const done = doneToday.filter(seen);
    $('done-box').hidden = !done.length;
    fill($('done'), done.map((t) => item(t, btn('Повернути', 'quiet', () => undone(t.id), t))), '');

    const entries = [{ id: '', name: 'Усі задачі' }, ...sortedProjects()];
    document.querySelectorAll('[data-projects]').forEach((box) => {
      const scroll = box.scrollLeft;
      box.replaceChildren(...entries.map((p) => h('button', {
        'data-color': p.id ? colorOf(p.id) : 'all', 'aria-pressed': String(filter === p.id), onclick: () => { filter = p.id; render(); }
      }, h('span', null, p.name), h('span', null, String(open.filter((t) => !p.id || t.project === p.id).length)))));
      box.scrollLeft = scroll;
    });

    const plan = candidates();
    let seenDay = '';
    try { seenDay = localStorage.getItem(PLAN_KEY); } catch { /* без позначки */ }
    $('plan-open').hidden = !plan.length;
    $('morning').hidden = !plan.length || seenDay === today();
    const lateCount = plan.filter(isLate).length;
    $('morning-text').textContent = (Sync.state().name ? Sync.state().name + ', що' : 'Що') + ' сьогодні головне?' + (focus.length ? ' У фокусі лишилося: ' + focus.length + '.' : '') + (lateCount ? ' Прострочено: ' + lateCount + '.' : '');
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

  function setView(view) {
    document.body.dataset.view = view;
    document.querySelectorAll('[data-tab]').forEach((b) => {
      if (b.dataset.tab === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
  }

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
      renderProjects();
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
    $('f-project').replaceChildren(h('option', { value: '' }, 'Без проєкту'), ...sortedProjects().map((p) => h('option', { value: p.id }, p.name)));
    $('f-project').value = t ? t.project : filter;
    $('f-date').value = t ? t.date : '';
    $('f-time').value = t ? t.time : '';
    $('f-note').value = t ? t.note : '';
    $('f-repeat').value = t ? t.repeat.split(':')[0] : '';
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
    if (!t) $('f-text').focus();
  }

  // Що розпізнано в рядку. Показуємо до збереження, щоб не було несподіванок.
  function heard(el, text) {
    const p = Words.parse(text, data.projects, new Date());
    const parts = [p.date && dueText(p), Words.repeatName(p.repeat), p.project && projectName(p.project)].filter(Boolean);
    el.textContent = parts.length ? '«' + p.text + '»: ' + parts.join(', ') : '';
    el.hidden = !parts.length;
    return p;
  }
  $('quick-text').addEventListener('input', () => heard($('quick-hint'), $('quick-text').value));
  $('f-text').addEventListener('input', () => { if (!editing) heard($('task-hint'), $('f-text').value); });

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
    const date = $('f-date').value || p.date || (time || pick ? today() : '');
    const repeat = t && t.date === date && t.repeat.split(':')[0] === pick ? t.repeat : Words.anchor(pick, date);
    const project = p.project && $('f-project').value === filter ? p.project : $('f-project').value;
    const values = { text: p.text, project, date, time, repeat, note: $('f-note').value.trim() };
    commit(() => {
      if (t) { Object.assign(t, values); if (t.place !== where && !(t.place === 'done' && where === 'next')) place(t, where); }
      else data.tasks.push({ id: uid(), place: where, doneAt: 0, pos: lastPos(), ...values });
    }, t ? '' : 'Задачу додано');
    $('task-dialog').close();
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

  $('quick').addEventListener('submit', (e) => {
    e.preventDefault();
    const typed = $('quick-text').value.trim();
    if (!typed) return;
    const p = Words.parse(typed, data.projects, new Date());
    commit(() => data.tasks.push({ id: uid(), place: 'next', note: '', doneAt: 0, pos: lastPos(), ...p, project: p.project || filter }),
      'Додано в «Далі»' + (p.date ? ': ' + dueText(p) : ''), true);
    $('quick-text').value = '';
    $('quick-hint').hidden = true;
  });

  // ---------- Проєкти й копія ----------
  function renderProjects() {
    $('project-list').replaceChildren(...sortedProjects().map((p) => {
      const input = h('input', { 'aria-label': 'Назва проєкту', maxlength: '60' });
      input.value = p.name;
      input.addEventListener('change', () => {
        const name = input.value.trim();
        const now = data.projects.find((x) => x.id === p.id);
        if (name && now) commit(() => { now.name = name; }); else input.value = p.name;
      });
      const swatch = h('button', {
        class: 'swatch', 'data-color': colorOf(p.id), 'aria-label': 'Змінити колір: ' + p.name, title: 'Змінити колір',
        onclick: () => {
          const now = data.projects.find((x) => x.id === p.id);
          if (now) commit(() => { now.color = COLORS[(COLORS.indexOf(colorOf(p.id)) + 1) % COLORS.length]; });
          swatch.dataset.color = colorOf(p.id);
        }
      });
      return h('div', { class: 'project-row' }, swatch, input, h('button', {
        class: 'btn danger', 'aria-label': 'Прибрати проєкт ' + p.name,
        onclick: () => {
          commit(() => {
            data.projects = data.projects.filter((x) => x.id !== p.id);
            data.tasks.forEach((t) => { if (t.project === p.id) t.project = ''; });
          });
          renderProjects();
        }
      }, 'Прибрати'));
    }));
  }
  $('project-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('p-name').value.trim();
    if (!name) return;
    commit(() => data.projects.push({ id: uid(), name, color: freeColor(), pos: Math.max(0, ...data.projects.map((p) => p.pos)) + 1 }));
    $('p-name').value = '';
    renderProjects();
  });

  $('export').addEventListener('click', async () => {
    const name = 'fokus-' + today() + '.json';
    const file = new File([JSON.stringify({ projects: data.projects, tasks: data.tasks }, null, 2)], name, { type: 'application/json' });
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
    try { next = clean(JSON.parse(await file.text())); } catch { /* повідомлення нижче */ }
    e.target.value = '';
    $('settings-dialog').close();
    if (!next) return toast('Це не схоже на копію «Фокуса». Нічого не змінено.');
    commit(() => { data.tasks = next.tasks; data.projects = next.projects; }, 'Відновлено з копії. Задач: ' + next.tasks.length, true);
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
    wipe() { data = blank(); undoList = null; $('toast').hidden = true; save(); render(); },
    pending: () => [...KINDS.flatMap((kind) => data[kind].filter((x) => x.dirty).map((item) => ({ kind, item }))),
      ...data.gone.filter((g) => g.dirty).map((g) => ({ kind: g.kind, item: { id: g.id, at: g.at, gone: true } }))].map(clone),
    sent(list) {
      list.forEach(({ kind, item }) => { const x = sameItem(kind, item.id); if (x && x.at === item.at) x.dirty = false; });
      save();
    },
    // Новіша зміна перемагає.
    merge(kind, rows) {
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
      if (changed) { save(); render(); }
    },
    // Два пристрої могли разом набрати понад 5 задач у фокусі.
    trimFocus() {
      const extra = inPlace('focus').slice(FOCUS_LIMIT);
      if (extra.length) commit(() => extra.forEach((t) => place(t, 'next')), 'У фокусі було понад 5 задач. Зайві перенесено в «Далі».');
    }
  };

  function showSync() {
    const s = Sync.state();
    document.querySelectorAll('[data-sync-status]').forEach((el) => {
      el.textContent = s.signedIn ? (s.name || s.email) + (s.text === 'Синхронізовано' ? '' : ': ' + s.text.toLowerCase()) : s.text;
      el.title = s.signedIn ? s.text : '';
    });
    $('signed-out').hidden = s.signedIn;
    $('account').hidden = !s.signedIn;
    $('account-text').textContent = s.email + '. ' + s.text + '.';
    if (document.activeElement !== $('a-name')) $('a-name').value = s.name;
  }
  function openLogin(error) {
    $('login-keep').hidden = !!data.user || !data.tasks.length;
    $('login-error').textContent = error || '';
    $('login-error').hidden = !error;
    $('settings-dialog').close();
    if (!$('login-dialog').open) $('login-dialog').showModal();
  }
  function openName() {
    const s = Sync.state();
    $('n-name').value = s.name || s.hint;
    $('name-error').hidden = true;
    $('name-dialog').showModal();
    $('n-name').select();
  }
  function backFromGoogle({ error, isNew }) {
    if (error) openLogin(error);
    else if (isNew) openName();
    else toast('Вхід виконано');
  }
  $('login-google').addEventListener('click', async () => {
    $('login-google').disabled = true;
    const error = await Sync.google();
    $('login-google').disabled = false;
    if (error) openLogin(error);
  });
  $('login-later').addEventListener('click', () => $('login-dialog').close());
  $('name-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('n-name').value.trim();
    if (!name) return;
    $('name-go').disabled = true;
    const error = await Sync.rename(name);
    $('name-go').disabled = false;
    $('name-error').textContent = error;
    $('name-error').hidden = !error;
    if (!error) { $('name-dialog').close(); render(); }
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
    if (error) { $('settings-dialog').close(); toast(error); } else renderProjects();
  });

  // ---------- Навігація ----------
  document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.tab)));
  document.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => {
    const signedIn = Sync.state().signedIn;
    if (b.dataset.open === 'task') openTask();
    else if (b.dataset.open === 'login' || (b.dataset.open === 'account' && !signedIn)) openLogin();
    else { renderProjects(); $('settings-dialog').showModal(); }
  }));
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

  // Зміни в іншій вкладці та перехід через північ.
  addEventListener('storage', (e) => { if (e.key === KEY) { data = load(); render(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
  setInterval(() => { if (!document.querySelector('dialog[open]') && !document.activeElement.closest('#focus, .panel')) render(); }, 60000);

  setView('focus');
  render();
  Sync.start(store, showSync, backFromGoogle);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && document.querySelector('link[rel=manifest]')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
