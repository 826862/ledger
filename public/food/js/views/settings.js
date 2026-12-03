import { api } from '../api.js';
import { icon, toast, showError, busy } from '../ui.js';

const GOALS = [
  ['kcal_goal', '每日熱量目標', 'kcal'],
  ['protein_goal', '蛋白質', 'g'],
  ['carb_goal', '碳水', 'g'],
  ['fat_goal', '脂肪', 'g'],
  ['water_goal', '飲水目標', 'ml'],
  ['steps_goal', '步數目標', '步'],
  ['weight_goal', '目標體重', 'kg'],
];

export default {
  async render(el, params, query, alive) {
    const s = await api.settings(true);
    if (!alive()) return;
    el.innerHTML = `
      <header class="day-head"><div class="day-nav"><span></span><div class="day-title"><h1>設定</h1></div><span></span></div></header>
      <div class="stack">
        <form class="card stack-s" id="goals">
          <h2 class="h2">目標</h2>
          <div class="grid2">
            ${GOALS.map(([k, l, u]) => `<label class="field"><span>${l}（${u}）</span><input name="${k}" inputmode="decimal" value="${s[k] ?? ''}"></label>`).join('')}
            <label class="field"><span>睡眠目標（小時）</span><input name="sleep_goal_h" inputmode="decimal" value="${s.sleep_goal_min / 60}"></label>
          </div>
          <button class="btn primary block">儲存目標</button>
        </form>

        <nav class="card flush menu" aria-label="更多">
          <a href="#/foods">${icon('bookmark', 20)}<span class="grow">常吃清單</span>${icon('chev-right', 18)}</a>
          <a href="#/sources">${icon('heart', 20)}<span class="grow">運動資料來源（Apple 健康、Strong）</span>${icon('chev-right', 18)}</a>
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
          if (!patch.kcal_goal) throw new Error('請填每日熱量目標');
          patch.sleep_goal_min = Math.round(Number(form.sleep_goal_h.value || 7) * 60);
          await api.saveSettings(patch);
          toast('已儲存');
        } catch (err) { showError(err); }
      });
    });
    el.querySelector('#logout').addEventListener('click', async () => {
      try { await api.post('/api/logout', {}); } catch { /* 忽略 */ }
      location.hash = '#/login';
    });
  },
};
