import { api } from '../api.js';
import { esc, fmt, icon, ring, todayStr, addDays, longDate, parseDate, WEEKDAYS, FULLNESS, hm, hhmm, md } from '../ui.js';

export function suggestCategory(time) {
  const [h, m] = time.split(':').map(Number);
  const v = h * 60 + m;
  if (v < 630) return '早餐';
  if (v < 840) return '午餐';
  if (v < 1020) return '點心';
  if (v < 1260) return '晚餐';
  return '宵夜';
}

function itemsLine(items) {
  return items.map((it) => {
    const amt = it.amount ? `${fmt(it.amount, 1)}${it.unit}` : '';
    return `${it.name}${amt ? ` ${amt}` : ''}`;
  }).join('、');
}

function mealCard(m) {
  const photos = m.photos.slice(0, 3);
  const meta = [m.time, m.fullness ? FULLNESS[m.fullness - 1] : null].filter(Boolean).join(' · ');
  return `
    <a class="card meal-card" href="#/meal/${m.id}">
      <div class="meal-head">
        <div><span class="meal-cat">${esc(m.category)}</span><span class="muted small">${esc(meta)}</span></div>
        ${m.kcal !== null ? `<span class="kcal">${fmt(m.kcal)} <small>kcal</small></span>` : ''}
      </div>
      ${m.title ? `<div class="small muted">${esc(m.title)}</div>` : ''}
      ${photos.length ? `<div class="thumbs n${photos.length}">${photos.map((id) => `<img src="/api/food/photos/${id}" alt="" loading="lazy">`).join('')}</div>` : ''}
      ${m.items.length ? `<p class="clamp3">${esc(itemsLine(m.items))}</p>` : ''}
      ${m.note ? `<p class="small muted clamp2">備註：${esc(m.note)}</p>` : ''}
      ${m.protein !== null ? `<div class="small muted">蛋白質 ${fmt(m.protein)}g · 碳水 ${fmt(m.carb)}g · 脂肪 ${fmt(m.fat)}g</div>` : ''}
    </a>`;
}

function bar(label, v, goal, color) {
  const ratio = goal ? Math.min(1, (v || 0) / goal) : 0;
  return `<div class="macro">
    <div class="macro-top"><span>${label}</span><span class="muted">${fmt(v)} / ${fmt(goal)} g</span></div>
    <div class="track"><div style="width:${(ratio * 100).toFixed(1)}%;background:${color}"></div></div></div>`;
}

function fastTile(fast, day) {
  if (fast.active) {
    const mins = (Date.now() - new Date(fast.active.start_at)) / 60000;
    return { title: '斷食中', value: hhmm(mins), sub: `目標 ${fast.active.target_hours} 小時`, dark: true };
  }
  if (fast.done) {
    const mins = (new Date(fast.done.end_at) - new Date(fast.done.start_at)) / 60000;
    const ok = mins >= fast.done.target_hours * 60;
    return { title: '進食中', value: hhmm(mins), sub: ok ? '這次斷食達標' : '這次斷食未達標', dark: true };
  }
  return { title: '斷食', value: day === todayStr() ? '未開始' : '–', sub: '到身體頁開始', dark: false };
}

export default {
  async render(el, params, query, alive) {
    const day = query.d || todayStr();
    const d = parseDate(day);
    const weekStart = addDays(day, -d.getDay());
    const [data, week] = await Promise.all([
      api.get(`/day/${day}`),
      api.get(`/days?from=${weekStart}&to=${addDays(weekStart, 6)}`),
    ]);
    if (!alive()) return;
    const s = data.settings;
    const { title, sub } = longDate(day);
    const goal = s.kcal_goal + (s.add_exercise_kcal ? data.workout_kcal : 0);
    const eaten = data.totals.kcal || 0;
    const left = goal - eaten;
    const ft = fastTile(data.fast, day);
    const weightDiff = data.weight && data.prev_weight ? data.weight.kg - data.prev_weight.kg : null;
    const nextCat = suggestCategory(day === todayStr() ? new Date().toTimeString().slice(0, 5) : '12:00');

    el.innerHTML = `
      <header class="day-head">
        <div class="day-nav">
          <a class="icon-btn" href="#/?d=${addDays(day, -1)}" aria-label="前一天">${icon('chev-left', 22)}</a>
          <div class="day-title"><h1>${title}</h1><div class="muted small">${sub}</div></div>
          <a class="icon-btn" href="#/?d=${addDays(day, 1)}" aria-label="後一天">${icon('chev-right', 22)}</a>
        </div>
        <div class="week">
          ${week.map((w) => `
            <a href="#/?d=${w.date}" class="wday ${w.date === day ? 'on' : ''}" ${w.date === day ? 'aria-current="date"' : ''}>
              <span>${WEEKDAYS[parseDate(w.date).getDay()]}</span><b>${Number(w.date.slice(8))}</b>
              <i class="${w.meals ? 'dot' : ''}"></i></a>`).join('')}
        </div>
      </header>

      <section class="card kcal-card" aria-label="今日熱量">
        <div class="kcal-row">
          <div class="ring-wrap">
            ${ring(112, 10, goal ? eaten / goal : 0, eaten > goal ? '#B91C1C' : '#C2410C', '#F1ECE4', `已攝取 ${fmt(eaten)} 大卡，目標 ${fmt(goal)} 大卡`)}
            <div class="ring-center"><b>${fmt(eaten)}</b><span>/ ${fmt(goal)} kcal</span></div>
          </div>
          <div class="macros">
            <div class="small muted">${left >= 0 ? `今天還可以吃 <b class="ink big">${fmt(left)}</b> kcal` : `已超過 <b class="danger big">${fmt(-left)}</b> kcal`}</div>
            ${s.add_exercise_kcal && data.workout_kcal ? `<div class="tiny muted">已含運動消耗 ${fmt(data.workout_kcal)} kcal</div>` : ''}
            ${bar('蛋白質', data.totals.protein, s.protein_goal, '#1D4ED8')}
            ${bar('碳水', data.totals.carb, s.carb_goal, '#B45309')}
            ${bar('脂肪', data.totals.fat, s.fat_goal, '#57534E')}
          </div>
        </div>
      </section>

      <div class="tiles">
        <a class="tile" href="#/body?d=${day}">
          <span class="tile-label blue">${icon('drop', 14)}飲水</span>
          <b>${fmt(data.water.ml)}<small> ml</small></b>
          <div class="track thin"><div style="width:${Math.min(100, (data.water.ml / s.water_goal) * 100).toFixed(1)}%;background:#1D4ED8"></div></div>
        </a>
        <a class="tile" href="#/body?d=${day}">
          <span class="tile-label">${icon('scale', 14)}體重</span>
          <b>${data.weight ? fmt(data.weight.kg, 1) : '–'}<small> kg</small></b>
          <span class="tiny muted">${weightDiff === null ? (data.weight ? '' : '還沒記錄') : `比上次 ${weightDiff > 0 ? '+' : weightDiff < 0 ? '−' : '±'}${fmt(Math.abs(weightDiff), 1)}`}</span>
        </a>
        <a class="tile ${ft.dark ? 'dark' : ''}" href="#/body?d=${day}">
          <span class="tile-label ${ft.dark ? 'peach' : ''}">${icon('timer', 14)}${esc(ft.title)}</span>
          <b class="tile-mid">${esc(ft.value)}</b>
          <span class="tiny ${ft.dark ? 'on-dark' : 'muted'}">${esc(ft.sub)}</span>
        </a>
      </div>

      <div class="section-head">
        <h2>餐點</h2>
        ${data.meals.length ? `<a class="pill accent" href="#/share?d=${day}">${icon('share', 16)}分享${day === todayStr() ? '今天' : ` ${md(day)}`}</a>` : ''}
      </div>
      <div class="stack">
        ${data.meals.map(mealCard).join('')}
        <a class="dashed" href="#/meal/new?d=${day}&cat=${encodeURIComponent(nextCat)}">${icon('plus', 18)}記錄${esc(nextCat)}</a>
      </div>
      <a class="fab" href="#/meal/new?d=${day}" aria-label="新增紀錄">${icon('plus', 26, 2.2)}</a>
    `;
  },
};
