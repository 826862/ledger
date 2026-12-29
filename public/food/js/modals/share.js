// 分享給教練：依卡片上的勾選產生圖卡（全天總熱量＋蛋白質／碳水／脂肪）＋文字摘要
import { esc, fmt, icon, toast, showError, panel, zhDate, hm, mdhm, FULLNESS, SLEEP_QUALITY, addDays, weekday, busy } from '../ui.js';
import { api } from '../api.js';
import { typeLabel } from './workout.js';

const C = { navy: '#232946', ink: '#1E2438', muted: '#64748B', faint: '#94A3B8', soft: '#F6F7FB', line: '#F1F5F9' };
const FONT = "-apple-system, 'PingFang TC', 'Noto Sans TC', 'Microsoft JhengHei', sans-serif";
const stLabel = (s) => (s === 'raw' ? '生' : s === 'cooked' ? '熟' : '');
const itemText = (it) => `${it.name}${it.amount ? `（${stLabel(it.state)}${fmt(it.amount, 1)}${it.unit}）` : ''}`;

let libPromise = null;
function loadLib() {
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

function fastLine(d) {
  const f = d.fast.done || d.fast.active;
  if (!f) return null;
  const end = f.end_at ? new Date(f.end_at) : new Date();
  const mins = (end - new Date(f.start_at)) / 60000;
  return { title: `${hm(mins)}（${f.target_hours}:${24 - f.target_hours}）${f.end_at ? (mins >= f.target_hours * 60 ? '達標' : '') : '進行中'}`, sub: `${mdhm(f.start_at)} → ${f.end_at ? mdhm(f.end_at) : '現在'}` };
}

function workoutDetail(w) {
  if (w.note) return w.note;
  if (w.strong_id) return `${w.exercises} 個動作 · ${w.sets} 組 · 總量 ${fmt(w.volume)} kg`;
  return [w.kcal !== null ? `${fmt(w.kcal)} kcal` : null, w.avg_hr ? `平均心率 ${w.avg_hr}` : null, w.distance_km ? `${fmt(w.distance_km, 2)} km` : null].filter(Boolean).join(' · ');
}

// 依勾選整理要分享的內容
export function pick(d, on) {
  return {
    weight: on('weight') && d.weight ? d.weight.kg : null,
    water: on('water') && d.water.ml ? d.water.ml : null,
    fast: on('fast') ? fastLine(d) : null,
    sleep: on('sleep') && d.sleep && d.sleep.minutes !== null && d.sleep.minutes !== undefined ? d.sleep : null,
    steps: on('steps') && d.activity && d.activity.steps ? d.activity.steps : null,
    meals: d.meals.filter((m) => on(`meal:${m.id}`)),
    workouts: d.workouts.filter((w) => on(`workout:${w.id}`)),
  };
}

function cardHtml(d, p) {
  const box = (label, value, color = C.navy) => `<div style="background:${C.soft};border-radius:16px;padding:12px;display:flex;align-items:center;justify-content:space-between;gap:8px">
      <span style="font-size:12px;font-weight:700;color:${C.muted}">${label}</span><span style="font-size:16px;font-weight:900;color:${color}">${value}</span></div>`;
  const metrics = [
    p.weight !== null ? box('晨起體重', `${fmt(p.weight, 1)} kg`) : '',
    p.water !== null ? box('飲水量', `${fmt(p.water / 1000, 1)} L`, '#0284C7') : '',
    p.steps !== null ? box('步數', fmt(p.steps)) : '',
    p.sleep ? box('睡眠', p.sleep.minutes === 0 ? '沒睡' : hm(p.sleep.minutes), '#4338CA') : '',
  ].filter(Boolean);
  const meals = p.meals.map((m) => {
    const photo = m.photos[0];
    return `<div style="background:${C.soft};border-radius:16px;padding:14px;display:flex;gap:12px;align-items:flex-start">
      ${photo ? `<img src="/api/food/photos/${photo}" style="width:80px;height:80px;border-radius:12px;object-fit:cover;flex-shrink:0;display:block" alt="">`
        : `<div style="width:56px;height:56px;border-radius:12px;background:#fff;color:${C.navy};display:flex;align-items:center;justify-content:center;flex-shrink:0;font-weight:800;font-size:12px;text-align:center">${esc(m.category)}</div>`}
      <div style="flex:1;min-width:0">
        <div style="font-size:14px;font-weight:900;color:${C.navy}">${esc(m.category)} <span style="font-size:11px;font-weight:500;color:${C.faint};margin-left:4px">${esc(m.time)}${m.fullness ? ` ・ ${FULLNESS[m.fullness - 1]}` : ''}</span></div>
        <p style="margin:6px 0 0;font-size:12px;line-height:1.65;color:#334155;font-weight:500">${esc(m.items.map(itemText).join('、') || '（沒有填食物）')}</p>
        ${m.note ? `<p style="margin:4px 0 0;font-size:11px;color:${C.faint}">備註：${esc(m.note)}</p>` : ''}
      </div></div>`;
  }).join('');
  const workouts = p.workouts.map((w) => `<div style="background:${C.soft};border-radius:16px;padding:14px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px">
        <span style="font-size:14px;font-weight:900;color:${C.navy}">${esc(w.strong_name || w.name)}</span>
        <span style="font-size:11px;font-weight:700;color:#EA580C;background:#FFF7ED;padding:2px 8px;border-radius:6px;white-space:nowrap">${esc(typeLabel(w.kind))}${w.minutes ? `・${w.minutes}分鐘` : ''}</span></div>
      ${workoutDetail(w) ? `<p style="margin:0;font-size:12px;line-height:1.65;color:#334155;white-space:pre-line;font-weight:500">${esc(workoutDetail(w))}</p>` : ''}</div>`).join('');
  const sec = (title, inner) => `<div style="margin-top:18px;display:flex;flex-direction:column;gap:12px">
      <div style="font-size:12px;font-weight:800;color:${C.faint};letter-spacing:.06em">${title}</div>${inner}</div>`;
  return `<div class="share-card" style="width:420px;box-sizing:border-box;background:#fff;padding:24px;font-family:${FONT};color:${C.ink}">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding-bottom:16px;border-bottom:1px solid ${C.line}">
      <div><div style="font-size:11px;font-weight:700;color:${C.faint};letter-spacing:.08em">DAILY NUTRITION &amp; TRAINING</div>
        <div style="font-size:20px;font-weight:900;color:${C.navy};margin-top:2px">${zhDate(d.date)}</div></div>
      ${d.meals.length ? `<span style="padding:4px 10px;border-radius:999px;background:#EEF0F6;color:${C.navy};font-size:12px;font-weight:800;white-space:nowrap">總熱量 ${fmt(d.totals.kcal)} kcal</span>` : ''}
    </div>
    ${metrics.length ? `<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:16px">${metrics.join('')}</div>` : ''}
    ${p.fast ? sec('#斷食', `<div style="background:${C.soft};border-radius:16px;padding:12px 14px"><div style="font-size:14px;font-weight:900;color:${C.navy}">${esc(p.fast.title)}</div><div style="font-size:11px;color:${C.faint};margin-top:2px">${esc(p.fast.sub)}</div></div>`) : ''}
    ${meals ? sec('#飲食紀錄', `${macroStrip(d.totals)}${meals}`) : ''}
    ${workouts ? sec('#運動與重訓', workouts) : ''}
    ${p.sleep && (p.sleep.bed || p.sleep.quality) ? `<div style="margin-top:12px;font-size:11px;color:${C.faint}">睡眠 ${esc(p.sleep.bed || '?')} → ${esc(p.sleep.wake || '?')}${p.sleep.quality ? `・${SLEEP_QUALITY[p.sleep.quality - 1]}` : ''}</div>` : ''}
    <div style="margin-top:22px;padding-top:12px;border-top:1px solid ${C.line};display:flex;justify-content:space-between;font-size:11px;font-weight:600;color:${C.faint}">
      <span>#${d.date.replaceAll('-', '')}</span><span style="color:${C.navy};font-weight:800">飲食日記</span></div>
  </div>`;
}

// 全天營養總計：熱量、蛋白質、碳水、脂肪各一格；營養素比例（熱量占比）放在下面
function macroStrip(t) {
  const cal = { protein: (t.protein || 0) * 4, carb: (t.carb || 0) * 4, fat: (t.fat || 0) * 9 };
  const sum = cal.protein + cal.carb + cal.fat;
  const pct = (k) => (sum ? `${Math.round((cal[k] / sum) * 100)}%` : '');
  const box = (label, val, unit, color, sub = '') => `<div style="background:${C.soft};border-radius:12px;padding:10px 6px;text-align:center">
      <div style="font-size:11px;font-weight:700;color:${C.faint}">${label}</div>
      <div style="font-size:17px;font-weight:900;color:${color};margin-top:2px">${val}<span style="font-size:10px;font-weight:700;color:${C.faint};margin-left:2px">${unit}</span></div>
      ${sub ? `<div style="font-size:10px;font-weight:700;color:${C.faint}">${sub}</div>` : ''}</div>`;
  return `<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px">
      ${box('熱量', fmt(t.kcal), 'kcal', C.navy)}
      ${box('蛋白質', fmt(t.protein, 1), 'g', '#2563EB', pct('protein'))}
      ${box('碳水', fmt(t.carb, 1), 'g', '#D97706', pct('carb'))}
      ${box('脂肪', fmt(t.fat, 1), 'g', '#DB2777', pct('fat'))}</div>`;
}

function textSummary(d, p) {
  const lines = [`📅 ${zhDate(d.date)}`];
  if (p.weight !== null) lines.push(`⚖️ 晨起體重：${fmt(p.weight, 1)} kg`);
  if (p.water !== null) lines.push(`💧 飲水量：${fmt(p.water / 1000, 1)} L`);
  if (p.sleep) lines.push(`😴 睡眠：${p.sleep.minutes === 0 ? '沒睡（熬夜）' : hm(p.sleep.minutes)}${p.sleep.bed ? `（${p.sleep.bed} → ${p.sleep.wake}）` : ''}`);
  if (p.steps !== null) lines.push(`🚶 步數：${fmt(p.steps)}`);
  if (p.fast) lines.push(`⏱️ 斷食：${p.fast.title}`);
  if (p.meals.length) {
    lines.push(`\n🍽️ 飲食紀錄（全天總熱量 ${fmt(d.totals.kcal)} kcal｜蛋白質 ${fmt(d.totals.protein, 1)}g・碳水 ${fmt(d.totals.carb, 1)}g・脂肪 ${fmt(d.totals.fat, 1)}g）：`);
    p.meals.forEach((m) => lines.push(`• ${m.category}（${m.time}）：${m.items.map(itemText).join('、')}`));
  }
  if (p.workouts.length) {
    lines.push('\n🔥 運動與重訓：');
    p.workouts.forEach((w) => {
      const det = workoutDetail(w);
      lines.push(`• ${w.strong_name || w.name}（${typeLabel(w.kind)}${w.minutes ? `・${w.minutes}分鐘` : ''}）${det ? `\n  ${det.replace(/\n/g, '\n  ')}` : ''}`);
    });
  }
  return lines.join('\n');
}

// 把照片抓下來、縮成 240px，換成 data: 圖片，畫圖卡時就一定畫得出來
async function inlineImg(img) {
  try {
    const res = await fetch(img.getAttribute('src'), { credentials: 'same-origin' });
    if (!res.ok) throw new Error();
    const bmp = await createImageBitmap(await res.blob());
    const size = 240;
    const scale = Math.max(size / bmp.width, size / bmp.height);
    const c = document.createElement('canvas'); c.width = size; c.height = size;
    const w = bmp.width * scale; const h = bmp.height * scale;
    c.getContext('2d').drawImage(bmp, (size - w) / 2, (size - h) / 2, w, h);
    const url = c.toDataURL('image/jpeg', 0.85);
    await new Promise((r) => { img.onload = r; img.onerror = r; img.src = url; });
  } catch {
    // 抓不到就換成淡色方塊，不要留白框
    img.replaceWith(Object.assign(document.createElement('div'), { style: img.getAttribute('style') + ';background:#EEF0F6' }));
  }
}

// 這天的勾選：手動勾過的照手動的，沒動過就用預設（飲食紀錄、飲水、運動打勾，其他不勾）
export function onFor(d) {
  const share = d.share || {};
  return (k) => (k in share ? Boolean(share[k]) : k === 'water' || k.startsWith('meal:') || k.startsWith('workout:'));
}
const isEmpty = (p) => !p.meals.length && !p.workouts.length && p.weight === null && p.water === null && !p.fast && !p.sleep && p.steps === null;

// 一天 → 一張 PNG 圖卡
async function renderCard(d, p) {
  const host = document.createElement('div');
  host.className = 'render-host';
  host.innerHTML = cardHtml(d, p);
  document.body.appendChild(host);
  try {
    const lib = await loadLib();
    const node = host.firstElementChild;
    // iPhone Safari 畫圖卡時常常抓不到照片（變空白）：先自己把照片縮小轉成內嵌圖片，再畫
    await Promise.all([...node.querySelectorAll('img')].map(inlineImg));
    const opts = { pixelRatio: 1080 / 420, backgroundColor: '#ffffff', skipFonts: true, cacheBust: false };
    // Safari 第一次畫常常漏掉圖片，先空跑一次
    if (/iP(hone|ad|od)|Safari/.test(navigator.userAgent) && !/Chrome|Android/.test(navigator.userAgent)) await lib.toBlob(node, opts).catch(() => null);
    const blob = await lib.toBlob(node, opts);
    return new File([blob], `飲食運動紀錄_${d.date}.png`, { type: 'image/png' });
  } finally {
    host.remove();
  }
}

async function shareFiles(files) {
  try {
    if (navigator.canShare && navigator.canShare({ files })) await navigator.share({ files });
    else {
      for (const f of files) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(f); a.download = f.name;
        document.body.appendChild(a); a.click(); a.remove();
        await new Promise((r) => setTimeout(r, 300));
      }
      toast(`已下載 ${files.length} 張圖片`);
    }
  } catch (err) { if (err.name !== 'AbortError') showError(err); }
}

// 選多天一起分享：一天一張圖，一次傳出去
export function openMultiShare(endDay) {
  const days = Array.from({ length: 14 }, (_, i) => addDays(endDay, -i));
  const md = (ds) => `${Number(ds.slice(5, 7))}/${Number(ds.slice(8))}`;
  const { $, close } = panel({
    title: '選多天一起分享',
    body: `
      <div class="tiny muted" style="margin-top:-6px">一天一張圖卡，每天分享的內容照那天卡片上的勾選</div>
      <div class="ms-quick">
        <button type="button" class="qpill" data-last="3">最近 3 天</button>
        <button type="button" class="qpill" data-last="7">最近 7 天</button>
        <button type="button" class="qpill" data-last="0">全部取消</button>
      </div>
      <div class="ms-list" id="ms-list"><div class="spinner"><i></i>讀取中…</div></div>
      <div class="ms-prev" id="ms-prev" hidden></div>`,
    foot: `<button type="button" class="foot-btn" id="ms-go" disabled>選好日期</button>`,
  });
  const go = $('#ms-go');
  let info = {}; let files = [];
  const sel = new Set([endDay]);
  const selected = () => days.filter((ds) => sel.has(ds) && info[ds] && info[ds].has).reverse(); // 由舊到新
  const refresh = () => {
    $('#ms-list').innerHTML = days.map((ds) => {
      const x = info[ds] || {};
      return `<label class="ms-row ${x.has ? '' : 'off'}"><input type="checkbox" class="ck" data-day="${ds}" ${sel.has(ds) && x.has ? 'checked' : ''} ${x.has ? '' : 'disabled'}>
        <span class="ms-date">${md(ds)}<small>週${weekday(ds)}</small></span>
        <span class="ms-meta">${x.has ? `${x.meals ? `${x.meals} 餐・${fmt(x.kcal)} kcal` : '沒有飲食紀錄'}${x.workouts ? `・運動 ${x.workouts}` : ''}` : '沒有紀錄'}</span></label>`;
    }).join('');
    const n = selected().length;
    files = [];
    $('#ms-prev').hidden = true;
    go.disabled = !n;
    go.textContent = n ? `產生 ${n} 張圖卡` : '選好日期';
  };
  (async () => {
    try {
      const rows = await api.get(`/days?from=${days[days.length - 1]}&to=${endDay}`);
      info = Object.fromEntries(rows.map((r) => [r.date, { ...r, has: Boolean(r.meals || r.workouts || r.kg || r.water) }]));
      refresh();
    } catch (err) { showError(err); }
  })();
  $('#ms-list').addEventListener('change', (e) => {
    const ds = e.target.dataset.day; if (!ds) return;
    if (e.target.checked) sel.add(ds); else sel.delete(ds);
    refresh();
  });
  $('.ms-quick').addEventListener('click', (e) => {
    const b = e.target.closest('[data-last]'); if (!b) return;
    sel.clear();
    days.slice(0, Number(b.dataset.last)).forEach((ds) => sel.add(ds));
    refresh();
  });
  go.addEventListener('click', async () => {
    if (files.length) { await shareFiles(files); return; }
    const list = selected();
    const prev = $('#ms-prev');
    prev.hidden = false; prev.innerHTML = '';
    let done = 0;
    await busy(go, async () => {
      for (const ds of list) {
        go.textContent = `正在產生 ${done + 1}／${list.length}…`;
        try {
          const d = await api.get(`/day/${ds}`);
          const p = pick(d, onFor(d));
          if (isEmpty(p)) continue;
          const f = await renderCard(d, p);
          files.push(f);
          prev.insertAdjacentHTML('beforeend', `<figure><img src="${URL.createObjectURL(f)}" alt="${md(ds)} 圖卡"><figcaption>${md(ds)}</figcaption></figure>`);
        } catch (err) { showError(err); }
        done += 1;
      }
    }, '產生中…');
    go.textContent = files.length ? `一次分享 ${files.length} 張圖` : '沒有可以分享的內容';
    go.disabled = !files.length;
    if (files.length) prev.scrollIntoView({ block: 'nearest' });
  });
  return close;
}

export async function openShare(d, on) {
  const p = pick(d, on);
  if (isEmpty(p)) { toast('沒有勾選任何項目', { error: true }); return; }
  const { $, close } = panel({
    title: '分享圖卡預覽',
    body: '<div class="tiny muted" style="margin-top:-6px">預覽沒問題就按「分享／儲存圖片」，iPhone 的分享選單裡可以選「儲存影像」</div><button type="button" class="txt-link navy" id="sh-multi" style="align-self:flex-start">選多天一起分享 ›</button><div class="share-preview" style="margin:0 -16px -16px" id="sh-prev"><div class="spinner"><i></i>正在排版圖卡…</div></div>',
    foot: `<div class="two-btn"><button type="button" class="ghost-btn" id="sh-copy" style="color:var(--navy)">${icon('copy', 14)} 複製文字摘要</button>
      <button type="button" class="navy-btn" id="sh-go" disabled>${icon('share', 14)} 分享／儲存圖片</button></div>`,
  });
  let file = null;
  try {
    file = await renderCard(d, p);
    $('#sh-prev').innerHTML = `<img src="${URL.createObjectURL(file)}" alt="分享圖卡">`;
    $('#sh-go').disabled = false;
  } catch (err) {
    $('#sh-prev').innerHTML = `<div class="spinner">${esc(err.message || '圖卡產生失敗')}</div>`;
    showError(err);
  }
  $('#sh-copy').addEventListener('click', async () => {
    const text = textSummary(d, p);
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    $('#sh-copy').innerHTML = `${icon('check', 14)} 已複製文字`;
    setTimeout(() => { const b = $('#sh-copy'); if (b) b.innerHTML = `${icon('copy', 14)} 複製文字摘要`; }, 2000);
  });
  $('#sh-go').addEventListener('click', () => { if (file) shareFiles([file]); });
  $('#sh-multi').addEventListener('click', () => { close(); setTimeout(() => openMultiShare(d.date), 50); });
  return close;
}
