import { api } from '../api.js';
import { esc, fmt, icon, toast, showError, busy, todayStr, md, hm, clock, mdhm, parseDate, FULLNESS, KIND_ICON } from '../ui.js';

const SECTIONS = [
  ['fast', '斷食', 'timer', '#F1ECE4', '#3A332C'],
  ['food', '飲食', 'utensils', '#FBE7DB', '#9A3412'],
  ['water', '飲水', 'drop', '#E0E7FF', '#1E3A8A'],
  ['body', '身體', 'body', '#F1ECE4', '#3A332C'],
  ['sleep', '睡眠', 'moon', '#E0E7FF', '#3730A3'],
  ['exercise', '運動', 'dumbbell', '#DCFCE7', '#166534'],
  ['steps', '步數', 'walk', '#DCFCE7', '#166534'],
];
const LAYOUTS = [['long', '合併長圖'], ['square', '正方形'], ['separate', '一張一張']];
const ENG_DAY = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

function fastInfo(f) {
  const x = f.done || f.active;
  if (!x) return null;
  const end = x.end_at ? new Date(x.end_at) : new Date();
  const mins = (end - new Date(x.start_at)) / 60000;
  const ok = mins >= x.target_hours * 60;
  return {
    title: `${hm(mins)} · ${x.target_hours}:${24 - x.target_hours}${x.end_at ? (ok ? ' 達標' : ' 未達標') : ' 進行中'}`,
    sub: `${mdhm(x.start_at)} → ${x.end_at ? mdhm(x.end_at) : '現在'}`,
  };
}

function summaries(d) {
  const f = fastInfo(d.fast);
  const w = d.workouts;
  return {
    fast: f ? f.title : null,
    food: d.meals.length ? `${d.meals.length} 餐 · 食物清單和照片 · 全天 ${fmt(d.totals.kcal)} kcal` : null,
    water: d.water.ml ? `${fmt(d.water.ml)} / ${fmt(d.settings.water_goal)} ml` : null,
    body: d.weight ? `體重 ${fmt(d.weight.kg, 1)} kg` : null,
    sleep: d.sleep && d.sleep.minutes ? `${hm(d.sleep.minutes)}${d.sleep.bed ? ` · ${d.sleep.bed} → ${d.sleep.wake}` : ''}` : null,
    exercise: w.length ? `${w.map((x) => x.strong_name || x.name).join('、')} · ${fmt(w.reduce((t, x) => t + (x.minutes || 0), 0))} 分` : null,
    steps: d.activity && d.activity.steps ? `${fmt(d.activity.steps)} 步` : null,
  };
}

// ---------- 分享圖的內容（獨立的版面，不依賴 App 的樣式） ----------
const C = { ink: '#1F1B16', muted: '#6B6259', line: '#E8E1D7', accent: '#9A3412', soft: '#F7F3EE' };
const FONT = "-apple-system, 'PingFang TC', 'Noto Sans TC', 'Microsoft JhengHei', sans-serif";

function rowHtml(ic, bg, fg, title, sub, right = '') {
  return `<div style="display:flex;align-items:center;gap:12px">
    <span style="width:40px;height:40px;border-radius:12px;background:${bg};color:${fg};display:flex;align-items:center;justify-content:center;flex-shrink:0">${icon(ic, 20)}</span>
    <span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px"><span style="font-size:15px;font-weight:600">${esc(title)}</span>
    ${sub ? `<span style="font-size:12px;color:${C.muted}">${esc(sub)}</span>` : ''}</span>${right}</div>`;
}

function photoGrid(ids) {
  if (!ids.length) return '';
  const cols = ids.length === 1 ? 1 : 2;
  const h = ids.length === 1 ? 190 : 130;
  return `<div style="display:grid;grid-template-columns:repeat(${cols},minmax(0,1fr));gap:8px">${ids.map((id) =>
    `<img src="/api/food/photos/${id}" style="width:100%;height:${h}px;object-fit:cover;border-radius:14px;display:block" alt="">`).join('')}</div>`;
}

function mealHtml(m) {
  const items = m.items.map((it) => `<li style="display:flex;justify-content:space-between;gap:12px;padding:5px 0;border-bottom:1px dashed ${C.line}">
      <span>${esc(it.name)}</span><span style="color:${C.muted};white-space:nowrap">${it.amount ? `${fmt(it.amount, 1)} ${esc(it.unit)}` : ''}${it.state ? (it.state === 'raw' ? ' 生' : ' 熟') : ''}</span></li>`).join('');
  const meta = [m.time, m.fullness ? FULLNESS[m.fullness - 1] : null].filter(Boolean).join(' · ');
  return `<div style="display:flex;flex-direction:column;gap:8px">
    <div style="display:flex;align-items:baseline;gap:8px"><span style="font-size:16px;font-weight:700">${esc(m.category)}</span>
      <span style="font-size:12px;color:${C.muted}">${esc(meta)}${m.title ? ` · ${esc(m.title)}` : ''}</span></div>
    ${photoGrid(m.photos.slice(0, 4))}
    ${items ? `<ul style="margin:0;padding:0;list-style:none;font-size:14px;line-height:1.5">${items}</ul>` : ''}
    ${m.note ? `<p style="margin:0;font-size:13px;line-height:1.6;color:${C.muted}">備註：${esc(m.note)}</p>` : ''}
  </div>`;
}

function sectionBlocks(d, on) {
  const blocks = [];
  const add = (key, title, inner) => blocks.push({ key, html: `<section style="display:flex;flex-direction:column;gap:14px;padding-top:18px;border-top:1px solid ${C.line}">
    <h2 style="margin:0;font-size:15px;font-weight:700;color:${C.accent};letter-spacing:.04em">#${title}</h2>${inner}</section>` });
  const sec = Object.fromEntries(SECTIONS.map((s) => [s[0], s]));
  const r = (k, title, sub, right) => rowHtml(sec[k][2], sec[k][3], sec[k][4], title, sub, right);

  const f = fastInfo(d.fast);
  if (on.fast && f) add('fast', '斷食', r('fast', f.title, f.sub));
  const foodParts = [];
  if (on.water && d.water.ml) foodParts.push(r('water', '飲水', `${fmt(d.water.ml)} / ${fmt(d.settings.water_goal)} ml`));
  if (on.food) foodParts.push(...d.meals.map(mealHtml));
  if (foodParts.length) add('food', '飲食', foodParts.join(''));
  const bodyParts = [];
  if (on.body && d.weight) bodyParts.push(r('body', `${fmt(d.weight.kg, 1)} kg`, '體重'));
  if (on.sleep && d.sleep && d.sleep.minutes) bodyParts.push(r('sleep', hm(d.sleep.minutes), d.sleep.bed ? `${d.sleep.bed} → ${d.sleep.wake}` : '睡眠'));
  if (bodyParts.length) add('body', '身體', bodyParts.join(''));
  const exParts = [];
  if (on.exercise) exParts.push(...d.workouts.map((w) => rowHtml(KIND_ICON[w.kind] || 'pulse', '#DCFCE7', '#166534', w.strong_name || w.name,
    [w.time, w.minutes ? `${w.minutes} 分` : null, w.sets ? `${w.exercises} 個動作 ${w.sets} 組` : null, w.distance_km ? `${fmt(w.distance_km, 2)} km` : null].filter(Boolean).join(' · '))));
  if (on.steps && d.activity && d.activity.steps) exParts.push(r('steps', `${fmt(d.activity.steps)} 步`, '全天'));
  if (exParts.length) add('exercise', '運動', exParts.join(''));
  return blocks;
}

function header(d, on) {
  const [y, m, dd] = d.date.split('-');
  const showKcal = on.food && d.meals.length;
  return `<header style="display:flex;align-items:flex-end;justify-content:space-between;gap:12px">
    <div style="display:flex;flex-direction:column;gap:6px">
      <div style="font-size:12px;letter-spacing:.18em;color:${C.accent};font-weight:600">${y}.${m}.${dd} · ${ENG_DAY[parseDate(d.date).getDay()]}</div>
      <h1 style="margin:0;font-size:28px;font-weight:700;letter-spacing:.02em">${d.date === todayStr() ? '今天的紀錄' : `${Number(m)}/${Number(dd)} 的紀錄`}</h1>
    </div>
    ${showKcal ? `<div style="display:flex;flex-direction:column;align-items:flex-end">
      <span style="font-size:11px;color:${C.muted}">全天熱量</span>
      <span style="font-size:26px;font-weight:700;color:${C.accent};line-height:1.2">${fmt(d.totals.kcal)}<span style="font-size:12px;font-weight:400;color:${C.muted}"> kcal</span></span></div>` : ''}
  </header>`;
}

function footer(d) {
  return `<footer style="margin-top:auto;padding-top:14px;border-top:1px solid ${C.line};display:flex;justify-content:space-between;font-size:11px;color:${C.muted}">
    <span>#${d.date.replaceAll('-', '')}</span><span>飲食日記</span></footer>`;
}

function card(inner, { square = false } = {}) {
  return `<div class="share-card" style="width:390px;${square ? 'height:390px;overflow:hidden;' : ''}box-sizing:border-box;background:#FFFDF9;color:${C.ink};font-family:${FONT};padding:${square ? '24px' : '32px 24px 24px'};display:flex;flex-direction:column;gap:${square ? '14px' : '22px'}">${inner}</div>`;
}

function squareCard(d, on) {
  const s = summaries(d);
  const photos = on.food ? d.meals.flatMap((m) => m.photos).slice(0, 4) : [];
  const facts = SECTIONS.filter(([k]) => on[k] && s[k] && k !== 'food').slice(0, 4)
    .map(([k, label]) => `<div style="background:${C.soft};border-radius:12px;padding:8px 10px"><div style="font-size:10px;color:${C.muted}">${label}</div><div style="font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s[k])}</div></div>`).join('');
  const ph = photos.length ? `<div style="display:grid;grid-template-columns:repeat(${photos.length === 1 ? 1 : 2},minmax(0,1fr));gap:6px;flex:1;min-height:0">${photos.map((id) => `<img src="/api/food/photos/${id}" style="width:100%;height:100%;min-height:0;object-fit:cover;border-radius:12px;display:block" alt="">`).join('')}</div>` : '<div style="flex:1"></div>';
  return card(`${header(d, on)}${ph}<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px">${facts}</div>`, { square: true });
}

// 產生圖片用的函式庫放在 /food/vendor（不靠外部 CDN）
let libPromise = null;
function loadHtmlToImage() {
  if (!libPromise) {
    libPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '/food/vendor/html-to-image.js';
      s.onload = () => resolve(window.htmlToImage);
      s.onerror = () => { libPromise = null; reject(new Error('圖片產生器載入失敗，請重新整理再試一次')); };
      document.head.appendChild(s);
    });
  }
  return libPromise;
}

async function capture(node) {
  const lib = await loadHtmlToImage();
  await Promise.all([...node.querySelectorAll('img')].map((img) => (img.complete ? null : new Promise((r) => { img.onload = r; img.onerror = r; }))));
  return lib.toBlob(node, {
    pixelRatio: 1080 / 390, backgroundColor: '#FFFDF9', skipFonts: true, cacheBust: false,
    width: 390, height: node.offsetHeight, style: { transform: 'none' },
  });
}

export default {
  async render(el, params, query, alive) {
    const day = query.d || todayStr();
    const d = await api.get(`/day/${day}`);
    if (!alive()) return;
    const on = { ...d.settings.share_sections };
    let layout = d.settings.share_layout || 'long';
    const sums = summaries(d);

    el.innerHTML = `
      <header class="bar">
        <a class="icon-btn" href="#/?d=${day}" aria-label="返回">${icon('chev-left', 22)}</a>
        <h1>分享 ${md(day)}</h1><span class="bar-spacer"></span>
      </header>
      <div class="stack">
        <section class="stack-s" aria-label="分享哪些內容">
          <div class="label-row"><div class="label">1　分享哪些內容</div><button type="button" class="link" id="all">全選</button></div>
          <div class="card flush" id="cats"></div>
          <div class="tiny muted">熱量只顯示全天總熱量，不顯示每一餐。勾選會記住，下次直接沿用。</div>
        </section>
        <section class="stack-s" aria-label="版型">
          <div class="label">2　版型</div>
          <div class="layouts" role="radiogroup" aria-label="版型" id="layouts"></div>
        </section>
        <section class="stack-s" aria-label="預覽">
          <div class="label">預覽</div>
          <div class="preview" id="preview"></div>
        </section>
        <div class="action-bar two">
          <button type="button" class="btn outline big" id="save">${icon('download', 18)}存到相簿</button>
          <button type="button" class="btn primary big" id="share">${icon('share', 18)}分享</button>
        </div>
      </div>`;

    const $ = (s) => el.querySelector(s);
    function renderCats() {
      $('#cats').innerHTML = SECTIONS.map(([k, label, ic, bg, fg]) => {
        const has = Boolean(sums[k]);
        const checked = on[k] && has;
        return `<button type="button" role="checkbox" aria-checked="${checked}" class="cat-row ${has ? '' : 'disabled'}" data-k="${k}" ${has ? '' : 'disabled'}>
          <span class="cat-icon" style="background:${bg};color:${fg}">${icon(ic, 20)}</span>
          <span class="grow"><b>${label}</b><span class="tiny muted">${esc(sums[k] || '這天沒有資料')}</span></span>
          <span class="box ${checked ? 'on' : ''}">${checked ? icon('check', 14, 3.5) : ''}</span></button>`;
      }).join('');
    }
    function renderLayouts() {
      $('#layouts').innerHTML = LAYOUTS.map(([k, label]) => `<button type="button" role="radio" aria-checked="${layout === k}" class="layout ${layout === k ? 'on' : ''}" data-l="${k}">
        <span class="thumb ${k}"><i></i><i></i><i></i></span><span>${label}</span></button>`).join('');
    }
    function cards() {
      const blocks = sectionBlocks(d, on);
      if (layout === 'square') return [squareCard(d, on)];
      if (layout === 'separate') return blocks.map((b, i) => card(`${i === 0 ? header(d, on) : ''}${b.html.replace(`padding-top:18px;border-top:1px solid ${C.line}`, 'padding-top:0')}${footer(d)}`));
      return [card(`${header(d, on)}${blocks.map((b) => b.html).join('')}${footer(d)}`)];
    }
    function renderPreview() {
      const list = cards();
      $('#preview').innerHTML = list.length
        ? list.map((h) => `<div class="preview-frame">${h}</div>`).join('')
        : '<div class="tiny muted">沒有勾選任何有資料的項目</div>';
      fitPreview();
    }
    // 預覽縮小到螢幕寬度（實際輸出仍是 1080px 寬）
    function fitPreview() {
      for (const frame of el.querySelectorAll('.preview-frame')) {
        const c = frame.firstElementChild;
        const k = Math.min(1, frame.clientWidth / 390);
        c.style.transform = `scale(${k})`;
        c.style.transformOrigin = 'top left';
        frame.style.height = `${c.offsetHeight * k}px`;
      }
    }
    el.querySelector('#preview').addEventListener('load', fitPreview, true);
    const saveChoice = () => api.saveSettings({ share_sections: on, share_layout: layout }).catch(() => {});

    $('#cats').addEventListener('click', (e) => {
      const b = e.target.closest('[data-k]'); if (!b || b.disabled) return;
      on[b.dataset.k] = !on[b.dataset.k];
      renderCats(); renderPreview(); saveChoice();
    });
    $('#all').addEventListener('click', () => { SECTIONS.forEach(([k]) => { on[k] = true; }); renderCats(); renderPreview(); saveChoice(); });
    $('#layouts').addEventListener('click', (e) => {
      const b = e.target.closest('[data-l]'); if (!b) return;
      layout = b.dataset.l; renderLayouts(); renderPreview(); saveChoice();
    });

    async function makeFiles() {
      const nodes = [...el.querySelectorAll('#preview .share-card')];
      if (!nodes.length) throw new Error('沒有可以分享的內容');
      const files = [];
      for (let i = 0; i < nodes.length; i++) {
        const blob = await capture(nodes[i]);
        files.push(new File([blob], `food-${day}${nodes.length > 1 ? `-${i + 1}` : ''}.png`, { type: 'image/png' }));
      }
      return files;
    }
    function download(files) {
      for (const f of files) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(f); a.download = f.name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }
    }
    async function go(btn, preferShare) {
      await busy(btn, async () => {
        try {
          const files = await makeFiles();
          if (navigator.canShare && navigator.canShare({ files })) {
            // iPhone 的分享選單裡有「儲存影像」，存到相簿也走這裡
            await navigator.share({ files });
          } else {
            download(files);
            toast(preferShare ? '這個瀏覽器不支援直接分享，已改成下載圖片' : '已下載圖片');
          }
        } catch (err) {
          if (err && err.name === 'AbortError') return;
          showError(err);
        }
      }, '產生圖片中…');
    }
    $('#save').addEventListener('click', (e) => go(e.currentTarget, false));
    $('#share').addEventListener('click', (e) => go(e.currentTarget, true));

    renderCats(); renderLayouts(); renderPreview();
  },
};
