// 飲食紀錄：和記帳本共用同一個 server 與登入，但資料庫是獨立的（FOOD_DATABASE_URL）
const { router } = require('./routes');
const { router: healthRouter } = require('./health');

module.exports = { router, healthRouter };
