// 美甲的兩個現金袋（10% 袋、AlNail 袋）：記在 accounts 表裡，但標成 nail_bag，
// 不出現在帳戶頁、不算進總資產，袋子裡的收支也不算進個人的分類報表。
const { pool } = require('../db');
const settings = require('./settings');

let ready = null;
let done = false;

const VIEW_SQL = `
CREATE OR REPLACE VIEW v_monthly_category AS
WITH base AS (
  SELECT date_trunc('month', t.txn_date)::DATE AS month,
         t.type,
         i.category_id,
         SUM(i.amount) AS amount,
         COUNT(DISTINCT t.id) AS txn_count
  FROM transaction_items i
  JOIN transactions t ON t.id = i.transaction_id
  WHERE t.type IN ('expense', 'income') AND i.in_report AND NOT i.is_advance
    AND NOT EXISTS (SELECT 1 FROM accounts na WHERE na.id = t.account_id AND na.nail_bag)
  GROUP BY 1, 2, 3
)
SELECT b.month,
       b.type,
       b.category_id,
       c.name  AS category_name,
       c.color AS category_color,
       b.amount,
       b.txn_count,
       round(100.0 * b.amount / NULLIF(SUM(b.amount) OVER (PARTITION BY b.month, b.type), 0), 1) AS share_pct
FROM base b
LEFT JOIN categories c ON c.id = b.category_id`;

// 依美甲設定把兩個袋子標成 nail_bag；還沒設定 AlNail 袋的話，找名字有 alnail 的存款帳戶
async function sync(client) {
  const cfg = await settings.get(client, 'nail', null);
  if (!cfg) return null;
  if (!cfg.alnail_account_id) {
    const { rows } = await client.query(
      `SELECT id FROM accounts WHERE kind = 'deposit' AND NOT archived AND name ILIKE '%alnail%' AND id <> $1 ORDER BY id LIMIT 1`,
      [cfg.bag_account_id || 0]
    );
    if (rows[0]) { cfg.alnail_account_id = rows[0].id; await settings.set(client, 'nail', cfg); }
  }
  const ids = [cfg.bag_account_id, cfg.alnail_account_id].filter(Boolean);
  await client.query('UPDATE accounts SET nail_bag = (id = ANY($1::int[])) WHERE nail_bag IS DISTINCT FROM (id = ANY($1::int[]))', [ids]);
  return cfg;
}

async function migrate() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('ALTER TABLE accounts ADD COLUMN IF NOT EXISTS nail_bag BOOLEAN NOT NULL DEFAULT FALSE');
    await client.query('ALTER TABLE nail_allocations ADD COLUMN IF NOT EXISTS al_income BIGINT');
    await client.query('ALTER TABLE nail_allocations ADD COLUMN IF NOT EXISTS al_amount BIGINT');
    await client.query('ALTER TABLE nail_allocations ADD COLUMN IF NOT EXISTS al_transaction_id INT REFERENCES transactions(id) ON DELETE SET NULL');
    await client.query(VIEW_SQL);
    await sync(client);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// 第一次用到時跑一次（失敗的話下次再試）
function ensure() {
  if (!ready) ready = migrate().then(() => { done = true; }).catch((err) => { ready = null; throw err; });
  return ready;
}
const isReady = () => done;

module.exports = { ensure, sync, isReady };
