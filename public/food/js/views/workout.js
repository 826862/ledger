import { api } from '../api.js';
import { esc, fmt, icon, md, toast, showError, KIND_ICON } from '../ui.js';
import { openWorkoutModal } from '../modals/workout.js';

const SOURCE = { apple_health: 'Apple Watch', manual: '手動新增', strong: 'Strong' };

function setLabel(label) {
  if (/^w/i.test(label)) return '<span class="set-tag warm" title="暖身組">W</span>';
  if (/^d/i.test(label)) return '<span class="set-tag" title="遞減組">D</span>';
  if (/^f/i.test(label)) return '<span class="set-tag" title="力竭組">F</span>';
  return esc(label);
}

export default {
  async render(el, params, query, alive) {
    const w = await api.get(`/workouts/${params.id}`);
    if (!alive()) return;
    const st = w.strong;
    const totalVolume = st ? st.exercises.reduce((t, e) => t + e.volume, 0) : null;
    const totalSets = st ? st.exercises.reduce((t, e) => t + e.sets.length, 0) : null;
    const prs = st ? st.exercises.filter((e) => e.pr) : [];

    el.innerHTML = `
      <header class="bar">
        <a class="icon-btn" href="#/?d=${w.date}&tab=body" aria-label="返回">${icon('chev-left', 22)}</a>
        <h1 class="muted-title">${md(w.date)}</h1>
        <span style="display:inline-flex">
          ${w.source === 'manual' ? `<button type="button" class="icon-btn" id="edit" aria-label="編輯這筆運動">${icon('pen', 18)}</button>` : ''}
          <button type="button" class="icon-btn" id="del" aria-label="刪除這筆運動">${icon('trash', 18)}</button></span>
      </header>
      <div class="stack">
        <section class="card dark stack">
          <div>
            <div class="tiny on-dark">${esc(w.name)} · ${esc(w.time)}${w.minutes ? ` – ${w.minutes} 分` : ''}</div>
            <h1 class="hero-title">${icon(KIND_ICON[w.kind] || 'pulse', 22)} ${esc(st ? st.name : w.name)}</h1>
          </div>
          <div class="hero-stats">
            <div><span>時間</span><b>${fmt(w.minutes)}<small> 分</small></b></div>
            <div><span>消耗</span><b class="green">${fmt(w.kcal)}<small> kcal</small></b></div>
            ${st ? `<div><span>總訓練量（不含暖身）</span><b>${fmt(totalVolume)}<small> kg</small></b></div>
            <div><span>動作 / 組數</span><b>${st.exercises.length} / ${totalSets}</b></div>`
            : `<div><span>平均心率</span><b>${fmt(w.avg_hr)}</b></div><div><span>距離</span><b>${w.distance_km ? fmt(w.distance_km, 2) : '–'}<small> km</small></b></div>`}
          </div>
          ${st && (w.avg_hr || w.max_hr) ? `<div class="tiny on-dark">心率 平均 ${fmt(w.avg_hr)} · 最高 ${fmt(w.max_hr)}</div>` : ''}
          <div class="src-tags">
            <span class="src-tag">時間・心率・消耗：${esc(SOURCE[w.source])}</span>
            ${st ? `<span class="src-tag blue">菜單：Strong（${esc(st.imported)} 匯入）</span>` : ''}
          </div>
        </section>

        ${prs.map((e) => `<div class="notice gold">${icon('trophy', 16)}${esc(e.name)} ${fmt(e.pr.kg, 1)} kg 是新紀錄，比之前最重多 ${fmt(e.pr.kg - e.pr.prev_kg, 1)} kg</div>`).join('')}

        ${st ? st.exercises.map((e) => `
          <section class="card ex" aria-label="${esc(e.name)}">
            <div class="label-row"><b>${esc(e.name)}</b><span class="tiny muted">${fmt(e.volume)} kg</span></div>
            ${e.last ? `<div class="tiny muted">上次 ${fmt(e.last.weight_kg, 1)} kg × ${fmt(e.last.reps)}</div>` : ''}
            <div class="sets">
              <div class="set head"><span>組</span><span>重量</span><span>次數</span><span></span></div>
              ${e.sets.map((x) => `<div class="set"><span>${setLabel(x.set_label)}</span>
                <span>${x.weight_kg !== null ? `<b>${fmt(x.weight_kg, 2)}</b> <small>kg</small>` : x.distance_km !== null ? `<b>${fmt(x.distance_km, 2)}</b> <small>km</small>` : '–'}</span>
                <span>${x.reps !== null ? `<b>${fmt(x.reps)}</b> <small>次</small>` : x.seconds !== null ? `<b>${fmt(x.seconds)}</b> <small>秒</small>` : '–'}</span>
                <span>${x.pr ? '<span class="pr">PR</span>' : ''}</span></div>`).join('')}
            </div>
          </section>`).join('') : `<div class="card tiny muted">這筆運動沒有 Strong 菜單。每組的重量次數，到「運動資料來源」匯入 Strong 的 CSV，時間重疊的訓練會自動對上。<br><a href="#/sources">前往運動資料來源</a></div>`}

        ${!st && w.note ? `<section class="stack-s"><div class="label">課表內容</div><p class="card small" style="white-space:pre-line;line-height:1.7">${esc(w.note)}</p></section>` : ''}
        ${st && st.note ? `<section class="stack-s"><div class="label">Strong 訓練備註</div><p class="card small">${esc(st.note)}</p></section>` : ''}
        ${st && w.note ? `<section class="stack-s"><div class="label">課表內容</div><p class="card small" style="white-space:pre-line;line-height:1.7">${esc(w.note)}</p></section>` : ''}
      </div>`;

    const edit = el.querySelector('#edit');
    if (edit) edit.addEventListener('click', () => openWorkoutModal({ date: w.date, workout: w, onSaved: () => this.render(el, params, query, alive) }));
    el.querySelector('#del').addEventListener('click', async () => {
      const msg = w.source === 'apple_health' ? '要隱藏這筆 Apple 健康的運動嗎？（刪除後同步不會再出現）' : '確定要刪除這筆運動嗎？';
      if (!confirm(msg)) return;
      try { await api.del(`/workouts/${w.id}`); toast('已刪除'); location.hash = `#/?d=${w.date}&tab=body`; } catch (err) { showError(err); }
    });
  },
};
