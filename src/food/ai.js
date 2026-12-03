// 用 Gemini 估算每一項食物的熱量與三大營養素
// 需要環境變數 GEMINI_API_KEY；模型可用 GEMINI_MODEL 換（預設 gemini-2.5-flash）
const { httpError } = require('./util');

const STATE_LABEL = { raw: '生重', cooked: '熟重' };

function describe(item, i) {
  const amount = item.amount ? `${item.amount} ${item.unit || 'g'}` : '份量未填（請以一般一人份估算）';
  const state = item.state ? `（${STATE_LABEL[item.state]}）` : '';
  return `${i + 1}. ${item.name}：${amount}${state}`;
}

async function estimate(items, context = {}) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw httpError(503, '還沒設定 GEMINI_API_KEY，無法使用 AI 計算');
  const list = (items || []).filter((x) => x && String(x.name || '').trim());
  if (!list.length) throw httpError(400, '先輸入至少一項食物');
  if (list.length > 30) throw httpError(400, '一次最多 30 項');

  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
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

  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data && data.error && data.error.message;
    throw httpError(502, `AI 回應失敗${msg ? `：${msg}` : `（${res.status}）`}`);
  }
  const text = (((data || {}).candidates || [])[0]?.content?.parts || []).map((p) => p.text || '').join('');
  let parsed;
  try {
    parsed = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    throw httpError(502, 'AI 回傳的格式看不懂，請再試一次');
  }
  const out = Array.isArray(parsed) ? parsed : parsed.items;
  if (!Array.isArray(out) || out.length !== list.length) throw httpError(502, 'AI 回傳的項目數量不對，請再試一次');
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
  return {
    model,
    items: out.map((x) => ({
      kcal: n(x.kcal) === null ? null : Math.round(n(x.kcal)),
      protein: n(x.protein),
      carb: n(x.carb),
      fat: n(x.fat),
    })),
  };
}

module.exports = { estimate };
