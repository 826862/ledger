import { showError, esc } from './ui.js';
import login from './views/login.js';
import home from './views/home.js';
import workout from './views/workout.js';
import calendar from './views/calendar.js';
import settings from './views/settings.js';
import foods from './views/foods.js';

// 舊版的網址導到新的單頁畫面
const redirects = {
  '/body': (q) => `#/?${new URLSearchParams({ ...q, tab: 'body' })}`,
  '/share': (q) => `#/?${new URLSearchParams(q)}`,
  '/sources': () => '#/settings', // 運動資料來源頁已拿掉（改用截圖匯入）
  '/meal/new': (q) => `#/?${new URLSearchParams({ ...(q.d ? { d: q.d } : {}), add: 'meal' })}`,
  '/workout/new': (q) => `#/?${new URLSearchParams({ ...(q.d ? { d: q.d } : {}), tab: 'body', add: 'workout' })}`,
};

const routes = [
  ['/login', login],
  ['/', home],
  ['/workout/:id', workout],
  ['/calendar', calendar],
  ['/settings', settings],
  ['/foods', foods],
];

function match(path) {
  const parts = path.split('/').filter(Boolean);
  for (const [pattern, view] of routes) {
    const pp = pattern.split('/').filter(Boolean);
    if (pp.length !== parts.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < pp.length; i++) {
      if (pp[i].startsWith(':')) params[pp[i].slice(1)] = decodeURIComponent(parts[i]);
      else if (pp[i] !== parts[i]) { ok = false; break; }
    }
    if (ok) return { view, params };
  }
  return null;
}

let renderId = 0;
let lastPath = null;
async function router() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  if (redirects[path]) { location.replace(redirects[path](query)); return; }
  const found = match(path) || match('/');
  const el = document.getElementById('view');
  const id = ++renderId;
  el.className = found.view === home ? 'view home' : 'view no-tabs';
  // 同一頁只換日期／分頁時不閃「載入中」，也不跳回頂端以外的位置
  const samePage = lastPath === path;
  lastPath = path;
  if (!samePage) el.innerHTML = '<div class="loading">載入中…</div>';
  window.scrollTo(0, 0);
  try {
    await found.view.render(el, found.params, query, () => id === renderId);
  } catch (err) {
    if (id !== renderId) return;
    if (err.status === 401) return;
    el.innerHTML = `<div class="empty">${esc(err.message || '載入失敗')}<br><a href="#/">回到今天</a></div>`;
    showError(err);
  }
}

window.addEventListener('hashchange', router);

// 每次打開都從「今天」開始：Safari 會記住上次看的網址（例如 ?d=昨天），開啟時把日期拿掉
(function startOnToday() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  if (path !== '/' || !qs) return;
  const q = new URLSearchParams(qs);
  if (!q.has('d')) return;
  q.delete('d');
  const rest = q.toString();
  history.replaceState(null, '', `#/${rest ? `?${rest}` : ''}`);
})();
// 放在背景超過 10 分鐘再回來：首頁跳回今天（過了半夜也會換成新的一天）
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (!hiddenAt || Date.now() - hiddenAt < 10 * 60000) return;
  hiddenAt = 0;
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  if (path !== '/') return;
  const q = new URLSearchParams(qs || '');
  q.delete('d');
  const next = `#/${q.toString() ? `?${q}` : ''}`;
  if (location.hash === next || (next === '#/' && !location.hash)) router(); else location.hash = next;
});
router();
