// 飲食紀錄的資料庫連線：獨立的 Neon project（FOOD_DATABASE_URL）
// 沒設定時不讓整個 server 掛掉，只有飲食的 API 會回 503，記帳照常運作
const { Pool, Client, types } = require('pg');

types.setTypeParser(1082, (v) => v); // DATE → 'YYYY-MM-DD'
types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10)));
types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));

const TZ = process.env.FOOD_TZ || 'Asia/Taipei';

let pool = null;
let tzReady = null;

// 日期分組用台北時間：在資料庫層級設定 timezone（Neon 的連線池不會保留每條連線的 SET）
// 第一次查詢前檢查一次，不對就 ALTER DATABASE，之後新開的連線都會套用
function ensureTimezone(url) {
  if (!tzReady) {
    tzReady = (async () => {
      const c = new Client({ connectionString: url });
      await c.connect();
      try {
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
