import { api } from '../api.js';
import { icon, esc, toast, showError, busy } from '../ui.js';

const DAY_GOALS = [['kcal', '熱量', 'kcal'], ['protein', '蛋白質', 'g'], ['carb', '碳水', 'g'], ['fat', '脂肪', 'g']];
const GOALS = [
  ['water_goal', '飲水目標', 'ml'],
  ['steps_goal', '步數目標', '步'],
  ['weight_goal', '目標體重', 'kg'],
];

export default {
  async render(el, params, query, alive) {
    const s = await api.settings(true);
    if (!alive()) return;
    el.innerHTML = `
      <header class="bar"><a class="icon-btn" href="#/" aria-label="回到首頁">${icon('chev-left', 22)}</a><h1>設定</h1><span class="bar-spacer"></span></header>
      <div class="stack">
        <form class="card stack-s" id="goals">
          <h2 class="h2">訓練日目標</h2>
          <p class="tiny muted">有運動的那天自動用訓練日目標；也可以在首頁的「訓練日／休息日」手動切換</p>
          <div class="grid4">${DAY_GOALS.map(([k, l, u]) => `<label class="field"><span>${l}（${u}）</span><input name="t_${k}" inputmode="decimal" value="${s[`${k}_goal`] ?? ''}"></label>`).join('')}</div>
          <h2 class="h2" style="margin-top:8px">休息日目標</h2>
          <div class="grid4">${DAY_GOALS.map(([k, l, u]) => `<label class="field"><span>${l}（${u}）</span><input name="r_${k}" inputmode="decimal" value="${s[`rest_${k}_goal`] ?? ''}"></label>`).join('')}</div>
          <h2 class="h2" style="margin-top:8px">其他目標</h2>
          <div class="grid2">
            ${GOALS.map(([k, l, u]) => `<label class="field"><span>${l}（${u}）</span><input name="${k}" inputmode="decimal" value="${s[k] ?? ''}"></label>`).join('')}
            <label class="field"><span>睡眠目標（小時）</span><input name="sleep_goal_h" inputmode="decimal" value="${s.sleep_goal_min / 60}"></label>
          </div>
          <button class="btn primary block">儲存目標</button>
        </form>

        <section class="card stack-s" aria-label="運動消耗">
          <div class="toggle-row" style="border-top:none"><span>運動消耗加回今天可以吃的熱量<span class="tiny muted" style="display:block">打開的話，運動截圖讀到的消耗會加到當天的熱量目標</span></span>
            <button type="button" class="switch ${s.add_exercise_kcal ? 'on' : ''}" role="switch" aria-checked="${Boolean(s.add_exercise_kcal)}" aria-label="運動消耗加回今天可以吃的熱量" id="addkcal"><i></i></button></div>
        </section>

        <section class="card stack-s" aria-label="常用課表">
          <h2 class="h2">常用課表</h2>
          <p class="tiny muted">新增運動時勾「存成常用課表」就會加在這裡</p>
          <div id="tpls">${(s.workout_templates || []).map((t, i) => `<div class="toggle-row"><span>${esc(t.title)}<span class="tiny muted"> · ${t.minutes || '–'} 分</span></span>
            <button type="button" class="rose-btn" data-deltpl="${i}">刪除</button></div>`).join('') || '<div class="tiny muted">還沒有常用課表</div>'}</div>
        </section>

        <nav class="card flush menu" aria-label="更多">
          <a href="#/foods">${icon('bookmark', 20)}<span class="grow">常吃清單</span>${icon('chev-right', 18)}</a>
          <a href="/api/food/export" download>${icon('download', 20)}<span class="grow">匯出全部資料（JSON 備份）</span>${icon('chev-right', 18)}</a>
          <a href="/">${icon('wallet', 20)}<span class="grow">回到記帳本</span>${icon('chev-right', 18)}</a>
          <button type="button" id="logout">${icon('x', 20)}<span class="grow">登出</span></button>
        </nav>
        <p class="tiny muted center">飲食日記 · 和記帳本共用登入，資料存在獨立的資料庫</p>
      </div>`;

    const form = el.querySelector('#goals');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('button'), async () => {
        try {
          const patch = {};
          for (const [k] of GOALS) patch[k] = form[k].value === '' ? null : Number(form[k].value);
          for (const [k] of DAY_GOALS) {
            patch[`${k}_goal`] = Number(form[`t_${k}`].value) || 0;
            patch[`rest_${k}_goal`] = Number(form[`r_${k}`].value) || 0;
          }
          if (!patch.kcal_goal || !patch.rest_kcal_goal) throw new Error('請填訓練日和休息日的熱量目標');
          patch.sleep_goal_min = Math.round(Number(form.sleep_goal_h.value || 7) * 60);
          await api.saveSettings(patch);
          toast('已儲存');
        } catch (err) { showError(err); }
      });
    });
    el.querySelector('#tpls').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-deltpl]'); if (!b) return;
      const list = [...(s.workout_templates || [])];
      const [removed] = list.splice(Number(b.dataset.deltpl), 1);
      if (!confirm(`刪除常用課表「${removed.title}」？`)) return;
      try { await api.saveSettings({ workout_templates: list }); toast('已刪除'); this.render(el, params, query, alive); } catch (err) { showError(err); }
    });
    el.querySelector('#addkcal').addEventListener('click', async () => {
      try { await api.saveSettings({ add_exercise_kcal: !s.add_exercise_kcal }); toast('已更新'); this.render(el, params, query, alive); } catch (err) { showError(err); }
    });
    el.querySelector('#logout').addEventListener('click', async () => {
      try { await api.post('/api/logout', {}); } catch { /* 忽略 */ }
      location.hash = '#/login';
    });
  },
};
