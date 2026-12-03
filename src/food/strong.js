// Strong CSV 匯入，以及 Strong 訓練和 Apple 健康訓練的對應（合併）
const { query, tx } = require('./db');
const { httpError, getSettings } = require('./util');

// ---------------------------------------------------------------------
// CSV 解析（支援引號、逗號或分號分隔）
// ---------------------------------------------------------------------
function parseCsv(text) {
  const clean = String(text || '').replace(/^﻿/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] || '';
  const delim = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (inQuotes) {
      if (c === '"') {
        if (clean[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === delim) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && clean[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== '')) rows.push(row);
  return rows;
}

// Strong 匯出的欄位名稱（英文版為主，也接受幾個可能的中文名稱）
const HEADERS = {
  date: ['date', '日期'],
  workout: ['workout name', '訓練名稱', '訓練'],
  duration: ['duration', '時長', '持續時間'],
  exercise: ['exercise name', '動作名稱', '動作', '運動名稱'],
  set: ['set order', '組序', '組'],
  weight: ['weight', '重量'],
  reps: ['reps', '次數'],
  distance: ['distance', '距離'],
  seconds: ['seconds', '秒', '秒數'],
  notes: ['notes', '備註'],
  workoutNotes: ['workout notes', '訓練備註'],
  rpe: ['rpe'],
};

function mapHeaders(headerRow) {
  const lower = headerRow.map((h) => h.trim().toLowerCase());
  const idx = {};
  for (const [key, names] of Object.entries(HEADERS)) {
    idx[key] = lower.findIndex((h) => names.includes(h));
  }
  return idx;
}

// 「1h 2m」「52m」「45s」「3600」「00:52:00」→ 分鐘
function parseDuration(s) {
  const v = String(s || '').trim();
  if (!v) return null;
  if (/^\d+$/.test(v)) return Math.round(Number(v) / 60);
  const hms = v.match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
  if (hms) return Number(hms[1]) * 60 + Number(hms[2]) + Math.round(Number(hms[3] || 0) / 60);
  let min = 0;
  const h = v.match(/(\d+)\s*h/i); if (h) min += Number(h[1]) * 60;
  const m = v.match(/(\d+)\s*m(?!s)/i); if (m) min += Number(m[1]);
  const sec = v.match(/(\d+)\s*s/i); if (sec) min += Math.round(Number(sec[1]) / 60);
  return min || null;
}

function toNum(s) {
  const v = String(s ?? '').trim().replace(',', '.');
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseStrongCsv(text, unit) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw httpError(400, '檔案是空的，或不是 Strong 匯出的 CSV');
  const idx = mapHeaders(rows[0]);
  const missing = ['date', 'workout', 'exercise', 'set'].filter((k) => idx[k] < 0);
  if (missing.length) {
    throw httpError(400, `找不到必要的欄位（${missing.join('、')}）。這個檔案的欄位是：${rows[0].join('、')}`);
  }
  const lbToKg = unit === 'lb' ? 0.45359237 : 1;
  const sessions = new Map();
  for (const r of rows.slice(1)) {
    const date = (r[idx.date] || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}/.test(date)) continue;
    const key = date.slice(0, 19);
    if (!sessions.has(key)) {
      sessions.set(key, {
        startedAt: key,
        name: (r[idx.workout] || '').trim() || '重訓',
        durationMin: idx.duration >= 0 ? parseDuration(r[idx.duration]) : null,
        note: idx.workoutNotes >= 0 ? (r[idx.workoutNotes] || '').trim() || null : null,
        sets: [],
        counters: new Map(),
      });
    }
    const s = sessions.get(key);
    const exercise = (r[idx.exercise] || '').trim();
    if (!exercise) continue;
    const n = (s.counters.get(exercise) || 0) + 1;
    s.counters.set(exercise, n);
    const weight = idx.weight >= 0 ? toNum(r[idx.weight]) : null;
    s.sets.push({
      exercise,
      setLabel: (r[idx.set] || String(n)).trim() || String(n),
      setIndex: n,
      weightKg: weight === null ? null : Math.round(weight * lbToKg * 100) / 100,
      reps: idx.reps >= 0 ? toNum(r[idx.reps]) : null,
      distanceKm: idx.distance >= 0 ? toNum(r[idx.distance]) : null,
      seconds: idx.seconds >= 0 ? toNum(r[idx.seconds]) : null,
      rpe: idx.rpe >= 0 ? toNum(r[idx.rpe]) : null,
      note: idx.notes >= 0 ? (r[idx.notes] || '').trim() || null : null,
    });
  }
  return [...sessions.values()];
}

// ---------------------------------------------------------------------
// 匯入：同一個開始時間視為同一次訓練，重複匯入只會更新，不會多出一份
// ---------------------------------------------------------------------
async function importStrong(text) {
  const settings = await getSettings();
  const sessions = parseStrongCsv(text, settings.strong_unit);
  if (!sessions.length) throw httpError(400, '檔案裡沒有找到任何訓練');
  const result = { sessions_new: 0, sessions_updated: 0, sets_new: 0, sets_existing: 0 };
  await tx(async (c) => {
    for (const s of sessions) {
      const { rows } = await c.query(
        `INSERT INTO strong_sessions (started_at, name, duration_min, note)
         VALUES ($1::timestamptz, $2, $3, $4)
         ON CONFLICT (started_at) DO UPDATE SET name = EXCLUDED.name, duration_min = EXCLUDED.duration_min, note = EXCLUDED.note
         RETURNING id, (xmax = 0) AS inserted`,
        [s.startedAt, s.name, s.durationMin, s.note]
      );
      const sid = rows[0].id;
      if (rows[0].inserted) result.sessions_new++; else result.sessions_updated++;
      for (const set of s.sets) {
        const r = await c.query(
          `INSERT INTO strong_sets (session_id, exercise, set_label, set_index, weight_kg, reps, distance_km, seconds, rpe, note)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           ON CONFLICT (session_id, exercise, set_index) DO UPDATE SET
             set_label = EXCLUDED.set_label, weight_kg = EXCLUDED.weight_kg, reps = EXCLUDED.reps,
             distance_km = EXCLUDED.distance_km, seconds = EXCLUDED.seconds, rpe = EXCLUDED.rpe, note = EXCLUDED.note
           RETURNING (xmax = 0) AS inserted`,
          [sid, set.exercise, set.setLabel, set.setIndex, set.weightKg, set.reps, set.distanceKm, set.seconds, set.rpe, set.note]
        );
        if (r.rows[0].inserted) result.sets_new++; else result.sets_existing++;
      }
    }
  });
  const matched = await matchStrong();
  return { ...result, ...matched };
}

// ---------------------------------------------------------------------
// 對應：Strong 的訓練時間和 Apple 健康／手動的訓練重疊夠多，就算同一筆
// 對不到的 Strong 訓練會自己建一筆運動（source = strong），之後健康資料進來會再對一次
// ---------------------------------------------------------------------
async function matchStrong() {
  const settings = await getSettings();
  const ratio = Number(settings.merge_overlap) || 0.5;
  const { rows: sessions } = await query(
    `SELECT s.id, s.started_at, s.name, COALESCE(s.duration_min, 60) AS duration_min, s.workout_id, w.source AS workout_source
       FROM strong_sessions s LEFT JOIN workouts w ON w.id = s.workout_id
      WHERE s.workout_id IS NULL OR w.source = 'strong'`
  );
  let matched = 0;
  let unmatched = 0;
  for (const s of sessions) {
    const start = new Date(s.started_at);
    const end = new Date(start.getTime() + s.duration_min * 60000);
    const { rows: cands } = await query(
      `SELECT id, start_at, COALESCE(end_at, start_at + interval '1 hour') AS end_at
         FROM workouts
        WHERE source <> 'strong' AND hidden = FALSE
          AND start_at < $2 AND COALESCE(end_at, start_at + interval '1 hour') > $1`,
      [start, end]
    );
    let best = null;
    for (const w of cands) {
      const ws = new Date(w.start_at).getTime();
      const we = new Date(w.end_at).getTime();
      const overlap = Math.min(end.getTime(), we) - Math.max(start.getTime(), ws);
      const shorter = Math.min(end - start, we - ws);
      const r = shorter > 0 ? overlap / shorter : 0;
      if (r >= ratio && (!best || r > best.r)) best = { id: w.id, r };
    }
    if (best) {
      const oldId = s.workout_source === 'strong' ? s.workout_id : null;
      await query('UPDATE strong_sessions SET workout_id = $1 WHERE id = $2', [best.id, s.id]);
      if (oldId) await query(`DELETE FROM workouts WHERE id = $1 AND source = 'strong'`, [oldId]);
      matched++;
    } else {
      if (!s.workout_id) {
        const { rows } = await query(
          `INSERT INTO workouts (source, kind, name, start_at, end_at) VALUES ('strong', 'strength', $1, $2, $3) RETURNING id`,
          [s.name, start, end]
        );
        await query('UPDATE strong_sessions SET workout_id = $1 WHERE id = $2', [rows[0].id, s.id]);
      }
      unmatched++;
    }
  }
  return { matched, unmatched };
}

module.exports = { importStrong, matchStrong, parseStrongCsv, parseCsv, parseDuration };
