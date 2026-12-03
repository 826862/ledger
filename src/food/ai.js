// 用 Gemini 估算每一項食物的熱量與三大營養素
// 需要環境變數 GEMINI_API_KEY；模型可用 GEMINI_MODEL 指定（預設 gemini-3.5-flash-lite，不能用時自動改用其他模型）
const { httpError } = require('./util');

const STATE_LABEL = { raw: '生重', cooked: '熟重' };

function describe(item, i) {
  const amount = item.amount ? `${item.amount} ${item.unit || 'g'}` : '份量未填（請以一般一人份估算）';
  const state = item.state ? `（${STATE_LABEL[item.state]}）` : '';
  return `${i + 1}. ${item.name}：${amount}${state}`;
}

// 呼叫 Gemini，要求回傳 JSON，回傳解析後的物件
// Google 會陸續停用舊模型：先用 GEMINI_MODEL，再依序試下面的模型，遇到「模型不能用」就自動換下一個
const FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'];
let workingModel = null; // 記住最後一次成功的模型，下次直接用
function modelList() {
  return [...new Set([workingModel, process.env.GEMINI_MODEL, ...FALLBACK_MODELS].filter(Boolean))];
}
function modelUnavailable(status, msg) {
  return status === 404 || /no longer available|not found|not supported|deprecated|is not available/i.test(msg || '');
}
async function callGemini(parts) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw httpError(503, '還沒設定 GEMINI_API_KEY，無法使用 AI 功能');
  const base = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com';
  let lastErr = null;
  for (const model of modelList()) {
    const res = await fetch(`${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = data && data.error && data.error.message;
      lastErr = httpError(502, `AI 回應失敗${msg ? `：${msg}` : `（${res.status}）`}`);
      if (modelUnavailable(res.status, msg)) { if (workingModel === model) workingModel = null; continue; }
      throw lastErr;
    }
    workingModel = model;
    const text = (((data || {}).candidates || [])[0]?.content?.parts || []).map((p) => p.text || '').join('');
    try {
      return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
    } catch {
      throw httpError(502, 'AI 回傳的格式看不懂，請再試一次');
    }
  }
  throw lastErr || httpError(502, 'AI 目前沒有可用的模型');
}

async function estimate(items, context = {}) {
  const list = (items || []).filter((x) => x && String(x.name || '').trim());
  if (!list.length) throw httpError(400, '先輸入至少一項食物');
  if (list.length > 30) throw httpError(400, '一次最多 30 項');

  const prompt = [
    '你是台灣的營養師。請估算下列每一項食物「這個份量」的熱量與三大營養素。',
    '規則：',
    '- 份量是重量時，依照標示的生重或熟重計算（例如 100 g 生米和 100 g 熟飯熱量不同）。',
    '- 以台灣常見的做法和外食份量為準；滷、炒、炸要把用油算進去。',
    '- 單位是「個／顆／份／片」時，以一般大小估算。',
    `- 只回傳 JSON，格式：{"items":[{"kcal":數字,"protein":數字,"carb":數字,"fat":數字}]}，順序和數量要和題目一樣（共 ${list.length} 項）。`,
    '- kcal 取整數，其他取到小數一位。',
    context.category ? `這一餐是：${context.category}${context.title ? `（${context.title}）` : ''}` : '',
    '',
    '食物：',
    ...list.map(describe),
  ].filter(Boolean).join('\n');

  const parsed = await callGemini([{ text: prompt }]);
  const out = Array.isArray(parsed) ? parsed : parsed.items;
  if (!Array.isArray(out) || out.length !== list.length) throw httpError(502, 'AI 回傳的項目數量不對，請再試一次');
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
  return {
    model: workingModel,
    items: out.map((x) => ({
      kcal: n(x.kcal) === null ? null : Math.round(n(x.kcal)),
      protein: n(x.protein),
      carb: n(x.carb),
      fat: n(x.fat),
    })),
  };
}

// 「18:30」「6:30 PM」「下午 6:30」都轉成 24 小時制
function toTime24(v) {
  const m = typeof v === 'string' && v.match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  let h = Number(m[1]);
  if (/pm|下午|晚上/i.test(v) && h < 12) h += 12;
  if (/am|上午|凌晨/i.test(v) && h === 12) h = 0;
  return h > 23 ? null : `${String(h).padStart(2, '0')}:${m[2]}`;
}

// 讀 Apple Watch／健身 App 的運動截圖，回傳一筆或多筆運動
const KINDS = ['strength', 'walk', 'run', 'cycle', 'yoga', 'other'];
async function readWorkoutImage(buffer, mime, today) {
  if (!buffer || !buffer.length) throw httpError(400, '沒有收到截圖');
  const prompt = [
    '這是一張 iPhone「健身」App 或 Apple Watch 的運動紀錄截圖（介面可能是中文或英文）。',
    '請找出畫面上每一筆運動，回傳 JSON：',
    '{"workouts":[{"name":"運動名稱（用繁體中文，例如 傳統肌力訓練、戶外步行、室內跑步）","kind":"strength|walk|run|cycle|yoga|other","date":"YYYY-MM-DD 或 null","time":"HH:MM 開始時間（24 小時制）或 null","minutes":運動時間分鐘數,"kcal":活動消耗大卡（不是總消耗）或 null,"avg_hr":平均心率或 null,"max_hr":最高心率或 null,"distance_km":距離公里或 null}]}',
    `- 今天是 ${today}；畫面寫「今天」「昨天」「週三」這類相對日期時換算成實際日期，沒寫日期就填 null。`,
    '- 時間寫成 1:02:30 代表 1 小時 2 分 30 秒；時間範圍像「18:30–19:22」取開始時間。',
    '- 只填畫面上看得到的數字，看不到的填 null，不要猜。距離是英里要換成公里。',
    '- 畫面上沒有運動紀錄就回傳 {"workouts":[]}。',
  ].join('\n');
  const parsed = await callGemini([
    { inline_data: { mime_type: mime || 'image/jpeg', data: buffer.toString('base64') } },
    { text: prompt },
  ]);
  const list = Array.isArray(parsed) ? parsed : parsed.workouts;
  if (!Array.isArray(list)) throw httpError(502, 'AI 回傳的格式看不懂，請再試一次');
  const n = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const dateOk = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const timeOk = toTime24;
  return {
    workouts: list.slice(0, 10).map((w) => ({
      name: String(w.name || '').trim().slice(0, 40) || '運動',
      kind: KINDS.includes(w.kind) ? w.kind : 'other',
      date: dateOk(w.date),
      time: timeOk(w.time),
      minutes: n(w.minutes) === null ? null : Math.round(n(w.minutes)),
      kcal: n(w.kcal) === null ? null : Math.round(n(w.kcal)),
      avg_hr: n(w.avg_hr) === null ? null : Math.round(n(w.avg_hr)),
      max_hr: n(w.max_hr) === null ? null : Math.round(n(w.max_hr)),
      distance_km: n(w.distance_km),
    })),
  };
}

// 讀「健康」App 或 Apple Watch 的睡眠截圖
async function readSleepImage(buffer, mime, today) {
  if (!buffer || !buffer.length) throw httpError(400, '沒有收到截圖');
  const prompt = [
    '這是一張 iPhone「健康」App 或 Apple Watch 的睡眠紀錄截圖（介面可能是中文或英文）。',
    '請讀出每一晚的睡眠，回傳 JSON：',
    '{"sleeps":[{"date":"起床那天 YYYY-MM-DD 或 null","bed":"入睡時間 HH:MM（24 小時制）或 null","wake":"起床時間 HH:MM 或 null","minutes":實際睡眠總分鐘數（「睡眠時間」，不是「臥床時間」）或 null}]}',
    `- 今天是 ${today}；畫面寫「今天」「昨晚」「週三」這類相對日期時換算成起床那天的日期，看不出日期就填 null。`,
    '- 「6 小時 10 分」換成 370 分鐘；只填畫面上看得到的，看不到的填 null，不要猜。',
    '- 週或月的圖表看不出每晚的確切時間時，只回傳畫面上有明確數字的那幾晚。',
    '- 畫面上沒有睡眠紀錄就回傳 {"sleeps":[]}。',
  ].join('\n');
  const parsed = await callGemini([
    { inline_data: { mime_type: mime || 'image/jpeg', data: buffer.toString('base64') } },
    { text: prompt },
  ]);
  const list = Array.isArray(parsed) ? parsed : parsed.sleeps;
  if (!Array.isArray(list)) throw httpError(502, 'AI 回傳的格式看不懂，請再試一次');
  const n = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));
  return {
    sleeps: list.slice(0, 14).map((x) => ({
      date: typeof x.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.date) ? x.date : null,
      bed: toTime24(x.bed),
      wake: toTime24(x.wake),
      minutes: n(x.minutes),
    })),
  };
}

module.exports = { estimate, readWorkoutImage, readSleepImage };
