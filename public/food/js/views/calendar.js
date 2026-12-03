import { api } from '../api.js';
import { fmt, icon, todayStr, dateStr, WEEKDAYS } from '../ui.js';

function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default {
  async render(el, params, query, alive) {
    const ym = /^\d{4}-\d{2}$/.test(query.m || '') ? query.m : todayStr().slice(0, 7);
    const [y, m] = ym.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const last = new Date(y, m, 0);
    const [days, settings] = await Promise.all([
      api.get(`/days?from=${dateStr(first)}&to=${dateStr(last)}`),
      api.settings(),
    ]);
    if (!alive()) return;
    const logged = days.filter((d) => d.meals);
    const avg = logged.length ? logged.reduce((t, d) => t + d.kcal, 0) / logged.length : null;
    const weights = days.filter((d) => d.kg);
    const wDiff = weights.length >= 2 ? weights[weights.length - 1].kg - weights[0].kg : null;
    const today = todayStr();
    const blanks = first.getDay();

    el.innerHTML = `
      <header class="bar"><a class="icon-btn" href="#/" aria-label="回到首頁">${icon('chev-left', 22)}</a><h1>月曆</h1><span class="bar-spacer"></span></header>
      <header class="day-head">
        <div class="day-nav">
          <a class="icon-btn" href="#/calendar?m=${shiftMonth(ym, -1)}" aria-label="上個月">${icon('chev-left', 22)}</a>
          <div class="day-title"><h1>${y} 年 ${m} 月</h1></div>
          <a class="icon-btn" href="#/calendar?m=${shiftMonth(ym, 1)}" aria-label="下個月">${icon('chev-right', 22)}</a>
        </div>
      </header>
      <div class="grid3">
        <div class="stat card"><span>有記錄的天數</span><b>${logged.length}<small> 天</small></b></div>
        <div class="stat card"><span>平均熱量</span><b>${avg === null ? '–' : fmt(avg)}<small> kcal</small></b></div>
        <div class="stat card"><span>體重變化</span><b>${wDiff === null ? '–' : `${wDiff > 0 ? '+' : wDiff < 0 ? '−' : '±'}${fmt(Math.abs(wDiff), 1)}`}<small> kg</small></b></div>
      </div>
      <section class="card cal" aria-label="${y} 年 ${m} 月">
        <div class="cal-grid head">${WEEKDAYS.map((w) => `<span>${w}</span>`).join('')}</div>
        <div class="cal-grid">
          ${Array.from({ length: blanks }, () => '<span></span>').join('')}
          ${days.map((d) => {
            const over = d.meals && d.kcal > (d.goal_kcal || settings.kcal_goal);
            return `<a href="#/?d=${d.date}" class="cal-day ${d.date === today ? 'today' : ''}" aria-label="${Number(d.date.slice(8))} 日${d.meals ? `，${d.kcal} 大卡` : ''}">
              <b>${Number(d.date.slice(8))}</b>
              <span class="${over ? 'over' : ''}">${d.meals ? fmt(d.kcal) : ''}</span>
              ${d.workouts ? '<i class="dot green"></i>' : '<i></i>'}</a>`;
          }).join('')}
        </div>
        <div class="tiny muted cal-legend"><span>數字＝當天熱量</span><span><i class="dot green"></i> 有運動</span><span class="over">紅字＝超過目標</span></div>
      </section>`;
  },
};
