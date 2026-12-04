// The pond's mode, set before the first paint so a night visit never flashes day: the last visit's choice, or on a first visit
// the system's dark setting; and rose quartz if it was left on. (pond.js switches it; mode.css colours the page by it.)
(() => {
  let s = {}; try { s = localStorage; } catch {}
  const r = document.documentElement, m = s['pond-mode'] || (matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day');
  r.dataset.mode = m === 'night' ? 'night' : 'day';
  if (s['pond-rose'] === '1') r.setAttribute('data-rose', '');
})();
