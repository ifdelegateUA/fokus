'use strict';
// Тема сайту. Підключено без defer, щоб сторінка одразу малювалася в потрібних кольорах.
// Доки тему не обрано в налаштуваннях, вона така, як на пристрої.
const Theme = (() => {
  const KEY = 'fokus.theme';
  const system = matchMedia('(prefers-color-scheme:dark)');
  let chosen = '';
  try { chosen = localStorage.getItem(KEY) || ''; } catch { /* як на пристрої */ }
  if (!['light', 'dark'].includes(chosen)) chosen = '';

  const current = () => chosen || (system.matches ? 'dark' : 'light');
  function apply() {
    document.documentElement.dataset.theme = current();
    document.querySelector('meta[name=theme-color]').content = current() === 'dark' ? '#131317' : '#ffffff';
    document.querySelectorAll('[name=theme]').forEach((r) => { r.checked = r.value === current(); });
  }
  function choose(theme) {
    chosen = theme;
    try { localStorage.setItem(KEY, theme); } catch { /* лише до перезавантаження */ }
    apply();
  }
  system.addEventListener('change', apply);
  apply();
  return { apply, choose };
})();
