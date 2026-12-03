// 飲食紀錄共用的小工具
const { query } = require('./db');

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// 把 async 路由的錯誤交給 express 的錯誤處理
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function num(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function round1(v) {
  return v === null || v === undefined ? null : Math.round(v * 10) / 10;
}

function isDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function isTime(s) {
  return typeof s === 'string' && /^\d{2}:\d{2}$/.test(s);
}

function requireDate(s) {
  if (!isDate(s)) throw httpError(400, '日期格式不正確');
  return s;
}

// g / ml 以 100 為基準，其他（個、份、顆、片）以 1 為基準
function basisOf(unit) {
  return unit === 'g' || unit === 'ml' ? 100 : 1;
}

// ---------------------------------------------------------------------
// 設定：存在 food_settings，讀的時候補上預設值
// ---------------------------------------------------------------------
const DEFAULT_SETTINGS = {
  kcal_goal: 1800,
  protein_goal: 90,
  carb_goal: 220,
  fat_goal: 60,
  water_goal: 2000,
  water_presets: [1000, 700, 600], // 首頁飲水快捷鍵（ml），依水壺大小設定
  weight_goal: null,
  steps_goal: 8000,
  sleep_goal_min: 420,
  fast_hours: 16,
  // 休息日的目標（上面四個是訓練日的目標）
  rest_kcal_goal: 1500,
  rest_protein_goal: 90,
  rest_carb_goal: 150,
  rest_fat_goal: 50,
  add_exercise_kcal: false, // 運動消耗要不要加回今天可以吃的熱量
  share_sections: { fast: true, food: true, water: true, body: true, weight: true, sleep: false, exercise: true, steps: true },
  workout_templates: [
    { title: '下肢訓練', kind: 'strength', minutes: 55, details: '槓鈴深蹲 40kg x 10 x 4組\n羅馬尼亞硬舉 35kg x 10 x 4組\n腿推舉 80kg x 12 x 4組' },
    { title: '背部訓練', kind: 'strength', minutes: 55, details: '滑輪下拉 35kg x 12 x 4組\n坐姿划船 30kg x 12 x 4組\n單臂啞鈴划船 12kg x 10 x 4組' },
  ],
  share_layout: 'long',
  merge_overlap: 0.5, // Strong 和 Watch 的訓練時間重疊多少算同一筆
  strong_unit: 'kg',
  sync_types: { workouts: true, activity: true, sleep: true, weight: false },
};

async function getSettings() {
  const { rows } = await query('SELECT key, value FROM food_settings');
  const out = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  for (const r of rows) {
    if (!(r.key in DEFAULT_SETTINGS)) continue;
    const def = DEFAULT_SETTINGS[r.key];
    out[r.key] = def && typeof def === 'object' && !Array.isArray(def) ? { ...def, ...r.value } : r.value;
  }
  return out;
}

async function saveSettings(patch) {
  for (const [key, value] of Object.entries(patch || {})) {
    if (!(key in DEFAULT_SETTINGS)) continue;
    await query(
      `INSERT INTO food_settings (key, value) VALUES ($1, $2::jsonb)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [key, JSON.stringify(value)]
    );
  }
  return getSettings();
}

module.exports = { httpError, wrap, num, round1, isDate, isTime, requireDate, basisOf, getSettings, saveSettings, DEFAULT_SETTINGS };
