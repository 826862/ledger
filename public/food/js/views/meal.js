import { api } from '../api.js';
import { esc, fmt, icon, toast, showError, busy, todayStr, nowTime, shiftTime, md, compressImage, sheet, FULLNESS } from '../ui.js';
import { suggestCategory } from './today.js';

const MAIN_CATS = ['早餐', '早午餐', '午餐', '午晚餐', '晚餐', '宵夜'];
const SNACK_CATS = ['點心', '零食', '餐後甜點', '飲料', '補充劑', '酒'];
const UNITS = ['g', 'ml', '個', '份', '顆', '片', '杯', '碗'];
const NUTRI = ['kcal', 'protein', 'carb', 'fat'];
const basisOf = (unit) => (unit === 'g' || unit === 'ml' ? 100 : 1);
const round1 = (v) => Math.round(v * 10) / 10;

// 從常吃清單的資料算出這個份量的營養
function fromFood(food, amount, state) {
  const prefix = state === 'cooked' ? 'cooked' : 'raw';
  let src = prefix;
  if (food[`${prefix}_kcal`] === null) {
    // 沒有分生熟的食物只存在 raw_*
    if (!food.has_state && food.raw_kcal !== null) src = 'raw'; else return null;
  }
  if (!amount) return null;
  const k = amount / basisOf(food.unit);
  const out = {};
  for (const n of NUTRI) out[n] = food[`${src}_${n}`] === null ? null : round1(food[`${src}_${n}`] * k);
  out.kcal = out.kcal === null ? null : Math.round(out.kcal);
  return out;
}

function perBasis(it) {
  if (it.kcal === null || it.kcal === undefined || !it.amount) return null;
  const k = basisOf(it.unit) / it.amount;
  const out = {};
  for (const n of NUTRI) out[n] = it[n] === null ? null : it[n] * k;
  return out;
}

export default {
  async render(el, params, query, alive) {
    const editing = Boolean(params.id);
    const [existing, quick] = await Promise.all([
      editing ? api.get(`/meals/${params.id}`) : null,
      api.get('/foods?limit=10'),
    ]);
    if (!alive()) return;

    const time0 = query.d && query.d !== todayStr() ? '12:00' : nowTime();
    const st = existing ? {
      ...existing,
      items: existing.items.map((it) => ({ ...it, _per: perBasis(it), _perState: it.state })),
      removedPhotos: [],
      newPhotos: [],
    } : {
      date: query.d || todayStr(),
      time: time0,
      category: query.cat || suggestCategory(time0),
      title: '', fullness: null, rating: null, with_drink: false, with_alcohol: false, note: '',
      items: [], totals_manual: false, kcal: null, protein: null, carb: null, fat: null,
      photos: [], removedPhotos: [], newPhotos: [],
    };
    let snackOpen = SNACK_CATS.includes(st.category);

    el.innerHTML = `
      <header class="bar">
        <a class="bar-link" href="#/?d=${st.date}">取消</a>
        <h1>${editing ? '編輯紀錄' : `${md(st.date)} · 新增`}</h1>
        <span class="bar-spacer"></span>
      </header>
      <form id="meal-form" class="form">
        <section class="stack-s">
          <div class="photos" id="photos"></div>
          <label class="field"><span>這餐名稱（選填）</span>
            <input name="title" value="${esc(st.title || '')}" placeholder="例如：公司附近的便當" maxlength="60"></label>
        </section>

        <section class="stack-s">
          <div class="label">分類</div>
          <div class="chips" id="cats"></div>
          <div class="sub-chips" id="snack-cats"></div>
        </section>

        <section class="stack-s">
          <div class="label">飽足感</div>
          <div class="seg4" id="fullness" role="radiogroup" aria-label="飽足感"></div>
        </section>

        <section class="stack-s">
          <div class="label-row"><div class="label">這餐評分</div><div class="tiny muted">1 不好吃 · 5 很好吃</div></div>
          <div class="seg5" id="rating" role="radiogroup" aria-label="這餐評分"></div>
        </section>

        <section class="stack-s">
          <label class="field"><span>日期</span><input type="date" name="date" value="${st.date}" required></label>
          <div class="field"><span>時間</span>
            <div class="time-row">
              <input type="time" name="time" value="${st.time}" required aria-label="時間">
              <button type="button" class="btn" data-shift="-10">−10 分</button>
              <button type="button" class="btn" data-shift="10">+10 分</button>
            </div></div>
        </section>

        <section class="stack-s" aria-label="吃了什麼">
          <div class="label-row"><div class="label">吃了什麼</div><div class="tiny muted" id="item-count"></div></div>
          <div class="stack-s" id="items"></div>
          <div class="ac">
            <div class="ac-input">
              ${icon('search', 18)}
              <input id="new-item" placeholder="輸入食物，打第一個字就會搜尋" autocomplete="off" aria-label="新增食物" enterkeyhint="done">
              <button type="button" class="icon-btn" id="ac-all" aria-label="展開常吃清單">${icon('chev-down', 18)}</button>
            </div>
            <div class="ac-list" id="ac-list" role="listbox" hidden></div>
          </div>
          <div id="quick-wrap" ${quick.length ? '' : 'hidden'}>
            <div class="tiny muted">常吃，點一下加入</div>
            <div class="chips small" id="quick">${quick.map((f) => `<button type="button" class="chip" data-food="${f.id}">+ ${esc(f.name)}</button>`).join('')}</div>
          </div>
          <label class="field"><span>備註（選填）</span>
            <input name="note" value="${esc(st.note || '')}" placeholder="例如：雞腿有點鹹，下次可以選烤的" maxlength="500"></label>
        </section>

        <section class="stack-s">
          <div class="label">搭配</div>
          <div class="chips">
            <label class="check-chip"><input type="checkbox" name="with_drink" ${st.with_drink ? 'checked' : ''}><span>與飲料一起</span></label>
            <label class="check-chip"><input type="checkbox" name="with_alcohol" ${st.with_alcohol ? 'checked' : ''}><span>與酒一起</span></label>
          </div>
        </section>

        <section class="card stack-s" aria-label="這餐合計">
          <div class="label-row">
            <h2 class="h2">這餐合計</h2>
            <button type="button" class="btn ai" id="ai-btn">${icon('sparkle', 16)}<span>用 AI 計算</span></button>
          </div>
          <div class="tiny muted" id="totals-hint"></div>
          <div class="grid4" id="totals"></div>
        </section>

        ${editing ? `<button type="button" class="btn danger-outline block" id="del-meal">${icon('trash', 16)}刪除這一餐</button>` : ''}
        <div class="action-bar"><button class="btn primary block big" type="submit">儲存</button></div>
      </form>`;

    const form = el.querySelector('#meal-form');
    const $ = (sel) => el.querySelector(sel);

    // ---------- 照片 ----------
    function renderPhotos() {
      const tiles = [
        ...st.photos.filter((id) => !st.removedPhotos.includes(id)).map((id) => ({ key: `e${id}`, src: `/api/food/photos/${id}` })),
        ...st.newPhotos.map((p, i) => ({ key: `n${i}`, src: p.url })),
      ];
      $('#photos').innerHTML = tiles.map((t, i) => `
        <div class="photo"><img src="${esc(t.src)}" alt="照片 ${i + 1}">
          <button type="button" class="photo-x" data-remove="${t.key}" aria-label="移除照片 ${i + 1}">${icon('x', 14, 2.5)}</button></div>`).join('')
        + (tiles.length < 6 ? `<label class="photo add">${icon('camera', 22)}<span>拍照／相簿</span>
            <input type="file" accept="image/*" multiple id="photo-input" hidden></label>` : '');
    }
    $('#photos').addEventListener('click', (e) => {
      const b = e.target.closest('[data-remove]');
      if (!b) return;
      const key = b.dataset.remove;
      if (key[0] === 'e') st.removedPhotos.push(Number(key.slice(1)));
      else { const i = Number(key.slice(1)); URL.revokeObjectURL(st.newPhotos[i].url); st.newPhotos.splice(i, 1); }
      renderPhotos();
    });
    $('#photos').addEventListener('change', async (e) => {
      if (e.target.id !== 'photo-input') return;
      const files = [...e.target.files];
      for (const f of files) {
        try {
          const blob = await compressImage(f);
          st.newPhotos.push({ blob, url: URL.createObjectURL(blob) });
        } catch (err) { showError(err); }
      }
      renderPhotos();
    });

    // ---------- 分類 ----------
    function renderCats() {
      $('#cats').innerHTML = MAIN_CATS.map((c) => `<button type="button" class="chip ${st.category === c ? 'on' : ''}" aria-pressed="${st.category === c}" data-cat="${c}">${c}</button>`).join('')
        + `<button type="button" class="chip ${snackOpen ? 'open' : ''}" aria-expanded="${snackOpen}" id="snack-toggle">零食／飲料 ${icon(snackOpen ? 'chev-up' : 'chev-down', 14)}</button>`;
      $('#snack-cats').hidden = !snackOpen;
      $('#snack-cats').innerHTML = SNACK_CATS.map((c) => `<button type="button" class="chip sub ${st.category === c ? 'on' : ''}" aria-pressed="${st.category === c}" data-cat="${c}">${c}</button>`).join('');
    }
    el.querySelector('#cats').addEventListener('click', (e) => {
      if (e.target.closest('#snack-toggle')) { snackOpen = !snackOpen; renderCats(); return; }
      const b = e.target.closest('[data-cat]'); if (b) { st.category = b.dataset.cat; renderCats(); }
    });
    $('#snack-cats').addEventListener('click', (e) => {
      const b = e.target.closest('[data-cat]'); if (b) { st.category = b.dataset.cat; renderCats(); }
    });

    // ---------- 飽足感／評分 ----------
    function renderSeg() {
      $('#fullness').innerHTML = FULLNESS.map((f, i) => `<button type="button" role="radio" aria-checked="${st.fullness === i + 1}" class="${st.fullness === i + 1 ? 'on' : ''}" data-v="${i + 1}">${f}</button>`).join('');
      $('#rating').innerHTML = [1, 2, 3, 4, 5].map((n) => `<button type="button" role="radio" aria-checked="${st.rating === n}" aria-label="${n} 分" class="${st.rating === n ? 'on' : ''}" data-v="${n}">${n}</button>`).join('');
    }
    $('#fullness').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { const v = Number(b.dataset.v); st.fullness = st.fullness === v ? null : v; renderSeg(); } });
    $('#rating').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { const v = Number(b.dataset.v); st.rating = st.rating === v ? null : v; renderSeg(); } });

    el.querySelectorAll('[data-shift]').forEach((b) => b.addEventListener('click', () => {
      form.time.value = shiftTime(form.time.value || '12:00', Number(b.dataset.shift));
    }));

    // ---------- 食物項目 ----------
    function nutriText(it) {
      return it.kcal === null || it.kcal === undefined
        ? '<span class="warn">還沒有熱量，按下方「用 AI 計算」或點這裡手動輸入</span>'
        : `約 ${fmt(it.kcal)} kcal · <span class="src">${it.source === 'ai' ? 'AI' : it.source === 'food' ? '常吃清單' : '手動'}</span>`;
    }
    function itemRow(it, i) {
      const showState = it.unit === 'g';
      const src = nutriText(it);
      return `
        <div class="item" data-i="${i}">
          <div class="item-row">
            <input class="item-name" value="${esc(it.name)}" aria-label="食物 ${i + 1}" data-f="name">
            <div class="amt">
              <input inputmode="decimal" value="${it.amount ?? ''}" placeholder="份量" aria-label="${esc(it.name)} 份量" data-f="amount">
              <select aria-label="單位" data-f="unit">${UNITS.map((u) => `<option ${u === it.unit ? 'selected' : ''}>${u}</option>`).join('')}</select>
            </div>
            ${showState ? `<div class="raw-cooked" role="radiogroup" aria-label="生重或熟重">
              <button type="button" role="radio" aria-checked="${it.state === 'raw'}" class="${it.state === 'raw' ? 'on' : ''}" data-state="raw">生</button>
              <button type="button" role="radio" aria-checked="${it.state === 'cooked'}" class="${it.state === 'cooked' ? 'on' : ''}" data-state="cooked">熟</button>
            </div>` : ''}
            <button type="button" class="icon-btn faint" data-del aria-label="刪除 ${esc(it.name)}">${icon('x', 16)}</button>
          </div>
          <button type="button" class="item-sub" data-nutri>${src}</button>
        </div>`;
    }
    function renderItems() {
      $('#items').innerHTML = st.items.map(itemRow).join('');
      $('#item-count').textContent = st.items.length ? `${st.items.length} 項 · 分享時會一起列出` : '';
      renderTotals();
    }
    // 份量或生熟改變後重新算這一項
    function recalc(it) {
      if (it._food) {
        const v = fromFood(it._food, it.amount, it.state);
        if (v) { Object.assign(it, v); it.source = 'food'; it._per = perBasis(it); it._perState = it.state; return; }
      }
      if (it._per && it._perState === it.state && it.amount) {
        const k = it.amount / basisOf(it.unit);
        for (const n of NUTRI) it[n] = it._per[n] === null ? null : round1(it._per[n] * k);
        if (it.kcal !== null) it.kcal = Math.round(it.kcal);
        return;
      }
      for (const n of NUTRI) it[n] = null;
      it.source = null;
    }
    $('#items').addEventListener('input', (e) => {
      const row = e.target.closest('.item'); if (!row) return;
      const it = st.items[Number(row.dataset.i)];
      const f = e.target.dataset.f;
      if (f === 'name') { it.name = e.target.value; it._food = null; }
      if (f === 'amount') {
        it.amount = e.target.value === '' ? null : Number(e.target.value);
        recalc(it);
        row.querySelector('[data-nutri]').innerHTML = nutriText(it);
        renderTotals();
      }
    });
    $('#items').addEventListener('change', (e) => {
      const row = e.target.closest('.item'); if (!row) return;
      const it = st.items[Number(row.dataset.i)];
      if (e.target.dataset.f === 'unit') {
        it.unit = e.target.value;
        if (it.unit !== 'g') it.state = null;
        it._per = null; recalc(it); renderItems();
      }
    });
    $('#items').addEventListener('click', (e) => {
      const row = e.target.closest('.item'); if (!row) return;
      const i = Number(row.dataset.i);
      const it = st.items[i];
      if (e.target.closest('[data-del]')) { st.items.splice(i, 1); renderItems(); return; }
      const sb = e.target.closest('[data-state]');
      if (sb) { it.state = it.state === sb.dataset.state ? null : sb.dataset.state; recalc(it); renderItems(); return; }
      if (e.target.closest('[data-nutri]')) editNutrition(it);
    });

    function editNutrition(it) {
      const dlg = sheet(`${it.name} 的營養`, `
        <p class="tiny muted">${it.amount ? `${fmt(it.amount, 1)} ${it.unit}${it.state ? (it.state === 'raw' ? '（生重）' : '（熟重）') : ''}` : '沒有填份量'}的數值</p>
        <div class="grid4">
          ${[['kcal', '熱量 kcal'], ['protein', '蛋白質 g'], ['carb', '碳水 g'], ['fat', '脂肪 g']].map(([k, l]) => `
            <label class="field"><span>${l}</span><input inputmode="decimal" name="${k}" value="${it[k] ?? ''}"></label>`).join('')}
        </div>
        <button class="btn primary block" value="ok">好</button>`);
      dlg.querySelector('form').addEventListener('submit', () => {
        const f = dlg.querySelector('form');
        for (const k of NUTRI) it[k] = f[k].value === '' ? null : Number(f[k].value);
        it.source = it.kcal === null ? null : 'manual';
        it._food = null; it._per = perBasis(it); it._perState = it.state;
        renderItems();
      });
    }

    function addFood(food) {
      const it = {
        name: food.name, unit: food.unit, amount: food.last_amount, state: food.unit === 'g' ? (food.last_state || (food.has_state ? 'cooked' : null)) : null,
        kcal: null, protein: null, carb: null, fat: null, source: null, food_id: food.id, _food: food,
      };
      recalc(it);
      st.items.push(it);
      renderItems();
      const amt = $(`#items .item[data-i="${st.items.length - 1}"] [data-f="amount"]`);
      if (amt && !it.amount) amt.focus();
    }
    function addNew(name) {
      st.items.push({ name, unit: 'g', amount: null, state: 'cooked', kcal: null, protein: null, carb: null, fat: null, source: null });
      renderItems();
      $(`#items .item[data-i="${st.items.length - 1}"] [data-f="amount"]`).focus();
    }

    // ---------- 自動完成 ----------
    const input = $('#new-item');
    const list = $('#ac-list');
    let acFoods = [];
    let acTimer;
    function showList(foods, q) {
      acFoods = foods;
      const exact = foods.some((f) => f.name === q);
      list.innerHTML = (q ? `<div class="tiny muted ac-hint">常吃清單裡符合「${esc(q)}」的項目</div>` : '<div class="tiny muted ac-hint">常吃清單</div>')
        + foods.map((f, i) => `<button type="button" role="option" class="ac-opt" data-k="${i}"><span>${esc(f.name)}</span>
            <span class="tiny muted">${f.last_amount ? `上次 ${fmt(f.last_amount, 1)} ${esc(f.unit)}${f.last_state ? (f.last_state === 'raw' ? ' 生' : ' 熟') : ''}` : ''}</span></button>`).join('')
        + (q && !exact ? `<button type="button" class="ac-opt new" data-new>${icon('plus', 16)}新增「${esc(q)}」為新項目</button>` : '')
        + (!foods.length && !q ? '<div class="tiny muted ac-hint">還沒有常吃的食物，輸入名稱就會自動記住</div>' : '');
      list.hidden = false;
    }
    input.addEventListener('input', () => {
      clearTimeout(acTimer);
      const q = input.value.trim();
      if (!q) { list.hidden = true; return; }
      acTimer = setTimeout(async () => {
        try { const foods = await api.get(`/foods?q=${encodeURIComponent(q)}&limit=8`); if (input.value.trim() === q) showList(foods, q); } catch (err) { showError(err); }
      }, 150);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const q = input.value.trim(); if (!q) return;
        const f = acFoods.find((x) => x.name === q);
        if (f) addFood(f); else addNew(q);
        input.value = ''; list.hidden = true;
      }
    });
    $('#ac-all').addEventListener('click', async () => {
      if (!list.hidden) { list.hidden = true; return; }
      try { showList(await api.get('/foods?limit=60'), ''); } catch (err) { showError(err); }
    });
    list.addEventListener('click', (e) => {
      const opt = e.target.closest('[data-k]');
      if (opt) addFood(acFoods[Number(opt.dataset.k)]);
      else if (e.target.closest('[data-new]')) addNew(input.value.trim());
      else return;
      input.value = ''; list.hidden = true;
    });
    $('#quick').addEventListener('click', (e) => {
      const b = e.target.closest('[data-food]'); if (!b) return;
      addFood(quick.find((f) => f.id === Number(b.dataset.food)));
    });

    // ---------- 合計 ----------
    function sum() {
      const t = { kcal: null, protein: null, carb: null, fat: null };
      for (const it of st.items) for (const n of NUTRI) if (it[n] !== null && it[n] !== undefined) t[n] = (t[n] || 0) + it[n];
      for (const n of NUTRI) if (t[n] !== null) t[n] = n === 'kcal' ? Math.round(t[n]) : round1(t[n]);
      return t;
    }
    function renderTotals() {
      const t = st.totals_manual ? st : sum();
      const missing = st.items.filter((it) => it.kcal === null || it.kcal === undefined).length;
      $('#totals').innerHTML = [['kcal', '熱量 kcal'], ['protein', '蛋白質 g'], ['carb', '碳水 g'], ['fat', '脂肪 g']].map(([k, l]) => `
        <label class="field"><span>${l}</span><input inputmode="decimal" data-t="${k}" class="${k === 'kcal' ? 'strong' : ''}" value="${t[k] ?? ''}"></label>`).join('');
      $('#totals-hint').innerHTML = st.totals_manual
        ? '合計是手動輸入的。<button type="button" class="link" id="auto-sum">改回自動加總</button>'
        : (missing ? `還有 ${missing} 項沒有熱量。AI 會依名稱、份量和生熟估算，常吃清單裡的項目直接用存好的數值。` : '每一項的熱量加總。數字可以直接改。');
      $('#ai-btn span').textContent = !st.items.length ? '用 AI 計算' : missing ? `用 AI 計算（${missing} 項）` : '用 AI 重新計算';
      $('#ai-btn').disabled = !st.items.length;
    }
    $('#totals').addEventListener('input', (e) => {
      const k = e.target.dataset.t; if (!k) return;
      if (!st.totals_manual) Object.assign(st, sum(), { totals_manual: true });
      st[k] = e.target.value === '' ? null : Number(e.target.value);
      $('#totals-hint').innerHTML = '合計是手動輸入的。<button type="button" class="link" id="auto-sum">改回自動加總</button>';
    });
    $('#totals-hint').addEventListener('click', (e) => {
      if (e.target.id === 'auto-sum') { st.totals_manual = false; renderTotals(); }
    });

    $('#ai-btn').addEventListener('click', (e) => busy(e.currentTarget, async () => {
      let targets = st.items.filter((it) => it.kcal === null || it.kcal === undefined);
      if (!targets.length) targets = st.items.filter((it) => it.source !== 'food');
      if (!targets.length) targets = st.items;
      try {
        const r = await api.post('/ai/estimate', {
          category: st.category, title: form.title.value,
          items: targets.map((it) => ({ name: it.name, amount: it.amount, unit: it.unit, state: it.state })),
        });
        targets.forEach((it, i) => {
          Object.assign(it, r.items[i], { source: 'ai' });
          it._food = null; it._per = perBasis(it); it._perState = it.state;
        });
        st.totals_manual = false;
        renderItems();
        toast(`已計算 ${targets.length} 項`);
      } catch (err) { showError(err); }
    }, 'AI 計算中…'));

    // ---------- 儲存／刪除 ----------
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('[type=submit]');
      await busy(btn, async () => {
        try {
          const t = st.totals_manual ? st : {};
          const body = {
            date: form.date.value, time: form.time.value, category: st.category, title: form.title.value,
            fullness: st.fullness, rating: st.rating, with_drink: form.with_drink.checked, with_alcohol: form.with_alcohol.checked,
            note: form.note.value, totals_manual: st.totals_manual, kcal: t.kcal, protein: t.protein, carb: t.carb, fat: t.fat,
            items: st.items.filter((it) => String(it.name || '').trim()).map((it) => ({
              name: it.name, amount: it.amount, unit: it.unit, state: it.state,
              kcal: it.kcal, protein: it.protein, carb: it.carb, fat: it.fat, source: it.source, food_id: it.food_id,
            })),
          };
          const saved = editing ? await api.put(`/meals/${params.id}`, body) : await api.post('/meals', body);
          for (const id of st.removedPhotos) await api.del(`/photos/${id}`);
          for (const p of st.newPhotos) await api.upload(`/meals/${saved.id}/photos`, p.blob, 'image/jpeg');
          toast('已儲存');
          location.hash = `#/?d=${saved.date}`;
        } catch (err) { showError(err); }
      }, '儲存中…');
    });

    const del = $('#del-meal');
    if (del) del.addEventListener('click', async () => {
      if (!confirm('確定要刪除這一餐嗎？照片也會一起刪除。')) return;
      try { await api.del(`/meals/${params.id}`); toast('已刪除'); location.hash = `#/?d=${st.date}`; } catch (err) { showError(err); }
    });

    renderPhotos(); renderCats(); renderSeg(); renderItems();
  },
};
