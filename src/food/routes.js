// 飲食紀錄 API（需要登入），掛在 /api/food
const express = require('express');
const { query, tx } = require('./db');
const { httpError, wrap, num, round1, isDate, isTime, requireDate, basisOf, getSettings, saveSettings } = require('./util');
const { estimate, readWorkoutImage, readSleepImage, dailyReview } = require('./ai');
const { importStrong, matchStrong } = require('./strong');

const router = express.Router();

const CATEGORIES = ['早餐', '早午餐', '午餐', '午晚餐', '晚餐', '宵夜', '點心', '零食', '餐後甜點', '飲料', '補充劑', '酒'];
const UNITS = ['g', 'ml', '個', '份', '顆', '片', '杯', '碗', '根', '條', '包', '瓶', '盒', '匙'];

// ---------------------------------------------------------------------
// 設定
// ---------------------------------------------------------------------
router.get('/settings', wrap(async (req, res) => res.json(await getSettings())));
// 改熱量／營養素目標前，先把「今天以前、有紀錄的日子」用的舊目標存起來，過去的紀錄就不會跟著變
const GOAL_KEYS = ['kcal', 'protein', 'carb', 'fat'];
function goalSets(s) {
  return {
    train: Object.fromEntries(GOAL_KEYS.map((k) => [k, s[`${k}_goal`]])),
    rest: Object.fromEntries(GOAL_KEYS.map((k) => [k, s[`rest_${k}_goal`]])),
  };
}
async function freezePastGoals() {
  const old = goalSets(await getSettings());
  await query(
    `INSERT INTO day_meta (day, goals)
     SELECT d, $1::jsonb FROM (
       SELECT eaten_at::date AS d FROM meals
       UNION SELECT day FROM weights
       UNION SELECT logged_at::date FROM water_logs
       UNION SELECT start_at::date FROM workouts WHERE hidden = FALSE
     ) x WHERE d < CURRENT_DATE
     ON CONFLICT (day) DO UPDATE SET goals = COALESCE(day_meta.goals, EXCLUDED.goals)`,
    [JSON.stringify(old)]
  );
}
router.put('/settings', wrap(async (req, res) => {
  const b = req.body || {};
  if (GOAL_KEYS.some((k) => `${k}_goal` in b || `rest_${k}_goal` in b)) await freezePastGoals();
  res.json(await saveSettings(b));
}));

// ---------------------------------------------------------------------
// 餐點
// ---------------------------------------------------------------------
const MEAL_SELECT = `
  SELECT m.id, to_char(m.eaten_at, 'YYYY-MM-DD') AS date, to_char(m.eaten_at, 'HH24:MI') AS time,
         m.category, m.title, m.fullness, m.rating, m.with_drink, m.with_alcohol, m.note,
         m.kcal, m.protein, m.carb, m.fat, m.totals_manual,
         COALESCE((SELECT json_agg(json_build_object(
                    'id', i.id, 'food_id', i.food_id, 'name', i.name, 'amount', i.amount, 'unit', i.unit,
                    'state', i.state, 'kcal', i.kcal, 'protein', i.protein, 'carb', i.carb, 'fat', i.fat,
                    'source', i.source) ORDER BY i.position, i.id)
                   FROM meal_items i WHERE i.meal_id = m.id), '[]') AS items,
         COALESCE((SELECT json_agg(p.id ORDER BY p.position, p.id) FROM meal_photos p WHERE p.meal_id = m.id), '[]') AS photos
    FROM meals m`;

function cleanItems(items) {
  if (!Array.isArray(items)) return [];
  return items
    .filter((x) => x && String(x.name || '').trim())
    .slice(0, 40)
    .map((x) => {
      const unit = UNITS.includes(x.unit) ? x.unit : 'g';
      return {
        name: String(x.name).trim().slice(0, 60),
        amount: num(x.amount),
        unit,
        state: x.state === 'raw' || x.state === 'cooked' ? x.state : null,
        kcal: num(x.kcal),
        protein: num(x.protein),
        carb: num(x.carb),
        fat: num(x.fat),
        source: ['ai', 'food', 'manual'].includes(x.source) ? x.source : (num(x.kcal) === null ? null : 'manual'),
        food_id: num(x.food_id),
      };
    });
}

function sumItems(items) {
  const t = { kcal: 0, protein: 0, carb: 0, fat: 0 };
  let any = false;
  for (const it of items) {
    for (const k of Object.keys(t)) if (it[k] !== null) { t[k] += it[k]; any = true; }
  }
  return any ? { kcal: round1(t.kcal), protein: round1(t.protein), carb: round1(t.carb), fat: round1(t.fat) } : { kcal: null, protein: null, carb: null, fat: null };
}

// 把這一項記進常吃清單：名稱一樣就更新營養（換算成基準量）和最近的份量
async function learnFood(c, it, bumpUse) {
  const basis = basisOf(it.unit);
  const per = (v) => (v === null || !it.amount ? null : Math.round((v * basis * 100) / it.amount) / 100);
  const prefix = it.state === 'cooked' ? 'cooked' : 'raw';
  const hasNutrition = it.kcal !== null && it.amount > 0;
  // 換了單位（例如原本記 g，這次記「顆」），舊的營養是另一種基準，清掉以免算錯
  await c.query(
    `UPDATE foods SET raw_kcal = NULL, raw_protein = NULL, raw_carb = NULL, raw_fat = NULL,
       cooked_kcal = NULL, cooked_protein = NULL, cooked_carb = NULL, cooked_fat = NULL,
       has_state = $3, last_state = NULL
     WHERE name = $1 AND unit <> $2`,
    [it.name, it.unit, it.state !== null]
  );
  const { rows } = await c.query(
    `INSERT INTO foods (name, unit, has_state, ${prefix}_kcal, ${prefix}_protein, ${prefix}_carb, ${prefix}_fat,
                        last_amount, last_state, use_count, last_used_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())
     ON CONFLICT (name) DO UPDATE SET
       unit = EXCLUDED.unit,
       has_state = foods.has_state OR EXCLUDED.has_state,
       ${prefix}_kcal = CASE WHEN $11 THEN EXCLUDED.${prefix}_kcal ELSE foods.${prefix}_kcal END,
       ${prefix}_protein = CASE WHEN $11 THEN EXCLUDED.${prefix}_protein ELSE foods.${prefix}_protein END,
       ${prefix}_carb = CASE WHEN $11 THEN EXCLUDED.${prefix}_carb ELSE foods.${prefix}_carb END,
       ${prefix}_fat = CASE WHEN $11 THEN EXCLUDED.${prefix}_fat ELSE foods.${prefix}_fat END,
       last_amount = COALESCE(EXCLUDED.last_amount, foods.last_amount),
       last_state = COALESCE(EXCLUDED.last_state, foods.last_state),
       use_count = foods.use_count + $10,
       last_used_at = now()
     RETURNING id`,
    [it.name, it.unit, it.state !== null,
      hasNutrition ? per(it.kcal) : null, hasNutrition ? per(it.protein) : null,
      hasNutrition ? per(it.carb) : null, hasNutrition ? per(it.fat) : null,
      it.amount, it.state, bumpUse ? 1 : 0, hasNutrition]
  );
  return rows[0].id;
}

async function saveMeal(id, body) {
  const date = requireDate(body.date);
  const time = isTime(body.time) ? body.time : '12:00';
  const category = String(body.category || '').trim();
  if (!category) throw httpError(400, '請選擇分類');
  const items = cleanItems(body.items);
  const manual = Boolean(body.totals_manual);
  const totals = manual
    ? { kcal: num(body.kcal), protein: num(body.protein), carb: num(body.carb), fat: num(body.fat) }
    : sumItems(items);
  const fields = [
    `${date} ${time}`, category, String(body.title || '').trim() || null,
    num(body.fullness), num(body.rating), Boolean(body.with_drink), Boolean(body.with_alcohol),
    String(body.note || '').trim() || null,
    totals.kcal, totals.protein, totals.carb, totals.fat, manual,
  ];
  return tx(async (c) => {
    let mealId = id;
    if (mealId) {
      const r = await c.query(
        `UPDATE meals SET eaten_at = $1::timestamptz, category = $2, title = $3, fullness = $4, rating = $5,
           with_drink = $6, with_alcohol = $7, note = $8, kcal = $9, protein = $10, carb = $11, fat = $12,
           totals_manual = $13, updated_at = now()
         WHERE id = $14 RETURNING id`,
        [...fields, mealId]
      );
      if (!r.rows.length) throw httpError(404, '找不到這一餐');
    } else {
      const r = await c.query(
        `INSERT INTO meals (eaten_at, category, title, fullness, rating, with_drink, with_alcohol, note,
                            kcal, protein, carb, fat, totals_manual)
         VALUES ($1::timestamptz, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
        fields
      );
      mealId = r.rows[0].id;
    }
    const before = id
      ? (await c.query('SELECT lower(name) AS n FROM meal_items WHERE meal_id = $1', [mealId])).rows.map((r) => r.n)
      : [];
    await c.query('DELETE FROM meal_items WHERE meal_id = $1', [mealId]);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const isNewItem = !before.includes(it.name.toLowerCase());
      const foodId = await learnFood(c, it, isNewItem);
      await c.query(
        `INSERT INTO meal_items (meal_id, position, food_id, name, amount, unit, state, kcal, protein, carb, fat, source)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [mealId, i, foodId, it.name, it.amount, it.unit, it.state, it.kcal, it.protein, it.carb, it.fat, it.source]
      );
    }
    return mealId;
  });
}

async function loadMeal(id) {
  const { rows } = await query(`${MEAL_SELECT} WHERE m.id = $1`, [id]);
  if (!rows.length) throw httpError(404, '找不到這一餐');
  return rows[0];
}

router.get('/meals/:id', wrap(async (req, res) => res.json(await loadMeal(Number(req.params.id)))));
router.post('/meals', wrap(async (req, res) => res.json(await loadMeal(await saveMeal(null, req.body)))));
router.put('/meals/:id', wrap(async (req, res) => res.json(await loadMeal(await saveMeal(Number(req.params.id), req.body)))));
router.delete('/meals/:id', wrap(async (req, res) => {
  await query('DELETE FROM meals WHERE id = $1', [Number(req.params.id)]);
  res.json({ ok: true });
}));

// 照片：前端已經壓縮過，直接存
router.post('/meals/:id/photos', express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '6mb' }), wrap(async (req, res) => {
  const mealId = Number(req.params.id);
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw httpError(400, '沒有收到照片');
  const { rows } = await query('SELECT count(*)::int AS n FROM meal_photos WHERE meal_id = $1', [mealId]);
  if (rows[0].n >= 6) throw httpError(400, '一餐最多 6 張照片');
  const r = await query(
    `INSERT INTO meal_photos (meal_id, position, content_type, data)
     SELECT $1, $2, $3, $4 WHERE EXISTS (SELECT 1 FROM meals WHERE id = $1) RETURNING id`,
    [mealId, rows[0].n, req.headers['content-type'], req.body]
  );
  if (!r.rows.length) throw httpError(404, '找不到這一餐');
  res.json({ id: r.rows[0].id });
}));

router.get('/photos/:id', wrap(async (req, res) => {
  const { rows } = await query('SELECT content_type, data FROM meal_photos WHERE id = $1', [Number(req.params.id)]);
  if (!rows.length) throw httpError(404, '找不到照片');
  res.setHeader('Content-Type', rows[0].content_type);
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.send(rows[0].data);
}));

router.delete('/photos/:id', wrap(async (req, res) => {
  await query('DELETE FROM meal_photos WHERE id = $1', [Number(req.params.id)]);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------
// 常吃清單
// ---------------------------------------------------------------------
const FOOD_COLS = `id, name, unit, has_state, raw_kcal, raw_protein, raw_carb, raw_fat,
  cooked_kcal, cooked_protein, cooked_carb, cooked_fat, last_amount, last_state, use_count, pinned`;
// 上一次吃這個食物、而且有熱量的那筆紀錄（超商這類固定份量的東西，直接照上次的熱量和營養帶入）
const LAST_ITEM = `(SELECT json_build_object('amount', i.amount, 'unit', i.unit, 'state', i.state, 'kcal', i.kcal,
     'protein', i.protein, 'carb', i.carb, 'fat', i.fat)
   FROM meal_items i JOIN meals m ON m.id = i.meal_id
   WHERE lower(i.name) = lower(foods.name) AND i.kcal IS NOT NULL
   ORDER BY m.eaten_at DESC, i.id DESC LIMIT 1) AS last`;

router.get('/foods', wrap(async (req, res) => {
  const q = String(req.query.q || '').trim();
  const limit = Math.min(Number(req.query.limit) || 8, 500);
  if (!q) {
    const { rows } = await query(
      `SELECT ${FOOD_COLS}, ${LAST_ITEM} FROM foods ORDER BY pinned DESC, use_count DESC, last_used_at DESC NULLS LAST, name LIMIT $1`,
      [limit]
    );
    return res.json(rows);
  }
  const like = q.replace(/[\\%_]/g, (m) => `\\${m}`);
  const { rows } = await query(
    `SELECT ${FOOD_COLS}, ${LAST_ITEM} FROM foods
      WHERE name ILIKE '%' || $1 || '%'
      ORDER BY (name ILIKE $1 || '%') DESC, pinned DESC, use_count DESC, name
      LIMIT $2`,
    [like, limit]
  );
  res.json(rows);
}));

router.post('/foods', wrap(async (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (!name) throw httpError(400, '請輸入名稱');
  const { rows } = await query(
    `INSERT INTO foods (name, unit, has_state, raw_kcal, raw_protein, raw_carb, raw_fat, cooked_kcal, cooked_protein, cooked_carb, cooked_fat, pinned)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING ${FOOD_COLS}`,
    [name, UNITS.includes(b.unit) ? b.unit : 'g', b.has_state !== false,
      num(b.raw_kcal), num(b.raw_protein), num(b.raw_carb), num(b.raw_fat),
      num(b.cooked_kcal), num(b.cooked_protein), num(b.cooked_carb), num(b.cooked_fat), Boolean(b.pinned)]
  );
  res.json(rows[0]);
}));

// 用名稱釘選／取消釘選（新增餐點時的「存常用」）
router.post('/foods/pin', wrap(async (req, res) => {
  const name = String((req.body || {}).name || '').trim();
  if (!name) throw httpError(400, '請輸入名稱');
  await query(
    `INSERT INTO foods (name, pinned) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET pinned = EXCLUDED.pinned`,
    [name, Boolean(req.body.pinned)]
  );
  res.json({ ok: true });
}));

router.put('/foods/:id', wrap(async (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (!name) throw httpError(400, '請輸入名稱');
  const { rows } = await query(
    `UPDATE foods SET name = $1, unit = $2, has_state = $3, raw_kcal = $4, raw_protein = $5, raw_carb = $6, raw_fat = $7,
       cooked_kcal = $8, cooked_protein = $9, cooked_carb = $10, cooked_fat = $11, pinned = $12
     WHERE id = $13 RETURNING ${FOOD_COLS}`,
    [name, UNITS.includes(b.unit) ? b.unit : 'g', b.has_state !== false,
      num(b.raw_kcal), num(b.raw_protein), num(b.raw_carb), num(b.raw_fat),
      num(b.cooked_kcal), num(b.cooked_protein), num(b.cooked_carb), num(b.cooked_fat), Boolean(b.pinned), Number(req.params.id)]
  );
  if (!rows.length) throw httpError(404, '找不到這個食物');
  res.json(rows[0]);
}));

router.delete('/foods/:id', wrap(async (req, res) => {
  await query('DELETE FROM foods WHERE id = $1', [Number(req.params.id)]);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------
// AI 計算
// ---------------------------------------------------------------------
router.post('/ai/estimate', wrap(async (req, res) => {
  const b = req.body || {};
  res.json(await estimate(cleanItems(b.items), { category: b.category, title: b.title }));
}));

// Apple Watch／健身 App 的運動截圖 → 運動資料（前端確認後再用 POST /workouts 存）
router.post('/ai/workout-image', express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '8mb' }), wrap(async (req, res) => {
  const today = isDate(req.query.today) ? req.query.today : new Date().toISOString().slice(0, 10);
  res.json(await readWorkoutImage(req.body, req.headers['content-type'], today));
}));

// 健康 App／Apple Watch 的睡眠截圖 → 就寢、起床、睡眠時數
router.post('/ai/sleep-image', express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '8mb' }), wrap(async (req, res) => {
  const today = isDate(req.query.today) ? req.query.today : new Date().toISOString().slice(0, 10);
  res.json(await readSleepImage(req.body, req.headers['content-type'], today));
}));

// ---------------------------------------------------------------------
// 一天的全部資料
// ---------------------------------------------------------------------
const WORKOUT_SUMMARY = `
  SELECT w.id, w.source, w.kind, w.name, to_char(w.start_at, 'YYYY-MM-DD') AS date, to_char(w.start_at, 'HH24:MI') AS time,
         CASE WHEN w.end_at IS NULL THEN NULL ELSE ROUND(EXTRACT(EPOCH FROM (w.end_at - w.start_at)) / 60)::int END AS minutes,
         w.kcal, w.avg_hr, w.max_hr, w.distance_km, w.note,
         s.id AS strong_id, s.name AS strong_name,
         (SELECT count(*)::int FROM strong_sets x WHERE x.session_id = s.id) AS sets,
         (SELECT count(DISTINCT exercise)::int FROM strong_sets x WHERE x.session_id = s.id) AS exercises,
         (SELECT COALESCE(SUM(weight_kg * reps), 0) FROM strong_sets x WHERE x.session_id = s.id AND x.set_label !~* '^w') AS volume
    FROM workouts w
    LEFT JOIN LATERAL (SELECT id, name FROM strong_sessions ss WHERE ss.workout_id = w.id ORDER BY started_at LIMIT 1) s ON TRUE`;

async function dayData(day) {
  const [settings, meals, water, weight, prevWeight, fastNow, fastDone, sleep, activity, workouts, meta, fastSpan] = await Promise.all([
    getSettings(),
    query(`${MEAL_SELECT} WHERE m.eaten_at::date = $1 ORDER BY m.eaten_at, m.id`, [day]),
    query(`SELECT id, to_char(logged_at, 'HH24:MI') AS time, ml FROM water_logs WHERE logged_at::date = $1 ORDER BY logged_at`, [day]),
    query('SELECT day, kg, source FROM weights WHERE day = $1', [day]),
    query('SELECT day, kg FROM weights WHERE day < $1 ORDER BY day DESC LIMIT 1', [day]),
    query(`SELECT id, start_at, end_at, target_hours FROM fasts WHERE end_at IS NULL ORDER BY start_at DESC LIMIT 1`),
    query(`SELECT id, start_at, end_at, target_hours FROM fasts WHERE end_at::date = $1 ORDER BY end_at - start_at DESC LIMIT 1`, [day]),
    query(`SELECT day, to_char(bed_at, 'HH24:MI') AS bed, to_char(wake_at, 'HH24:MI') AS wake, minutes, quality, source FROM sleeps WHERE day = $1`, [day]),
    query('SELECT day, steps, active_kcal, exercise_min, updated_at FROM daily_activity WHERE day = $1', [day]),
    query(`${WORKOUT_SUMMARY} WHERE w.hidden = FALSE AND w.start_at::date = $1 ORDER BY w.start_at`, [day]),
    query('SELECT training, share, goals, goal_custom FROM day_meta WHERE day = $1', [day]),
    // 跟這天有重疊的斷食（跨日的也算），畫一天 24 小時的時間軸用
    query(`SELECT id, start_at, end_at, target_hours FROM fasts
            WHERE start_at < ($1::date + 1) AND COALESCE(end_at, now()) > $1::date ORDER BY start_at`, [day]),
  ]);
  const m = meta.rows[0] || { training: null, share: {}, goals: null, goal_custom: null };
  // 訓練日：手動指定優先，沒指定就看這天有沒有運動
  const training = m.training === null ? workouts.rows.length > 0 : m.training;
  // 目標：這天自訂的 > 改設定前存下來的 > 現在的設定
  const sets = m.goals || goalSets(settings);
  const goals = m.goal_custom || (training ? sets.train : sets.rest);
  const totals = { kcal: 0, protein: 0, carb: 0, fat: 0 };
  for (const m of meals.rows) for (const k of Object.keys(totals)) totals[k] += m[k] || 0;
  for (const k of Object.keys(totals)) totals[k] = round1(totals[k]);
  const workoutKcal = workouts.rows.reduce((s, w) => s + (w.kcal || 0), 0);
  return {
    date: day,
    settings,
    meals: meals.rows,
    totals,
    water: { ml: water.rows.reduce((s, w) => s + w.ml, 0), logs: water.rows },
    weight: weight.rows[0] || null,
    prev_weight: prevWeight.rows[0] || null,
    fast: { active: fastNow.rows[0] || null, done: fastDone.rows[0] || null, span: fastSpan.rows },
    sleep: sleep.rows[0] || null,
    activity: activity.rows[0] || null,
    workouts: workouts.rows,
    workout_kcal: workoutKcal,
    training,
    training_auto: m.training === null,
    goals,
    goal_sets: sets,
    goals_custom: Boolean(m.goal_custom),
    goals_frozen: Boolean(m.goals),
    share: m.share || {},
  };
}

// ---------------------------------------------------------------------
// 早上的昨日總結（date = 量體重的那天早上，總結的是前一天）
// ---------------------------------------------------------------------
function shiftDay(day, n) {
  const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}
const prevDay = (day) => shiftDay(day, -1);
async function reviewContext(day) {
  const yday = prevDay(day);
  const [y, t, trend] = await Promise.all([
    dayData(yday),
    dayData(day),
    query(`SELECT to_char(day, 'YYYY-MM-DD') AS date, kg FROM weights WHERE day BETWEEN $1::date - 14 AND $1::date ORDER BY day`, [day]),
  ]);
  const s = y.settings;
  const lacking = y.meals.flatMap((m) => m.items).filter((it) => it.protein === null || it.protein === undefined).length;
  return {
    yday, y, t,
    ctx: {
      昨天日期: yday,
      今天日期: day,
      昨天是訓練日: y.training,
      昨天目標: y.goals,
      昨天實際攝取: y.totals,
      昨天各餐: y.meals.map((m) => ({
        餐別: m.category, 時間: m.time, 飽足感: m.fullness, kcal: m.kcal, 蛋白質: m.protein, 碳水: m.carb, 脂肪: m.fat,
        食物: m.items.map((it) => `${it.name} ${it.amount ?? ''}${it.unit}${it.state === 'raw' ? '（生）' : it.state === 'cooked' ? '（熟）' : ''}`),
      })),
      營養素缺資料的項目數: lacking,
      昨天飲水ml: y.water.ml, 飲水目標ml: s.water_goal,
      昨天運動: y.workouts.map((w) => ({ 名稱: w.name, 分鐘: w.minutes, 消耗kcal: w.kcal, 平均心率: w.avg_hr, 內容: w.note || null })),
      昨天步數: y.activity ? y.activity.steps : null, 步數目標: s.steps_goal,
      昨天斷食: y.fast.done ? { 開始: y.fast.done.start_at, 結束: y.fast.done.end_at, 目標小時: y.fast.done.target_hours } : null,
      昨晚睡眠: t.sleep ? (t.sleep.minutes === 0 ? '整晚沒睡（熬夜）' : { 入睡: t.sleep.bed, 起床: t.sleep.wake, 分鐘: t.sleep.minutes }) : null,
      前晚睡眠: y.sleep ? (y.sleep.minutes === 0 ? '整晚沒睡（熬夜）' : { 入睡: y.sleep.bed, 起床: y.sleep.wake, 分鐘: y.sleep.minutes }) : null,
      睡眠目標分鐘: s.sleep_goal_min,
      今天早上體重kg: t.weight ? Number(t.weight.kg) : null,
      最近14天體重: trend.rows.map((r) => ({ 日期: r.date, kg: Number(r.kg) })),
      目標體重kg: s.weight_goal,
      今天已記錄的運動: t.workouts.map((w) => w.name),
      今天是否手動設為訓練日: t.training_auto ? '未設定' : t.training,
      訓練日目標: { kcal: s.kcal_goal, protein: s.protein_goal, carb: s.carb_goal, fat: s.fat_goal },
      休息日目標: { kcal: s.rest_kcal_goal, protein: s.rest_protein_goal, carb: s.rest_carb_goal, fat: s.rest_fat_goal },
    },
  };
}
function reviewFacts(c) {
  const kgs = c.ctx.最近14天體重;
  // 7 天前（或最接近 7 天前）的體重，用來看一週變化
  const weekAgo = shiftDay(c.ctx.今天日期, -7);
  const before = kgs.filter((r) => r.日期 <= weekAgo);
  const first = before.length ? before[before.length - 1] : kgs.find((r) => r.日期 < c.ctx.今天日期);
  return {
    yday: c.yday,
    kcal: c.y.totals.kcal, goal_kcal: c.y.goals.kcal, protein: c.y.totals.protein, carb: c.y.totals.carb, fat: c.y.totals.fat,
    goals: c.y.goals, training: c.y.training,
    meals: c.y.meals.length, water: c.y.water.ml, water_goal: c.y.settings.water_goal,
    workouts: c.y.workouts.map((w) => ({ name: w.name, minutes: w.minutes, kcal: w.kcal })),
    steps: c.y.activity ? c.y.activity.steps : null,
    sleep_min: c.t.sleep ? c.t.sleep.minutes : null, sleep_goal: c.y.settings.sleep_goal_min,
    weight: c.ctx.今天早上體重kg, prev_weight: c.y.weight ? Number(c.y.weight.kg) : (c.t.prev_weight ? Number(c.t.prev_weight.kg) : null),
    trend: kgs, week_ago: first ? first.kg : null,
  };
}
router.get('/review/:date', wrap(async (req, res) => {
  const day = requireDate(req.params.date);
  const { rows } = await query(`SELECT data, created_at FROM food_reviews WHERE day = $1`, [day]);
  res.json(rows[0] ? { ...rows[0].data, created_at: rows[0].created_at } : null);
}));
router.post('/review/:date', wrap(async (req, res) => {
  const day = requireDate(req.params.date);
  const c = await reviewContext(day);
  if (!c.y.meals.length && !c.y.workouts.length && !c.t.weight) throw httpError(400, '昨天沒有飲食、運動紀錄，今天也還沒量體重，沒有東西可以總結');
  const ai = await dailyReview(c.ctx);
  const data = { ...ai, facts: reviewFacts(c) };
  const { rows } = await query(
    `INSERT INTO food_reviews (day, data) VALUES ($1, $2) ON CONFLICT (day) DO UPDATE SET data = EXCLUDED.data, created_at = now() RETURNING created_at`,
    [day, JSON.stringify(data)]
  );
  res.json({ ...data, created_at: rows[0].created_at });
}));

// 這天是不是訓練日（null = 自動）、分享勾選
router.put('/day/:date/meta', wrap(async (req, res) => {
  const day = requireDate(req.params.date);
  const b = req.body || {};
  const hasTraining = 'training' in b;
  const training = hasTraining && b.training !== null ? Boolean(b.training) : null;
  const share = b.share && typeof b.share === 'object' ? JSON.stringify(b.share) : null;
  // 這天自訂目標：傳 null 代表恢復成訓練日／休息日目標
  const hasCustom = 'goal_custom' in b;
  let custom = null;
  if (hasCustom && b.goal_custom) {
    custom = Object.fromEntries(GOAL_KEYS.map((k) => [k, Math.max(0, Math.round(num(b.goal_custom[k]) || 0))]));
    if (!custom.kcal) throw httpError(400, '請填熱量目標');
  }
  await query(
    `INSERT INTO day_meta (day, training, share, goal_custom) VALUES ($1, $2, COALESCE($3::jsonb, '{}'::jsonb), $5::jsonb)
     ON CONFLICT (day) DO UPDATE SET
       training = CASE WHEN $4 THEN EXCLUDED.training ELSE day_meta.training END,
       share = CASE WHEN $3::jsonb IS NULL THEN day_meta.share ELSE day_meta.share || $3::jsonb END,
       goal_custom = CASE WHEN $6 THEN EXCLUDED.goal_custom ELSE day_meta.goal_custom END`,
    [day, training, share, hasTraining, custom ? JSON.stringify(custom) : null, hasCustom]
  );
  res.json({ ok: true });
}));

router.get('/day/:date', wrap(async (req, res) => res.json(await dayData(requireDate(req.params.date)))));

// 一段日期的每天摘要（週列、月曆用）
router.get('/days', wrap(async (req, res) => {
  const from = requireDate(req.query.from);
  const to = requireDate(req.query.to);
  const { rows } = await query(
    `SELECT to_char(d, 'YYYY-MM-DD') AS date,
            (SELECT count(*)::int FROM meals m WHERE m.eaten_at::date = d::date) AS meals,
            (SELECT ROUND(COALESCE(SUM(m.kcal), 0))::int FROM meals m WHERE m.eaten_at::date = d::date) AS kcal,
            (SELECT kg FROM weights w WHERE w.day = d::date) AS kg,
            (SELECT count(*)::int FROM workouts w WHERE w.hidden = FALSE AND w.start_at::date = d::date) AS workouts
       FROM generate_series($1::date, $2::date, interval '1 day') AS d
      WHERE $2::date - $1::date <= 62
      ORDER BY d`,
    [from, to]
  );
  // 每天的熱量目標（月曆判斷有沒有超過用），規則和 dayData 一樣
  const [settings, metas] = await Promise.all([
    getSettings(),
    query(`SELECT to_char(day, 'YYYY-MM-DD') AS date, training, goals, goal_custom FROM day_meta WHERE day BETWEEN $1 AND $2`, [from, to]),
  ]);
  const byDay = Object.fromEntries(metas.rows.map((r) => [r.date, r]));
  const cur = goalSets(settings);
  for (const r of rows) {
    const mt = byDay[r.date] || {};
    const training = mt.training === null || mt.training === undefined ? r.workouts > 0 : mt.training;
    r.goal_kcal = mt.goal_custom ? mt.goal_custom.kcal : ((mt.goals || cur)[training ? 'train' : 'rest'] || {}).kcal;
  }
  res.json(rows);
}));

// ---------------------------------------------------------------------
// 飲水
// ---------------------------------------------------------------------
router.post('/water', wrap(async (req, res) => {
  const ml = Math.round(num(req.body.ml) || 0);
  if (ml <= 0 || ml > 5000) throw httpError(400, '水量不正確');
  const { date, time } = req.body;
  const at = isDate(date) ? `${date} ${isTime(time) ? time : '12:00'}` : null;
  const { rows } = await query(
    `INSERT INTO water_logs (logged_at, ml) VALUES (COALESCE($1::timestamptz, now()), $2) RETURNING id`,
    [at, ml]
  );
  res.json({ id: rows[0].id });
}));

// 直接設定這天的總飲水量（刪掉當天紀錄，改成一筆）
router.put('/water/day/:date', wrap(async (req, res) => {
  const day = requireDate(req.params.date);
  const ml = Math.round(num(req.body.ml) || 0);
  if (ml < 0 || ml > 10000) throw httpError(400, '水量不正確');
  await tx(async (c) => {
    await c.query('DELETE FROM water_logs WHERE logged_at::date = $1', [day]);
    if (ml > 0) await c.query(`INSERT INTO water_logs (logged_at, ml) VALUES (($1::date + time '12:00')::timestamptz, $2)`, [day, ml]);
  });
  res.json({ ok: true });
}));

router.delete('/water/:id', wrap(async (req, res) => {
  await query('DELETE FROM water_logs WHERE id = $1', [Number(req.params.id)]);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------
// 體重
// ---------------------------------------------------------------------
router.get('/weights', wrap(async (req, res) => {
  const to = isDate(req.query.to) ? req.query.to : null;
  const days = Math.min(Number(req.query.days) || 30, 400);
  const { rows } = await query(
    `SELECT day, kg FROM weights
      WHERE day <= COALESCE($1::date, current_date) AND day > COALESCE($1::date, current_date) - $2::int
      ORDER BY day`,
    [to, days]
  );
  res.json(rows);
}));

router.put('/weights/:day', wrap(async (req, res) => {
  const day = requireDate(req.params.day);
  const kg = num(req.body.kg);
  if (!kg || kg < 20 || kg > 300) throw httpError(400, '體重不正確');
  await query(
    `INSERT INTO weights (day, kg, source) VALUES ($1, $2, 'manual')
     ON CONFLICT (day) DO UPDATE SET kg = EXCLUDED.kg, source = 'manual'`,
    [day, kg]
  );
  res.json({ ok: true });
}));

router.delete('/sleeps/:day', wrap(async (req, res) => {
  await query('DELETE FROM sleeps WHERE day = $1', [requireDate(req.params.day)]);
  res.json({ ok: true });
}));

router.delete('/weights/:day', wrap(async (req, res) => {
  await query('DELETE FROM weights WHERE day = $1', [requireDate(req.params.day)]);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------
// 斷食
// ---------------------------------------------------------------------
router.get('/fasts', wrap(async (req, res) => {
  const { rows } = await query(
    `SELECT id, start_at, end_at, target_hours,
            ROUND(EXTRACT(EPOCH FROM (COALESCE(end_at, now()) - start_at)) / 60)::int AS minutes
       FROM fasts ORDER BY start_at DESC LIMIT $1`,
    [Math.min(Number(req.query.limit) || 14, 100)]
  );
  res.json(rows);
}));

router.post('/fasts/start', wrap(async (req, res) => {
  const active = await query('SELECT id FROM fasts WHERE end_at IS NULL');
  if (active.rows.length) throw httpError(409, '已經在斷食中了');
  const target = Math.round(num(req.body.target_hours) || (await getSettings()).fast_hours);
  const at = req.body.at ? new Date(req.body.at) : new Date();
  if (Number.isNaN(at.getTime())) throw httpError(400, '時間不正確');
  const { rows } = await query('INSERT INTO fasts (start_at, target_hours) VALUES ($1, $2) RETURNING id', [at, target]);
  res.json({ id: rows[0].id });
}));

router.post('/fasts/:id/stop', wrap(async (req, res) => {
  const at = req.body.at ? new Date(req.body.at) : new Date();
  if (Number.isNaN(at.getTime())) throw httpError(400, '時間不正確');
  const { rows } = await query(
    'UPDATE fasts SET end_at = $1 WHERE id = $2 AND end_at IS NULL AND start_at < $1 RETURNING id',
    [at, Number(req.params.id)]
  );
  if (!rows.length) throw httpError(400, '結束時間要晚於開始時間');
  res.json({ ok: true });
}));

router.put('/fasts/:id', wrap(async (req, res) => {
  const start = new Date(req.body.start_at);
  const end = req.body.end_at ? new Date(req.body.end_at) : null;
  if (Number.isNaN(start.getTime()) || (end && (Number.isNaN(end.getTime()) || end <= start))) throw httpError(400, '時間不正確');
  await query('UPDATE fasts SET start_at = $1, end_at = $2, target_hours = COALESCE($3, target_hours) WHERE id = $4',
    [start, end, num(req.body.target_hours), Number(req.params.id)]);
  res.json({ ok: true });
}));

router.delete('/fasts/:id', wrap(async (req, res) => {
  await query('DELETE FROM fasts WHERE id = $1', [Number(req.params.id)]);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------
// 睡眠（day = 起床那天；就寢時間比起床晚就當作前一天晚上）
// ---------------------------------------------------------------------
router.get('/sleeps', wrap(async (req, res) => {
  const to = isDate(req.query.to) ? req.query.to : null;
  const days = Math.min(Number(req.query.days) || 7, 120);
  const { rows } = await query(
    `SELECT day, minutes, quality FROM sleeps
      WHERE day <= COALESCE($1::date, current_date) AND day > COALESCE($1::date, current_date) - $2::int ORDER BY day`,
    [to, days]
  );
  res.json(rows);
}));

router.put('/sleeps/:day', wrap(async (req, res) => {
  const day = requireDate(req.params.day);
  // 整晚沒睡（熬夜）：記成 0 分鐘，清掉入睡／起床時間
  if (req.body.no_sleep === true) {
    await query(
      `INSERT INTO sleeps (day, bed_at, wake_at, minutes, quality, source) VALUES ($1, NULL, NULL, 0, NULL, 'manual')
       ON CONFLICT (day) DO UPDATE SET bed_at = NULL, wake_at = NULL, minutes = 0, quality = NULL, source = 'manual'`,
      [day]
    );
    return res.json({ ok: true });
  }
  const { bed, wake } = req.body;
  const quality = num(req.body.quality);
  let bedAt = null; let wakeAt = null; let minutes = num(req.body.minutes);
  if (isTime(bed) && isTime(wake)) {
    wakeAt = `${day} ${wake}`;
    const bedDay = bed > wake ? (await query(`SELECT to_char($1::date - 1, 'YYYY-MM-DD') AS d`, [day])).rows[0].d : day;
    bedAt = `${bedDay} ${bed}`;
    const r = await query('SELECT ROUND(EXTRACT(EPOCH FROM ($2::timestamptz - $1::timestamptz)) / 60)::int AS m', [bedAt, wakeAt]);
    minutes = r.rows[0].m;
  }
  await query(
    `INSERT INTO sleeps (day, bed_at, wake_at, minutes, quality, source) VALUES ($1, $2::timestamptz, $3::timestamptz, $4, $5, 'manual')
     ON CONFLICT (day) DO UPDATE SET
       bed_at = COALESCE(EXCLUDED.bed_at, sleeps.bed_at), wake_at = COALESCE(EXCLUDED.wake_at, sleeps.wake_at),
       minutes = COALESCE(EXCLUDED.minutes, sleeps.minutes), quality = COALESCE(EXCLUDED.quality, sleeps.quality),
       source = CASE WHEN EXCLUDED.bed_at IS NULL THEN sleeps.source ELSE 'manual' END`,
    [day, bedAt, wakeAt, minutes, quality]
  );
  res.json({ ok: true });
}));

// 手動補步數
router.put('/activity/:day', wrap(async (req, res) => {
  const day = requireDate(req.params.day);
  await query(
    `INSERT INTO daily_activity (day, steps, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (day) DO UPDATE SET steps = EXCLUDED.steps, updated_at = now()`,
    [day, Math.round(num(req.body.steps) || 0)]
  );
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------
// 運動
// ---------------------------------------------------------------------
router.get('/workouts/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await query(`${WORKOUT_SUMMARY} WHERE w.id = $1`, [id]);
  if (!rows.length) throw httpError(404, '找不到這筆運動');
  const w = rows[0];
  const out = { ...w, strong: null };
  if (w.strong_id) {
    const s = (await query(
      `SELECT id, name, started_at, duration_min, note, to_char(imported_at, 'MM/DD') AS imported FROM strong_sessions WHERE id = $1`,
      [w.strong_id]
    )).rows[0];
    const sets = (await query(
      `SELECT exercise, set_label, set_index, weight_kg, reps, distance_km, seconds, rpe, note
         FROM strong_sets WHERE session_id = $1 ORDER BY id`,
      [s.id]
    )).rows;
    const order = [];
    const groups = new Map();
    for (const set of sets) {
      if (!groups.has(set.exercise)) { groups.set(set.exercise, []); order.push(set.exercise); }
      groups.get(set.exercise).push(set);
    }
    const exercises = [];
    for (const name of order) {
      const list = groups.get(name);
      const work = list.filter((x) => !/^w/i.test(x.set_label));
      const volume = work.reduce((t, x) => t + (x.weight_kg || 0) * (x.reps || 0), 0);
      const maxW = work.reduce((m, x) => Math.max(m, x.weight_kg || 0), 0);
      const prev = (await query(
        `SELECT MAX(x.weight_kg) AS max_kg FROM strong_sets x JOIN strong_sessions ss ON ss.id = x.session_id
          WHERE x.exercise = $1 AND ss.started_at < $2 AND x.set_label !~* '^w'`,
        [name, s.started_at]
      )).rows[0];
      const last = (await query(
        `SELECT x.weight_kg, x.reps FROM strong_sets x JOIN strong_sessions ss ON ss.id = x.session_id
          WHERE x.exercise = $1 AND ss.started_at < $2 AND x.set_label !~* '^w'
          ORDER BY ss.started_at DESC, x.weight_kg DESC NULLS LAST, x.reps DESC NULLS LAST LIMIT 1`,
        [name, s.started_at]
      )).rows[0];
      const isPr = prev.max_kg !== null && maxW > prev.max_kg;
      exercises.push({
        name,
        volume: Math.round(volume),
        last: last || null,
        pr: isPr ? { kg: maxW, prev_kg: prev.max_kg } : null,
        sets: list.map((x) => ({ ...x, pr: isPr && !/^w/i.test(x.set_label) && x.weight_kg === maxW })),
      });
    }
    out.strong = { ...s, exercises };
  }
  res.json(out);
}));

function workoutFields(b) {
  const date = requireDate(b.date);
  const time = isTime(b.time) ? b.time : '18:00';
  const minutes = Math.max(1, Math.round(num(b.minutes) || 30));
  const name = String(b.name || '').trim() || '運動';
  const kind = ['strength', 'walk', 'run', 'cycle', 'yoga', 'other'].includes(b.kind) ? b.kind : 'other';
  const int = (v) => (num(v) === null ? null : Math.round(num(v)));
  return [kind, name, `${date} ${time}`, minutes, int(b.kcal), String(b.note || '').trim() || null,
    int(b.avg_hr), int(b.max_hr), num(b.distance_km)];
}

router.post('/workouts', wrap(async (req, res) => {
  const f = workoutFields(req.body || {});
  const { rows } = await query(
    `INSERT INTO workouts (source, kind, name, start_at, end_at, kcal, note, avg_hr, max_hr, distance_km)
     VALUES ('manual', $1, $2, $3::timestamptz, $3::timestamptz + ($4 || ' minutes')::interval, $5, $6, $7, $8, $9) RETURNING id`,
    f
  );
  await matchStrong();
  res.json({ id: rows[0].id });
}));

router.put('/workouts/:id', wrap(async (req, res) => {
  const f = workoutFields(req.body || {});
  await query(
    `UPDATE workouts SET kind = $1, name = $2, start_at = $3::timestamptz, end_at = $3::timestamptz + ($4 || ' minutes')::interval,
       kcal = $5, note = $6, avg_hr = $7, max_hr = $8, distance_km = $9 WHERE id = $10 AND source = 'manual'`,
    [...f, Number(req.params.id)]
  );
  res.json({ ok: true });
}));

// Apple 健康的紀錄刪了下次同步又會回來，所以只隱藏
router.delete('/workouts/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  await query(`UPDATE workouts SET hidden = TRUE WHERE id = $1 AND source = 'apple_health'`, [id]);
  await query(`DELETE FROM strong_sessions WHERE workout_id = $1 AND EXISTS (SELECT 1 FROM workouts WHERE id = $1 AND source = 'strong')`, [id]);
  await query(`DELETE FROM workouts WHERE id = $1 AND source <> 'apple_health'`, [id]);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------
// 資料來源：同步狀態、Strong 匯入
// ---------------------------------------------------------------------
router.get('/sources', wrap(async (req, res) => {
  const [logs, sessions, strongStats] = await Promise.all([
    query(`SELECT id, received_at, summary, error FROM health_sync_log ORDER BY id DESC LIMIT 5`),
    query(
      `SELECT s.id, s.name, s.started_at, s.duration_min, w.id AS workout_id, w.source AS workout_source, w.name AS workout_name,
              to_char(w.start_at, 'HH24:MI') AS w_start, to_char(w.end_at, 'HH24:MI') AS w_end
         FROM strong_sessions s LEFT JOIN workouts w ON w.id = s.workout_id
        ORDER BY s.started_at DESC LIMIT 8`
    ),
    query(`SELECT count(*)::int AS sessions, MAX(imported_at) AS last_import FROM strong_sessions`),
  ]);
  res.json({
    token_set: Boolean(process.env.FOOD_SYNC_TOKEN),
    ai_set: Boolean(process.env.GEMINI_API_KEY),
    logs: logs.rows,
    strong: { ...strongStats.rows[0], recent: sessions.rows },
  });
}));

router.post('/strong/import', express.text({ type: '*/*', limit: '20mb' }), wrap(async (req, res) => {
  res.json(await importStrong(typeof req.body === 'string' ? req.body : ''));
}));

router.post('/strong/rematch', wrap(async (req, res) => res.json(await matchStrong())));

// ---------------------------------------------------------------------
// 匯出全部資料（JSON，不含照片本體）
// ---------------------------------------------------------------------
router.get('/export', wrap(async (req, res) => {
  const tables = ['food_settings', 'foods', 'meals', 'meal_items', 'water_logs', 'weights', 'fasts', 'sleeps',
    'daily_activity', 'workouts', 'strong_sessions', 'strong_sets'];
  const out = { exported_at: new Date().toISOString() };
  for (const t of tables) out[t] = (await query(`SELECT * FROM ${t} ORDER BY 1`)).rows;
  out.meal_photos = (await query('SELECT id, meal_id, position, content_type, created_at FROM meal_photos ORDER BY id')).rows;
  res.setHeader('Content-Disposition', `attachment; filename="food-export-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json(out);
}));

router.get('/meta', (req, res) => res.json({ categories: CATEGORIES, units: UNITS }));

module.exports = { router };
