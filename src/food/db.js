// 飲食紀錄的資料庫連線：獨立的 Neon project（FOOD_DATABASE_URL）
// 沒設定時不讓整個 server 掛掉，只有飲食的 API 會回 503，記帳照常運作
const fs = require('fs');
const path = require('path');
const { Pool, Client, types } = require('pg');

types.setTypeParser(1082, (v) => v); // DATE → 'YYYY-MM-DD'
types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10)));
types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));

const TZ = process.env.FOOD_TZ || 'Asia/Taipei';

let pool = null;
let tzReady = null;

// 第一次啟用時放進一批常吃食物（每 100 g 熱量，台灣常見數值），之後可以在常吃清單修改或刪除
const SEED_FOODS = [
  ['紫米飯', 'cooked', 140, 150], ['白飯', 'cooked', 145, 100], ['糙米飯', 'cooked', 138, 100],
  ['蒸地瓜', 'cooked', 120, 100], ['越式米線', 'raw', 350, 50], ['冷凍烏龍麵', 'cooked', 130, 100],
  ['去皮雞胸肉', 'cooked', 165, 120], ['去皮雞腿肉', 'cooked', 195, 130], ['水煮蛋白', 'cooked', 52, 70],
  ['水煮全蛋', 'cooked', 145, 50], ['板豆腐', 'cooked', 88, 100], ['豆乾', 'cooked', 190, 80],
  ['生豆包', 'cooked', 215, 65], ['鮭魚', 'cooked', 210, 100], ['毛豆粒', 'cooked', 125, 50],
  ['小黃瓜', 'raw', 15, 120], ['櫛瓜', 'cooked', 20, 100], ['白蘿蔔', 'cooked', 20, 100],
  ['燙青菜', 'cooked', 25, 85], ['海帶條', 'cooked', 22, 50],
  ['黃金奇異果', 'raw', 61, 100], ['乳清蛋白', 'raw', 398, 35],
];
async function seedFoods(c) {
  const done = await c.query(`SELECT 1 FROM food_settings WHERE key = 'seeded_foods'`);
  if (done.rows.length) return;
  for (const [name, state, kcal, amount] of SEED_FOODS) {
    const col = state === 'cooked' ? 'cooked_kcal' : 'raw_kcal';
    await c.query(
      `INSERT INTO foods (name, unit, has_state, ${col}, last_amount, last_state, pinned) VALUES ($1, 'g', TRUE, $2, $3, $4, TRUE)
       ON CONFLICT (name) DO NOTHING`,
      [name, kcal, amount, state]
    );
  }
  await c.query(`INSERT INTO food_settings (key, value) VALUES ('seeded_foods', 'true'::jsonb) ON CONFLICT DO NOTHING`);
}
// 以「顆／個」記的常見食物（v5 新增；已經有同名的不會覆蓋）
const SEED_PIECES = [
  ['水煮蛋', '顆', 72, 1], ['茶葉蛋', '顆', 75, 1], ['小籠包', '個', 56, 4], ['水餃', '個', 50, 10], ['香蕉', '根', 105, 1],
];
async function seedPieces(c) {
  const done = await c.query(`SELECT 1 FROM food_settings WHERE key = 'seeded_pieces'`);
  if (done.rows.length) return;
  for (const [name, unit, kcal, amount] of SEED_PIECES) {
    await c.query(
      `INSERT INTO foods (name, unit, has_state, raw_kcal, last_amount, pinned) VALUES ($1, $2, FALSE, $3, $4, TRUE)
       ON CONFLICT (name) DO NOTHING`,
      [name, unit === '根' ? '個' : unit, kcal, amount]
    );
  }
  await c.query(`INSERT INTO food_settings (key, value) VALUES ('seeded_pieces', 'true'::jsonb) ON CONFLICT DO NOTHING`);
}

// 日期分組用台北時間：在資料庫層級設定 timezone（Neon 的連線池不會保留每條連線的 SET）
// 第一次查詢前檢查一次，不對就 ALTER DATABASE，之後新開的連線都會套用
function ensureTimezone(url) {
  if (!tzReady) {
    tzReady = (async () => {
      const c = new Client({ connectionString: url });
      await c.connect();
      try {
        // 每次啟動都跑一次 schema（全部是 IF NOT EXISTS，不會清資料），新版加的表會自動建好
        await c.query(fs.readFileSync(path.join(__dirname, '..', '..', 'db', 'food_schema.sql'), 'utf8'));
        await seedFoods(c);
        await seedPieces(c);
        const { rows } = await c.query('SHOW timezone');
        if (rows[0].TimeZone !== TZ) {
          await c.query(`ALTER DATABASE "${(await c.query('SELECT current_database() AS d')).rows[0].d.replace(/"/g, '""')}" SET timezone TO '${TZ}'`);
          console.log(`飲食紀錄資料庫的時區已設為 ${TZ}`);
        }
      } finally {
        await c.end();
      }
    })().catch((err) => { tzReady = null; throw err; });
  }
  return tzReady;
}

async function getPool() {
  const url = process.env.FOOD_DATABASE_URL;
  if (!url) {
    const err = new Error('還沒設定飲食紀錄的資料庫（FOOD_DATABASE_URL）');
    err.status = 503;
    throw err;
  }
  await ensureTimezone(url);
  if (!pool) pool = new Pool({ connectionString: url, max: 4, idleTimeoutMillis: 30000 });
  return pool;
}

async function query(text, params) {
  return (await getPool()).query(text, params);
}

async function tx(fn) {
  const client = await (await getPool()).connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { query, tx, TZ };
