-- =====================================================================
-- 飲食紀錄 schema（PostgreSQL / Neon，獨立的 project，不和記帳共用）
-- 時間一律存 timestamptz；日期分組用台北時間（下面會把資料庫的 timezone 設成 Asia/Taipei）
-- 營養數值：熱量 kcal，蛋白質／碳水／脂肪 g
-- 可以重複執行：已經存在的表會略過
-- =====================================================================

BEGIN;

-- 這個資料庫的時區設為台北：日期分組（::date、to_char）才會是當地日期
DO $$ BEGIN
  EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), 'Asia/Taipei');
END $$;

-- 設定（目標熱量、飲水目標、斷食方案、分享預設勾選…），value 是 JSON
CREATE TABLE IF NOT EXISTS food_settings (
  key    TEXT PRIMARY KEY,
  value  JSONB NOT NULL
);

-- 常吃清單：每次儲存餐點時自動學習；營養以「基準量」計算
--   unit = g / ml → 基準量 100；unit = 個 / 份 / 顆 → 基準量 1
--   raw_* = 生重的營養，cooked_* = 熟重的營養（沒有生熟之分的食物只填 raw_*）
CREATE TABLE IF NOT EXISTS foods (
  id            SERIAL PRIMARY KEY,
  name          TEXT        NOT NULL UNIQUE,
  unit          TEXT        NOT NULL DEFAULT 'g',
  has_state     BOOLEAN     NOT NULL DEFAULT TRUE,   -- 有沒有生／熟之分（飲料、水果通常沒有）
  raw_kcal      NUMERIC(8,2), raw_protein    NUMERIC(8,2), raw_carb    NUMERIC(8,2), raw_fat    NUMERIC(8,2),
  cooked_kcal   NUMERIC(8,2), cooked_protein NUMERIC(8,2), cooked_carb NUMERIC(8,2), cooked_fat NUMERIC(8,2),
  last_amount   NUMERIC(8,2),
  last_state    TEXT        CHECK (last_state IN ('raw', 'cooked')),
  use_count     INT         NOT NULL DEFAULT 0,
  pinned        BOOLEAN     NOT NULL DEFAULT FALSE,  -- 釘選在「常吃」快捷列
  last_used_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 一餐
CREATE TABLE IF NOT EXISTS meals (
  id            SERIAL PRIMARY KEY,
  eaten_at      TIMESTAMPTZ NOT NULL,
  category      TEXT        NOT NULL,                -- 早餐、午餐、零食…
  title         TEXT,                                -- 這餐名稱（選填）
  fullness      SMALLINT    CHECK (fullness BETWEEN 1 AND 4),   -- 1 五分飽 2 七分飽 3 十分飽 4 吃到撐
  rating        SMALLINT    CHECK (rating BETWEEN 1 AND 5),
  with_drink    BOOLEAN     NOT NULL DEFAULT FALSE,
  with_alcohol  BOOLEAN     NOT NULL DEFAULT FALSE,
  note          TEXT,
  kcal          NUMERIC(8,1),
  protein       NUMERIC(8,1),
  carb          NUMERIC(8,1),
  fat           NUMERIC(8,1),
  totals_manual BOOLEAN     NOT NULL DEFAULT FALSE,  -- 合計是手動改過的（不再用項目加總）
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS meals_eaten_at_idx ON meals (eaten_at);

-- 一餐裡的每一項食物
CREATE TABLE IF NOT EXISTS meal_items (
  id        SERIAL PRIMARY KEY,
  meal_id   INT          NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
  position  SMALLINT     NOT NULL DEFAULT 0,
  food_id   INT          REFERENCES foods(id) ON DELETE SET NULL,
  name      TEXT         NOT NULL,
  amount    NUMERIC(8,2),
  unit      TEXT         NOT NULL DEFAULT 'g',
  state     TEXT         CHECK (state IN ('raw', 'cooked')),
  kcal      NUMERIC(8,1),
  protein   NUMERIC(8,1),
  carb      NUMERIC(8,1),
  fat       NUMERIC(8,1),
  source    TEXT         CHECK (source IN ('ai', 'food', 'manual'))
);
CREATE INDEX IF NOT EXISTS meal_items_meal_idx ON meal_items (meal_id);

-- 餐點照片（前端先壓縮成長邊 1280px 的 JPEG 再上傳）
CREATE TABLE IF NOT EXISTS meal_photos (
  id            SERIAL PRIMARY KEY,
  meal_id       INT         NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
  position      SMALLINT    NOT NULL DEFAULT 0,
  content_type  TEXT        NOT NULL,
  data          BYTEA       NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS meal_photos_meal_idx ON meal_photos (meal_id);

-- 飲水
CREATE TABLE IF NOT EXISTS water_logs (
  id         SERIAL PRIMARY KEY,
  logged_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  ml         INT         NOT NULL CHECK (ml > 0)
);
CREATE INDEX IF NOT EXISTS water_logs_at_idx ON water_logs (logged_at);

-- 體重（一天一筆，以最後一次為準）
CREATE TABLE IF NOT EXISTS weights (
  day      DATE         PRIMARY KEY,
  kg       NUMERIC(5,2) NOT NULL,
  source   TEXT         NOT NULL DEFAULT 'manual'
);

-- 斷食：end_at 是空的代表正在斷食
CREATE TABLE IF NOT EXISTS fasts (
  id            SERIAL PRIMARY KEY,
  start_at      TIMESTAMPTZ NOT NULL,
  end_at        TIMESTAMPTZ,
  target_hours  SMALLINT    NOT NULL DEFAULT 16
);
CREATE INDEX IF NOT EXISTS fasts_start_idx ON fasts (start_at);

-- 睡眠（day = 起床那天）
CREATE TABLE IF NOT EXISTS sleeps (
  day       DATE        PRIMARY KEY,
  bed_at    TIMESTAMPTZ,
  wake_at   TIMESTAMPTZ,
  minutes   INT,
  quality   SMALLINT    CHECK (quality BETWEEN 1 AND 4),  -- 1 很差 2 普通 3 不錯 4 很好
  source    TEXT        NOT NULL DEFAULT 'manual'
);

-- 每天的步數／活動消耗／運動分鐘（Apple 健康同步）
CREATE TABLE IF NOT EXISTS daily_activity (
  day           DATE   PRIMARY KEY,
  steps         INT,
  active_kcal   INT,
  exercise_min  INT,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 運動：Apple 健康同步、手動新增，或只有 Strong 紀錄（Watch 沒記到）
CREATE TABLE IF NOT EXISTS workouts (
  id           SERIAL PRIMARY KEY,
  source       TEXT        NOT NULL CHECK (source IN ('apple_health', 'manual', 'strong')),
  external_id  TEXT        UNIQUE,                 -- Apple 健康的 workout id，用來去重
  kind         TEXT        NOT NULL,               -- strength / walk / run / cycle / yoga / other
  name         TEXT        NOT NULL,
  start_at     TIMESTAMPTZ NOT NULL,
  end_at       TIMESTAMPTZ,
  kcal         INT,
  avg_hr       INT,
  max_hr       INT,
  distance_km  NUMERIC(7,2),
  note         TEXT,
  hidden       BOOLEAN     NOT NULL DEFAULT FALSE  -- 和另一筆合併後隱藏，避免重複計算
);
CREATE INDEX IF NOT EXISTS workouts_start_idx ON workouts (start_at);

-- Strong 匯入的訓練與每一組
CREATE TABLE IF NOT EXISTS strong_sessions (
  id            SERIAL PRIMARY KEY,
  started_at    TIMESTAMPTZ NOT NULL UNIQUE,       -- Strong 的開始時間，重複匯入時去重
  name          TEXT        NOT NULL,
  duration_min  INT,
  note          TEXT,
  workout_id    INT         REFERENCES workouts(id) ON DELETE SET NULL,
  imported_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS strong_sets (
  id          SERIAL PRIMARY KEY,
  session_id  INT          NOT NULL REFERENCES strong_sessions(id) ON DELETE CASCADE,
  exercise    TEXT         NOT NULL,
  set_label   TEXT         NOT NULL,               -- 1、2、3… 或 W（暖身）、D（遞減組）
  set_index   SMALLINT     NOT NULL,               -- 在這個動作裡的順序
  weight_kg   NUMERIC(7,2),
  reps        INT,
  distance_km NUMERIC(7,2),
  seconds     INT,
  rpe         NUMERIC(3,1),
  note        TEXT,
  UNIQUE (session_id, exercise, set_index)
);
CREATE INDEX IF NOT EXISTS strong_sets_exercise_idx ON strong_sets (exercise);

-- 每一天的設定：是不是訓練日（NULL = 依有沒有運動自動判斷）、分享圖卡要放哪些內容
CREATE TABLE IF NOT EXISTS day_meta (
  day       DATE    PRIMARY KEY,
  training  BOOLEAN,
  share     JSONB   NOT NULL DEFAULT '{}'
);
-- goals：改設定前那天用的訓練日／休息日目標（改目標不會影響過去的紀錄）
-- goal_custom：只有這一天自訂的目標（例如吃外食那天）
ALTER TABLE day_meta ADD COLUMN IF NOT EXISTS goals JSONB;
ALTER TABLE day_meta ADD COLUMN IF NOT EXISTS goal_custom JSONB;

-- 早上的「昨日總結」：AI 產生的結果存起來，重開不用再算一次
CREATE TABLE IF NOT EXISTS food_reviews (
  day         DATE        PRIMARY KEY,
  data        JSONB       NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Apple 健康同步紀錄（最近幾次收到什麼，方便除錯）
CREATE TABLE IF NOT EXISTS health_sync_log (
  id          SERIAL PRIMARY KEY,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  summary     JSONB       NOT NULL,
  error       TEXT
);

COMMIT;
