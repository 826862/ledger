import { api } from '../api.js';
import { esc, fmt, icon, toast, showError, sheet } from '../ui.js';

const UNITS = ['g', 'ml', '個', '份', '顆', '片', '杯', '碗'];
const NUTRI = [['kcal', '熱量 kcal'], ['protein', '蛋白質 g'], ['carb', '碳水 g'], ['fat', '脂肪 g']];
const basisLabel = (unit) => (unit === 'g' || unit === 'ml' ? `每 100 ${unit}` : `每 1 ${unit}`);

function line(f) {
  const parts = [];
  if (f.raw_kcal !== null) parts.push(`${f.has_state ? '生 ' : ''}${fmt(f.raw_kcal)} kcal`);
  if (f.cooked_kcal !== null) parts.push(`熟 ${fmt(f.cooked_kcal)} kcal`);
  return `${basisLabel(f.unit)}：${parts.join(' · ') || '還沒有營養資料'}`;
}

export default {
  async render(el, params, query, alive) {
    let foods = await api.get('/foods?limit=500');
    if (!alive()) return;
    el.innerHTML = `
      <header class="bar">
        <a class="icon-btn" href="#/settings" aria-label="返回">${icon('chev-left', 22)}</a>
        <h1>常吃清單</h1>
        <button type="button" class="icon-btn" id="add" aria-label="新增食物">${icon('plus', 22)}</button>
      </header>
      <div class="stack">
        <p class="tiny muted">記錄餐點時輸入的食物會自動加進來，AI 算過的營養也會存起來，下次直接帶入，不用再問 AI。數值以${'「每 100 g／ml」或「每 1 個」'}計算。</p>
        <div class="ac-input">${icon('search', 18)}<input id="q" placeholder="搜尋" aria-label="搜尋常吃清單"></div>
        <div class="card flush" id="list"></div>
      </div>`;

    const listEl = el.querySelector('#list');
    function renderList() {
      const q = el.querySelector('#q').value.trim().toLowerCase();
      const shown = foods.filter((f) => !q || f.name.toLowerCase().includes(q));
      listEl.innerHTML = shown.map((f) => `
        <button type="button" class="food-row" data-id="${f.id}">
          <span class="grow"><b>${f.pinned ? `<span class="star" aria-label="已釘選">★</span> ` : ''}${esc(f.name)}</b><span class="tiny muted">${esc(line(f))}</span></span>
          <span class="tiny muted">用過 ${f.use_count} 次</span></button>`).join('')
        || '<div class="empty small">還沒有食物。記錄餐點時輸入的食物會自動出現在這裡。</div>';
    }
    el.querySelector('#q').addEventListener('input', renderList);

    function edit(f) {
      const isNew = !f;
      const v = f || { name: '', unit: 'g', has_state: true, pinned: false };
      const dlg = sheet(isNew ? '新增食物' : '編輯食物', `
        <label class="field"><span>名稱</span><input name="name" value="${esc(v.name)}" required maxlength="60"></label>
        <div class="grid2">
          <label class="field"><span>單位</span><select name="unit">${UNITS.map((u) => `<option ${u === v.unit ? 'selected' : ''}>${u}</option>`).join('')}</select></label>
          <label class="field"><span>生熟</span><select name="has_state"><option value="1" ${v.has_state ? 'selected' : ''}>分生重／熟重</option><option value="0" ${v.has_state ? '' : 'selected'}>不分</option></select></label>
        </div>
        <div class="tiny muted" id="basis">${basisLabel(v.unit)}</div>
        <div class="label" id="raw-label">${v.has_state ? '生重' : '營養'}</div>
        <div class="grid4">${NUTRI.map(([k, l]) => `<label class="field"><span>${l}</span><input inputmode="decimal" name="raw_${k}" value="${v[`raw_${k}`] ?? ''}"></label>`).join('')}</div>
        <div id="cooked" ${v.has_state ? '' : 'hidden'}>
          <div class="label">熟重</div>
          <div class="grid4">${NUTRI.map(([k, l]) => `<label class="field"><span>${l}</span><input inputmode="decimal" name="cooked_${k}" value="${v[`cooked_${k}`] ?? ''}"></label>`).join('')}</div>
        </div>
        <label class="check-chip"><input type="checkbox" name="pinned" ${v.pinned ? 'checked' : ''}><span>釘選在「常吃」快捷列</span></label>
        <div class="grid2">
          ${isNew ? '<span></span>' : '<button type="button" class="btn danger-outline" id="del">刪除</button>'}
          <button class="btn primary" value="ok">儲存</button>
        </div>`);
      const form = dlg.querySelector('form');
      form.unit.addEventListener('change', () => { dlg.querySelector('#basis').textContent = basisLabel(form.unit.value); });
      form.has_state.addEventListener('change', () => {
        const on = form.has_state.value === '1';
        dlg.querySelector('#cooked').hidden = !on;
        dlg.querySelector('#raw-label').textContent = on ? '生重' : '營養';
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const body = { name: form.name.value, unit: form.unit.value, has_state: form.has_state.value === '1', pinned: form.pinned.checked };
        for (const [k] of NUTRI) {
          for (const p of ['raw', 'cooked']) { const x = form[`${p}_${k}`].value; body[`${p}_${k}`] = x === '' ? null : Number(x); }
        }
        try {
          if (isNew) await api.post('/foods', body); else await api.put(`/foods/${f.id}`, body);
          dlg.close();
          foods = await api.get('/foods?limit=500');
          renderList();
          toast('已儲存');
        } catch (err) { showError(err); }
      });
      const del = dlg.querySelector('#del');
      if (del) del.addEventListener('click', async () => {
        if (!confirm(`刪除「${f.name}」？已經記錄的餐點不會受影響。`)) return;
        try { await api.del(`/foods/${f.id}`); dlg.close(); foods = foods.filter((x) => x.id !== f.id); renderList(); } catch (err) { showError(err); }
      });
    }

    listEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-id]'); if (!b) return;
      edit(foods.find((f) => f.id === Number(b.dataset.id)));
    });
    el.querySelector('#add').addEventListener('click', () => edit(null));
    renderList();
  },
};
