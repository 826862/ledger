// 主畫面：週曆＋「飲食／身體 & 運動」切換、卡片勾選分享、＋快捷選單
import { api } from '../api.js';
import {
  esc, fmt, icon, ring, toast, showError, todayStr, dateStr, addDays, parseDate, hm, clock, mdhm,
  FULLNESS, SLEEP_QUALITY, KIND_ICON,
} from '../ui.js';
import { openMealModal, lacksMacros, fillMacros } from '../modals/meal.js';
import { openWorkoutModal, typeLabel } from '../modals/workout.js';
import { openWeight, openWater, openSleep, openSteps, openFast, openQuickMenu, openDayGoal } from '../modals/small.js';
import { openShare, openMultiShare } from '../modals/share.js';
import { openNutrition } from '../modals/nutrition.js';
import { openReview } from '../modals/review.js';

const WD = ['日', '一', '二', '三', '四', '五', '六'];
const stLabel = (s) => (s === 'raw' ? '生' : s === 'cooked' ? '熟' : '');

function relDay(dateLike) {
  const d = new Date(dateLike);
  const ds = dateStr(d);
  const t = todayStr();
  const prefix = ds === t ? '今天' : ds === addDays(t, -1) ? '昨天' : `${d.getMonth() + 1}/${d.getDate()}`;
  return `${prefix} ${clock(d)}`;
}

export default {
  async render(el, params, query, alive) {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(query.d || '') ? query.d : todayStr();
    const tab = query.tab === 'body' ? 'body' : 'food';
    const dow = parseDate(day).getDay();
    const weekStart = addDays(day, -((dow + 6) % 7)); // 週一開始
    const [d, week] = await Promise.all([
      api.get(`/day/${day}`),
      api.get(`/days?from=${weekStart}&to=${addDays(weekStart, 6)}`),
    ]);
    if (!alive()) return;
    el.classList.add('home');
    const s = d.settings;
    const share = { ...d.share };
    // 分享預設：飲食紀錄、飲水、運動（含重訓課表）打勾，其他（體重、斷食、睡眠、步數）不勾；這天手動勾過的照手動的
    const on = (k) => {
      if (k in share) return Boolean(share[k]);
      return k === 'water' || k.startsWith('meal:') || k.startsWith('workout:');
    };
    const ck = (k, label) => `<span class="ck-wrap"><input type="checkbox" class="ck" data-share="${esc(k)}" ${on(k) ? 'checked' : ''} aria-label="分享：${esc(label)}"></span>`;
    const href = (dd, tb = tab) => `#/?d=${dd}${tb === 'body' ? '&tab=body' : ''}`;
    const [yy, mm] = day.split('-').map(Number);

    // ---------- 頁首 ----------
    const head = `
      <header class="home-head">
        <div class="head-row">
          <a class="month-label" href="#/calendar?m=${day.slice(0, 7)}" aria-label="打開月曆">${yy}年 ${String(mm).padStart(2, '0')}月 ${icon('calendar', 14)}</a>
          <div class="grp">
            ${day !== todayStr() ? `<a class="today-chip" href="${href(todayStr())}" style="display:inline-flex;align-items:center">今天</a>` : ''}
            <a class="round-btn" href="#/settings" aria-label="設定">${icon('sliders', 18)}</a>
          </div>
        </div>
        <div class="week-wrap">
          <a class="wk-arrow" href="${href(addDays(day, -7))}" aria-label="上一週">${icon('chev-left', 16, 2.5)}</a>
          <div class="week-swipe" id="week-swipe">
            <nav class="week2" aria-label="這一週（左右滑動換週）">
              ${week.map((w, i) => `<a href="${href(w.date)}" class="${w.date === day ? 'on' : ''} ${w.date === todayStr() ? 'today' : ''}" ${w.date === day ? 'aria-current="date"' : ''}>
                <span>週${WD[(i + 1) % 7]}</span><b>${Number(w.date.slice(8))}</b><i class="${w.meals ? 'dot' : ''}"></i></a>`).join('')}
            </nav>
          </div>
          <a class="wk-arrow" href="${href(addDays(day, 7))}" aria-label="下一週">${icon('chev-right', 16, 2.5)}</a>
        </div>
        <nav class="tabs2" aria-label="切換">
          <a href="${href(day, 'food')}" class="${tab === 'food' ? 'on' : ''}" ${tab === 'food' ? 'aria-current="page"' : ''}>飲食</a>
          <a href="${href(day, 'body')}" class="${tab === 'body' ? 'on' : ''}" ${tab === 'body' ? 'aria-current="page"' : ''}>身體 &amp; 運動</a>
        </nav>
      </header>`;

    // ---------- 體重、飲水 ----------
    const wDiff = d.weight && d.prev_weight ? d.weight.kg - d.prev_weight.kg : null;
    const waterPct = Math.min(100, (d.water.ml / s.water_goal) * 100);
    const metrics = `
      <div class="grid2">
        <section class="mcard" aria-label="晨起體重">
          <div class="mhead"><span class="mlabel">${icon('scale', 14)} 晨起體重</span>${ck('weight', '體重')}</div>
          <div class="mhead" style="align-items:flex-end">
            <span class="big-num">${d.weight ? fmt(d.weight.kg, 1) : '–'} <small>kg</small></span>
            <button type="button" class="mini-btn" data-act="weight">${d.weight ? '修改' : '記錄'}</button>
          </div>
          <span class="meta-xs">${wDiff === null ? (d.weight ? '' : '還沒記錄') : `比上次 ${wDiff > 0 ? '+' : wDiff < 0 ? '−' : '±'}${fmt(Math.abs(wDiff), 1)} kg`}</span>
        </section>
        <section class="mcard" aria-label="飲水進度">
          <div class="mhead"><button type="button" class="mlabel" data-act="water">${icon('drop', 14)} 飲水進度 ${icon('pen', 11)}</button>${ck('water', '飲水')}</div>
          <span class="mid-num">${fmt(d.water.ml / 1000, 2)} <small>/ ${fmt(s.water_goal / 1000, 1)} L</small></span>
          <div class="mini-row water-row">${(s.water_presets && s.water_presets.length ? s.water_presets : [250]).slice(0, 3).map((v) => `<button type="button" class="mini-btn sky" data-water="${v}" aria-label="加 ${v} 毫升">+${v}</button>`).join('')}</div>
          <div class="bar-track"><div style="width:${waterPct.toFixed(1)}%;background:var(--sky)"></div></div>
        </section>
      </div>`;

    // ---------- 熱量目標 ----------
    const g = d.goals;
    const goalKcal = g.kcal + (s.add_exercise_kcal ? d.workout_kcal : 0);
    const eaten = d.totals.kcal || 0;
    const left = goalKcal - eaten;
    const macro = (label, v, goal, color) => `<div style="display:flex;flex-direction:column;gap:3px">
      <div class="row-between" style="font-size:11px;font-weight:700"><span style="color:var(--ink-2)">${label}</span><span class="muted">${fmt(v)} / ${fmt(goal)} g</span></div>
      <div class="bar-track"><div style="width:${goal ? Math.min(100, ((v || 0) / goal) * 100).toFixed(1) : 0}%;background:${color}"></div></div></div>`;
    const goalCard = `
      <section class="mcard pad16" aria-label="今日熱量目標">
        <div class="mhead"><span class="mlabel strong">${icon('utensils', 14)} 今日熱量</span>
          <button type="button" class="daytype ${d.training ? 'train' : 'rest'}" id="daytype" aria-label="切換訓練日或休息日">
            ${d.training ? '訓練日' : '休息日'}${d.training_auto ? '・自動' : ''} ${icon('refresh', 11, 2.5)}</button></div>
        ${d.goals_custom ? `<div class="custom-goal-tag">${icon('pen', 11)} 這天用自訂目標</div>` : ''}
        <div class="goal-row">
          <div class="ring-wrap">${ring(96, 9, goalKcal ? eaten / goalKcal : 0, eaten > goalKcal ? '#E11D48' : '#232946', '#EEF0F6', `已攝取 ${fmt(eaten)} 大卡，目標 ${fmt(goalKcal)} 大卡`)}
            <div class="ring-center"><b style="font-size:18px">${fmt(eaten)}</b><span>/ ${fmt(goalKcal)}</span></div></div>
          <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:7px">
            <div style="font-size:12px;color:var(--muted);font-weight:600">${left >= 0 ? `還可以吃 <b style="font-size:16px">${fmt(left)}</b> kcal` : `超過 <b style="font-size:16px;color:var(--danger)">${fmt(-left)}</b> kcal`}</div>
            ${macro('蛋白質', d.totals.protein, g.protein, '#232946')}
            ${macro('碳水', d.totals.carb, g.carb, '#F59E0B')}
            ${macro('脂肪', d.totals.fat, g.fat, '#94A3B8')}
            ${d.meals.some(lacksMacros) ? `<button type="button" class="fillmac-btn" data-fillmac="all">${icon('sparkle', 12)} ${d.meals.filter(lacksMacros).length} 餐缺營養素，AI 一次補齊</button>` : ''}
            <div class="goal-links"><button type="button" class="nu-link" data-act="goal-edit">${icon('sliders', 12, 2.5)} 調整這天目標</button>
              <button type="button" class="nu-link" data-act="nutri">營養分析 ${icon('chev-right', 12, 2.5)}</button></div>
          </div>
        </div>
      </section>`;

    // ---------- 斷食 ----------
    // ---------- 斷食（跟餐點排在同一條時間軸）----------
    // 進行中：顯示在開始那天（依開始時間排）；結束後：移到結束那天（依結束時間排），前一天就不再顯示
    const dayStart = new Date(`${day}T00:00:00`);
    const dayEnd = new Date(dayStart.getTime() + 86400000);
    const isToday = day === todayStr();
    const fd = d.fast.done;
    const faAll = d.fast.active;
    const faStart = faAll ? new Date(faAll.start_at) : null;
    // 這天要不要顯示進行中的斷食：開始那天，或還沒結束的今天
    const fa = faAll && ((faStart >= dayStart && faStart < dayEnd) || (isToday && faStart < dayStart)) ? faAll : null;
    const shown = fd || fa;
    const fastMins = (f) => ((f.end_at ? new Date(f.end_at) : new Date()) - new Date(f.start_at)) / 60000;
    const hmShort = (m) => `${Math.floor(m / 60) ? `${Math.floor(m / 60)}小時 ` : ''}${Math.floor(m % 60)}分鐘`;
    // 開始時間：以「正在看的這天」為準，寫「前一天 21:43」
    const startLabel = (at) => {
      const t = new Date(at); const ds = dateStr(t);
      return ds === day ? clock(t) : ds === addDays(day, -1) ? `前一天 ${clock(t)}` : `${t.getMonth() + 1}/${t.getDate()} ${clock(t)}`;
    };
    const fastItem = (f) => {
      const live = !f.end_at;
      const mins = fastMins(f);
      const pct = mins / (f.target_hours * 60);
      return `
      <article class="mcard fast-item ${live ? 'live' : ''}" aria-label="斷食">
        <div class="meal2">
          <div class="fast-thumb">${ring(64, 6, pct, live ? '#10B981' : '#232946', '#E4E7F0', `斷食 ${hm(mins)}`)}
            <div class="ring-center"><b>${Math.floor(mins / 60)}:${String(Math.floor(mins % 60)).padStart(2, '0')}</b><span>/${f.target_hours}h</span></div></div>
          <div class="meal2-body">
            <div class="meal2-top">
              <span class="meal2-title"><b>斷食</b>
                ${live ? '<span class="fast-badge on">進行中</span>' : pct >= 1 ? '<span class="fast-badge done">已達標</span>' : ''}</span>
              ${live ? '' : ck('fast', '斷食')}
            </div>
            <span class="meta-xs" style="font-size:12px">${live ? `${relDay(f.start_at)} 開始斷食` : `${startLabel(f.start_at)} → ${clock(new Date(f.end_at))}`}</span>
            <div class="fast-chips"><span>${hmShort(mins)}</span><span>${Math.round(pct * 100)}%</span>
              ${live ? `<span class="muted-chip">目標 ${clock(new Date(new Date(f.start_at).getTime() + f.target_hours * 3600000))}</span>` : ''}</div>
            ${live ? `<div class="mini-row fast-btns">
              <button type="button" class="mini-btn navy" id="fast-toggle">結束斷食</button><button type="button" class="mini-btn" data-fadj="-30">−30分</button><button type="button" class="mini-btn" data-fadj="30">+30分</button>
              <button type="button" class="mini-btn" data-act="fast-edit-live">編輯</button></div>`
              : `<button type="button" class="txt-link navy fast-edit-link" data-act="fast-edit-done">${icon('pen', 12)} 編輯</button>`}
          </div>
        </div>
      </article>`;
    };
    // 時間軸上的時間：完成的用結束時間；進行中的用開始時間（從前一天延續到今天的放最上面）
    const fastEntries = [];
    if (fd) fastEntries.push({ t: '', html: fastItem(fd) }); // 這天完成的斷食固定放第一項
    if (fa) fastEntries.push({ t: faStart < dayStart ? '00:000' : `${clock(faStart)}2`, html: fastItem(fa) }); // 同一分鐘：先吃完，再開始斷食

    // ---------- 餐點 ----------
    const mealCard = (m) => `
      <article class="mcard">
        <div class="meal2">
          ${m.photos.length ? `<img class="meal2-thumb" src="/api/food/photos/${m.photos[0]}" alt="${esc(m.category)}" data-meal="${m.id}" loading="lazy">`
            : `<button type="button" class="meal2-ph" data-meal="${m.id}">${icon('utensils', 18)}<span>${esc(m.category)}</span></button>`}
          <div class="meal2-body">
            <div class="meal2-top">
              <button type="button" class="meal2-open" data-meal="${m.id}">
                <span class="meal2-title"><b>${esc(m.category)}</b>${m.kcal !== null ? `<span class="kcal-mint">${fmt(m.kcal)} kcal</span>` : ''}</span>
                <span class="meta-xs">${esc(m.time)}${m.fullness ? ` ・ ${FULLNESS[m.fullness - 1]}` : ''}${m.photos.length > 1 ? ` ・ ${m.photos.length} 張照片` : ''}</span>
              </button>
              <span style="display:inline-flex;align-items:center;gap:2px">
                <button type="button" class="icon-ghost" data-delmeal="${m.id}" aria-label="刪除${esc(m.category)}">${icon('trash', 15)}</button>
                ${ck(`meal:${m.id}`, `${m.category} ${m.time}`)}</span>
            </div>
            ${m.items.length ? `<button type="button" class="chips2 meal2-open" data-meal="${m.id}">${m.items.map((it) => `<span class="chip2">${esc(it.name)}${it.amount ? ` <span>(${stLabel(it.state)}${fmt(it.amount, 1)}${esc(it.unit)})</span>` : ''}</span>`).join('')}</button>` : ''}
            ${lacksMacros(m) ? `<button type="button" class="fillmac-btn" data-fillmac="${m.id}">${icon('sparkle', 12)} 營養素還沒算，按這裡用 AI 補齊</button>` : m.protein !== null && m.protein !== undefined ? `<span class="meal2-mac"><span>蛋白質 <b>${fmt(m.protein, 1)}</b>g</span><span>碳水 <b>${fmt(m.carb, 1)}</b>g</span><span>脂肪 <b>${fmt(m.fat, 1)}</b>g</span></span>` : ''}
            ${m.note ? `<span class="meta-xs">備註：${esc(m.note)}</span>` : ''}
          </div>
        </div>
      </article>`;
    const foodTab = `
      ${goalCard}
      <div class="sec-head"><div style="display:flex;align-items:center;gap:8px"><h2>${day === todayStr() ? '今日' : ''}飲食紀錄</h2><span class="count-pill">${d.meals.length} 餐</span></div>
        <span class="total-kcal">當日總熱量：<b>${fmt(eaten)}</b> kcal</span></div>
      ${d.meals.length || fastEntries.length ? `<div class="stack-s" style="gap:12px">${[...d.meals.map((m) => ({ t: `${m.time.slice(0, 5)}1`, html: mealCard(m) })), ...fastEntries]
        .sort((a, b) => a.t.localeCompare(b.t)).map((e) => e.html).join('')}</div>` : `
        <div class="empty2"><span class="e-ic">${icon('utensils', 20)}</span><b>尚無飲食紀錄</b><span class="meta-xs" style="font-size:12px">點右下角「＋」新增這天的餐點</span></div>`}
      <div class="fast-start-row">
        ${isToday && !faAll ? `<button type="button" class="fast-start-btn" id="fast-toggle">${icon('timer', 14)} 開始斷食（${s.fast_hours}:${24 - s.fast_hours}）</button>` : ''}
        ${!fd ? `<button type="button" class="txt-link" data-act="fast-edit">${icon('plus', 12, 2.5)} 補記斷食</button>` : ''}
      </div>`;

    // ---------- 身體 & 運動 ----------
    const sl = d.sleep;
    const sleepCard = `
      <section class="mcard pad16" aria-label="睡眠">
        <div class="mhead"><span class="mlabel strong">${icon('moon', 14)} 昨晚睡眠紀錄</span>
          <span style="display:inline-flex;align-items:center;gap:8px"><button type="button" class="txt-link navy" data-act="sleep">${sl ? '編輯睡眠' : '記錄睡眠'}</button>${sl && sl.minutes !== null ? ck('sleep', '睡眠') : ''}</span></div>
        ${sl && sl.minutes === 0 ? `<div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap"><span class="big-num">沒睡</span><span class="wk-tag">熬夜</span></div>`
          : sl && sl.minutes ? `<div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap"><span class="big-num">${hm(sl.minutes).replace(' 小時 ', '小時 ')}${'鐘'}</span>
          ${sl.bed ? `<span class="meta-xs" style="font-size:12px">(${esc(sl.bed)} → ${esc(sl.wake)})</span>` : ''}
          ${sl.quality ? `<span class="wk-tag">${SLEEP_QUALITY[sl.quality - 1]}</span>` : ''}
          ${sl.source === 'apple_health' ? '<span class="wk-tag watch">Apple 健康</span>' : ''}</div>`
          : '<span class="meta-xs" style="font-size:12px">還沒記錄，可以直接用健康 App 的截圖讀取</span>'}
      </section>`;
    const a = d.activity || {};
    const activityCard = `
      <section class="mcard" aria-label="今日活動">
        <div class="mhead"><span class="mlabel">${icon('walk', 14)} 活動</span>
          <span style="display:inline-flex;align-items:center;gap:8px"><button type="button" class="txt-link navy" data-act="steps">記錄步數</button>${a.steps ? ck('steps', '步數') : ''}</span></div>
        <div class="grid3">
          <button type="button" class="stat" data-act="steps"><span>步數</span><b>${a.steps ? fmt(a.steps) : '–'}</b></button>
          <div class="stat"><span>活動消耗</span><b>${a.active_kcal ? fmt(a.active_kcal) : '–'}<small> kcal</small></b></div>
          <div class="stat"><span>運動時間</span><b>${a.exercise_min ? fmt(a.exercise_min) : '–'}<small> 分</small></b></div>
        </div>
      </section>`;
    const wkDetail = (w) => w.note || (w.strong_id ? `${w.exercises} 個動作 · ${w.sets} 組 · 總量 ${fmt(w.volume)} kg` : '');
    const workoutCard = (w) => `
      <article class="mcard pad16">
        <div class="mhead" style="align-items:flex-start">
          <a href="#/workout/${w.id}" style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;color:inherit">
            <span class="wk-ic">${icon(KIND_ICON[w.kind] || 'pulse', 18)}</span>
            <span style="display:flex;flex-direction:column;gap:3px;min-width:0">
              <span style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><b style="font-size:14px;font-weight:800">${esc(w.strong_name || w.name)}</b>
                <span class="wk-tag">${esc(typeLabel(w.kind))}${w.minutes ? `・${w.minutes}分` : ''}</span></span>
              <span class="meta-xs">${esc(w.time)}${w.kcal !== null ? ` ・ ${fmt(w.kcal)} kcal` : ''}${w.avg_hr ? ` ・ 心率 ${w.avg_hr}` : ''}
                ${w.source === 'apple_health' ? ' ・ Watch' : ''}${w.strong_id ? ' ・ Strong' : ''}</span>
            </span></a>
          <span style="display:inline-flex;align-items:center;gap:2px">
            <button type="button" class="icon-ghost" data-delwk="${w.id}" data-src="${w.source}" aria-label="刪除${esc(w.name)}">${icon('trash', 15)}</button>
            ${ck(`workout:${w.id}`, w.name)}</span>
        </div>
        ${wkDetail(w) ? `<div class="wk-details" style="margin-top:10px">${esc(wkDetail(w))}</div>` : ''}
      </article>`;
    const bodyTab = `
      ${sleepCard}
      ${activityCard}
      <div class="sec-head"><div style="display:flex;align-items:center;gap:8px"><h2>訓練與重訓課表</h2><span class="count-pill">${d.workouts.length} 項</span></div>
        <button type="button" class="mini-btn navy" data-act="workout" style="height:32px;border-radius:12px">${icon('plus', 13, 2.5)} 新增訓練</button></div>
      ${d.workouts.length ? `<div class="stack-s" style="gap:12px">${d.workouts.map(workoutCard).join('')}</div>` : `
        <div class="empty2"><span class="e-ic" style="background:var(--orange-soft);color:var(--orange)">${icon('dumbbell', 20)}</span><b>尚無運動紀錄</b>
          <span class="meta-xs" style="font-size:12px">按「新增訓練」，可以用 Apple Watch 截圖或自由輸入課表</span></div>`}`;

    el.innerHTML = `
      ${head}
      <div class="home-main">
        ${metrics}
        <button type="button" class="review-card" data-act="review">
          <span class="rc-ic">${icon('sparkle', 18)}</span>
          <span class="grow"><b>昨日總結與今天建議</b><small>${d.weight ? '分析昨天的飲食、運動、睡眠和體重' : '量完體重後按這裡分析昨天'}</small></span>
          ${icon('chev-right', 18)}</button>
        ${tab === 'food' ? foodTab : bodyTab}
        <div class="share-bar">
          <button type="button" class="share-main" id="share-btn">${icon('share', 16)} 分享給教練（產生勾選項目圖卡）</button>
          <button type="button" class="share-multi" id="share-multi">${icon('copy', 14)} 選多天一起分享</button>
          <p class="center-note">先勾選卡片右上角的方框，圖卡會顯示照片、食物克數，以及全天總熱量和蛋白質／碳水／脂肪</p>
        </div>
      </div>
      <button type="button" class="fab" id="fab" aria-label="新增">${icon('plus', 24, 2.5)}</button>`;

    // ---------- 互動 ----------
    const y0 = window.scrollY;
    const reload = async () => {
      const y = window.scrollY;
      await this.render(el, params, query, alive);
      window.scrollTo(0, y);
    };
    const actions = {
      meal: () => openMealModal({ date: day, onSaved: reload }),
      workout: () => openWorkoutModal({ date: day, onSaved: reload }),
      water: () => openWater({ date: day, ml: d.water.ml, onSaved: reload }),
      weight: () => openWeight({ date: day, kg: d.weight ? d.weight.kg : null, onSaved: reload }),
      sleep: () => openSleep({ date: day, sleep: d.sleep, onSaved: reload }),
      steps: () => openSteps({ date: day, steps: a.steps, onSaved: reload }),
      nutri: () => openNutrition(d, { goalKcal }),
      'goal-edit': () => openDayGoal({ date: day, d, onSaved: reload }),
      review: () => openReview(day),
      'fast-edit': () => openFast({ fast: null, active: false, hours: s.fast_hours, onSaved: reload }),
      'fast-edit-done': () => openFast({ fast: fd, active: false, hours: s.fast_hours, onSaved: reload }),
      'fast-edit-live': () => openFast({ fast: fa, active: true, hours: s.fast_hours, onSaved: reload }),
    };
    el.addEventListener('click', onClick);
    el.addEventListener('change', onChange);
    // 週曆左右滑動：往左滑看下一週、往右滑看上一週（同一個星期幾）
    const sw = el.querySelector('#week-swipe');
    if (sw) {
      const strip = sw.firstElementChild;
      let x0 = null; let y0 = 0; let dx = 0; let horiz = null;
      sw.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; horiz = null; strip.style.transition = 'none'; }, { passive: true });
      sw.addEventListener('touchmove', (e) => {
        if (x0 === null) return;
        dx = e.touches[0].clientX - x0; const dy = e.touches[0].clientY - y0;
        if (horiz === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) horiz = Math.abs(dx) > Math.abs(dy);
        if (horiz) { e.preventDefault(); strip.style.transform = `translateX(${dx}px)`; strip.style.opacity = String(Math.max(0.35, 1 - Math.abs(dx) / 300)); }
      }, { passive: false });
      const end = () => {
        if (x0 === null) return;
        x0 = null;
        strip.style.transition = 'transform .2s ease, opacity .2s ease';
        if (horiz && Math.abs(dx) > 50) {
          strip.style.transform = `translateX(${dx < 0 ? -110 : 110}%)`; strip.style.opacity = '0';
          setTimeout(() => { location.hash = href(addDays(day, dx < 0 ? 7 : -7)); }, 160);
        } else { strip.style.transform = ''; strip.style.opacity = ''; }
      };
      sw.addEventListener('touchend', end);
      sw.addEventListener('touchcancel', end);
      // 滑動時不要觸發點日期
      sw.addEventListener('click', (e) => { if (horiz && Math.abs(dx) > 8) { e.preventDefault(); e.stopPropagation(); } }, true);
    }
    // render 會重新呼叫，舊的 listener 要拿掉
    const cleanup = () => { el.removeEventListener('click', onClick); el.removeEventListener('change', onChange); window.removeEventListener('hashchange', cleanup); };
    window.addEventListener('hashchange', cleanup);
    const prevCleanup = el._cleanup; if (prevCleanup) prevCleanup();
    el._cleanup = cleanup;

    async function onClick(e) {
      const t = e.target;
      const act = t.closest('[data-act]');
      if (act) { actions[act.dataset.act](); return; }
      if (t.closest('#fab')) { openQuickMenu({ date: day, actions: { ...actions, fast: toggleFast }, fastActive: Boolean(faAll) }); return; }
      if (t.closest('#share-btn')) { openShare(d, on); return; }
      if (t.closest('#share-multi')) { openMultiShare(day); return; }
      const fm = t.closest('[data-fillmac]');
      if (fm) {
        const list = fm.dataset.fillmac === 'all' ? d.meals.filter(lacksMacros) : d.meals.filter((x) => x.id === Number(fm.dataset.fillmac));
        fm.disabled = true; fm.textContent = 'AI 計算中…';
        try { for (const m of list) await fillMacros(m); toast('營養素已補齊'); reload(); } catch (err) { fm.disabled = false; showError(err); reload(); }
        return;
      }
      const mealBtn = t.closest('[data-meal]');
      if (mealBtn) { const m = d.meals.find((x) => x.id === Number(mealBtn.dataset.meal)); openMealModal({ date: day, meal: m, onSaved: reload }); return; }
      const w = t.closest('[data-water]');
      if (w) {
        const delta = Number(w.dataset.water);
        try {
          if (delta > 0) { await api.post('/water', day === todayStr() ? { ml: delta } : { ml: delta, date: day, time: '12:00' }); toast(`已加 ${delta} ml，按筆形圖示可以修改`); }
          else await api.put(`/water/day/${day}`, { ml: Math.max(0, d.water.ml + delta) });
          reload();
        } catch (err) { showError(err); }
        return;
      }
      const dm = t.closest('[data-delmeal]');
      if (dm) {
        if (!confirm('確定要刪除這一餐嗎？')) return;
        try { await api.del(`/meals/${dm.dataset.delmeal}`); toast('已刪除'); reload(); } catch (err) { showError(err); }
        return;
      }
      const dw = t.closest('[data-delwk]');
      if (dw) {
        if (!confirm(dw.dataset.src === 'apple_health' ? '要隱藏這筆 Apple 健康的運動嗎？' : '確定要刪除這筆運動嗎？')) return;
        try { await api.del(`/workouts/${dw.dataset.delwk}`); toast('已刪除'); reload(); } catch (err) { showError(err); }
        return;
      }
      if (t.closest('#daytype')) {
        // 自動 → 手動切成相反 → 回到自動
        const next = d.training_auto ? !d.training : null;
        try { await api.put(`/day/${day}/meta`, { training: next }); toast(next === null ? '改回依運動自動判斷' : next ? '設為訓練日' : '設為休息日'); reload(); } catch (err) { showError(err); }
        return;
      }
      const fadj = t.closest('[data-fadj]');
      if (fadj && fa) {
        const ns = new Date(new Date(fa.start_at).getTime() - Number(fadj.dataset.fadj) * 60000);
        if (ns > new Date()) { toast('開始時間不能晚於現在', { error: true }); return; }
        try { await api.put(`/fasts/${fa.id}`, { start_at: ns.toISOString(), end_at: null }); reload(); } catch (err) { showError(err); }
        return;
      }
      if (t.closest('#fast-toggle')) toggleFast();
    }
    async function toggleFast() {
        try {
          if (faAll) {
            const mins = (Date.now() - new Date(faAll.start_at)) / 60000;
            if (mins < 60 && confirm('這次斷食不到 1 小時，要直接刪除這筆紀錄嗎？\n（按「取消」會照常結束並保留）')) await api.del(`/fasts/${faAll.id}`);
            else await api.post(`/fasts/${faAll.id}/stop`, {});
            toast('斷食結束');
          } else { await api.post('/fasts/start', { target_hours: s.fast_hours }); toast('開始斷食'); }
          reload();
        } catch (err) { showError(err); }
    }
    async function onChange(e) {
      const c = e.target.closest('[data-share]');
      if (!c) return;
      share[c.dataset.share] = c.checked;
      try { await api.put(`/day/${day}/meta`, { share: { [c.dataset.share]: c.checked } }); } catch (err) { showError(err); c.checked = !c.checked; }
    }
    if (query.add && actions[query.add]) actions[query.add]();
    void y0;
  },
};
