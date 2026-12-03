import { api } from '../api.js';
import { icon, toast, showError, busy, todayStr, nowTime } from '../ui.js';

const KINDS = [['walk', '走路'], ['run', '跑步'], ['strength', '重訓'], ['yoga', '瑜伽'], ['cycle', '騎車'], ['other', '其他']];

export default {
  async render(el, params, query) {
    const day = query.d || todayStr();
    let kind = 'walk';
    el.innerHTML = `
      <header class="bar">
        <a class="bar-link" href="#/body?d=${day}">取消</a>
        <h1>手動新增運動</h1><span class="bar-spacer"></span>
      </header>
      <form class="form" id="wf">
        <div class="stack-s"><div class="label">類型</div>
          <div class="chips" id="kinds">${KINDS.map(([k, l]) => `<button type="button" class="chip ${k === kind ? 'on' : ''}" data-k="${k}" aria-pressed="${k === kind}">${l}</button>`).join('')}</div></div>
        <label class="field"><span>名稱</span><input name="name" value="走路" maxlength="40" required></label>
        <div class="grid2">
          <label class="field"><span>日期</span><input type="date" name="date" value="${day}" required></label>
          <label class="field"><span>開始時間</span><input type="time" name="time" value="${day === todayStr() ? nowTime() : '18:00'}" required></label>
        </div>
        <div class="grid2">
          <label class="field"><span>時間（分鐘）</span><input name="minutes" inputmode="numeric" value="30" required></label>
          <label class="field"><span>消耗 kcal（選填）</span><input name="kcal" inputmode="numeric"></label>
        </div>
        <label class="field"><span>備註（選填）</span><input name="note" maxlength="200"></label>
        <div class="tiny muted">${icon('info', 14)} 如果之後 Apple 健康同步到同一段時間的運動，記得把這筆刪掉，避免重複。</div>
        <div class="action-bar"><button class="btn primary block big">儲存</button></div>
      </form>`;
    const form = el.querySelector('#wf');
    el.querySelector('#kinds').addEventListener('click', (e) => {
      const b = e.target.closest('[data-k]'); if (!b) return;
      const prevLabel = KINDS.find(([k]) => k === kind)[1];
      kind = b.dataset.k;
      const label = KINDS.find(([k]) => k === kind)[1];
      if (!form.name.value || form.name.value === prevLabel) form.name.value = label;
      el.querySelectorAll('#kinds .chip').forEach((c) => { c.classList.toggle('on', c.dataset.k === kind); c.setAttribute('aria-pressed', c.dataset.k === kind); });
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('.action-bar button'), async () => {
        try {
          const { id } = await api.post('/workouts', {
            kind, name: form.name.value, date: form.date.value, time: form.time.value,
            minutes: Number(form.minutes.value), kcal: form.kcal.value ? Number(form.kcal.value) : null, note: form.note.value,
          });
          toast('已新增');
          location.hash = `#/workout/${id}`;
        } catch (err) { showError(err); }
      });
    });
  },
};
