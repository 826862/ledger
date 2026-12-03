import { icon, showError, esc } from './ui.js';
import login from './views/login.js';
import today from './views/today.js';
import meal from './views/meal.js';
import body from './views/body.js';
import workout from './views/workout.js';
import workoutForm from './views/workout-form.js';
import sources from './views/sources.js';
import share from './views/share.js';
import calendar from './views/calendar.js';
import settings from './views/settings.js';
import foods from './views/foods.js';

// [路徑樣式, 畫面, 底部選單要亮的分頁（null = 不顯示選單）]
const routes = [
  ['/login', login, null],
  ['/', today, 'today'],
  ['/meal/new', meal, null],
  ['/meal/:id', meal, null],
  ['/body', body, 'body'],
  ['/workout/new', workoutForm, null],
  ['/workout/:id', workout, 'body'],
  ['/sources', sources, 'body'],
  ['/share', share, null],
  ['/calendar', calendar, 'calendar'],
  ['/settings', settings, 'settings'],
  ['/foods', foods, 'settings'],
];

function match(path) {
  const parts = path.split('/').filter(Boolean);
  for (const [pattern, view, tab] of routes) {
    const pp = pattern.split('/').filter(Boolean);
    if (pp.length !== parts.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < pp.length; i++) {
      if (pp[i].startsWith(':')) params[pp[i].slice(1)] = decodeURIComponent(parts[i]);
      else if (pp[i] !== parts[i]) { ok = false; break; }
    }
    if (ok) return { view, tab, params };
  }
  return null;
}

const TABS = [
  ['today', '#/', 'list', '今日'],
  ['body', '#/body', 'pulse', '身體'],
  ['calendar', '#/calendar', 'calendar', '月曆'],
  ['settings', '#/settings', 'sliders', '設定'],
];

function renderTabbar(active, query) {
  const bar = document.getElementById('tabbar');
  if (!active) { bar.hidden = true; return; }
  bar.hidden = false;
  // 今日和身體之間切換時，保留正在看的日期
  const d = query.d ? `?d=${encodeURIComponent(query.d)}` : '';
  bar.innerHTML = TABS.map(([key, href, ic, label]) => {
    const h = key === 'today' || key === 'body' ? `${href}${d}` : href;
    return `<a href="${esc(h)}" ${key === active ? 'aria-current="page"' : ''}>${icon(ic, 22)}${label}</a>`;
  }).join('');
}

let renderId = 0;
async function router() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  const found = match(path) || match('/');
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  const el = document.getElementById('view');
  const id = ++renderId;
  renderTabbar(found.tab, query);
  el.classList.toggle('no-tabs', !found.tab);
  el.innerHTML = '<div class="loading">載入中…</div>';
  window.scrollTo(0, 0);
  try {
    await found.view.render(el, found.params, query, () => id === renderId);
  } catch (err) {
    if (id !== renderId) return;
    if (err.status === 401) return;
    el.innerHTML = `<div class="empty">${esc(err.message || '載入失敗')}<br><a href="#/">回到今日</a></div>`;
    showError(err);
  }
}

window.addEventListener('hashchange', router);
router();
