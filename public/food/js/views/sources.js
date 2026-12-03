import { api } from '../api.js';
import { esc, fmt, icon, toast, showError, busy, mdhm, clock } from '../ui.js';

const SYNC_TYPES = [['workouts', '體能訓練（Watch）'], ['activity', '步數、活動消耗、運動時間'], ['sleep', '睡眠'], ['weight', '體重']];

function toggle(key, label, on, attr) {
  return `<div class="toggle-row"><span>${label}</span>
    <button type="button" class="switch ${on ? 'on' : ''}" role="switch" aria-checked="${on}" aria-label="${esc(label)}" ${attr}="${key}"><i></i></button></div>`;
}

export default {
  async render(el, params, query, alive) {
    const [src, s] = await Promise.all([api.get('/sources'), api.settings(true)]);
    if (!alive()) return;
    const lastOk = src.logs.find((l) => !l.error);
    const lastErr = src.logs[0] && src.logs[0].error ? src.logs[0] : null;
    const endpoint = `${location.origin}/api/food/health/sync`;
    const rerender = () => this.render(el, params, query, alive);

    el.innerHTML = `
      <header class="bar">
        <a class="icon-btn" href="#/?tab=body" aria-label="返回">${icon('chev-left', 22)}</a>
        <h1>運動資料來源</h1><span class="bar-spacer"></span>
      </header>
      <div class="stack">
        <section class="card stack-s" aria-label="Apple 健康">
          <div class="src-head">
            <span class="src-icon red">${icon('heart', 22)}</span>
            <div class="grow"><b>Apple 健康</b><div class="tiny muted">透過 iPhone 的 Health Auto Export 推送</div></div>
            <span class="badge ${lastOk ? 'green' : ''}">${lastOk ? '已連線' : '尚未收到資料'}</span>
          </div>
          <div class="soft-box">
            <div class="tiny muted">上次同步</div>
            <div>${lastOk ? `${mdhm(lastOk.received_at)} · ${esc(Object.entries(lastOk.summary.saved || {}).map(([k, v]) => `${{ workouts: '運動', activity_days: '活動', sleep: '睡眠', weight: '體重' }[k] || k} ${v}`).join('、') || '沒有新資料')}` : '還沒有'}</div>
            ${lastErr ? `<div class="tiny danger">最近一次失敗：${esc(lastErr.error)}（${clock(lastErr.received_at)}）</div>` : ''}
          </div>
          <div class="tiny muted">Health Auto Export 的自動同步要付費。不想付費的話，運動和睡眠可以在首頁「身體 &amp; 運動」用截圖讀取，步數、體重也可以手動輸入。</div>
          ${src.token_set ? '' : '<div class="notice gold">伺服器還沒設定 FOOD_SYNC_TOKEN，請先到 Render 的 Environment 加上這個環境變數。</div>'}
          <div class="field"><span>接收網址（貼到 Health Auto Export 的 REST API 自動化）</span>
            <div class="copy-row"><input readonly value="${esc(endpoint)}" id="endpoint" aria-label="接收網址">
              <button type="button" class="btn dark small" data-copy="endpoint">${icon('copy', 14)}複製</button></div></div>
          <details class="help">
            <summary>Health Auto Export 怎麼設定</summary>
            <ol class="small">
              <li>App 裡新增「Automations」→ 類型選「REST API」。</li>
              <li>URL 貼上面的網址；Headers 加一列：<code>Authorization</code>＝<code>Bearer 你的 FOOD_SYNC_TOKEN</code>。</li>
              <li>Data Type 選 Health Metrics 和 Workouts；指標勾 Step Count、Active Energy、Apple Exercise Time、Sleep Analysis、Weight & Body Mass。</li>
              <li>Export Format 選 JSON；Date Range 選「Since Last Sync」或「Today」；Aggregate Data 打開、Aggregation 選 Days。</li>
              <li>Sync Cadence 設每小時，存好後可以按「Manual Export」先試一次，回來這頁看「上次同步」。</li>
            </ol>
          </details>
          <div class="tiny muted">要同步的資料</div>
          ${SYNC_TYPES.map(([k, l]) => toggle(k, l, s.sync_types[k], 'data-sync')).join('')}
        </section>

        <section class="card stack-s" aria-label="Strong">
          <div class="src-head">
            <span class="src-icon blue">${icon('dumbbell', 22)}</span>
            <div class="grow"><b>Strong 訓練菜單</b><div class="tiny muted">從 Strong 匯出 CSV 後上傳</div></div>
          </div>
          <label class="drop">
            ${icon('upload', 24)}<b>選擇 Strong 匯出的 CSV</b><span class="tiny">Strong › 設定 › 匯出資料</span>
            <input type="file" accept=".csv,text/csv,text/plain" id="csv" hidden>
          </label>
          <div class="row-between"><span class="small">Strong 的重量單位</span>
            <div class="seg2" role="radiogroup" aria-label="重量單位">
              ${['kg', 'lb'].map((u) => `<button type="button" role="radio" aria-checked="${s.strong_unit === u}" class="${s.strong_unit === u ? 'on' : ''}" data-unit="${u}">${u}</button>`).join('')}
            </div></div>
          <div class="soft-box" id="import-result">
            <div class="tiny muted">上次匯入${src.strong.last_import ? ` · ${mdhm(src.strong.last_import)}` : ''}</div>
            <div>${src.strong.sessions ? `共 ${fmt(src.strong.sessions)} 次訓練` : '還沒有匯入過'}</div>
          </div>
          ${src.strong.recent.length ? `<div class="tiny muted">和 Apple 健康的對應</div>
            <div class="match-list">${src.strong.recent.map((r) => `
              <div class="match"><div class="grow"><b>${esc(r.name)} · ${mdhm(r.started_at)}</b>
                <div class="tiny muted">${r.workout_source && r.workout_source !== 'strong' ? `↔ ${esc(r.workout_name)} ${esc(r.w_start || '')}${r.w_end ? ` – ${esc(r.w_end)}` : ''}` : 'Watch 沒有這段時間的訓練'}</div></div>
                <span class="badge ${r.workout_source && r.workout_source !== 'strong' ? 'green' : 'gold'}">${r.workout_source && r.workout_source !== 'strong' ? '已合併' : '找不到對應'}</span></div>`).join('')}</div>
            <button type="button" class="btn small" id="rematch">${icon('refresh', 14)}重新對應</button>` : ''}
        </section>

        <section class="card stack-s" aria-label="合併規則">
          <h2 class="h2">合併規則</h2>
          <div class="row-between"><span class="small">重疊多少算同一筆</span>
            <div class="seg3" role="radiogroup" aria-label="重疊比例">
              ${[0.3, 0.5, 0.7].map((r) => `<button type="button" role="radio" aria-checked="${s.merge_overlap === r}" class="${s.merge_overlap === r ? 'on' : ''}" data-overlap="${r}">${r * 100}%</button>`).join('')}
            </div></div>
          <p class="tiny muted">時間重疊的訓練會合併成一筆：時間、心率、消耗用 Apple Watch 的；動作、組數、重量用 Strong 的。Watch 和 Strong 都寫進健康的重疊紀錄，只保留有心率的那筆，消耗不會重複計算。</p>
          ${toggle('add', '運動消耗加回今天可以吃的熱量', s.add_exercise_kcal, 'data-addkcal')}
        </section>
      </div>`;

    el.querySelector('[data-copy]').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(endpoint); toast('已複製'); } catch { el.querySelector('#endpoint').select(); }
    });
    el.querySelectorAll('[data-sync]').forEach((b) => b.addEventListener('click', async () => {
      try { await api.saveSettings({ sync_types: { ...s.sync_types, [b.dataset.sync]: !s.sync_types[b.dataset.sync] } }); rerender(); } catch (err) { showError(err); }
    }));
    el.querySelectorAll('[data-unit]').forEach((b) => b.addEventListener('click', async () => {
      try { await api.saveSettings({ strong_unit: b.dataset.unit }); rerender(); } catch (err) { showError(err); }
    }));
    el.querySelectorAll('[data-overlap]').forEach((b) => b.addEventListener('click', async () => {
      try { await api.saveSettings({ merge_overlap: Number(b.dataset.overlap) }); await api.post('/strong/rematch'); rerender(); } catch (err) { showError(err); }
    }));
    el.querySelector('[data-addkcal]').addEventListener('click', async () => {
      try { await api.saveSettings({ add_exercise_kcal: !s.add_exercise_kcal }); rerender(); } catch (err) { showError(err); }
    });
    const rm = el.querySelector('#rematch');
    if (rm) rm.addEventListener('click', () => busy(rm, async () => {
      try { const r = await api.post('/strong/rematch'); toast(`對上 ${r.matched} 筆，${r.unmatched} 筆沒有對應`); rerender(); } catch (err) { showError(err); }
    }));
    el.querySelector('#csv').addEventListener('change', async (e) => {
      const file = e.target.files[0]; if (!file) return;
      const box = el.querySelector('#import-result');
      box.innerHTML = '<div class="small">匯入中…</div>';
      try {
        const r = await api.text('/strong/import', await file.text());
        toast('匯入完成');
        await rerender();
        el.querySelector('#import-result').innerHTML = `<div class="tiny muted">剛剛匯入</div>
          <div>新增 ${fmt(r.sessions_new)} 次訓練、${fmt(r.sets_new)} 組；略過已存在的 ${fmt(r.sets_existing)} 組</div>
          <div class="tiny muted">對上 Apple 健康 ${fmt(r.matched)} 筆，${fmt(r.unmatched)} 筆沒有對應</div>`;
      } catch (err) {
        box.innerHTML = `<div class="small danger">${esc(err.message)}</div>`;
        showError(err);
      }
    });
  },
};
