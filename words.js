'use strict';
// Розпізнає дату, час, проєкт і повторення в рядку та рахує дати повторень. Без доступу до сторінки.
const Words = (() => {
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const at = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const add = (s, n) => { const d = at(s); d.setDate(d.getDate() + n); return ymd(d); };
  const make = (y, m, d) => { const x = new Date(y, m - 1, d, 12); return x.getMonth() === m - 1 && x.getDate() === d ? ymd(x) : ''; };

  const DAYS = [
    ['неділю', 'неділі', 'неділя', 'нд'], ['понеділок', 'понеділка', 'пн'], ['вівторок', 'вівторка', 'вт'], ['середу', 'середи', 'середа', 'ср'],
    ['четвер', 'четверга', 'чт'], ["п'ятницю", "п'ятниці", "п'ятниця", 'пт'], ['суботу', 'суботи', 'субота', 'сб']
  ];
  const EVERY = ['щонеділі', 'щопонеділка', 'щовівторка', 'щосереди', 'щочетверга', "щоп'ятниці", 'щосуботи'];
  const MONTHS = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
  const L = '(?<![\\p{L}\\p{N}#.:])';
  const R = '(?![\\p{L}\\p{N}]|[.:]\\d)';
  const re = (body) => new RegExp(L + body + R, 'iu');
  const PREP = '(?:(?:до|на|у|в)\\s+)?';
  const nextDay = (now, wanted) => add(now, ((wanted - at(now).getDay() + 7) % 7) || 7);

  function parse(raw, projects, moment) {
    const now = ymd(moment);
    const out = { text: raw.trim(), date: '', time: '', project: '', repeat: '' };
    let s = ' ' + raw.replace(/[’ʼ`]/g, "'") + ' ';
    const take = (regex, use) => {
      const m = s.match(regex);
      if (!m || use(m) === false) return false;
      s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
      return true;
    };

    // Проєкт: #Назва, можна й частину назви, якщо вона підходить лише одному.
    const hash = s.search(/(?<![\p{L}\p{N}])#\p{L}/u);
    if (hash >= 0) {
      const tail = s.slice(hash + 1).toLowerCase();
      const norm = (n) => n.toLowerCase().replace(/[’ʼ`]/g, "'");
      const ends = (n) => !/[\p{L}\p{N}]/u.test(tail[n] || ' ');
      let hit = [...projects].sort((a, b) => b.name.length - a.name.length).find((p) => tail.startsWith(norm(p.name)) && ends(p.name.length));
      let length = hit ? hit.name.length : 0;
      if (!hit) {
        const word = tail.match(/^[\p{L}\p{N}'_-]+/u)[0];
        const close = projects.filter((p) => norm(p.name).startsWith(word.replace(/_/g, ' ')));
        if (close.length === 1) { hit = close[0]; length = word.length; }
      }
      if (hit) { out.project = hit.id; s = s.slice(0, hash) + ' ' + s.slice(hash + 1 + length); }
    }

    // Повторення
    // «щопонеділка і щочетверга», «щотижня пн, чт»
    const days = new Set();
    const also = '(?:(?:і|й|та)\\s+)?';
    EVERY.forEach((w, i) => take(re(also + w), () => { days.add(i || 7); }));
    if (!days.size && take(re('щотижня'), () => { out.repeat = 'week'; })) {
      DAYS.forEach((names, i) => take(re(also + PREP + '(?:' + names.join('|') + ')'), () => { days.add(i || 7); }));
    }
    if (days.size) { out.repeat = weekly([...days]); out.date = align(out.repeat, now); }
    if (!out.repeat) take(re('(?:щобудня|по буднях)'), () => { out.repeat = 'workday'; })
      || take(re('щодня'), () => { out.repeat = 'day'; })
      || take(re('щомісяця'), () => { out.repeat = 'month'; });

    // Дата
    const setDate = (d) => { if (!d) return false; out.date = d; return true; };
    const soon = (m, d) => {
      const y = at(now).getFullYear();
      const first = make(y, m, d);
      return first && first >= now ? first : make(y + 1, m, d) || first;
    };
    take(re(PREP + '(\\d{1,2})\\.(\\d{2})\\.(\\d{4})'), (m) => setDate(make(+m[3], +m[2], +m[1])))
      || take(re(PREP + '(\\d{1,2})\\s+(' + MONTHS.join('|') + ')'), (m) => setDate(soon(MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1])))
      || take(re(PREP + '(\\d{1,2})\\.(\\d{2})'), (m) => setDate(+m[2] >= 1 && +m[2] <= 12 ? soon(+m[2], +m[1]) : ''))
      || take(re(PREP + 'післязавтра'), () => setDate(add(now, 2)))
      || take(re(PREP + 'завтра'), () => setDate(add(now, 1)))
      || take(re(PREP + 'сьогодні'), () => setDate(now))
      || take(re('через\\s+(\\d{1,3})\\s+(?:день|дні|днів)'), (m) => setDate(add(now, +m[1])))
      || take(re('через\\s+(?:(\\d{1,2})\\s+)?(?:тиждень|тижні|тижнів)'), (m) => setDate(add(now, 7 * +(m[1] || 1))))
      || DAYS.some((names, i) => take(re(PREP + '(?:' + names.join('|') + ')'), () => setDate(nextDay(now, i))));

    // Час: 15:00, до 15:00, о 15
    take(re('(?:(?:до|на|о|об)\\s+)?([01]?\\d|2[0-3]):([0-5]\\d)'), (m) => { out.time = pad(m[1]) + ':' + m[2]; })
      || take(re('(?:о|об)\\s+([01]?\\d|2[0-3])'), (m) => { out.time = pad(m[1]) + ':00'; });
    if (out.time && !out.date) out.date = !out.repeat && out.time <= pad(moment.getHours()) + ':' + pad(moment.getMinutes()) ? add(now, 1) : now;
    if (out.repeat && !out.date) out.date = now;
    if (out.repeat === 'workday') out.date = workday(out.date);
    out.repeat = anchor(out.repeat, out.date);
    if (out.repeat) out.date = align(out.repeat, out.date);

    const text = s.replace(/\s+/g, ' ').replace(/\s+([,.;!?])/g, '$1').replace(/^[\s,;]+|[\s,;]+$/g, '');
    if (!text) return { text: raw.trim(), date: '', time: '', project: '', repeat: '' };
    if (out.date || out.project) out.text = text;
    return out;
  }

  function workday(date) {
    let d = date;
    while ([0, 6].includes(at(d).getDay())) d = add(d, 1);
    return d;
  }
  // Для «щомісяця» пам'ятаємо число, щоб після 28 лютого знову було 31 березня.
  // «Щотижня» без днів означає день тижня самої дати.
  const anchor = (repeat, date) => (repeat.startsWith('month') ? 'month:' + at(date).getDate() : repeat === 'week' ? 'week:' + iso(date) : repeat);
  const iso = (date) => at(date).getDay() || 7; // 1 = понеділок, 7 = неділя
  const weekly = (days) => 'week:' + [...new Set(days)].sort().join(',');
  const daysOf = (repeat) => (repeat.startsWith('week:') ? repeat.slice(5).split(',').map(Number) : []);
  // Найближчий день із обраних, починаючи з date.
  function align(repeat, date) {
    const days = daysOf(repeat);
    let d = date;
    while (days.length && !days.includes(iso(d))) d = add(d, 1);
    return d;
  }

  // Наступна дата після сьогоднішньої, якщо задачу закрито із запізненням.
  function next(repeat, date, now) {
    const [kind, day] = repeat.split(':');
    let d = date;
    for (let i = 1; i < 5000; i++) {
      if (kind === 'day') d = add(d, 1);
      else if (kind === 'workday') d = workday(add(d, 1));
      else if (kind === 'week') d = day ? align(repeat, add(d, 1)) : add(d, 7);
      else {
        const base = at(date);
        const last = new Date(base.getFullYear(), base.getMonth() + i + 1, 0, 12);
        last.setDate(Math.min(+day, last.getDate()));
        d = ymd(last);
      }
      if (d > now) return d;
    }
    return add(now, 1);
  }
  const NAMES = { day: 'щодня', workday: 'по буднях', week: 'щотижня', month: 'щомісяця' };
  const SHORT = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'нд'];
  function repeatName(r) {
    const days = daysOf(r);
    if (days.length === 7) return NAMES.day;
    if (days.length === 1) return EVERY[days[0] % 7];
    return (NAMES[r.split(':')[0]] || '') + (days.length ? ': ' + days.map((n) => SHORT[n - 1]).join(', ') : '');
  }
  const isRepeat = (r) => typeof r === 'string' && /^(day|workday|week(:[1-7](,[1-7]){0,6})?|month:([1-9]|[12]\d|3[01]))$/.test(r);
  return { parse, next, anchor, align, iso, weekly, daysOf, repeatName, isRepeat, ymd };
})();
if (typeof module !== 'undefined') module.exports = Words;
