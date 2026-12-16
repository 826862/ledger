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
    '- 時間寫成 1:02:30 代表 1 小時 2 分 30 秒；時間範圍像「18:30–19:22」或「下午 6:30–7:22」取開始時間並換成 24 小時制。',
    '- 也可能是健身 App「分享」出來的圖卡：最上面是運動種類（例如 室內步行、戶外步行、傳統肌力訓練），下面有日期、時間範圍、運動時間、活動卡路里（Active Calories）、總卡路里、距離、平均心率，請照字面讀。',
    '- kind 對照：步行／健走（室內或戶外）→ walk；跑步 → run；騎車／飛輪 → cycle；瑜伽、皮拉提斯 → yoga；傳統肌力訓練、功能性肌力訓練、重訓 → strength；拳擊、HIIT、其他 → other。name 要寫畫面上的運動種類名稱，例如「室內步行」。',
    '- kcal 用「動態大卡」／「活動卡路里」／「Active Calories」；只有「總卡路里」「總大卡」時才用那個。',
    '- 健身 App「分享 → 拷貝」的小圖卡常常只有運動種類、動態大卡、距離，沒有運動時間和開始時間：這時 minutes 和 time 一定要填 null，不要自己估。',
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

// 早上的總結：昨天的飲食、運動、睡眠＋今天早上的體重 → 總結與今天的調整建議
async function dailyReview(ctx) {
  const prompt = [
    '你是一位務實、溫和的台灣營養師兼健身教練。使用者每天早上起床量體重，請根據下面的資料，',
    '總結「昨天」一整天的飲食、運動、睡眠，結合「今天早上」的體重和最近的體重趨勢，給今天的調整建議。',
    '規則：',
    '- 用繁體中文，口語、具體，像教練在跟學員說話；每一點一句話，不要長篇大論。',
    '- 單日體重受水分、鹽分、碳水、排便、睡眠影響很大，判斷時以最近幾天的趨勢為主，不要因為一天的上下就下結論。',
    '- 資料缺的部分（沒記錄睡眠、沒記錄某一餐、營養素是空的）要點出來，但不要假設數字。',
    '- 建議要溫和可執行：今天的熱量建議不要低於使用者設定的休息日目標太多，也不要建議極端節食、斷水、催吐或過量運動。',
    '- 今天的目標：如果今天預計有訓練就參考訓練日目標，否則參考休息日目標，再依昨天的狀況微調（例如蛋白質不足就提高）。',
    '只回傳 JSON，格式：',
    '{"headline":"一句話總結（20 字內）","score":1到10的整數（昨天整體執行得如何）,',
    '"yesterday":{"food":"飲食總結一句","exercise":"運動總結一句","sleep":"睡眠總結一句"},',
    '"weight":"體重和趨勢的解讀一句",',
    '"good":["做得好的地方，最多 3 點"],"adjust":["需要調整的地方，最多 3 點"],',
    '"today":{"kcal":建議熱量整數,"protein":建議蛋白質克數整數,"carb":建議碳水克數整數,"fat":建議脂肪克數整數,',
    '"training":"今天運動建議一句","tips":["今天具體可以做的事，最多 4 點，例如哪一餐怎麼吃"]}}',
    '',
    '資料（JSON）：',
    JSON.stringify(ctx),
  ].join('\n');
  const r = await callGemini([{ text: prompt }]);
  const arr = (v, n) => (Array.isArray(v) ? v.map((x) => String(x).slice(0, 200)).filter(Boolean).slice(0, n) : []);
  const int = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : null);
  const t = r.today || {};
  const y = r.yesterday || {};
  return {
    headline: String(r.headline || '').slice(0, 60),
    score: int(r.score) === null ? null : Math.max(1, Math.min(10, int(r.score))),
    yesterday: { food: String(y.food || ''), exercise: String(y.exercise || ''), sleep: String(y.sleep || '') },
    weight: String(r.weight || ''),
    good: arr(r.good, 3),
    adjust: arr(r.adjust, 3),
    today: { kcal: int(t.kcal), protein: int(t.protein), carb: int(t.carb), fat: int(t.fat), training: String(t.training || ''), tips: arr(t.tips, 4) },
    model: workingModel,
  };
}

module.exports = { estimate, readWorkoutImage, readSleepImage, dailyReview };
