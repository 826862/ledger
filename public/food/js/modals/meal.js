// 新增／編輯一餐（底部彈出）
import { api } from '../api.js';
import { esc, fmt, icon, toast, showError, busy, panel, compressImage, nowTime, todayStr, FULLNESS, photoTakenAt } from '../ui.js';
import { builtinKcal } from '../fooddb.js';

export const CATEGORIES = ['早餐', '早午餐', '午餐', '午晚餐', '晚餐', '宵夜', '零食/飲料', '營養劑'];
const NUTRI = ['kcal', 'protein', 'carb', 'fat'];
export const UNITS = ['g', '顆', '個', '份', '片', '杯', '碗', '根', '條', '包', '瓶', '盒', '匙', 'ml'];

// 「水煮蛋1顆」「小籠包 4個」「雞胸肉 120g」「中華豆腐半盒」→ 名稱、數量、單位
export function splitAmount(text) {
  const m = String(text || '').trim().match(/^(.+?)\s*[x×*]?\s*(\d+(?:\.\d+)?|半)\s*(顆|個|份|片|杯|碗|根|條|包|瓶|盒|匙|勺|g|G|克|公克|ml|ML|毫升|cc)?$/);
  if (!m || !m[1].trim()) return { name: String(text || '').trim(), amount: null, unit: null };
  let unit = m[3] || null;
  if (unit && /^(g|G|克|公克)$/.test(unit)) unit = 'g';
  if (unit && /^(ml|ML|毫升|cc)$/.test(unit)) unit = 'ml';
  if (unit === '勺') unit = '匙';
  return { name: m[1].trim(), amount: m[2] === '半' ? 0.5 : Number(m[2]), unit };
}
const basisOf = (unit) => (unit === 'g' || unit === 'ml' ? 100 : 1);
const r1 = (v) => Math.round(v * 10) / 10;
const stateLabel = (s) => (s === 'raw' ? '生重' : s === 'cooked' ? '熟重' : '');

export function suggestCategory(time) {
  const [h, m] = time.split(':').map(Number);
  const v = h * 60 + m;
  if (v < 630) return '早餐';
  if (v < 840) return '午餐';
  if (v < 1020) return '零食/飲料';
  if (v < 1260) return '晚餐';
  return '宵夜';
}

function fromFood(food, amount, state, unit) {
  if (!amount) return null;
  if (unit && food.unit && unit !== food.unit) return null; // 單位不同（例如存的是 g，這次填顆）就不能直接換算
  let src = state === 'cooked' ? 'cooked' : 'raw';
  if (food[`${src}_kcal`] === null) {
    const other = src === 'raw' ? 'cooked' : 'raw';
    if (!food.has_state && food[`${other}_kcal`] !== null) src = other; else return null;
  }
  const k = amount / basisOf(food.unit);
  const out = {};
  for (const n of NUTRI) out[n] = food[`${src}_${n}`] === null ? null : r1(food[`${src}_${n}`] * k);
  if (out.kcal !== null) out.kcal = Math.round(out.kcal);
  return out;
}
// 換算不了（單位不同、沒有每 100g 的資料）時，改用上一次吃這個東西的紀錄：同單位就照數量等比例，沒填數量就整份照搬
function fromLast(food, amount, unit) {
  const l = food.last;
  if (!l || l.kcal === null || l.kcal === undefined) return null;
  let k;
  if (!amount) k = 1;
  else if (l.amount && unit === l.unit) k = amount / l.amount;
  else return null;
  const out = {};
  for (const n of NUTRI) out[n] = l[n] === null || l[n] === undefined ? null : r1(l[n] * k);
  out.kcal = Math.round(out.kcal);
  return out;
}
function perBasis(it) {
  if (it.kcal === null || it.kcal === undefined || !it.amount) return null;
  const k = basisOf(it.unit) / it.amount;
  const out = {};
  for (const n of NUTRI) out[n] = it[n] === null || it[n] === undefined ? null : it[n] * k;
  return out;
}

export async function openMealModal({ date, meal = null, onSaved }) {
  const editing = Boolean(meal);
  const time0 = date === todayStr() ? nowTime() : '12:30';
  const st = editing ? {
    ...meal,
    items: meal.items.map((it) => ({ ...it, _per: perBasis(it), _perState: it.state, _perUnit: it.unit })),
    removedPhotos: [], newPhotos: [],
  } : {
    date, time: time0, category: suggestCategory(time0), fullness: null, note: '',
    items: [], photos: [], removedPhotos: [], newPhotos: [],
  };
  if (!CATEGORIES.includes(st.category)) CATEGORIES.push(st.category);
  let foods = [];
  let timeTouched = false;
  let catTouched = editing;

  const { $, close } = panel({
    title: editing ? '編輯飲食紀錄' : '新增飲食紀錄',
    right: '<span class="kcal-badge"><span id="m-kcal">0</span> kcal</span>',
    body: `
      <div id="m-photos"></div>
      <div><span class="flabel">餐別分類</span><div class="pills" id="m-cats"></div></div>
      <div><span class="flabel">飽足感</span><div class="grid4b" id="m-full"></div></div>
      <div class="soft-row"><span>用餐時間</span><span class="dt-pair">
        <input type="date" id="m-date" value="${st.date}" aria-label="用餐日期" max="${todayStr()}">
        <input type="time" id="m-time" value="${st.time}" aria-label="用餐時間"></span></div>
      <div class="tiny muted" id="m-timehint" hidden></div>
      <div>
        <div class="flabel-row"><span class="flabel">本餐食物細項（生重／熟重與克數）</span></div>
        <div class="stack-s" id="m-items"></div>
      </div>
      <div class="quick-box">
        <div class="qhead"><b>${icon('plus', 14, 2.5)} 新增食物</b><span>搜尋或點常吃項目</span></div>
        <div class="search2">${icon('search', 16)}<input id="m-search" placeholder="搜尋，或打「水煮蛋1顆」" autocomplete="off" enterkeyhint="done" aria-label="搜尋食物"></div>
        <div class="ac-list2" id="m-ac" hidden></div>
        <div class="qpills" id="m-quick"></div>
        <button type="button" class="add-row-btn" id="m-addrow">${icon('plus', 14, 2.5)}手動新增一項</button>
      </div>
      <div id="m-ai"></div>
      <div><span class="lbl-sm">備註（選填）</span><input class="in2" id="m-note" value="${esc(st.note || '')}" placeholder="例如：雞腿有點鹹" maxlength="500"></div>
      ${editing ? `<button type="button" class="rose-btn" id="m-del" style="align-self:flex-start;height:36px">${icon('trash', 14)} 刪除這一餐</button>` : ''}`,
    foot: '<button type="button" class="foot-btn" id="m-save">保存這餐紀錄（總計 <span id="m-kcal2">0</span> kcal）</button>',
  });

  // ---------- 照片 ----------
  function renderPhotos() {
    const tiles = [
      ...st.photos.filter((id) => !st.removedPhotos.includes(id)).map((id) => ({ key: `e${id}`, src: `/api/food/photos/${id}` })),
      ...st.newPhotos.map((p, i) => ({ key: `n${i}`, src: p.url })),
    ];
    const input = '<input type="file" accept="image/*" multiple id="m-file" hidden>';
    if (!tiles.length) {
      $('#m-photos').innerHTML = `<label class="photo-box"><div class="ph-in"><span class="ph-ic">${icon('camera', 18)}</span>
        <b>點擊拍照或上傳餐點照片</b><span>分享圖卡會自動顯示照片</span></div>${input}</label>`;
    } else {
      $('#m-photos').innerHTML = `<div class="photo-strip">${tiles.map((t, i) => `
        <div class="photo"><img src="${esc(t.src)}" alt="照片 ${i + 1}">
          <button type="button" class="photo-x" data-rm="${t.key}" aria-label="移除照片 ${i + 1}">${icon('x', 14, 2.5)}</button></div>`).join('')}
        ${tiles.length < 6 ? `<label class="photo add">${icon('camera', 20)}<span>加照片</span>${input}</label>` : ''}</div>`;
    }
  }
  $('#m-photos').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rm]'); if (!b) return;
    e.preventDefault();
    const k = b.dataset.rm;
    if (k[0] === 'e') st.removedPhotos.push(Number(k.slice(1)));
    else { const i = Number(k.slice(1)); URL.revokeObjectURL(st.newPhotos[i].url); st.newPhotos.splice(i, 1); }
    renderPhotos();
  });
  $('#m-photos').addEventListener('change', async (e) => {
    if (e.target.id !== 'm-file') return;
    const files = [...e.target.files];
    // 新增的一餐、還沒手動改過時間：用第一張照片的拍攝時間
    if (!editing && !timeTouched && files.length) {
      const t = await photoTakenAt(files[0]);
      if (t && t.date <= todayStr()) {
        $('#m-date').value = t.date; $('#m-time').value = t.time;
        st.date = t.date; st.time = t.time;
        if (!catTouched) { st.category = suggestCategory(t.time); if (!CATEGORIES.includes(st.category)) CATEGORIES.push(st.category); renderPills(); }
        const hint = $('#m-timehint');
        hint.hidden = false;
        hint.textContent = `已帶入照片的拍攝時間：${Number(t.date.slice(5, 7))}/${Number(t.date.slice(8))} ${t.time}${t.date !== date ? '（跟目前看的日期不同，會存到那一天）' : ''}`;
      }
    }
    for (const f of files) {
      try { const blob = await compressImage(f); st.newPhotos.push({ blob, url: URL.createObjectURL(blob) }); } catch (err) { showError(err); }
    }
    renderPhotos();
  });

  // ---------- 分類、飽足感 ----------
  function renderPills() {
    $('#m-cats').innerHTML = CATEGORIES.map((c) => `<button type="button" class="pill2 ${st.category === c ? 'on' : ''}" data-cat="${esc(c)}" aria-pressed="${st.category === c}">${esc(c)}</button>`).join('');
    $('#m-full').innerHTML = FULLNESS.map((f, i) => `<button type="button" class="${st.fullness === i + 1 ? 'on' : ''}" data-full="${i + 1}" aria-pressed="${st.fullness === i + 1}">${f}</button>`).join('');
  }
  $('#m-cats').addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (b) { st.category = b.dataset.cat; catTouched = true; renderPills(); } });
  $('#m-time').addEventListener('change', () => { timeTouched = true; $('#m-timehint').hidden = true; });
  $('#m-date').addEventListener('change', () => { timeTouched = true; $('#m-timehint').hidden = true; });
  $('#m-full').addEventListener('click', (e) => { const b = e.target.closest('[data-full]'); if (b) { const v = Number(b.dataset.full); st.fullness = st.fullness === v ? null : v; renderPills(); } });

  // ---------- 食物細項 ----------
  function recalc(it) {
    if (it._food) {
      const v = fromFood(it._food, it.amount, it.state, it.unit);
      if (v) { Object.assign(it, v, { source: 'food' }); it._per = perBasis(it); it._perState = it.state; it._perUnit = it.unit; return; }
      const lv = fromLast(it._food, it.amount, it.unit);
      if (lv) { Object.assign(it, lv, { source: 'food' }); it._builtin = false; it._per = perBasis(it); it._perState = it.state; it._perUnit = it.unit; return; }
    }
    if (it._per && it._perState === it.state && it._perUnit === it.unit && it.amount) {
      const k = it.amount / basisOf(it.unit);
      for (const n of NUTRI) it[n] = it._per[n] === null ? null : r1(it._per[n] * k);
      if (it.kcal !== null) it.kcal = Math.round(it.kcal);
      return;
    }
    const b = builtinKcal(it.name, it.state, it.amount, it.unit);
    for (const n of NUTRI) it[n] = null;
    if (b !== null) { it.kcal = b; it.source = 'manual'; it._builtin = true; } else { it.source = null; it._builtin = false; }
  }
  const missing = () => st.items.filter((it) => String(it.name || '').trim() && (it.kcal === null || it.kcal === undefined));
  // 只有熱量、沒有蛋白質／碳水／脂肪的項目（例如內建熱量表或手動輸入熱量）
  const noMacro = () => st.items.filter((it) => String(it.name || '').trim() && it.kcal !== null && it.kcal !== undefined && (it.protein === null || it.protein === undefined));
  const needAi = () => [...missing(), ...noMacro()];
  const total = () => Math.round(st.items.reduce((t, it) => t + (Number(it.kcal) || 0), 0));
  const sumOf = (k) => st.items.reduce((t, it) => t + (Number(it[k]) || 0), 0);
  function renderTotals() {
    $('#m-kcal').textContent = fmt(total());
    $('#m-kcal2').textContent = fmt(total());
    const miss = missing(); const nm = noMacro(); const n = miss.length + nm.length;
    const msg = miss.length ? `${miss.length} 項還沒有熱量${nm.length ? `、${nm.length} 項缺營養素` : ''}`
      : nm.length ? `${nm.length} 項只有熱量，缺蛋白質／碳水／脂肪` : '要更準可以讓 AI 重算熱量和營養素';
    $('#m-ai').innerHTML = st.items.length ? `
      <div class="mac-sum" aria-label="本餐營養素">
        <div><span>熱量</span><b>${fmt(total())}</b><small>kcal</small></div>
        <div><span>蛋白質</span><b>${fmt(sumOf('protein'), 1)}</b><small>g</small></div>
        <div><span>碳水</span><b>${fmt(sumOf('carb'), 1)}</b><small>g</small></div>
        <div><span>脂肪</span><b>${fmt(sumOf('fat'), 1)}</b><small>g</small></div>
      </div>
      <div class="ai-strip"><span>${msg}${n ? '<br><small>不按也沒關係，保存時會自動用 AI 補上</small>' : ''}</span>
      <button type="button" class="mini-btn navy" id="m-aibtn">${icon('sparkle', 13)}${n ? `AI 補齊 ${n} 項` : 'AI 重新計算'}</button></div>` : '';
  }
  function srcText(it) {
    if (it.kcal === null || it.kcal === undefined) return '';
    const src = it.source === 'ai' ? 'AI 估算' : it.source === 'food' ? '常吃清單' : it._builtin ? '內建熱量表' : '手動';
    const has = it.protein !== null && it.protein !== undefined;
    return has ? `${src} ・ 蛋白質 ${fmt(it.protein, 1)}g ・ 碳水 ${fmt(it.carb, 1)}g ・ 脂肪 ${fmt(it.fat, 1)}g` : `${src} ・ 營養素待 AI 補上`;
  }
  function rowHtml(it, i) {
    const hasKcal = it.kcal !== null && it.kcal !== undefined;
    return `<div class="frow" data-i="${i}">
      <div class="frow-top">
        <input value="${esc(it.name)}" placeholder="輸入食物名稱（例：雞胸肉）" data-f="name" aria-label="食物 ${i + 1}">
        <button type="button" class="star-btn ${it.pin ? 'on' : ''}" data-pin aria-pressed="${Boolean(it.pin)}">${icon('bookmark', 11)}${it.pin ? '已存常用' : '存常用'}</button>
        <button type="button" class="icon-ghost" data-del aria-label="刪除 ${esc(it.name)}">${icon('x', 16)}</button>
      </div>
      <div class="frow-bot">
        ${it.unit === 'g' ? `<div class="rc2" role="radiogroup" aria-label="生重或熟重">
          <button type="button" role="radio" aria-checked="${it.state === 'raw'}" class="${it.state === 'raw' ? 'on' : ''}" data-st="raw">生重</button>
          <button type="button" role="radio" aria-checked="${it.state === 'cooked'}" class="${it.state === 'cooked' ? 'on' : ''}" data-st="cooked">熟重</button></div>` : '<span style="flex:1"></span>'}
        <span class="gbox"><input inputmode="decimal" value="${it.amount ?? ''}" data-f="amount" aria-label="${esc(it.name)} 數量" placeholder="0">
          <select data-f="unit" aria-label="${esc(it.name)} 單位">${UNITS.map((u) => `<option ${u === it.unit ? 'selected' : ''}>${u}</option>`).join('')}${UNITS.includes(it.unit) ? '' : `<option selected>${esc(it.unit)}</option>`}</select></span>
        <label class="gbox kc ${hasKcal ? '' : 'empty'}"><input inputmode="numeric" value="${hasKcal ? it.kcal : ''}" data-f="kcal" aria-label="${esc(it.name)} 熱量" placeholder="?">kcal</label>
      </div>
      <button type="button" class="frow-src" data-macedit aria-expanded="${Boolean(it._open)}"><span data-src>${srcText(it)}</span><span class="mac-edit-link">${icon('pen', 10)}${it._open ? '收起' : '自己填營養素'}</span></button>
      ${it._open ? `<div class="frow-mac">
        ${[['protein', '蛋白質'], ['carb', '碳水'], ['fat', '脂肪']].map(([k, l]) => `<label class="gbox mac"><span>${l}</span><input inputmode="decimal" value="${it[k] ?? ''}" data-f="${k}" aria-label="${esc(it.name)} ${l}（克）" placeholder="?">g</label>`).join('')}
      </div>
      <div class="tiny muted mac-hint">填好蛋白質、碳水、脂肪，熱量會自動算（也可以自己改）；按「存常用」下次就會自動帶入</div>` : ''}
    </div>`;
  }
  function renderItems() {
    $('#m-items').innerHTML = st.items.length ? st.items.map(rowHtml).join('') : '<div class="dashed-hint">從下方搜尋或點常吃食物加入</div>';
    renderTotals();
  }
  function refreshRow(i) {
    const it = st.items[i];
    const row = $(`#m-items .frow[data-i="${i}"]`);
    const kc = row.querySelector('[data-f="kcal"]');
    if (document.activeElement !== kc) kc.value = it.kcal ?? '';
    kc.closest('.gbox').classList.toggle('empty', it.kcal === null || it.kcal === undefined);
    row.querySelector('[data-src]').textContent = srcText(it);
    for (const k of ['protein', 'carb', 'fat']) {
      const inp = row.querySelector(`[data-f="${k}"]`);
      if (inp && document.activeElement !== inp) inp.value = it[k] ?? '';
    }
    renderTotals();
  }
  // 名稱欄打「水煮蛋1顆」，離開欄位時自動拆成名稱＋數量＋單位
  $('#m-items').addEventListener('focusout', (e) => {
    if (e.target.dataset.f !== 'name') return;
    const row = e.target.closest('.frow');
    const it = st.items[Number(row.dataset.i)];
    const sp = splitAmount(it.name);
    if (sp.amount === null) { linkFood(it); return; }
    it.name = sp.name; it.amount = sp.amount;
    if (sp.unit) { it.unit = sp.unit; it.state = sp.unit === 'g' ? (it.state || 'cooked') : null; }
    recalc(it); renderItems();
    linkFood(it);
  });
  $('#m-items').addEventListener('input', (e) => {
    const row = e.target.closest('.frow'); if (!row) return;
    const i = Number(row.dataset.i); const it = st.items[i]; const f = e.target.dataset.f;
    if (f === 'name') { it.name = e.target.value; if (it._food && it._food.name !== it.name) it._food = null; if (it.kcal === null || it._builtin) { recalc(it); refreshRow(i); } }
    if (f === 'amount') { it.amount = e.target.value === '' ? null : Number(e.target.value); recalc(it); refreshRow(i); }
    if (f === 'kcal') {
      it.kcal = e.target.value === '' ? null : Number(e.target.value);
      // 原本是常吃清單／AI／內建表的數字才清掉營養素；自己填的營養素保留
      if (it.source !== 'manual') for (const n of ['protein', 'carb', 'fat']) it[n] = null;
      it.source = 'manual'; it._food = null; it._builtin = false; it._kcalAuto = false;
      it._per = perBasis(it); it._perState = it.state; it._perUnit = it.unit;
      refreshRow(i);
    }
    if (f === 'protein' || f === 'carb' || f === 'fat') {
      // 從常吃清單／AI／內建表的數字開始改：熱量改成跟著自己填的營養素算
      if (it.source !== 'manual' || it._builtin) { it._kcalAuto = true; for (const n of ['protein', 'carb', 'fat']) if (n !== f) it[n] = null; }
      it[f] = e.target.value === '' ? null : Number(e.target.value);
      it.source = 'manual'; it._food = null; it._builtin = false;
      // 熱量沒有自己填的話，用 蛋白質×4＋碳水×4＋脂肪×9 自動算
      if (it._kcalAuto || it.kcal === null || it.kcal === undefined) {
        const p = Number(it.protein) || 0; const c = Number(it.carb) || 0; const fa = Number(it.fat) || 0;
        it.kcal = p || c || fa ? Math.round(p * 4 + c * 4 + fa * 9) : null; it._kcalAuto = true;
      }
      it._per = perBasis(it); it._perState = it.state; it._perUnit = it.unit;
      refreshRow(i);
    }
  });
  $('#m-items').addEventListener('change', (e) => {
    if (e.target.dataset.f !== 'unit') return;
    const row = e.target.closest('.frow');
    const it = st.items[Number(row.dataset.i)];
    it.unit = e.target.value;
    it.state = it.unit === 'g' ? (it.state || 'cooked') : null;
    recalc(it); renderItems();
  });
  $('#m-items').addEventListener('click', (e) => {
    const row = e.target.closest('.frow'); if (!row) return;
    const i = Number(row.dataset.i); const it = st.items[i];
    if (e.target.closest('[data-del]')) { st.items.splice(i, 1); renderItems(); return; }
    if (e.target.closest('[data-pin]')) { it.pin = !it.pin; renderItems(); return; }
    if (e.target.closest('[data-macedit]')) {
      it._open = !it._open; renderItems();
      if (it._open) { const inp = $(`#m-items .frow[data-i="${i}"] [data-f="protein"]`); if (inp) inp.focus(); }
      return;
    }
    const sb = e.target.closest('[data-st]');
    if (sb) { it.state = sb.dataset.st; recalc(it); renderItems(); }
  });

  function addFood(f, sp = null) {
    const typed = sp && sp.amount !== null;
    // 沒打數量：照上一次的份量（含單位）帶入，熱量和營養也跟上一次一樣
    const last = !typed && f.last && f.last.kcal !== null ? f.last : null;
    const unit = (sp && sp.unit) || (last && last.unit) || f.unit || 'g';
    const it = {
      name: f.name, unit, amount: typed ? sp.amount : last ? last.amount : f.last_amount,
      state: unit === 'g' ? ((last && last.state) || f.last_state || (f.cooked_kcal !== null ? 'cooked' : 'raw')) : null,
      kcal: null, protein: null, carb: null, fat: null, source: null, food_id: f.id, _food: f, pin: f.pinned,
    };
    recalc(it);
    st.items.push(it);
    renderItems();
    if (!it.amount) $(`#m-items .frow[data-i="${st.items.length - 1}"] [data-f="amount"]`).focus();
  }
  function addBlank(text = '') {
    const sp = splitAmount(text);
    const unit = sp.unit || (sp.amount !== null ? guessUnit(sp.name) : 'g');
    const it = { name: sp.name, unit, amount: sp.amount, state: unit === 'g' ? 'cooked' : null, kcal: null, protein: null, carb: null, fat: null, source: null };
    recalc(it);
    st.items.push(it);
    renderItems();
    if (text) linkFood(it);
    const row = $(`#m-items .frow[data-i="${st.items.length - 1}"]`);
    if (!text) row.querySelector('[data-f="name"]').focus();
    else if (it.amount === null) row.querySelector('[data-f="amount"]').focus();
  }
  // 只打數字沒打單位時：蛋、包子、水餃這類用「顆／個」，其他用 g
  function guessUnit(name) {
    if (/蛋|奇異果|芭樂|蘋果|橘子|柳丁/.test(name)) return '顆';
    if (/包|餃|餛飩|饅頭|飯糰|壽司|雞塊|吐司/.test(name)) return '個';
    return 'g';
  }
  $('#m-addrow').addEventListener('click', () => addBlank());
  // 自己打的名稱如果以前吃過（名稱完全一樣），就接上那筆紀錄，帶入上次的熱量和營養
  async function linkFood(it) {
    const name = String(it.name || '').trim();
    if (!name || it._food || (it.kcal !== null && it.kcal !== undefined && !it._builtin)) return;
    let list;
    try { list = await api.get(`/foods?q=${encodeURIComponent(name)}&limit=8`); } catch { return; }
    const f = list.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!f || !st.items.includes(it) || it.name.trim() !== name || (it.kcal !== null && it.kcal !== undefined && !it._builtin)) return;
    const last = f.last && f.last.kcal !== null ? f.last : null;
    it._food = f; it.food_id = f.id; it.pin = f.pinned;
    if (!it.amount && last) { it.amount = last.amount; it.unit = last.unit || it.unit; it.state = it.unit === 'g' ? (last.state || it.state || 'cooked') : null; }
    recalc(it);
    if (it.kcal === null) { it._food = null; it.food_id = null; } // 接不上（單位不同又沒有上次紀錄）就當作新的
    renderItems();
  }

  function renderQuick() {
    $('#m-quick').innerHTML = foods.map((f, i) => `<button type="button" class="qpill" data-q="${i}">${f.pinned ? '<span style="color:#F59E0B">★</span>' : ''}${esc(f.name)}${f.last_amount ? ` <span>${f.last_state ? (f.last_state === 'raw' ? '生' : '熟') : ''}${fmt(f.last_amount)}${esc(f.unit)}</span>` : ''}</button>`).join('')
      || '<span class="tiny muted">還沒有常吃食物，輸入過的食物會自動記住</span>';
  }
  $('#m-quick').addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (b) addFood(foods[Number(b.dataset.q)]); });

  // 搜尋（模糊比對）
  const search = $('#m-search');
  const ac = $('#m-ac');
  let acFoods = [];
  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    const q = search.value.trim();
    if (!q) { ac.hidden = true; return; }
    timer = setTimeout(async () => {
      try {
        acFoods = await api.get(`/foods?q=${encodeURIComponent(splitAmount(q).name)}&limit=8`);
        if (search.value.trim() !== q) return;
        const exact = acFoods.some((f) => f.name === q || f.name === splitAmount(q).name);
        ac.innerHTML = acFoods.map((f, i) => `<button type="button" class="ac-opt" data-k="${i}"><span>${esc(f.name)}</span>
            <span class="tiny muted">${f.last_amount ? `上次 ${f.last_state ? stateLabel(f.last_state) : ''} ${fmt(f.last_amount)}${esc(f.unit)}` : ''}</span></button>`).join('')
          + (exact ? '' : `<button type="button" class="ac-opt new" data-new>${icon('plus', 14)}新增「${esc(q)}」</button>`);
        ac.hidden = false;
      } catch (err) { showError(err); }
    }, 150);
  });
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = search.value.trim(); if (!q) return;
    const sp = splitAmount(q);
    const f = acFoods.find((x) => x.name === q || x.name === sp.name);
    if (f) addFood(f, sp); else addBlank(q);
    search.value = ''; ac.hidden = true;
  });
  ac.addEventListener('click', (e) => {
    const o = e.target.closest('[data-k]');
    if (o) addFood(acFoods[Number(o.dataset.k)], splitAmount(search.value));
    else if (e.target.closest('[data-new]')) addBlank(search.value.trim());
    else return;
    search.value = ''; ac.hidden = true;
  });

  // ---------- AI ----------
  $('#m-ai').addEventListener('click', (e) => {
    const btn = e.target.closest('#m-aibtn'); if (!btn) return;
    busy(btn, async () => {
      let targets = needAi();
      if (!targets.length) targets = st.items.filter((it) => String(it.name || '').trim());
      try {
        const r = await api.post('/ai/estimate', {
          category: st.category,
          items: targets.map((it) => ({ name: it.name, amount: it.amount, unit: it.unit, state: it.state })),
        });
        targets.forEach((it, i) => { mergeAi(it, r.items[i]); it._food = null; it._builtin = false; it._per = perBasis(it); it._perState = it.state; it._perUnit = it.unit; });
        renderItems();
        toast(`已計算 ${targets.length} 項`);
      } catch (err) { showError(err); }
    }, '計算中…');
  });

  // ---------- 儲存／刪除 ----------
  $('#m-save').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    try {
      // 還沒有熱量的項目，存檔前自動請 AI 補上（AI 沒設定或失敗就照原樣存）
      const miss = needAi();
      if (miss.length) {
        try {
          const r = await api.post('/ai/estimate', {
            category: st.category,
            items: miss.map((it) => ({ name: it.name, amount: it.amount, unit: it.unit, state: it.state })),
          });
          miss.forEach((it, i) => { mergeAi(it, r.items[i]); it._food = null; it._builtin = false; });
          renderItems();
        } catch { /* 略過 */ }
      }
      const items = st.items.filter((it) => String(it.name || '').trim());
      // 有填熱量但沒填數量（例如超商的東西只抄包裝上的熱量）：當作「1 份」，下次才記得住這份的熱量和營養
      for (const it of items) {
        if (it.kcal !== null && it.kcal !== undefined && !it.amount) { it.amount = 1; if (it.unit === 'g') { it.unit = '份'; it.state = null; } }
      }
      const body = {
        date: $('#m-date').value || st.date, time: $('#m-time').value || '12:00', category: st.category, title: st.title || null,
        fullness: st.fullness, rating: st.rating ?? null, with_drink: Boolean(st.with_drink), with_alcohol: Boolean(st.with_alcohol),
        note: $('#m-note').value, totals_manual: false,
        items: items.map((it) => ({
          name: it.name.trim(), amount: it.amount, unit: it.unit, state: it.state,
          kcal: it.kcal, protein: it.protein, carb: it.carb, fat: it.fat, source: it.source, food_id: it.food_id,
        })),
      };
      const saved = editing ? await api.put(`/meals/${meal.id}`, body) : await api.post('/meals', body);
      for (const id of st.removedPhotos) await api.del(`/photos/${id}`);
      for (const p of st.newPhotos) await api.upload(`/meals/${saved.id}/photos`, p.blob, 'image/jpeg');
      for (const it of items) {
        const was = it._food ? Boolean(it._food.pinned) : false;
        if (Boolean(it.pin) !== was) await api.post('/foods/pin', { name: it.name.trim(), pinned: Boolean(it.pin) });
      }
      toast(saved.date !== date ? `已保存到 ${Number(saved.date.slice(5, 7))}/${Number(saved.date.slice(8))}` : '已保存');
      close();
      if (onSaved) onSaved(saved);
      // 新增的一餐：如果正在斷食，問要不要在這餐的時間結束斷食
      if (!editing) askEndFast(saved.date || body.date, (saved.time || body.time).slice(0, 5), onSaved);
    } catch (err) { showError(err); }
  }, '保存中…'));

  const del = $('#m-del');
  if (del) del.addEventListener('click', async () => {
    if (!confirm('確定要刪除這一餐嗎？照片也會一起刪除。')) return;
    try { await api.del(`/meals/${meal.id}`); toast('已刪除'); close(); if (onSaved) onSaved(null); } catch (err) { showError(err); }
  });

  renderPhotos(); renderPills(); renderItems();
  try { foods = await api.get('/foods?limit=40'); renderQuick(); } catch (err) { showError(err); }
}

async function askEndFast(date, time, onSaved) {
  let f;
  try { f = (await api.get('/fasts?limit=5')).find((x) => !x.end_at); } catch { return; }
  if (!f) return;
  const start = new Date(f.start_at);
  let end = new Date(`${date}T${time}:00`);
  if (end > new Date()) end = new Date();
  if (end <= start) return;
  const mins = Math.round((end - start) / 60000);
  const left = f.target_hours * 60 - mins;
  const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const { $, close } = panel({
    center: true, title: `${icon('timer', 16)} 要結束斷食嗎？`,
    body: `<div class="fast-ask">
      <div class="fa-big">${Math.floor(mins / 60)}<small> 小時 </small>${mins % 60}<small> 分</small></div>
      <div class="tiny muted">${start.getMonth() + 1}/${start.getDate()} ${hhmm(start)} 開始 → 這餐 ${hhmm(end)}</div>
      <div class="fa-tag ${left <= 0 ? 'ok' : ''}">${left <= 0 ? `已達成 ${f.target_hours} 小時目標` : `離 ${f.target_hours} 小時目標還差 ${Math.floor(left / 60) ? `${Math.floor(left / 60)} 小時 ` : ''}${left % 60} 分`}</div></div>`,
    foot: `<div class="two-btn"><button type="button" class="ghost-btn" data-close>繼續斷食</button><button type="button" class="navy-btn" id="fa-end">在 ${hhmm(end)} 結束</button></div>`,
  });
  $('.panel-foot [data-close]').addEventListener('click', close);
  $('#fa-end').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    try { await api.post(`/fasts/${f.id}/stop`, { at: end.toISOString() }); toast('斷食結束'); close(); if (onSaved) onSaved(); } catch (err) { showError(err); }
  }));
}

// AI 結果併進項目：自己填過的數字（source = manual）保留，只補空的
function mergeAi(it, r) {
  if (!r) return;
  if (it.source === 'manual') {
    for (const k of ['kcal', 'protein', 'carb', 'fat']) if ((it[k] === null || it[k] === undefined) && r[k] !== undefined) it[k] = r[k];
  } else {
    Object.assign(it, r, { source: 'ai' });
  }
}

// 一餐裡缺熱量或缺蛋白質／碳水／脂肪的項目
export function lacksMacros(meal) {
  return (meal.items || []).some((it) => String(it.name || '').trim() && (it.kcal === null || it.kcal === undefined || it.protein === null || it.protein === undefined));
}
// 不用打開編輯畫面，直接請 AI 補齊這一餐缺的營養素並存回去
export async function fillMacros(meal) {
  const items = meal.items.map((it) => ({ ...it }));
  const targets = items.filter((it) => String(it.name || '').trim() && (it.kcal === null || it.kcal === undefined || it.protein === null || it.protein === undefined));
  if (!targets.length) return meal;
  const r = await api.post('/ai/estimate', {
    category: meal.category,
    items: targets.map((it) => ({ name: it.name, amount: it.amount, unit: it.unit, state: it.state })),
  });
  targets.forEach((it, i) => mergeAi(it, r.items[i]));
  return api.put(`/meals/${meal.id}`, {
    date: meal.date, time: meal.time, category: meal.category, title: meal.title || null,
    fullness: meal.fullness, rating: meal.rating ?? null, with_drink: Boolean(meal.with_drink), with_alcohol: Boolean(meal.with_alcohol),
    note: meal.note || '', totals_manual: false,
    items: items.map((it) => ({
      name: it.name, amount: it.amount, unit: it.unit, state: it.state,
      kcal: it.kcal, protein: it.protein, carb: it.carb, fat: it.fat, source: it.source, food_id: it.food_id,
    })),
  });
}
