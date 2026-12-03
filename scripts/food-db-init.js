// 建立飲食紀錄的資料表：npm run food:db:init
// 使用 FOOD_DATABASE_URL（獨立的 Neon project）；重複執行不會出錯，也不會清掉資料
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

async function main() {
  const url = process.env.FOOD_DATABASE_URL;
  if (!url) {
    console.error('缺少 FOOD_DATABASE_URL，請先在 .env 設定飲食紀錄用的 Neon 連線字串');
    process.exit(1);
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'food_schema.sql'), 'utf8');
    await client.query(sql);
    console.log('飲食紀錄資料表建立完成');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
