// 早上的「昨日總結」：昨天飲食、運動、睡眠＋今天體重 → AI 總結與今天的建議
import { api } from '../api.js';
import { esc, fmt, icon, panel, showError, busy } from '../ui.js';

const md = (s) => `${Number(s.slice(5, 7))}/${Number(s.slice(8))}`;
const sign = (v, d = 1) => (v > 0 ? `+${fmt(v, d)}` : v < 0 ? `−${fmt(-v, d)}` : '±0');

function factsHtml(f) {
  const pct = (v, g) => (g ? Math.round((v / g) * 100) : null);
  const kp = pct(f.kcal, f.goal_kcal);
  const cell = (label, value, sub, tone = '') => `<div class="rv-fact ${tone}"><span>${label}</span><b>${value}</b><small>${sub}</small></div>`;
  const dayW = f.weight !== null && f.prev_weight !== null ? f.weight - f.prev_weight : null;
  const weekW = f.weight !== null && f.week_ago !== null ? f.weight - f.week_ago : null;
  return `<div class="rv-facts">
    ${cell('昨天熱量', fmt(f.kcal), `目標 ${fmt(f.goal_kcal)}${kp !== null ? `・${kp}%` : ''}`, kp !== null && kp > 110 ? 'warn' : '')}
    ${cell('蛋白質', `${fmt(f.protein)}g`, `目標 ${fmt(f.goals.protein)}g`, f.goals.protein && f.protein < f.goals.protein * 0.8 ? 'warn' : '')}
    ${cell('碳水／脂肪', `${fmt(f.carb)}／${fmt(f.fat)}`, `目標 ${fmt(f.goals.carb)}／${fmt(f.goals.fat)}`)}
    ${cell('運動', f.workouts.length ? `${f.workouts.reduce((t, w) => t + (w.minutes || 0), 0)} 分` : '休息', f.workouts.length ? `${fmt(f.workouts.reduce((t, w) => t + (w.kcal || 0), 0))} kcal` : (f.steps ? `${fmt(f.steps)} 步` : '—'))}
    ${cell('昨晚睡眠', f.sleep_min === 0 ? '沒睡' : f.sleep_min ? `${Math.floor(f.sleep_min / 60)}h${String(f.sleep_min % 60).padStart(2, '0')}m` : '—', `目標 ${fmt(f.sleep_goal / 60, 1)} 小時`, f.sleep_min !== null && f.sleep_min < f.sleep_goal - 60 ? 'warn' : '')}
    ${cell('今早體重', f.weight !== null ? `${fmt(f.weight, 1)}` : '—', f.weight === null ? '還沒量' : `前一次 ${dayW === null ? '—' : sign(dayW)}・7 天 ${weekW === null ? '—' : sign(weekW)}`)}
  </div>`;
}

function trendSvg(trend) {
  if (!trend || trend.length < 2) return '';
  const W = 300; const H = 70; const P = 6;
  const ks = trend.map((t) => t.kg); const lo = Math.min(...ks) - 0.2; const hi = Math.max(...ks) + 0.2;
  const x = (i) => P + (i * (W - P * 2)) / (trend.length - 1);
  const y = (v) => H - P - ((v - lo) / (hi - lo)) * (H - P * 2);
  const pts = trend.map((t, i) => `${x(i).toFixed(1)},${y(t.kg).toFixed(1)}`).join(' ');
  return `<div class="rv-trend"><div class="row-between"><span class="tiny muted">最近體重</span><span class="tiny muted">${md(trend[0].日期)} – ${md(trend[trend.length - 1].日期)}</span></div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="最近 ${trend.length} 次體重，從 ${trend[0].kg} 到 ${trend[trend.length - 1].kg} 公斤">
      <polyline points="${pts}" fill="none" stroke="#232946" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${trend.map((t, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(t.kg).toFixed(1)}" r="${i === trend.length - 1 ? 3.5 : 2}" fill="${i === trend.length - 1 ? '#10B981' : '#232946'}"/>`).join('')}
    </svg>
    <div class="row-between tiny muted"><span>${fmt(trend[0].kg, 1)} kg</span><span>${fmt(trend[trend.length - 1].kg, 1)} kg</span></div></div>`;
}

function reviewHtml(r) {
  const f = r.facts;
  const list = (arr, cls) => (arr && arr.length ? `<ul class="rv-list ${cls}">${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
  return `
    <div class="rv-head">
      ${r.score ? `<div class="rv-score"><b>${r.score}</b><span>/10</span></div>` : ''}
      <div><div class="tiny muted">${md(f.yday)}（${f.training ? '訓練日' : '休息日'}）的總結</div><h3>${esc(r.headline)}</h3></div>
    </div>
    ${factsHtml(f)}
    ${trendSvg(f.trend)}
    <section class="rv-sec"><h4>昨天</h4>
      ${r.yesterday.food ? `<p><b>飲食</b>${esc(r.yesterday.food)}</p>` : ''}
      ${r.yesterday.exercise ? `<p><b>運動</b>${esc(r.yesterday.exercise)}</p>` : ''}
      ${r.yesterday.sleep ? `<p><b>睡眠</b>${esc(r.yesterday.sleep)}</p>` : ''}
      ${r.weight ? `<p><b>體重</b>${esc(r.weight)}</p>` : ''}
    </section>
    ${r.good.length ? `<section class="rv-sec"><h4>做得好</h4>${list(r.good, 'good')}</section>` : ''}
    ${r.adjust.length ? `<section class="rv-sec"><h4>要調整</h4>${list(r.adjust, 'adjust')}</section>` : ''}
    <section class="rv-sec rv-today"><h4>${icon('sparkle', 14)} 今天建議</h4>
      ${r.today.kcal ? `<div class="rv-goals">
        <div><span>熱量</span><b>${fmt(r.today.kcal)}</b><small>kcal</small></div>
        <div><span>蛋白質</span><b>${fmt(r.today.protein)}</b><small>g</small></div>
        <div><span>碳水</span><b>${fmt(r.today.carb)}</b><small>g</small></div>
        <div><span>脂肪</span><b>${fmt(r.today.fat)}</b><small>g</small></div></div>` : ''}
      ${r.today.training ? `<p><b>運動</b>${esc(r.today.training)}</p>` : ''}
      ${list(r.today.tips, 'tips')}
    </section>
    <p class="tiny muted">AI 依你的紀錄估算，僅供參考；身體不舒服或有疾病請以醫師、營養師的建議為準。</p>`;
}

export async function openReview(date) {
  const { $ } = panel({
    title: '昨日總結',
    body: '<div id="rv-body" class="stack"><div class="tiny muted">讀取中…</div></div>',
    foot: '<button type="button" class="foot-btn" id="rv-go">產生總結</button>',
  });
  const body = $('#rv-body'); const go = $('#rv-go');
  const show = (r) => {
    body.innerHTML = r ? reviewHtml(r) : `<div class="rv-empty">${icon('sparkle', 22)}<b>早上量完體重後按下方按鈕</b>
      <span>AI 會看昨天的飲食、運動、睡眠和今天的體重，告訴你哪裡做得好、今天要怎麼調整</span></div>`;
    go.textContent = r ? '重新產生（有補記資料時再按）' : '產生總結';
  };
  try { show(await api.get(`/review/${date}`)); } catch (err) { showError(err); show(null); }

  let latest = null;
  go.addEventListener('click', async () => {
    await busy(go, async () => {
      try { latest = await api.post(`/review/${date}`, {}); } catch (err) { showError(err); }
    }, 'AI 分析中…');
    if (latest) { show(latest); const pb = go.closest('dialog').querySelector('.panel-body'); if (pb) pb.scrollTop = 0; }
  });
}
