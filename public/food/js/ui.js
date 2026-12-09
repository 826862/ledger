// 共用小工具

export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function fmt(n, digits = 0) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '–';
  return Number(n).toLocaleString('zh-TW', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

// ---------- 日期 ----------
const p2 = (x) => String(x).padStart(2, '0');
export function dateStr(d) { return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; }
export function todayStr() { return dateStr(new Date()); }
export function nowTime() { const d = new Date(); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; }
export function parseDate(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
export function addDays(s, n) { const d = parseDate(s); d.setDate(d.getDate() + n); return dateStr(d); }
export const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
export function weekday(s) { return WEEKDAYS[parseDate(s).getDay()]; }
export function md(s) { const [, m, d] = s.split('-'); return `${Number(m)}/${Number(d)}`; }
export function longDate(s) { const [y, m, d] = s.split('-'); return { title: `${Number(m)} 月 ${Number(d)} 日`, sub: `${y} · 星期${weekday(s)}` }; }
export function shiftTime(t, minutes) {
  const [h, m] = t.split(':').map(Number);
  let v = (h * 60 + m + minutes) % 1440; if (v < 0) v += 1440;
  return `${p2(Math.floor(v / 60))}:${p2(v % 60)}`;
}
export function hm(minutes) {
  if (minutes === null || minutes === undefined) return '–';
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  return h ? `${h} 小時 ${m % 60} 分` : `${m} 分`;
}
// 分鐘 → 「5:02」
export function hhmm(minutes) {
  const m = Math.max(0, Math.round(minutes || 0));
  return `${Math.floor(m / 60)}:${p2(m % 60)}`;
}
export function clock(dateLike) {
  const d = new Date(dateLike);
  return `${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
export function mdhm(dateLike) {
  const d = new Date(dateLike);
  return `${d.getMonth() + 1}/${d.getDate()} ${clock(d)}`;
}
// <input type="datetime-local"> 用的格式
export function localInput(dateLike) {
  const d = new Date(dateLike);
  return `${dateStr(d)}T${clock(d)}`;
}

// ---------- 提示 ----------
let toastTimer;
export function toast(message, { error = false } = {}) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.toggle('error', error);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

export function showError(err) {
  if (err && err.status === 401) return;
  toast(err && err.message ? err.message : '發生錯誤', { error: true });
}

export async function busy(button, fn, label) {
  if (!button) return fn();
  const old = button.innerHTML;
  button.disabled = true;
  if (label) button.textContent = label;
  try {
    return await fn();
  } finally {
    button.disabled = false;
    button.innerHTML = old;
  }
}

// ---------- 底部彈出視窗 ----------
// 回傳 dialog 元素；按背景或「取消」會關閉
export function sheet(title, bodyHtml, { onMount } = {}) {
  const dlg = document.createElement('dialog');
  dlg.className = 'sheet';
  dlg.innerHTML = `
    <form method="dialog" class="sheet-inner">
      <div class="sheet-head"><h2>${esc(title)}</h2>
        <button type="button" class="icon-btn" data-close aria-label="關閉">${icon('x', 20)}</button></div>
      <div class="sheet-body">${bodyHtml}</div>
    </form>`;
  document.body.appendChild(dlg);
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => dlg.remove());
  dlg.showModal();
  if (onMount) onMount(dlg);
  return dlg;
}

// ---------- 照片壓縮：長邊 1280px、JPEG ----------
export async function compressImage(file, maxSide = 1280, quality = 0.78) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('這張照片讀不到，請換一張'));
      i.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d').drawImage(img, 0, 0, w, h);
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- 線條圖示 ----------
const ICONS = {
  'chev-left': '<path d="M15 18l-6-6 6-6"/>',
  'chev-right': '<path d="M9 18l6-6-6-6"/>',
  'chev-down': '<path d="M6 9l6 6 6-6"/>',
  'chev-up': '<path d="M18 15l-6-6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M18 6L6 18M6 6l12 12"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  pulse: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  share: '<path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7"/><path d="M16 6l-4-4-4 4"/><path d="M12 2v13"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  sparkle: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/>',
  pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  drop: '<path d="M12 2.7s6 6.4 6 11.3a6 6 0 0 1-12 0c0-4.9 6-11.3 6-11.3z"/>',
  scale: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 9a6 6 0 0 1 8 0l-2 3h-4z"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  walk: '<circle cx="13" cy="4" r="2"/><path d="M7 21l3-6 3 2v4M10 15l1-6 4 3 3 1M8 10l3-1"/>',
  dumbbell: '<path d="M6 7v10M18 7v10M3 9v6M21 9v6M6 12h12"/>',
  run: '<circle cx="14" cy="4" r="2"/><path d="M4 22l4-7 4 2 1 5M8 15l2-6 5 3 4-1M10 9l-3 1-2 3"/>',
  bike: '<circle cx="5.5" cy="17.5" r="3.5"/><circle cx="18.5" cy="17.5" r="3.5"/><path d="M15 6h2l3 11.5M5.5 17.5L9 9h6l3.5 8.5M9 9l3 8.5"/>',
  yoga: '<circle cx="12" cy="4" r="2"/><path d="M4 20l8-4 8 4M12 7v9M7 11l5-2 5 2"/>',
  utensils: '<path d="M3 2v7a3 3 0 0 0 6 0V2M6 2v20M18 2c-2 0-3 2-3 6s1 5 3 5v9"/>',
  body: '<circle cx="12" cy="5" r="2"/><path d="M9 21v-6H7l2-7h6l2 7h-2v6"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  refresh: '<path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.5 9a9 9 0 0 1 14.9-3.4L23 10M1 14l4.6 4.4A9 9 0 0 0 20.5 15"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  bookmark: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
  wallet: '<path d="M20 7H5a2 2 0 0 1 0-4h13v4"/><path d="M3 5v14a2 2 0 0 0 2 2h15V7"/><circle cx="16" cy="14" r="1.5"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
};

export function icon(name, size = 20, stroke = 2) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

export const KIND_ICON = { strength: 'dumbbell', walk: 'walk', run: 'run', cycle: 'bike', yoga: 'yoga', other: 'pulse' };

export const FULLNESS = ['五分飽', '七分飽', '十分飽', '吃到撐'];
export const SLEEP_QUALITY = ['很差', '普通', '不錯', '很好'];

// 圓環（SVG）
export function ring(size, stroke, ratio, color, track = '#F1ECE4', label = '') {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, ratio || 0));
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(label)}">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${track}" stroke-width="${stroke}"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round"
      stroke-dasharray="${(c * v).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`;
}

// ---------- Mealligram 風格的彈出視窗 ----------
// 底部滑出（預設）或置中（center: true）。回傳 { dlg, $, close }
export function panel({ title = '', right = '', body = '', foot = '', center = false, onClose } = {}) {
  const dlg = document.createElement('dialog');
  dlg.className = `panel${center ? ' center' : ''}`;
  dlg.innerHTML = `
    <div class="panel-inner">
      <div class="panel-head">
        ${center ? '' : `<button type="button" class="x-btn" data-close aria-label="關閉">${icon('x', 16, 2.5)}</button>`}
        <h3>${title}</h3>
        ${center ? `<button type="button" class="x-btn" data-close aria-label="關閉">${icon('x', 16, 2.5)}</button>` : `<div class="panel-right">${right || '<span style="width:32px;display:inline-block"></span>'}</div>`}
      </div>
      <div class="panel-body">${body}</div>
      ${foot ? `<div class="panel-foot">${foot}</div>` : ''}
    </div>`;
  document.body.appendChild(dlg);
  const close = () => { if (dlg.open) dlg.close(); };
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  dlg.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  // 換頁（包含 iPhone 往回滑）時自動關掉
  window.addEventListener('hashchange', close, { once: true });
  dlg.addEventListener('close', () => { window.removeEventListener('hashchange', close); dlg.remove(); if (onClose) onClose(); });
  dlg.showModal();
  // 不要一打開就跳出鍵盤
  if (document.activeElement && dlg.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') document.activeElement.blur();
  return { dlg, $: (s) => dlg.querySelector(s), $$: (s) => [...dlg.querySelectorAll(s)], close };
}

export function zhDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return `${y}年 ${String(m).padStart(2, '0')}月 ${String(d).padStart(2, '0')}日 週${WEEKDAYS[parseDate(s).getDay()]}`;
}

// ---------- 照片拍攝時間 ----------
// 讀 JPEG 的 EXIF（DateTimeOriginal），讀不到就看檔案修改時間（太新的不算，iPhone 有時給的是「現在」）
export async function photoTakenAt(file) {
  const fromExif = await readExifDate(file).catch(() => null);
  if (fromExif) return { ...fromExif, from: 'exif' };
  const lm = file.lastModified ? new Date(file.lastModified) : null;
  if (lm && Date.now() - lm.getTime() > 10 * 60000 && Date.now() - lm.getTime() < 60 * 86400000) {
    return { date: dateStr(lm), time: `${p2(lm.getHours())}:${p2(lm.getMinutes())}`, from: 'file' };
  }
  return null;
}
async function readExifDate(file) {
  const buf = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
  if (buf.getUint16(0) !== 0xFFD8) return null;
  let off = 2;
  while (off + 4 < buf.byteLength) {
    const marker = buf.getUint16(off);
    const len = buf.getUint16(off + 2);
    if (marker === 0xFFE1 && buf.getUint32(off + 4) === 0x45786966) return parseTiff(buf, off + 10);
    if ((marker & 0xFF00) !== 0xFF00 || marker === 0xFFDA) return null;
    off += 2 + len;
  }
  return null;
}
function parseTiff(v, t) {
  const le = v.getUint16(t) === 0x4949;
  const u16 = (o) => v.getUint16(t + o, le);
  const u32 = (o) => v.getUint32(t + o, le);
  const str = (o, n) => { let s = ''; for (let i = 0; i < n - 1; i++) s += String.fromCharCode(v.getUint8(t + o + i)); return s; };
  const tags = (ifd) => {
    const out = {}; const n = u16(ifd);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      out[u16(e)] = { type: u16(e + 2), count: u32(e + 4), value: u32(e + 8) };
    }
    return out;
  };
  const ifd0 = tags(u32(4));
  let raw = null;
  if (ifd0[0x8769]) {
    const exif = tags(ifd0[0x8769].value);
    const e = exif[0x9003] || exif[0x9004];
    if (e) raw = str(e.value, e.count);
  }
  if (!raw && ifd0[0x0132]) raw = str(ifd0[0x0132].value, ifd0[0x0132].count);
  const m = raw && raw.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2})/);
  if (!m || m[1] === '0000') return null;
  return { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}` };
}

// ---------- 從剪貼簿拿圖片（Apple 健身「分享 → 拷貝」後直接貼上）----------
export async function imageFromClipboard() {
  if (!navigator.clipboard || !navigator.clipboard.read) throw new Error('這個瀏覽器不能直接讀剪貼簿，請改用截圖上傳');
  let items;
  try { items = await navigator.clipboard.read(); } catch (err) {
    if (err && err.name === 'NotAllowedError') throw new Error('沒有允許貼上，按「貼上」時請在跳出的選單點「貼上」');
    throw new Error('讀不到剪貼簿，請改用截圖上傳');
  }
  for (const it of items) {
    const type = it.types.find((t) => t.startsWith('image/'));
    if (type) return it.getType(type);
  }
  throw new Error('剪貼簿裡沒有圖片。在 Apple 健身的運動紀錄按「分享」→「拷貝」後再回來貼上');
}
// 在面板裡按 ⌘V／貼上時拿到的圖片
export function imageFromPasteEvent(e) {
  const f = [...(e.clipboardData ? e.clipboardData.items : [])].find((x) => x.kind === 'file' && x.type.startsWith('image/'));
  return f ? f.getAsFile() : null;
}
