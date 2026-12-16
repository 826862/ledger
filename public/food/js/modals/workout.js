// 新增／編輯運動（自由輸入課表、常用範本、Apple Watch 截圖）
import { api } from '../api.js';
import { esc, fmt, icon, toast, showError, busy, panel, compressImage, nowTime, todayStr, KIND_ICON, imageFromClipboard, imageFromPasteEvent } from '../ui.js';

export const TYPES = [
  ['strength', '肌力重訓'], ['walk', '有氧步行'], ['run', '跑步'],
  ['other', '拳擊訓練'], ['yoga', '伸展恢復'], ['cycle', '騎車'],
];
export const typeLabel = (k) => (TYPES.find(([x]) => x === k) || [null, '運動'])[1];
const toMin = (t) => { const [h, m] = (t || '0:0').split(':').map(Number); return h * 60 + m; };

export async function openWorkoutModal({ date, workout = null, onSaved }) {
  const editing = Boolean(workout);
  const settings = await api.settings();
  let templates = settings.workout_templates || [];
  let kind = editing ? workout.kind : 'strength';
  let found = [];

  const { $, close } = panel({
    title: editing ? '編輯運動紀錄' : '新增運動與重訓紀錄',
    body: `
      ${editing ? '' : `<div class="shot-row"><label class="shot-btn" id="w-shotlbl">${icon('camera', 18)}<span>從 Apple Watch 截圖讀取</span><input type="file" accept="image/*" id="w-shot" hidden></label>
        <button type="button" class="shot-btn paste-btn" id="w-paste">${icon('copy', 16)}<span>貼上</span></button></div>
      <div class="tiny muted" style="text-align:center;margin-top:-4px">在 Apple 健身的運動紀錄按「分享 → 拷貝」，回來按「貼上」</div>
      <div id="w-found" hidden></div>`}
      <div><span class="flabel">運動類型</span><div class="grid3b" id="w-types"></div></div>
      <div class="grid3b" style="grid-template-columns:2fr 1fr">
        <div><span class="lbl-sm">訓練部位／標題</span><input class="in2" id="w-title" placeholder="例如：下肢訓練" maxlength="40" value="${esc(editing ? workout.name : '')}"></div>
        <div><span class="lbl-sm">時長（分）</span><input class="in2" id="w-min" inputmode="numeric" value="${editing ? (workout.minutes ?? '') : 55}"></div>
      </div>
      <div class="grid2">
        <div><span class="lbl-sm">開始時間</span><input class="in2" type="time" id="w-time" value="${editing ? workout.time : (date === todayStr() ? nowTime() : '18:00')}"></div>
        <div><span class="lbl-sm">消耗 kcal（選填）</span><input class="in2" id="w-kcal" inputmode="numeric" value="${editing ? (workout.kcal ?? '') : ''}"></div>
      </div>
      <div id="w-tpl-wrap"><span class="lbl-sm">快速帶入常用課表</span><div class="pills" id="w-tpl"></div></div>
      <div><span class="flabel">自由輸入動作、重量與組數</span>
        <textarea class="in2" id="w-details" rows="5" placeholder="例如：&#10;槓鈴深蹲 40kg x 10 x 4組&#10;羅馬尼亞硬舉 35kg x 10 x 4組&#10;訓後跑步機快走 25分鐘">${esc(editing ? (workout.note || '') : '')}</textarea></div>
      <label class="check-chip" style="height:auto;padding:10px 12px;border:none;background:var(--soft)"><input type="checkbox" id="w-savetpl"><span style="font-size:12px;font-weight:700">存成常用課表（下次一鍵帶入）</span></label>
      <div class="tiny muted">重訓的每組重量也可以匯入 Strong，時間重疊的會自動合併到這筆。</div>`,
    foot: '<button type="button" class="foot-btn" id="w-save">保存運動紀錄</button>',
  });

  function renderTypes() {
    $('#w-types').innerHTML = TYPES.map(([k, l]) => `<button type="button" class="opt ${k === kind ? 'on' : ''}" data-k="${k}" aria-pressed="${k === kind}">${l}</button>`).join('');
  }
  $('#w-types').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) { kind = b.dataset.k; renderTypes(); } });

  function renderTpl() {
    $('#w-tpl-wrap').hidden = !templates.length;
    $('#w-tpl').innerHTML = templates.map((t, i) => `<button type="button" class="pill2" data-t="${i}">${esc(t.title)}</button>`).join('');
  }
  $('#w-tpl').addEventListener('click', (e) => {
    const b = e.target.closest('[data-t]'); if (!b) return;
    const t = templates[Number(b.dataset.t)];
    $('#w-title').value = t.title; $('#w-min').value = t.minutes || ''; $('#w-details').value = t.details || '';
    if (t.kind) { kind = t.kind; renderTypes(); }
  });

  const bodyOf = (w) => ({
    kind: w.kind, name: w.name, date: w.date, time: w.time, minutes: w.minutes,
    kcal: w.kcal, avg_hr: w.avg_hr, max_hr: w.max_hr, distance_km: w.distance_km, note: w.note || '',
  });

  // ---------- Apple Watch 截圖 ----------
  async function markDup(list) {
    const days = [...new Set(list.map((w) => w.date))];
    const existing = {};
    for (const d of days) existing[d] = (await api.get(`/day/${d}`)).workouts;
    // 只有截圖上真的讀到開始時間、而且同一種運動時間相近，才算可能重複
    // （之前沒讀到時間會被當成 18:00，結果跟同一天 18:00 的重訓撞在一起）
    for (const w of list) {
      w.dup = w.timeKnown ? (existing[w.date] || []).find((x) => x.kind === w.kind && Math.abs(toMin(x.time) - toMin(w.time)) <= 10) || null : null;
    }
  }
  function renderFound() {
    const box = $('#w-found');
    box.hidden = false;
    box.innerHTML = `<div class="quick-box">
      <div class="qhead"><b>截圖裡有 ${found.length} 筆運動</b><span>勾選要新增的</span></div>
      ${found.map((w, i) => `<label class="soft-row" style="background:#fff;align-items:flex-start">
        <span style="display:flex;flex-direction:column;gap:2px;flex:1;min-width:0">
          <b style="font-size:13px">${esc(w.name)}</b>
          <span class="tiny muted" style="font-weight:500">${esc([w.date, w.time, w.minutes ? `${w.minutes} 分` : null, w.kcal !== null ? `${fmt(w.kcal)} kcal` : null, w.avg_hr ? `心率 ${w.avg_hr}` : null, w.distance_km ? `${fmt(w.distance_km, 2)} km` : null].filter(Boolean).join(' · '))}</span>
          ${w.dup ? `<span class="tiny" style="color:#C2410C;font-weight:600">這天 ${esc(w.dup.time)} 已經有「${esc(w.dup.name)}」，可能重複</span>` : ''}
        </span><input type="checkbox" class="ck" data-f="${i}" ${w.on ? 'checked' : ''}></label>`).join('')}
      <button type="button" class="navy-btn" id="w-addall">新增勾選的運動</button></div>`;
  }
  if (!editing) {
    $('#w-found').addEventListener('change', (e) => { const c = e.target.closest('[data-f]'); if (c) found[Number(c.dataset.f)].on = c.checked; });
    $('#w-found').addEventListener('click', (e) => {
      const btn = e.target.closest('#w-addall'); if (!btn) return;
      const chosen = found.filter((w) => w.on);
      if (!chosen.length) { toast('沒有勾選任何一筆', { error: true }); return; }
      busy(btn, async () => {
        try {
          for (const w of chosen) await api.post('/workouts', bodyOf(w));
          toast(`已新增 ${chosen.length} 筆運動`); close(); if (onSaved) onSaved();
        } catch (err) { showError(err); }
      }, '新增中…');
    });
    $('#w-shot').addEventListener('change', (e) => {
      const file = e.target.files[0]; e.target.value = '';
      if (file) readShot(file);
    });
    // 貼上：按鈕讀剪貼簿；鍵盤 ⌘V 也可以
    $('#w-paste').addEventListener('click', async () => {
      try { readShot(await imageFromClipboard()); } catch (err) { showError(err); }
    });
    $('#w-title').closest('.panel, dialog').addEventListener('paste', (e) => {
      const f = imageFromPasteEvent(e); if (f) { e.preventDefault(); readShot(f); }
    });
    async function readShot(file) {
      const lbl = $('#w-shotlbl');
      lbl.classList.add('busy'); lbl.querySelector('span').textContent = 'AI 讀取中…';
      try {
        const blob = await compressImage(file, 1800, 0.88);
        const r = await api.upload(`/ai/workout-image?today=${todayStr()}`, blob, 'image/jpeg');
        const list = r.workouts.map((w) => ({ ...w, timeKnown: Boolean(w.time), minKnown: Boolean(w.minutes), date: w.date || date, time: w.time || $('#w-time').value, minutes: w.minutes || 30, on: true }));
        if (!list.length) { toast('截圖裡沒有找到運動紀錄', { error: true }); return; }
        await markDup(list);
        if (list.length === 1) {
          // 只有一筆：直接填進下面的表單（種類、名稱、時間、分鐘、熱量），確認後按保存
          const w = list[0];
          kind = w.kind; renderTypes();
          $('#w-title').value = w.name; $('#w-min').value = w.minKnown ? w.minutes : '';
          if (w.timeKnown) $('#w-time').value = w.time;
          $('#w-kcal').value = w.kcal ?? '';
          found = list; // 保留心率、距離、日期
          const notes = [];
          if (!w.timeKnown) notes.push('截圖上沒有讀到開始時間，請確認「開始時間」');
          if (!w.minKnown) notes.push('沒有讀到運動時間（分鐘），請自己填');
          if (w.kcal === null) notes.push('沒有讀到消耗熱量，可以自己補');
          if (w.dup) notes.push(`這天 ${w.dup.time} 已經有「${w.dup.name}」，確認不是同一筆再保存`);
          const box = $('#w-found');
          box.hidden = !notes.length;
          box.innerHTML = notes.length ? `<div class="notice gold">${notes.map(esc).join('<br>')}</div>` : '';
          if (!w.timeKnown) $('#w-time').focus(); else if (!w.minKnown) $('#w-min').focus();
          toast(`讀到「${w.name}」，確認內容後按保存`);
        } else {
          list.forEach((w) => { if (w.dup) w.on = false; });
          found = list; renderFound();
        }
      } catch (err) { showError(err); } finally {
        lbl.classList.remove('busy'); lbl.querySelector('span').textContent = '從 Apple Watch 截圖讀取';
      }
    }
  }

  // ---------- 儲存 ----------
  $('#w-save').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    try {
      const title = $('#w-title').value.trim() || typeLabel(kind);
      const minutes = Number($('#w-min').value) || 30;
      const details = $('#w-details').value.trim();
      const extra = found.length === 1 ? found[0] : {};
      const body = {
        kind, name: title, date: extra.date || (editing ? workout.date : date), time: $('#w-time').value || '18:00', minutes,
        kcal: $('#w-kcal').value === '' ? null : Number($('#w-kcal').value),
        avg_hr: editing ? workout.avg_hr : extra.avg_hr ?? null, max_hr: editing ? workout.max_hr : extra.max_hr ?? null,
        distance_km: editing ? workout.distance_km : extra.distance_km ?? null, note: details,
      };
      if (editing) await api.put(`/workouts/${workout.id}`, body); else await api.post('/workouts', body);
      if ($('#w-savetpl').checked) {
        templates = [...templates.filter((t) => t.title !== title), { title, kind, minutes, details }];
        await api.saveSettings({ workout_templates: templates });
      }
      toast('已保存'); close(); if (onSaved) onSaved();
    } catch (err) { showError(err); }
  }, '保存中…'));

  renderTypes(); renderTpl();
}

export function workoutIcon(kind) { return icon(KIND_ICON[kind] || 'pulse', 18); }
