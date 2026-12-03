// 營養分析：今天吃了多少、離目標多遠、熱量從哪來、哪一餐／哪樣食物貢獻最多
import { esc, fmt, panel } from '../ui.js';

const COLORS = { protein: '#232946', carb: '#F59E0B', fat: '#94A3B8' };
const LABEL = { kcal: '熱量', protein: '蛋白質', carb: '碳水', fat: '脂肪' };

export function openNutrition(d, { goalKcal } = {}) {
  const t = { kcal: d.totals.kcal || 0, protein: d.totals.protein || 0, carb: d.totals.carb || 0, fat: d.totals.fat || 0 };
  const g = { ...d.goals, kcal: goalKcal || d.goals.kcal };
  const items = d.meals.flatMap((m) => (m.items || []).map((it) => ({ ...it, meal: m.category })));
  const missing = items.filter((it) => it.kcal === null || it.kcal === undefined);
  const noMacro = items.filter((it) => it.kcal !== null && it.kcal !== undefined && it.protein === null);

  // ---- 目標達成 ----
  const goalRow = (k, unit) => {
    const v = t[k]; const goal = g[k] || 0;
    const pct = goal ? (v / goal) * 100 : 0;
    const over = goal && v > goal;
    const color = k === 'kcal' ? (over ? '#E11D48' : '#10B981') : COLORS[k];
    const left = goal - v;
    return `<div class="nu-row"><span>${LABEL[k]}</span>
      <div class="bar-track"><div style="width:${Math.min(100, pct).toFixed(1)}%;background:${color}"></div></div>
      <span class="v">${fmt(v)} / ${fmt(goal)} ${unit} · ${goal ? (left >= 0 ? `差 ${fmt(left)}` : `<b style="color:#E11D48">超 ${fmt(-left)}</b>`) : ''}</span></div>`;
  };

  // ---- 熱量來源 ----
  const kc = { protein: t.protein * 4, carb: t.carb * 4, fat: t.fat * 9 };
  const kcSum = kc.protein + kc.carb + kc.fat;
  const gk = { protein: (g.protein || 0) * 4, carb: (g.carb || 0) * 4, fat: (g.fat || 0) * 9 };
  const gSum = gk.protein + gk.carb + gk.fat;
  const pctOf = (o, sum, k) => (sum ? Math.round((o[k] / sum) * 100) : 0);
  const split = (o, sum) => `<div class="nu-split">${['protein', 'carb', 'fat'].map((k) => `<i style="width:${sum ? (o[k] / sum) * 100 : 0}%;background:${COLORS[k]}"></i>`).join('')}</div>`;
  const legend = (o, sum) => `<div class="nu-legend">${['protein', 'carb', 'fat'].map((k) => `<span><span class="nu-dot" style="background:${COLORS[k]}"></span>${LABEL[k]} <b>${pctOf(o, sum, k)}%</b></span>`).join('')}</div>`;

  // ---- 每餐 ----
  const mealRows = d.meals.map((m) => `<tr><td>${esc(m.category)} <small>${esc(m.time)}</small></td>
    <td>${fmt(m.kcal)}</td><td>${fmt(m.protein)}</td><td>${fmt(m.carb)}</td><td>${fmt(m.fat)}</td></tr>`).join('');

  // ---- 食物排行 ----
  const top = (k, n = 5) => items.filter((it) => it[k] > 0).sort((a, b) => b[k] - a[k]).slice(0, n);
  const topList = (k, unit) => {
    const list = top(k);
    const sum = t[k] || 1;
    return list.length ? `<table class="nu-table"><tbody>${list.map((it) => `<tr><td>${esc(it.name)} <small>${fmt(it.amount)}${esc(it.unit)}</small></td>
      <td>${fmt(it[k])} ${unit} <small>${Math.round((it[k] / sum) * 100)}%</small></td></tr>`).join('')}</tbody></table>` : '<div class="tiny muted">還沒有資料</div>';
  };

  // ---- 小提醒 ----
  const tips = [];
  const kg = d.weight ? d.weight.kg : d.prev_weight ? d.prev_weight.kg : null;
  if (kg && t.protein) tips.push(`蛋白質每公斤體重 <b>${fmt(t.protein / kg, 1)} g</b>（以 ${fmt(kg, 1)} kg 計算）`);
  if (g.protein && t.protein < g.protein) tips.push(`蛋白質還差 <b>${fmt(g.protein - t.protein)} g</b>，大約是 ${fmt((g.protein - t.protein) / 23, 1)} 份去皮雞胸肉 100g`);
  if (d.workout_kcal) tips.push(`今天運動消耗約 <b>${fmt(d.workout_kcal)} kcal</b>`);
  const warn = [];
  if (missing.length) warn.push(`有 ${missing.length} 項沒有熱量：${missing.slice(0, 4).map((x) => esc(x.name)).join('、')}${missing.length > 4 ? '…' : ''}`);
  if (noMacro.length) warn.push(`有 ${noMacro.length} 項只有熱量、沒有蛋白質／碳水／脂肪（例如內建熱量表算的），三大營養素會偏低`);
  if (warn.length) warn.push('打開那一餐按「AI 重新計算」就會補齊');

  panel({
    title: '營養分析',
    right: `<span class="kcal-badge">${d.training ? '訓練日' : '休息日'}</span>`,
    body: d.meals.length ? `
      <section class="nu-sec"><h3>目標達成</h3>
        ${goalRow('kcal', 'kcal')}${goalRow('protein', 'g')}${goalRow('carb', 'g')}${goalRow('fat', 'g')}</section>
      ${warn.length ? `<div class="nu-tip warn">${warn.join('<br>')}</div>` : ''}
      <section class="nu-sec"><h3>熱量來源比例</h3>
        <div class="tiny muted">今天吃的</div>${split(kc, kcSum)}${legend(kc, kcSum)}
        ${gSum ? `<div class="tiny muted" style="margin-top:4px">目標比例</div>${split(gk, gSum)}${legend(gk, gSum)}` : ''}</section>
      <section class="nu-sec"><h3>每餐分布</h3>
        <table class="nu-table"><thead><tr><th>餐別</th><th>kcal</th><th>蛋白</th><th>碳水</th><th>脂肪</th></tr></thead>
          <tbody>${mealRows}<tr><td>合計</td><td>${fmt(t.kcal)}</td><td>${fmt(t.protein)}</td><td>${fmt(t.carb)}</td><td>${fmt(t.fat)}</td></tr></tbody></table></section>
      <section class="nu-sec"><h3>熱量前五名</h3>${topList('kcal', 'kcal')}</section>
      <section class="nu-sec"><h3>蛋白質前五名</h3>${topList('protein', 'g')}</section>
      ${tips.length ? `<div class="nu-tip">${tips.join('<br>')}</div>` : ''}`
      : '<div class="tiny muted">這天還沒有飲食紀錄</div>',
  });
}
