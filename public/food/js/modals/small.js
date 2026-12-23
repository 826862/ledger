// 體重、飲水、睡眠、斷食、步數、＋快捷選單
import { api } from '../api.js';
import { esc, fmt, icon, toast, showError, busy, panel, compressImage, todayStr, zhDate, hm, localInput, SLEEP_QUALITY, imageFromClipboard, imageFromPasteEvent } from '../ui.js';

export function openWeight({ date, kg, onSaved }) {
  const { $, close } = panel({
    center: true, title: '輸入晨起體重 (kg)',
    body: `<div class="tiny muted" style="text-align:center">${zhDate(date)}</div>
      <input class="in-big" id="wt" type="number" step="0.1" inputmode="decimal" value="${kg ?? ''}" placeholder="0.0" aria-label="體重">
      ${kg ? '<button type="button" class="rose-btn" id="wt-del" style="align-self:center;height:34px">刪除這天的體重</button>' : ''}`,
    foot: '<div class="two-btn"><button type="button" class="ghost-btn" data-close>取消</button><button type="button" class="navy-btn" id="wt-ok">確認儲存</button></div>',
  });
  $('[data-close]').addEventListener('click', close);
  const del = $('#wt-del');
  if (del) del.addEventListener('click', () => busy(del, async () => {
    if (!confirm(`刪除 ${zhDate(date)} 的體重 ${kg} kg？`)) return;
    try { await api.del(`/weights/${date}`); toast('已刪除'); close(); onSaved(); } catch (err) { showError(err); }
  }));
  $('#wt-ok').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    try {
      const v = Number($('#wt').value);
      if (!v) throw new Error('請輸入體重');
      await api.put(`/weights/${date}`, { kg: v });
      close(); onSaved();
    } catch (err) { showError(err); }
  }));
}

export async function openWater({ date, ml, onSaved }) {
  const s = await api.settings();
  const presets = (s.water_presets && s.water_presets.length ? s.water_presets : [250, 500]).slice(0, 3);
  let mode = 'set';
  const { $, $$, close } = panel({
    center: true, title: `${icon('drop', 16)} 調整飲水紀錄`,
    body: `
      <div class="row-between"><span class="tiny muted">今天已喝 ${fmt(ml)} ml</span><button type="button" class="rose-btn" id="wa-zero">歸零重設</button></div>
      <div class="mode2"><button type="button" class="on" data-mode="set">直接設定總量</button><button type="button" data-mode="add">累加飲水量</button></div>
      <div><span class="lbl-sm" id="wa-lbl">目前總飲水量 (mL)</span>
        <input class="in-big" id="wa-ml" type="number" step="50" min="0" inputmode="numeric" value="${ml}" aria-label="飲水量"></div>
      <div class="step-grid">
        ${presets.map((d) => `<button type="button" data-d="${-d}">−${d} ml</button>`).join('')}
        ${presets.map((d) => `<button type="button" class="plus" data-d="${d}">+${d} ml</button>`).join('')}
      </div>
      <label class="soft-row"><span>每日飲水目標 (mL)</span><input id="wa-goal" type="number" step="100" min="500" inputmode="numeric" value="${s.water_goal}" style="width:90px"></label>
      <label class="soft-row"><span>快捷鍵 (mL，逗號分隔)</span><input id="wa-presets" inputmode="text" value="${presets.join(', ')}" style="width:130px" aria-label="飲水快捷鍵"></label>
      <p class="tiny muted" style="margin:0">首頁的快捷鍵會照這裡的數字，最多 3 個，例如水壺的容量</p>`,
    foot: '<div class="two-btn"><button type="button" class="ghost-btn" data-close>取消</button><button type="button" class="navy-btn" id="wa-ok">儲存調整</button></div>',
  });
  $('.panel-foot [data-close]').addEventListener('click', close);
  const input = $('#wa-ml');
  $$('[data-mode]').forEach((b) => b.addEventListener('click', () => {
    mode = b.dataset.mode;
    $$('[data-mode]').forEach((x) => x.classList.toggle('on', x === b));
    $('#wa-lbl').textContent = mode === 'set' ? '目前總飲水量 (mL)' : '這次喝了多少 (mL)';
    input.value = mode === 'set' ? ml : presets[0];
  }));
  $$('[data-d]').forEach((b) => b.addEventListener('click', () => { input.value = Math.max(0, (Number(input.value) || 0) + Number(b.dataset.d)); }));
  $('#wa-zero').addEventListener('click', () => { mode = 'set'; $$('[data-mode]').forEach((x) => x.classList.toggle('on', x.dataset.mode === 'set')); input.value = 0; });
  $('#wa-ok').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    try {
      const v = Math.round(Number(input.value) || 0);
      const goal = Math.round(Number($('#wa-goal').value) || s.water_goal);
      if (goal !== s.water_goal) await api.saveSettings({ water_goal: goal });
      const np = $('#wa-presets').value.split(/[,，、\s]+/).map((x) => Math.round(Number(x))).filter((x) => x > 0 && x <= 5000).slice(0, 3);
      if (np.length && np.join(',') !== presets.join(',')) await api.saveSettings({ water_presets: np });
      if (mode === 'set') await api.put(`/water/day/${date}`, { ml: v });
      else if (v > 0) await api.post('/water', date === todayStr() ? { ml: v } : { ml: v, date, time: '12:00' });
      close(); onSaved();
    } catch (err) { showError(err); }
  }));
}

export function openSleep({ date, sleep, onSaved }) {
  let quality = sleep ? sleep.quality : null;
  let noSleep = Boolean(sleep && sleep.minutes === 0);
  let read = []; // 截圖讀到的多晚
  const { $, $$, close } = panel({
    center: true, title: '編輯睡眠時間',
    body: `
      <div class="shot-row"><label class="shot-btn" id="sl-lbl">${icon('camera', 16)}<span>從健康 App 截圖讀取</span><input type="file" accept="image/*" id="sl-shot" hidden></label>
        <button type="button" class="shot-btn paste-btn" id="sl-paste">${icon('copy', 16)}<span>貼上</span></button></div>
      <div id="sl-more" hidden></div>
      <div class="tiny muted" style="text-align:center">${zhDate(date)} 早上起床</div>
      <button type="button" class="nosleep-btn ${noSleep ? 'on' : ''}" id="sl-none" aria-pressed="${noSleep}">${icon('moon', 15)} 昨晚沒睡（熬夜）</button>
      <div id="sl-fields" ${noSleep ? 'hidden' : ''} class="stack-s">
      <div class="grid2">
        <div><span class="lbl-sm">入睡</span><input class="in2" type="time" id="sl-bed" value="${sleep && sleep.bed ? sleep.bed : ''}"></div>
        <div><span class="lbl-sm">起床</span><input class="in2" type="time" id="sl-wake" value="${sleep && sleep.wake ? sleep.wake : ''}"></div>
      </div>
      <div><span class="lbl-sm">實際睡眠（分鐘，選填；不填就用入睡到起床計算）</span>
        <input class="in2" id="sl-min" inputmode="numeric" value="${sleep && sleep.minutes ? sleep.minutes : ''}"></div>
      <div><span class="lbl-sm">睡得怎麼樣</span><div class="grid4b" id="sl-q">${SLEEP_QUALITY.map((q, i) => `<button type="button" data-q="${i + 1}" class="${quality === i + 1 ? 'on' : ''}">${q}</button>`).join('')}</div></div>
      </div>
      ${sleep ? '<button type="button" class="rose-btn" id="sl-del" style="align-self:center;height:34px">刪除這天的睡眠紀錄</button>' : ''}`,
    foot: '<div class="two-btn"><button type="button" class="ghost-btn" data-close>取消</button><button type="button" class="navy-btn" id="sl-ok">確認儲存</button></div>',
  });
  $('.panel-foot [data-close]').addEventListener('click', close);
  const slDel = $('#sl-del');
  if (slDel) slDel.addEventListener('click', () => busy(slDel, async () => {
    if (!confirm(`刪除 ${zhDate(date)} 的睡眠紀錄？`)) return;
    try { await api.del(`/sleeps/${date}`); toast('已刪除'); close(); onSaved(); } catch (err) { showError(err); }
  }));
  $('#sl-none').addEventListener('click', () => {
    noSleep = !noSleep;
    $('#sl-none').classList.toggle('on', noSleep); $('#sl-none').setAttribute('aria-pressed', String(noSleep));
    $('#sl-fields').hidden = noSleep;
  });
  $('#sl-q').addEventListener('click', (e) => {
    const b = e.target.closest('[data-q]'); if (!b) return;
    quality = Number(b.dataset.q);
    $$('#sl-q button').forEach((x) => x.classList.toggle('on', Number(x.dataset.q) === quality));
  });
  $('#sl-shot').addEventListener('change', (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (file) readShot(file);
  });
  $('#sl-paste').addEventListener('click', async () => {
    try { readShot(await imageFromClipboard()); } catch (err) { showError(err); }
  });
  $('#sl-bed').closest('.panel, dialog').addEventListener('paste', (e) => {
    const f = imageFromPasteEvent(e); if (f) { e.preventDefault(); readShot(f); }
  });
  async function readShot(file) {
    const lbl = $('#sl-lbl');
    lbl.classList.add('busy'); lbl.querySelector('span').textContent = 'AI 讀取中…';
    try {
      const blob = await compressImage(file, 1800, 0.88);
      const r = await api.upload(`/ai/sleep-image?today=${todayStr()}`, blob, 'image/jpeg');
      if (!r.sleeps.length) { toast('截圖裡沒有找到睡眠紀錄', { error: true }); return; }
      const mine = r.sleeps.find((x) => x.date === date) || r.sleeps.find((x) => !x.date) || r.sleeps[0];
      if (mine.bed) $('#sl-bed').value = mine.bed;
      if (mine.wake) $('#sl-wake').value = mine.wake;
      if (mine.minutes) $('#sl-min').value = mine.minutes;
      read = r.sleeps.filter((x) => x !== mine && x.date && x.date !== date);
      if (read.length) {
        $('#sl-more').hidden = false;
        $('#sl-more').innerHTML = `<div class="quick-box"><div class="qhead"><b>截圖裡還有 ${read.length} 晚</b><span>勾選要一起存的</span></div>
          ${read.map((x, i) => `<label class="soft-row" style="background:#fff"><span>${esc(x.date)}　${esc(x.bed || '?')} → ${esc(x.wake || '?')}${x.minutes ? `　${hm(x.minutes)}` : ''}</span>
            <input type="checkbox" class="ck" data-r="${i}" checked></label>`).join('')}</div>`;
      }
      toast(mine.date && mine.date !== date ? `讀到的是 ${mine.date} 的睡眠，已先填入，請確認日期` : '已讀取，確認後按儲存');
    } catch (err) { showError(err); } finally {
      lbl.classList.remove('busy'); lbl.querySelector('span').textContent = '從健康 App 截圖讀取';
    }
  }
  $('#sl-ok').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    try {
      if (noSleep) { await api.put(`/sleeps/${date}`, { no_sleep: true }); close(); onSaved(); return; }
      const bed = $('#sl-bed').value || null; const wake = $('#sl-wake').value || null;
      const minutes = $('#sl-min').value ? Number($('#sl-min').value) : null;
      if (!bed && !wake && !minutes && !quality) throw new Error('請輸入睡眠時間');
      await api.put(`/sleeps/${date}`, { bed, wake, quality });
      if (minutes) await api.put(`/sleeps/${date}`, { minutes });
      const extras = $$('#sl-more [data-r]').filter((c) => c.checked).map((c) => read[Number(c.dataset.r)]);
      for (const x of extras) {
        await api.put(`/sleeps/${x.date}`, { bed: x.bed, wake: x.wake });
        if (x.minutes) await api.put(`/sleeps/${x.date}`, { minutes: x.minutes });
      }
      close(); onSaved();
    } catch (err) { showError(err); }
  }));
}

export function openSteps({ date, steps, onSaved }) {
  const { $, close } = panel({
    center: true, title: '這天走了幾步',
    body: `<input class="in-big" id="sp" type="number" inputmode="numeric" value="${steps ?? ''}" placeholder="0" aria-label="步數">
      <div class="tiny muted" style="text-align:center">有設定 Apple 健康同步的話，同步時會覆蓋</div>`,
    foot: '<div class="two-btn"><button type="button" class="ghost-btn" data-close>取消</button><button type="button" class="navy-btn" id="sp-ok">確認儲存</button></div>',
  });
  $('.panel-foot [data-close]').addEventListener('click', close);
  $('#sp-ok').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    try { await api.put(`/activity/${date}`, { steps: Number($('#sp').value) || 0 }); close(); onSaved(); } catch (err) { showError(err); }
  }));
}

// 斷食：改開始時間、補記、刪除
export function openFast({ fast, active, hours, onSaved }) {
  const now = new Date();
  const start = fast ? fast.start_at : now.getTime() - hours * 3600000;
  const { $, close } = panel({
    center: true, title: active ? '修改斷食開始時間' : fast ? '編輯斷食紀錄' : '補記一次斷食',
    body: `
      <div><span class="lbl-sm">開始</span><input class="in2" type="datetime-local" id="f-start" value="${localInput(start)}"></div>
      ${active ? '' : `<div><span class="lbl-sm">結束</span><input class="in2" type="datetime-local" id="f-end" value="${localInput(fast && fast.end_at ? fast.end_at : now)}"></div>`}
      ${fast ? `<button type="button" class="rose-btn" id="f-del" style="align-self:center;height:34px">刪除這筆斷食紀錄</button>` : ''}`,
    foot: '<div class="two-btn"><button type="button" class="ghost-btn" data-close>取消</button><button type="button" class="navy-btn" id="f-ok">確認儲存</button></div>',
  });
  $('.panel-foot [data-close]').addEventListener('click', close);
  $('#f-ok').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    try {
      const s = new Date($('#f-start').value).toISOString();
      if (active) await api.put(`/fasts/${fast.id}`, { start_at: s, end_at: null });
      else {
        const en = new Date($('#f-end').value).toISOString();
        if (fast) await api.put(`/fasts/${fast.id}`, { start_at: s, end_at: en });
        else { const { id } = await api.post('/fasts/start', { at: s, target_hours: hours }); await api.post(`/fasts/${id}/stop`, { at: en }); }
      }
      close(); onSaved();
    } catch (err) { showError(err); }
  }));
  const del = $('#f-del');
  if (del) del.addEventListener('click', async () => {
    if (!confirm('刪除這筆斷食紀錄？')) return;
    try { await api.del(`/fasts/${fast.id}`); close(); onSaved(); } catch (err) { showError(err); }
  });
}

// ＋ 快捷選單
export function openQuickMenu({ date, actions, fastActive }) {
  const items = [
    ['fast', 'timer', '#FEF3C7', '#D97706', fastActive ? '結束斷食' : '開始斷食', fastActive ? '現在結束這次斷食' : '從現在開始計時', fastActive ? 'check' : 'plus'],
    ['meal', 'utensils', '#ECFDF5', '#059669', '新增飲食紀錄', '生重／熟重克數、常吃一鍵加入、自動算熱量', 'plus'],
    ['workout', 'dumbbell', '#FFF7ED', '#F97316', '新增運動／重訓課表', '截圖讀取 Apple Watch，或自由輸入課表', 'plus'],
    ['water', 'drop', '#F0F9FF', '#0EA5E9', '調整飲水紀錄', '直接修改總量、增減或歸零', 'sliders'],
    ['weight', 'scale', '#EEF2FF', '#6366F1', '記錄晨起體重', '更新當日體重', 'plus'],
    ['sleep', 'moon', '#EEF2FF', '#4338CA', '記錄睡眠', '可以用健康 App 截圖讀取', 'plus'],
  ];
  const { dlg, close } = panel({
    title: '',
    body: `<div class="qdate">${zhDate(date)}</div><div class="qmenu">${items.map(([k, ic, bg, fg, t, s, end]) => `
      <button type="button" class="qitem" data-a="${k}"><span class="q-ic" style="background:${bg};color:${fg}">${icon(ic, 18)}</span>
        <span class="q-tx"><b>${t}</b><span>${s}</span></span><span class="q-plus">${icon(end, 14, 2.5)}</span></button>`).join('')}</div>`,
  });
  dlg.querySelector('.panel-head').style.display = 'none';
  dlg.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => { close(); actions[b.dataset.a](); }));
}

// 只調整這一天的目標（例如今天吃外食），不會動到設定裡的訓練日／休息日目標，也不會影響其他天
export function openDayGoal({ date, d, onSaved }) {
  const g = d.goals;
  const base = d.goal_sets ? (d.training ? d.goal_sets.train : d.goal_sets.rest) : g;
  const F = [['kcal', '熱量', 'kcal'], ['protein', '蛋白質', 'g'], ['carb', '碳水', 'g'], ['fat', '脂肪', 'g']];
  const { $, close } = panel({
    center: true, title: `${icon('sliders', 16)} 調整這天的目標`,
    body: `
      <p class="tiny muted" style="margin:0">只改 ${zhDate(date)} 這一天，例如吃外食、聚餐的日子。設定裡的訓練日／休息日目標和其他天都不會變。</p>
      <div class="grid2">${F.map(([k, l, u]) => `<label class="field"><span>${l}（${u}）</span><input class="in2" id="dg-${k}" inputmode="numeric" value="${g[k] ?? ''}"></label>`).join('')}</div>
      <div class="tiny muted">原本${d.training ? '訓練日' : '休息日'}目標：${fmt(base.kcal)} kcal・蛋白質 ${fmt(base.protein)}g・碳水 ${fmt(base.carb)}g・脂肪 ${fmt(base.fat)}g</div>
      ${d.goals_custom ? '<button type="button" class="rose-btn" id="dg-reset" style="align-self:center;height:34px">恢復原本的目標</button>' : ''}`,
    foot: '<div class="two-btn"><button type="button" class="ghost-btn" data-close>取消</button><button type="button" class="navy-btn" id="dg-ok">只套用這一天</button></div>',
  });
  $('.panel-foot [data-close]').addEventListener('click', close);
  const reset = $('#dg-reset');
  if (reset) reset.addEventListener('click', () => busy(reset, async () => {
    try { await api.put(`/day/${date}/meta`, { goal_custom: null }); toast('已恢復原本目標'); close(); onSaved(); } catch (err) { showError(err); }
  }));
  $('#dg-ok').addEventListener('click', (e) => busy(e.currentTarget, async () => {
    try {
      const goal = Object.fromEntries(F.map(([k]) => [k, Number($(`#dg-${k}`).value) || 0]));
      await api.put(`/day/${date}/meta`, { goal_custom: goal });
      toast('這天的目標已更新'); close(); onSaved();
    } catch (err) { showError(err); }
  }));
}
