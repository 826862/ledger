// 分享給教練：依卡片上的勾選產生圖卡（只顯示全天總熱量）＋文字摘要
import { esc, fmt, icon, toast, showError, panel, zhDate, hm, mdhm, FULLNESS, SLEEP_QUALITY } from '../ui.js';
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
    sleep: on('sleep') && d.sleep && d.sleep.minutes ? d.sleep : null,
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
    p.sleep ? box('睡眠', hm(p.sleep.minutes), '#4338CA') : '',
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
    ${meals ? sec('#飲食紀錄', meals) : ''}
    ${workouts ? sec('#運動與重訓', workouts) : ''}
    ${p.sleep && (p.sleep.bed || p.sleep.quality) ? `<div style="margin-top:12px;font-size:11px;color:${C.faint}">睡眠 ${esc(p.sleep.bed || '?')} → ${esc(p.sleep.wake || '?')}${p.sleep.quality ? `・${SLEEP_QUALITY[p.sleep.quality - 1]}` : ''}</div>` : ''}
    <div style="margin-top:22px;padding-top:12px;border-top:1px solid ${C.line};display:flex;justify-content:space-between;font-size:11px;font-weight:600;color:${C.faint}">
      <span>#${d.date.replaceAll('-', '')}</span><span style="color:${C.navy};font-weight:800">飲食日記</span></div>
  </div>`;
}

function textSummary(d, p) {
  const lines = [`📅 ${zhDate(d.date)}`];
  if (p.weight !== null) lines.push(`⚖️ 晨起體重：${fmt(p.weight, 1)} kg`);
  if (p.water !== null) lines.push(`💧 飲水量：${fmt(p.water / 1000, 1)} L`);
  if (p.sleep) lines.push(`😴 睡眠：${hm(p.sleep.minutes)}${p.sleep.bed ? `（${p.sleep.bed} → ${p.sleep.wake}）` : ''}`);
  if (p.steps !== null) lines.push(`🚶 步數：${fmt(p.steps)}`);
  if (p.fast) lines.push(`⏱️ 斷食：${p.fast.title}`);
  if (p.meals.length) {
    lines.push(`\n🍽️ 飲食紀錄（全天總熱量 ${fmt(d.totals.kcal)} kcal）：`);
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

export async function openShare(d, on) {
  const p = pick(d, on);
  const empty = !p.meals.length && !p.workouts.length && p.weight === null && p.water === null && !p.fast && !p.sleep && p.steps === null;
  if (empty) { toast('沒有勾選任何項目', { error: true }); return; }
  const { $, close } = panel({
    title: '分享圖卡預覽',
    body: '<div class="tiny muted" style="margin-top:-6px">預覽沒問題就按「分享／儲存圖片」，iPhone 的分享選單裡可以選「儲存影像」</div><div class="share-preview" style="margin:0 -16px -16px" id="sh-prev"><div class="spinner"><i></i>正在排版圖卡…</div></div>',
    foot: `<div class="two-btn"><button type="button" class="ghost-btn" id="sh-copy" style="color:var(--navy)">${icon('copy', 14)} 複製文字摘要</button>
      <button type="button" class="navy-btn" id="sh-go" disabled>${icon('share', 14)} 分享／儲存圖片</button></div>`,
  });
  const host = document.createElement('div');
  host.className = 'render-host';
  host.innerHTML = cardHtml(d, p);
  document.body.appendChild(host);
  let file = null;
  try {
    const lib = await loadLib();
    const node = host.firstElementChild;
    // iPhone Safari 畫圖卡時常常抓不到照片（變空白）：先自己把照片縮小轉成內嵌圖片，再畫
    await Promise.all([...node.querySelectorAll('img')].map(inlineImg));
    const opts = { pixelRatio: 1080 / 420, backgroundColor: '#ffffff', skipFonts: true, cacheBust: false };
    // Safari 第一次畫常常漏掉圖片，先空跑一次
    if (/iP(hone|ad|od)|Safari/.test(navigator.userAgent) && !/Chrome|Android/.test(navigator.userAgent)) await lib.toBlob(node, opts).catch(() => null);
    const blob = await lib.toBlob(node, opts);
    file = new File([blob], `飲食運動紀錄_${d.date}.png`, { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    $('#sh-prev').innerHTML = `<img src="${url}" alt="分享圖卡">`;
    $('#sh-go').disabled = false;
  } catch (err) {
    $('#sh-prev').innerHTML = `<div class="spinner">${esc(err.message || '圖卡產生失敗')}</div>`;
    showError(err);
  } finally {
    host.remove();
  }
  $('#sh-copy').addEventListener('click', async () => {
    const text = textSummary(d, p);
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    $('#sh-copy').innerHTML = `${icon('check', 14)} 已複製文字`;
    setTimeout(() => { const b = $('#sh-copy'); if (b) b.innerHTML = `${icon('copy', 14)} 複製文字摘要`; }, 2000);
  });
  $('#sh-go').addEventListener('click', async () => {
    if (!file) return;
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file] });
      else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(file); a.download = file.name;
        document.body.appendChild(a); a.click(); a.remove();
        toast('已下載圖片');
      }
    } catch (err) { if (err.name !== 'AbortError') showError(err); }
  });
  return close;
}
