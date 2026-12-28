'use strict';
// Текст нотатки з мінімальним оформленням. Зберігаємо не HTML, а шматки [текст, позначки, колір]:
// позначки 'b' (жирний) і 'u' (підкреслений), колір із COLORS або ''. Рядки розділяє \n.
// eslint-disable-next-line no-unused-vars
const Notes = (() => {
  const LIMIT = 20000;
  // Код кольору живе лише в редакторі. Відтінок для світлої й темної тем задає styles.css.
  const COLORS = { red: '#b3261e', orange: '#964600', green: '#1a6e34', blue: '#1d4fd7', violet: '#6b2fc9' };
  const PLAIN = '#010101'; // звичайний колір тексту
  const nameOf = (hex) => Object.keys(COLORS).find((c) => COLORS[c] === hex) || '';

  // Приводить збережене чи імпортоване до відомого вигляду й склеює сусідні однакові шматки.
  function clean(raw) {
    const out = [];
    let left = LIMIT * 2;
    (Array.isArray(raw) ? raw : []).forEach((run) => {
      if (!Array.isArray(run) || typeof run[0] !== 'string') return;
      // Половинки емодзі й керівні символи база не прийме.
      const text = run[0].slice(0, left).replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').replace(/\p{Cs}|[\0-\x08\x0b-\x1f]/gu, '');
      if (!text) return;
      left -= text.length;
      const marks = ['b', 'u'].filter((m) => String(run[1]).includes(m)).join('');
      const color = Object.hasOwn(COLORS, run[2]) ? run[2] : '';
      const last = out[out.length - 1];
      if (last && last[1] === marks && last[2] === color) last[0] += text;
      else out.push([text, marks, color]);
    });
    return out;
  }
  const text = (runs) => runs.map((r) => r[0]).join('');

  // Малює текст у редакторі одним блоком, рядки розділяє сам \n. Окремий блок на рядок не годиться:
  // коли рядки зливаються, Chrome переносить колір у style, а його забороняє Content-Security-Policy.
  function draw(el, runs) {
    el.replaceChildren(...runs.map(([words, marks, color]) => {
      let node = document.createTextNode(words);
      const wrap = (tag) => { const box = document.createElement(tag); box.append(node); node = box; };
      if (marks.includes('u')) wrap('u');
      if (marks.includes('b')) wrap('b');
      if (color) { wrap('font'); node.setAttribute('color', COLORS[color]); }
      return node;
    }));
    // Порожній останній рядок видно лише тоді, коли після \n щось є.
    if (text(runs).endsWith('\n')) el.append(document.createElement('br'));
  }

  const toHex = (color) => {
    const rgb = /^rgba?\((\d+), ?(\d+), ?(\d+)/.exec(color);
    return rgb ? '#' + rgb.slice(1).map((n) => Number(n).toString(16).padStart(2, '0')).join('') : color.toLowerCase();
  };
  // Читає редактор назад. Браузери оформлюють по-різному: тегами або стилями, тому розуміємо обидва.
  function read(el) {
    const runs = [];
    let any = false;
    let ended = false; // рядок закінчено: наступне почнеться з нового
    const next = () => { if (ended) runs.push(['\n', '', '']); ended = false; any = true; };
    const walk = (node, bold, line, color) => node.childNodes.forEach((x) => {
      if (x.nodeType === 3) { if (x.data) { next(); runs.push([x.data, (bold ? 'b' : '') + (line ? 'u' : ''), color]); } return; }
      if (x.nodeType !== 1) return;
      if (x.tagName === 'BR') { next(); ended = true; return; }
      const block = /^(DIV|P|LI|UL|OL|H\d|BLOCKQUOTE|PRE)$/.test(x.tagName);
      if (block && any) ended = true;
      const { fontWeight: weight, textDecorationLine: under, color: ink } = x.style;
      const own = x.getAttribute('color') || ink;
      walk(x,
        weight ? weight === 'bold' || Number(weight) >= 600 : bold || /^(B|STRONG)$/.test(x.tagName),
        line || x.tagName === 'U' || under.includes('underline'),
        own ? nameOf(toHex(own)) : color);
      if (block && any) ended = true;
    });
    walk(el, false, false, '');
    // Останній \n без нічого після нього браузер ставить лише для показу.
    const last = runs[runs.length - 1];
    if (last && !ended && last[0].endsWith('\n')) last[0] = last[0].slice(0, -1);
    return clean(runs);
  }

  return { LIMIT, COLORS, PLAIN, clean, text, draw, read };
})();
