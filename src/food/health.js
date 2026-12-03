// 接收 Health Auto Export（iPhone App）推送的 Apple 健康資料
// POST /api/food/health/sync，用 FOOD_SYNC_TOKEN 驗證（不需要登入 cookie）
const crypto = require('crypto');
const express = require('express');
const { query, tx, TZ } = require('./db');
const { wrap, httpError, getSettings } = require('./util');
const { matchStrong } = require('./strong');

const router = express.Router();

function tokenOk(req) {
  const expected = process.env.FOOD_SYNC_TOKEN;
  if (!expected) throw httpError(503, '還沒設定 FOOD_SYNC_TOKEN');
  const auth = req.headers.authorization || '';
  const given = auth.replace(/^Bearer\s+/i, '') || req.headers['x-api-key'] || req.query.token || '';
  const a = crypto.createHash('sha256').update(String(given)).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

// 「2026-11-27 18:30:00 +0800」→ Date
function parseDate(s) {
  if (!s) return null;
  if (s instanceof Date) return s;
  const v = String(s).trim();
  const m = v.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?\s*([+-]\d{2}):?(\d{2})$/);
  const d = m ? new Date(`${m[1]}T${m[2].length === 5 ? `${m[2]}:00` : m[2]}${m[3]}:${m[4]}`) : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
function localDay(d) {
  return dayFmt.format(d); // en-CA → YYYY-MM-DD
}

// 數值欄位可能是 {qty, units}、純數字，或陣列
function qty(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return v;
  if (Array.isArray(v)) return v.reduce((s, x) => s + (qty(x) || 0), 0) || null;
  if (typeof v === 'object' && 'qty' in v) return Number(v.qty);
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function units(v) {
  return v && typeof v === 'object' && !Array.isArray(v) ? String(v.units || '').toLowerCase() : '';
}
function toKcal(v) {
  const q = qty(v);
  if (q === null) return null;
  return units(v) === 'kj' ? q / 4.184 : q;
}
function toKm(v) {
  const q = qty(v);
  if (q === null) return null;
  const u = units(v);
  if (u === 'mi') return q * 1.609344;
  if (u === 'm') return q / 1000;
  return q;
}

const NAME_MAP = [
  [/traditional strength/i, '傳統肌力訓練', 'strength'],
  [/functional strength/i, '功能性肌力訓練', 'strength'],
  [/core/i, '核心訓練', 'strength'],
  [/strength|肌力/i, '肌力訓練', 'strength'],
  [/outdoor walk/i, '戶外步行', 'walk'],
  [/indoor walk/i, '室內步行', 'walk'],
  [/walk|步行|健走/i, '步行', 'walk'],
  [/outdoor run/i, '戶外跑步', 'run'],
  [/indoor run/i, '室內跑步', 'run'],
  [/run|跑/i, '跑步', 'run'],
  [/outdoor cycl/i, '戶外騎車', 'cycle'],
  [/indoor cycl/i, '室內騎車', 'cycle'],
  [/cycl|騎/i, '騎車', 'cycle'],
  [/yoga|瑜/i, '瑜伽', 'yoga'],
  [/pilates|皮拉提斯/i, '皮拉提斯', 'yoga'],
  [/hiit|high intensity|高強度/i, '高強度間歇', 'other'],
  [/elliptical|滑步/i, '滑步機', 'other'],
  [/stair|樓梯/i, '爬樓梯', 'other'],
  [/swim|游泳/i, '游泳', 'other'],
  [/hik|登山|健行/i, '健行', 'walk'],
];
function nameAndKind(name) {
  const n = String(name || '');
  for (const [re, zh, kind] of NAME_MAP) if (re.test(n)) return { name: /[一-鿿]/.test(n) ? n : zh, kind };
  return { name: n || '運動', kind: 'other' };
}

// ---------------------------------------------------------------------
async function ingest(body) {
  const settings = await getSettings();
  const types = settings.sync_types;
  const payload = (body && body.data) || body || {};
  const metrics = Array.isArray(payload.metrics) ? payload.metrics : [];
  const workouts = Array.isArray(payload.workouts) ? payload.workouts : [];
  const summary = { metrics: metrics.map((m) => `${m.name}(${(m.data || []).length})`), workouts: workouts.length, saved: {} };
  const bump = (k, n = 1) => { summary.saved[k] = (summary.saved[k] || 0) + n; };

  await tx(async (c) => {
    // 每天的步數／活動消耗／運動分鐘：同一天收到的資料加總後覆蓋
    const daily = new Map();
    const addDaily = (day, field, value) => {
      if (value === null || !Number.isFinite(value)) return;
      if (!daily.has(day)) daily.set(day, {});
      const d = daily.get(day);
      d[field] = (d[field] || 0) + value;
    };

    for (const m of metrics) {
      const name = String(m.name || '').toLowerCase();
      const data = Array.isArray(m.data) ? m.data : [];
      const mUnits = String(m.units || '').toLowerCase();
      if (types.activity && name === 'step_count') {
        for (const p of data) { const d = parseDate(p.date); if (d) addDaily(localDay(d), 'steps', qty(p.qty ?? p)); }
      } else if (types.activity && (name === 'active_energy' || name === 'active_energy_burned')) {
        for (const p of data) {
          const d = parseDate(p.date);
          const q = qty(p.qty ?? p);
          if (d && q !== null) addDaily(localDay(d), 'active_kcal', mUnits === 'kj' ? q / 4.184 : q);
        }
      } else if (types.activity && (name === 'apple_exercise_time' || name === 'exercise_time')) {
        for (const p of data) { const d = parseDate(p.date); if (d) addDaily(localDay(d), 'exercise_min', qty(p.qty ?? p)); }
      } else if (types.sleep && name === 'sleep_analysis') {
        for (const p of data) {
          const bed = parseDate(p.sleepStart || p.inBedStart || p.startDate);
          const wake = parseDate(p.sleepEnd || p.inBedEnd || p.endDate);
          const hours = Number(p.totalSleep ?? p.asleep ?? p.qty ?? NaN);
          const minutes = Number.isFinite(hours) && hours > 0
            ? Math.round(hours * 60)
            : (bed && wake ? Math.round((wake - bed) / 60000) : null);
          const dayDate = wake || parseDate(p.date);
          if (!dayDate || !minutes) continue;
          await c.query(
            `INSERT INTO sleeps (day, bed_at, wake_at, minutes, source) VALUES ($1, $2, $3, $4, 'apple_health')
             ON CONFLICT (day) DO UPDATE SET bed_at = EXCLUDED.bed_at, wake_at = EXCLUDED.wake_at, minutes = EXCLUDED.minutes
             WHERE sleeps.source <> 'manual' OR sleeps.minutes IS NULL`,
            [localDay(dayDate), bed, wake, minutes]
          );
          bump('sleep');
        }
      } else if (types.weight && (name === 'weight_body_mass' || name === 'body_mass')) {
        for (const p of data) {
          const d = parseDate(p.date);
          let kg = qty(p.qty ?? p);
          if (!d || kg === null) continue;
          if (mUnits === 'lb' || mUnits === 'lbs') kg *= 0.45359237;
          await c.query(
            `INSERT INTO weights (day, kg, source) VALUES ($1, $2, 'apple_health')
             ON CONFLICT (day) DO UPDATE SET kg = EXCLUDED.kg WHERE weights.source <> 'manual'`,
            [localDay(d), Math.round(kg * 100) / 100]
          );
          bump('weight');
        }
      }
    }

    for (const [day, d] of daily) {
      await c.query(
        `INSERT INTO daily_activity (day, steps, active_kcal, exercise_min, updated_at) VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (day) DO UPDATE SET
           steps = COALESCE(EXCLUDED.steps, daily_activity.steps),
           active_kcal = COALESCE(EXCLUDED.active_kcal, daily_activity.active_kcal),
           exercise_min = COALESCE(EXCLUDED.exercise_min, daily_activity.exercise_min),
           updated_at = now()`,
        [day,
          d.steps === undefined ? null : Math.round(d.steps),
          d.active_kcal === undefined ? null : Math.round(d.active_kcal),
          d.exercise_min === undefined ? null : Math.round(d.exercise_min)]
      );
      bump('activity_days');
    }

    if (types.workouts) {
      for (const w of workouts) {
        const start = parseDate(w.start || w.startDate);
        if (!start) continue;
        const end = parseDate(w.end || w.endDate) || (w.duration ? new Date(start.getTime() + Number(w.duration) * 1000) : null);
        const { name, kind } = nameAndKind(w.name || w.workoutActivityType);
        const kcal = toKcal(w.activeEnergyBurned ?? w.activeEnergy ?? w.totalEnergy);
        const hr = w.heartRate || {};
        const avgHr = qty(w.avgHeartRate ?? (hr.avg !== undefined ? hr.avg : null));
        const maxHr = qty(w.maxHeartRate ?? (hr.max !== undefined ? hr.max : null));
        const dist = toKm(w.distance);
        const externalId = String(w.id || `${start.toISOString()}|${w.name || ''}`);
        await c.query(
          `INSERT INTO workouts (source, external_id, kind, name, start_at, end_at, kcal, avg_hr, max_hr, distance_km)
           VALUES ('apple_health', $1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (external_id) DO UPDATE SET kind = EXCLUDED.kind, name = EXCLUDED.name, start_at = EXCLUDED.start_at,
             end_at = EXCLUDED.end_at, kcal = EXCLUDED.kcal, avg_hr = EXCLUDED.avg_hr, max_hr = EXCLUDED.max_hr,
             distance_km = EXCLUDED.distance_km`,
          [externalId, kind, name, start, end,
            kcal === null ? null : Math.round(kcal),
            avgHr === null ? null : Math.round(avgHr),
            maxHr === null ? null : Math.round(maxHr),
            dist === null ? null : Math.round(dist * 100) / 100]
        );
        bump('workouts');
      }
    }
  });

  if (types.workouts && workouts.length) {
    await dedupeHealthWorkouts();
    summary.strong = await matchStrong();
  }
  return summary;
}

// Watch 和 Strong 同時記錄時，健康裡會有兩筆重疊的肌力訓練：留有心率、消耗較多的那筆，其他隱藏
async function dedupeHealthWorkouts() {
  const settings = await getSettings();
  const ratio = Number(settings.merge_overlap) || 0.5;
  const { rows } = await query(
    `SELECT id, kind, start_at, COALESCE(end_at, start_at + interval '1 hour') AS end_at, kcal, avg_hr
       FROM workouts WHERE source = 'apple_health' AND start_at > now() - interval '60 days'
      ORDER BY start_at`
  );
  const hide = new Map(); // 被隱藏的 id → 保留的 id
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i]; const b = rows[j];
      if (new Date(b.start_at) >= new Date(a.end_at)) break;
      if (a.kind !== b.kind) continue;
      const overlap = Math.min(new Date(a.end_at), new Date(b.end_at)) - Math.max(new Date(a.start_at), new Date(b.start_at));
      const shorter = Math.min(new Date(a.end_at) - new Date(a.start_at), new Date(b.end_at) - new Date(b.start_at));
      if (shorter <= 0 || overlap / shorter < ratio) continue;
      const score = (w) => (w.avg_hr ? 100000 : 0) + (w.kcal || 0);
      if (score(a) >= score(b)) hide.set(b.id, a.id); else hide.set(a.id, b.id);
    }
  }
  for (const [hiddenId, keptId] of hide) {
    await query('UPDATE workouts SET hidden = TRUE WHERE id = $1', [hiddenId]);
    // 原本對到被隱藏那筆的 Strong 菜單，改掛到保留的那筆
    await query('UPDATE strong_sessions SET workout_id = $1 WHERE workout_id = $2', [keptId, hiddenId]);
  }
}

router.post('/sync', wrap(async (req, res) => {
  if (!tokenOk(req)) throw httpError(401, '同步金鑰不正確');
  let summary;
  try {
    summary = await ingest(req.body);
  } catch (err) {
    await query('INSERT INTO health_sync_log (summary, error) VALUES ($1, $2)', [JSON.stringify({}), err.message]).catch(() => {});
    throw err;
  }
  await query('INSERT INTO health_sync_log (summary) VALUES ($1)', [JSON.stringify(summary)]);
  await query(`DELETE FROM health_sync_log WHERE id NOT IN (SELECT id FROM health_sync_log ORDER BY id DESC LIMIT 30)`);
  res.json({ ok: true, ...summary });
}));

module.exports = { router, ingest, parseDate, localDay, dedupeHealthWorkouts };
