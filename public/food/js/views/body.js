import { api } from '../api.js';
import {
  esc, fmt, icon, ring, toast, showError, busy, sheet, todayStr, addDays, longDate, parseDate, WEEKDAYS,
  hm, hhmm, clock, mdhm, localInput, KIND_ICON, SLEEP_QUALITY,
} from '../ui.js';

const PLANS = [14, 16, 18, 20];

function fastCard(fasts, settings) {
  const active = fasts.find((f) => !f.end_at);
  const done = fasts.filter((f) => f.end_at);
  const last = done[0];
  const weekAgo = Date.now() - 7 * 86400000;
  const week = done.filter((f) => new Date(f.end_at) > weekAgo);
  const hits = week.filter((f) => f.minutes >= f.target_hours * 60).length;
  const plan = active ? active.target_hours : settings.fast_hours;
  let ringHtml;
  let center;
  if (active) {
    const mins = (Date.now() - new Date(active.start_at)) / 60000;
    const left = active.target_hours * 60 - mins;
    ringHtml = ring(150, 12, mins / (active.target_hours * 60), '#F59E6B', '#3A332C', `已斷食 ${hm(mins)}`);
    center = `<span class="tiny on-dark">${left > 0 ? '斷食中・剩' : '已達標・多了'}</span><b class="huge">${hhmm(Math.abs(left))}</b>`;
  } else {
    const since = last ? (Date.now() - new Date(last.end_at)) / 60000 : null;
    ringHtml = ring(150, 12, 0, '#F59E6B', '#3A332C', '沒有在斷食');
    center = `<span class="tiny on-dark">進食中</span><b class="huge">${since === null ? '–' : hhmm(since)}</b>`;
  }
  return `
    <section class="card dark stack" aria-label="斷食">
      <div class="label-row">
        <h2 class="h2">斷食</h2>
        <div class="plan-chips" role="radiogroup" aria-label="斷食方案">
          ${PLANS.map((h) => `<button type="button" role="radio" aria-checked="${plan === h}" class="${plan === h ? 'on' : ''}" data-plan="${h}">${h}:${24 - h}</button>`).join('')}
        </div>
      </div>
      <div class="fast-row">
        <div class="ring-wrap">${ringHtml}<div class="ring-center">${center}</div></div>
        <div class="fast-facts">
          ${active ? `<div><span>開始</span><b>${mdhm(active.start_at)}</b></div>
            <div><span>預計結束</span><b>${mdhm(new Date(active.start_at).getTime() + active.target_hours * 3600000)}</b></div>`
            : `<div><span>上次斷食</span><b>${last ? `${hm(last.minutes)} · ${last.minutes >= last.target_hours * 60 ? '達標' : '未達標'}` : '還沒有紀錄'}</b>${last ? `<button type="button" class="link on-dark tiny" id="fast-del" data-id="${last.id}">刪除這筆</button>` : ''}</div>`}
          <div><span>近 7 天達標</span><b>${hits} / ${week.length} 次</b></div>
        </div>
      </div>
      <div class="grid2">
        <button type="button" class="btn peach" id="fast-toggle">${active ? '結束斷食' : '現在開始斷食'}</button>
        <button type="button" class="btn ghost-dark" id="fast-edit">${active ? '改開始時間' : '補記一次'}</button>
      </div>
    </section>`;
}

function waterCard(data, s) {
  const cups = 8;
  const per = s.water_goal / cups;
  const filled = Math.min(cups, Math.floor(data.water.ml / per));
  const last = data.water.logs[data.water.logs.length - 1];
  return `
    <section class="card stack-s" aria-label="飲水">
      <div class="label-row"><h2 class="h2">飲水</h2>
        <div class="small muted"><b class="big blue">${fmt(data.water.ml)}</b> / ${fmt(s.water_goal)} ml</div></div>
      <div class="cups" role="img" aria-label="${cups} 杯中已喝 ${filled} 杯">${Array.from({ length: cups }, (_, i) => `<i class="${i < filled ? 'on' : ''}"></i>`).join('')}</div>
      <div class="grid3">
        <button type="button" class="btn blue-soft" data-water="250">+ 250 ml</button>
        <button type="button" class="btn blue-soft" data-water="500">+ 500 ml</button>
        <button type="button" class="btn" data-water="custom">自訂</button>
      </div>
      ${last ? `<div class="tiny muted row-between"><span>最後一筆 ${esc(last.time)} · ${fmt(last.ml)} ml</span><button type="button" class="link" data-undo="${last.id}">刪除這筆</button></div>` : ''}
    </section>`;
}

function weightCard(data, weights, s, day) {
  const pts = weights.filter((w) => w.kg);
  let chart = '<div class="tiny muted">記錄兩天以上就會出現趨勢圖</div>';
  if (pts.length >= 2) {
    const W = 326; const H = 96; const pad = 12;
    const min = Math.min(...pts.map((p) => p.kg)); const max = Math.max(...pts.map((p) => p.kg));
    const span = Math.max(0.5, max - min);
    const days = 7;
    const start = addDays(day, -(days - 1));
    const x = (d) => pad + ((parseDate(d) - parseDate(start)) / 86400000) * ((W - pad * 2) / (days - 1));
    const y = (kg) => pad + (1 - (kg - min) / span) * (H - pad * 2);
    const line = pts.map((p) => `${x(p.day).toFixed(1)},${y(p.kg).toFixed(1)}`).join(' ');
    chart = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="近 7 天體重 ${pts.map((p) => `${fmt(p.kg, 1)}`).join('、')} 公斤">
      <polyline points="${line}" fill="none" stroke="#C2410C" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
      ${pts.map((p) => `<circle cx="${x(p.day).toFixed(1)}" cy="${y(p.kg).toFixed(1)}" r="${p.day === day ? 5 : 3.5}" fill="#C2410C" stroke="#fff" stroke-width="${p.day === day ? 2 : 0}"/>`).join('')}
    </svg>
    <div class="week7">${Array.from({ length: 7 }, (_, i) => { const d = addDays(start, i); return `<span class="${d === day ? 'on' : ''}">${WEEKDAYS[parseDate(d).getDay()]}</span>`; }).join('')}</div>`;
  }
  const first = pts[0]; const lastP = pts[pts.length - 1];
  const diff = pts.length >= 2 ? lastP.kg - first.kg : null;
  return `
    <section class="card stack-s" aria-label="體重">
      <div class="label-row"><h2 class="h2">體重</h2><div class="tiny muted">${s.weight_goal ? `目標 ${fmt(s.weight_goal, 1)} kg` : ''}</div></div>
      <form class="inline-form" id="weight-form">
        <label class="field grow"><span>${day === todayStr() ? '今天' : longDate(day).title}</span>
          <input name="kg" inputmode="decimal" placeholder="例如 58.4" value="${data.weight ? data.weight.kg : ''}"></label>
        <button class="btn dark">記錄</button>
      </form>
      ${diff !== null ? `<div class="tiny muted row-between"><span>近 7 天</span><span>${diff > 0 ? '+' : diff < 0 ? '−' : '±'}${fmt(Math.abs(diff), 1)} kg</span></div>` : ''}
      ${chart}
    </section>`;
}

function exerciseCard(data, s, day) {
  const a = data.activity || {};
  const synced = a.updated_at ? `Apple 健康 · ${clock(a.updated_at)} 同步` : '設定 Apple 健康同步';
  return `
    <section class="card stack-s" aria-label="運動">
      <div class="label-row"><h2 class="h2">運動</h2>
        <a class="pill" href="#/sources"><i class="dot ${a.updated_at ? 'green' : ''}"></i>${esc(synced)}</a></div>
      <div class="grid3">
        <div class="stat"><span>活動消耗</span><b class="green">${fmt(a.active_kcal)}<small> kcal</small></b></div>
        <div class="stat"><span>運動時間</span><b>${fmt(a.exercise_min)}<small> 分</small></b></div>
        <button type="button" class="stat" id="steps-edit"><span>步數</span><b>${fmt(a.steps)}</b></button>
      </div>
      <div class="stack-s">
        ${data.workouts.map((w) => `
          <a class="workout ${w.strong_id ? 'strong' : ''}" href="#/workout/${w.id}">
            <div class="w-main">
              <span class="w-icon ${w.strong_id ? 'dark' : ''}">${icon(KIND_ICON[w.kind] || 'pulse', 18)}</span>
              <div class="grow">
                <div class="w-title"><b>${esc(w.strong_name || w.name)}</b>
                  ${w.source === 'apple_health' ? '<span class="badge">Watch</span>' : w.source === 'manual' ? '<span class="badge">手動</span>' : ''}
                  ${w.strong_id ? '<span class="badge blue">Strong 菜單</span>' : ''}</div>
                <div class="tiny muted">${[w.time, w.minutes ? `${w.minutes} 分` : null, w.distance_km ? `${fmt(w.distance_km, 2)} km` : null, w.avg_hr ? `平均心率 ${w.avg_hr}` : null].filter(Boolean).join(' · ')}</div>
              </div>
              ${w.kcal !== null ? `<span class="kcal">${fmt(w.kcal)} <small>kcal</small></span>` : ''}
            </div>
            ${w.strong_id ? `<div class="w-strong"><span>${w.exercises} 個動作 · ${w.sets} 組 · 總量 ${fmt(w.volume)} kg</span><span class="accent">看菜單 ${icon('chev-right', 14)}</span></div>` : ''}
          </a>`).join('') || '<div class="tiny muted">這天沒有運動紀錄</div>'}
      </div>
      <div class="row-between"><span class="tiny muted">Watch 沒記到的運動可以手動補</span>
        <a class="btn small" href="#/workout/new?d=${day}">+ 手動新增</a></div>
    </section>`;
}

function sleepCard(data, sleeps, s, day) {
  const sl = data.sleep;
  const start = addDays(day, -6);
  const byDay = Object.fromEntries(sleeps.map((x) => [x.day, x]));
  const vals = sleeps.filter((x) => x.minutes);
  const avg = vals.length ? vals.reduce((t, x) => t + x.minutes, 0) / vals.length : null;
  const maxM = Math.max(s.sleep_goal_min + 60, ...vals.map((x) => x.minutes));
  return `
    <section class="card stack-s" aria-label="睡眠">
      <div class="label-row"><h2 class="h2">睡眠</h2><div class="tiny muted">目標 ${hm(s.sleep_goal_min)}${sl && sl.source === 'apple_health' ? ' · 來自 Apple 健康' : ''}</div></div>
      <div class="sleep-big">${sl && sl.minutes ? hm(sl.minutes).replace(/(\d+)/g, '<b>$1</b>') : '<span class="muted">還沒記錄</span>'}</div>
      <form class="stack-s" id="sleep-form">
        <div class="grid2">
          <label class="field"><span>就寢</span><input type="time" name="bed" value="${sl && sl.bed ? sl.bed : ''}"></label>
          <label class="field"><span>起床</span><input type="time" name="wake" value="${sl && sl.wake ? sl.wake : ''}"></label>
        </div>
        <div class="tiny muted">睡得怎麼樣</div>
        <div class="seg4" role="radiogroup" aria-label="睡眠品質" id="sleep-q">
          ${SLEEP_QUALITY.map((q, i) => `<button type="button" role="radio" aria-checked="${sl && sl.quality === i + 1}" class="${sl && sl.quality === i + 1 ? 'on indigo' : ''}" data-q="${i + 1}">${q}</button>`).join('')}
        </div>
        <button class="btn block">儲存睡眠</button>
      </form>
      <div class="tiny muted row-between"><span>近 7 天</span><span>${avg ? `平均 ${hm(avg)}` : ''}</span></div>
      <div class="bars" role="img" aria-label="近 7 天睡眠時數">
        ${Array.from({ length: 7 }, (_, i) => { const d = addDays(start, i); const v = byDay[d]; const h = v && v.minutes ? Math.max(4, (v.minutes / maxM) * 86) : 2; return `<div><i style="height:${h.toFixed(0)}px" class="${d === day ? 'on' : ''}"></i><span class="${d === day ? 'on' : ''}">${WEEKDAYS[parseDate(d).getDay()]}</span></div>`; }).join('')}
      </div>
    </section>`;
}

export default {
  async render(el, params, query, alive) {
    const day = query.d || todayStr();
    const [data, fasts, weights, sleeps] = await Promise.all([
      api.get(`/day/${day}`),
      api.get('/fasts?limit=20'),
      api.get(`/weights?to=${day}&days=7`),
      api.get(`/sleeps?to=${day}&days=7`),
    ]);
    if (!alive()) return;
    const s = data.settings;
    const { title, sub } = longDate(day);
    const rerender = () => this.render(el, params, query, alive);

    el.innerHTML = `
      <header class="day-head">
        <div class="day-nav">
          <a class="icon-btn" href="#/body?d=${addDays(day, -1)}" aria-label="前一天">${icon('chev-left', 22)}</a>
          <div class="day-title"><h1>身體紀錄</h1><div class="muted small">${title} · ${sub.split(' · ')[1]}</div></div>
          <a class="icon-btn" href="#/body?d=${addDays(day, 1)}" aria-label="後一天">${icon('chev-right', 22)}</a>
        </div>
      </header>
      <div class="stack">
        ${fastCard(fasts, s)}
        ${waterCard(data, s)}
        ${weightCard(data, weights, s, day)}
        ${exerciseCard(data, s, day)}
        ${sleepCard(data, sleeps, s, day)}
      </div>`;

    const active = fasts.find((f) => !f.end_at);
    const run = (fn) => async (e) => { try { await fn(e); await rerender(); } catch (err) { showError(err); } };

    // 斷食
    el.querySelectorAll('[data-plan]').forEach((b) => b.addEventListener('click', run(async () => {
      const h = Number(b.dataset.plan);
      await api.saveSettings({ fast_hours: h });
      if (active) await api.put(`/fasts/${active.id}`, { start_at: active.start_at, end_at: null, target_hours: h });
    })));
    el.querySelector('#fast-toggle').addEventListener('click', run(async () => {
      if (active) {
        const mins = (Date.now() - new Date(active.start_at)) / 60000;
        if (mins < 60 && confirm('這次斷食不到 1 小時，要直接刪除這筆紀錄嗎？\n（按「取消」會照常結束並保留）')) {
          await api.del(`/fasts/${active.id}`); toast('已刪除');
        } else { await api.post(`/fasts/${active.id}/stop`, {}); toast('斷食結束'); }
      }
      else { await api.post('/fasts/start', { target_hours: s.fast_hours }); toast('開始斷食'); }
    }));
    el.querySelector('#fast-edit').addEventListener('click', () => {
      const now = new Date();
      const dlg = sheet(active ? '修改開始時間' : '補記一次斷食', `
        <label class="field"><span>開始</span><input type="datetime-local" name="start" value="${localInput(active ? active.start_at : now.getTime() - 16 * 3600000)}" required></label>
        ${active ? '' : `<label class="field"><span>結束</span><input type="datetime-local" name="end" value="${localInput(now)}" required></label>`}
        <button class="btn primary block" value="ok">儲存</button>`);
      dlg.querySelector('form').addEventListener('submit', run(async () => {
        const f = dlg.querySelector('form');
        const start = new Date(f.start.value).toISOString();
        if (active) await api.put(`/fasts/${active.id}`, { start_at: start, end_at: null });
        else {
          const { id } = await api.post('/fasts/start', { at: start, target_hours: s.fast_hours });
          await api.post(`/fasts/${id}/stop`, { at: new Date(f.end.value).toISOString() });
        }
      }));
    });

    const fdel = el.querySelector('#fast-del');
    if (fdel) fdel.addEventListener('click', run(async () => {
      if (!confirm('刪除上一次的斷食紀錄？')) throw Object.assign(new Error('已取消'), { status: 401 });
      await api.del(`/fasts/${fdel.dataset.id}`);
    }));

    // 飲水
    el.querySelectorAll('[data-water]').forEach((b) => b.addEventListener('click', run(async () => {
      let ml = b.dataset.water;
      if (ml === 'custom') { ml = prompt('喝了多少 ml？', '300'); if (!ml) throw Object.assign(new Error('已取消'), { status: 401 }); }
      const body = { ml: Number(ml) };
      if (day !== todayStr()) Object.assign(body, { date: day, time: '12:00' });
      await api.post('/water', body);
    })));
    const undo = el.querySelector('[data-undo]');
    if (undo) undo.addEventListener('click', run(async () => { await api.del(`/water/${undo.dataset.undo}`); }));

    // 體重
    el.querySelector('#weight-form').addEventListener('submit', (e) => {
      e.preventDefault();
      busy(e.target.querySelector('button'), run(async () => {
        await api.put(`/weights/${day}`, { kg: Number(e.target.kg.value) });
        toast('已記錄體重');
      }));
    });

    // 步數
    el.querySelector('#steps-edit').addEventListener('click', () => {
      const v = prompt('這天走了幾步？（Apple 健康同步時會覆蓋）', (data.activity && data.activity.steps) || '');
      if (v === null || v === '') return;
      run(async () => { await api.put(`/activity/${day}`, { steps: Number(v) }); })();
    });

    // 睡眠
    let quality = data.sleep ? data.sleep.quality : null;
    el.querySelector('#sleep-q').addEventListener('click', (e) => {
      const b = e.target.closest('[data-q]'); if (!b) return;
      quality = Number(b.dataset.q);
      el.querySelectorAll('#sleep-q button').forEach((x) => { const on = Number(x.dataset.q) === quality; x.classList.toggle('on', on); x.classList.toggle('indigo', on); x.setAttribute('aria-checked', on); });
    });
    el.querySelector('#sleep-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target;
      busy(f.querySelector('button:last-child'), run(async () => {
        await api.put(`/sleeps/${day}`, { bed: f.bed.value || null, wake: f.wake.value || null, quality });
        toast('已儲存睡眠');
      }));
    });
  },
};
