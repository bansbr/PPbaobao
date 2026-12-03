/**
 * 记录表与字段白名单。所有写入只经过这里，杜绝任意列名拼进 SQL。
 * 类型：text 字符串 / real 浮点 / int 整数 / bool 0-1。
 */
export const COLLECTIONS = {
  feeding: {
    table: 'feedings', order: 'occurred_at DESC', timeField: 'occurred_at', label: '喂养',
    required: ['occurred_at', 'type'],
    enums: { type: ['breast', 'breast_bottle', 'formula', 'solid', 'water', 'other'] },
    fields: { occurred_at: 'text', type: 'text', amount_ml: 'real', duration_min: 'int', breast_side: 'text', food_name: 'text', is_first_intro: 'bool', allergen_name: 'text', reaction: 'text', reaction_note: 'text', note: 'text' }
  },
  sleep: {
    table: 'sleep_records', order: 'started_at DESC', timeField: 'started_at', label: '睡眠',
    required: ['started_at', 'kind'],
    enums: { kind: ['night', 'nap', 'night_wake'] },
    fields: { started_at: 'text', kind: 'text', ended_at: 'text', duration_min: 'int', night_wakings: 'int', quality: 'int', note: 'text' }
  },
  diaper: {
    table: 'diaper_records', order: 'occurred_at DESC', timeField: 'occurred_at', label: '排泄',
    required: ['occurred_at', 'type'],
    enums: { type: ['pee', 'poo', 'both'] },
    fields: { occurred_at: 'text', type: 'text', urine_amount: 'text', stool_color: 'text', stool_texture: 'text', stool_amount: 'text', note: 'text', photo: 'text' },
    // 照片是压缩后的 data URL，普通文本 4000 字上限不适用
    maxText: { photo: 3000000 },
    imageFields: ['photo']
  },
  jaundice: {
    table: 'jaundice_records', order: 'occurred_at DESC', timeField: 'occurred_at', label: '黄疸',
    required: ['occurred_at'],
    fields: { occurred_at: 'text', value_mgdl: 'real', site: 'text', severity: 'text', is_resolved: 'bool', note: 'text' }
  },
  growth: {
    table: 'growth_records', order: 'measured_at DESC', timeField: 'measured_at', label: '生长',
    required: ['measured_at'],
    fields: { measured_at: 'text', weight_kg: 'real', height_cm: 'real', head_cm: 'real', note: 'text' }
  },
  milestone: {
    table: 'milestone_records', order: 'achieved_at DESC', timeField: 'achieved_at', label: '里程碑',
    required: ['milestone_key', 'achieved_at'],
    fields: { milestone_key: 'text', achieved_at: 'text', note: 'text' }
  },
  vaccination: {
    table: 'vaccination_records', order: 'administered_at DESC', timeField: 'administered_at', label: '接种',
    required: ['administered_at'],
    fields: { vaccine_key: 'text', dose_label: 'text', administered_at: 'text', hospital: 'text', batch_no: 'text', reaction: 'text', note: 'text' }
  },
  checkup: {
    table: 'checkup_records', order: 'visited_at DESC', timeField: 'visited_at', label: '儿保',
    required: ['visited_at'],
    fields: { visited_at: 'text', hospital: 'text', age_months: 'real', weight_kg: 'real', height_cm: 'real', head_cm: 'real', summary: 'text', advice: 'text' }
  },
  medication: {
    table: 'medication_records', order: 'started_at DESC', timeField: 'started_at', label: '用药',
    required: ['name'],
    fields: { name: 'text', dose: 'text', started_at: 'text', ended_at: 'text', reason: 'text', note: 'text' }
  },
  allergy: {
    table: 'allergy_records', order: 'first_found_at DESC', timeField: 'first_found_at', label: '过敏史',
    required: ['allergen'],
    fields: { allergen: 'text', reaction: 'text', severity: 'text', first_found_at: 'text', status: 'text', note: 'text' }
  },
  allergen_intro: {
    table: 'allergen_introductions', order: 'introduced_at DESC', timeField: 'introduced_at', label: '过敏原引入',
    required: ['food', 'introduced_at'],
    fields: { food: 'text', introduced_at: 'text', reaction: 'text', severity: 'text', note: 'text' }
  },
  quote: {
    table: 'quotes', order: 'said_at DESC', timeField: 'said_at', label: '童言童语',
    required: ['said_at', 'content'],
    fields: { said_at: 'text', content: 'text', context: 'text', speaker: 'text', tag: 'text', note: 'text' }
  }
};

const BAD_CHARS = /[\u0000-\u001f]/g;

/** 依据字段白名单规范化一条输入，返回 { ok, data, error } */
export function normalize(def, input, { partial = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: '请求体必须是对象' };
  const data = {};
  for (const [key, type] of Object.entries(def.fields)) {
    if (!(key in input)) continue;
    let v = input[key];
    if (v === '' || v === null || v === undefined) { data[key] = null; continue; }
    if (type === 'real' || type === 'int' || type === 'bool') {
      const n = Number(v);
      if (!Number.isFinite(n)) return { ok: false, error: `字段 ${key} 必须是数字` };
      if (type === 'real' && (n < 0 || n > 1000)) return { ok: false, error: `字段 ${key} 数值超出合理范围` };
      if (type === 'int' && (n < 0 || n > 100000)) return { ok: false, error: `字段 ${key} 数值超出合理范围` };
      data[key] = type === 'real' ? n : Math.round(n);
    } else {
      // 白名单字段各自定义上限；照片这类长文本超限必须报错而不是静默截断，
      // 否则 base64 会被切掉一半，记录里存下一张永远打不开的图
      const maxLen = def.maxText?.[key] || 4000;
      const raw = String(v).replace(BAD_CHARS, ' ').trim();
      if (def.maxText?.[key] && raw.length > maxLen) {
        return { ok: false, error: `字段 ${key} 内容过长（上限 ${maxLen} 字符）` };
      }
      data[key] = raw.slice(0, maxLen) || null;
    }
  }
  if (!partial) {
    for (const key of def.required || []) {
      if (data[key] == null || data[key] === '') return { ok: false, error: `缺少必填字段 ${key}` };
    }
  }
  if (def.enums) {
    for (const [key, allowed] of Object.entries(def.enums)) {
      if (data[key] != null && !allowed.includes(data[key])) {
        return { ok: false, error: `字段 ${key} 的取值不合法` };
      }
    }
  }
  if (def.imageFields) {
    // 只接受浏览器压缩后生成的 data:image 数据，杜绝把任意文本/脚本塞进记录字段
    const IMAGE_DATA = /^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
    for (const key of def.imageFields) {
      const v = data[key];
      if (v == null || v === '') continue;
      if (!IMAGE_DATA.test(v)) return { ok: false, error: `字段 ${key} 不是合法的图片数据` };
    }
  }
  return { ok: true, data };
}

export const DDL = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS babies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  birth_date TEXT NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('male','female')),
  due_date TEXT,
  color TEXT NOT NULL DEFAULT 'pink',
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS baby_members (
  baby_id INTEGER NOT NULL REFERENCES babies(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','editor','viewer')),
  relation TEXT,
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (baby_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_members_user ON baby_members(user_id);

CREATE TABLE IF NOT EXISTS feedings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, baby_id INTEGER NOT NULL REFERENCES babies(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')),
  occurred_at TEXT NOT NULL, type TEXT NOT NULL, amount_ml REAL, duration_min INTEGER, breast_side TEXT,
  food_name TEXT, is_first_intro INTEGER DEFAULT 0, allergen_name TEXT, reaction TEXT, reaction_note TEXT, note TEXT
);
CREATE TABLE IF NOT EXISTS sleep_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, baby_id INTEGER NOT NULL REFERENCES babies(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT NOT NULL, kind TEXT NOT NULL, ended_at TEXT, duration_min INTEGER,
  night_wakings INTEGER DEFAULT 0, quality INTEGER, note TEXT
);
CREATE TABLE IF NOT EXISTS diaper_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, baby_id INTEGER NOT NULL REFERENCES babies(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')),
  occurred_at TEXT NOT NULL, type TEXT NOT NULL, urine_amount TEXT, stool_color TEXT,
  stool_texture TEXT, stool_amount TEXT, note TEXT, photo TEXT
);
CREATE TABLE IF NOT EXISTS jaundice_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, baby_id INTEGER NOT NULL REFERENCES babies(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')),
  occurred_at TEXT NOT NULL, value_mgdl REAL, site TEXT, severity TEXT, is_resolved INTEGER DEFAULT 0, note TEXT
);
CREATE TABLE IF NOT EXISTS growth_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, baby_id INTEGER NOT NULL REFERENCES babies(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')),
  measured_at TEXT NOT NULL, weight_kg REAL, height_cm REAL, head_cm REAL, note TEXT
);
CREATE TABLE IF NOT EXISTS milestone_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, baby_id INTEGER NOT NULL REFERENCES babies(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')),
  milestone_key TEXT NOT NULL, achieved_at TEXT NOT NULL, note TEXT
);
CREATE TABLE IF NOT EXISTS vaccination_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, baby_id INTEGER NOT NULL REFERENCES babies(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')),
  vaccine_key TEXT, dose_label TEXT, administered_at TEXT NOT NULL, hospital TEXT, batch_no TEXT, reaction TEXT, note TEXT
);
CREATE TABLE IF NOT EXISTS checkup_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, baby_id INTEGER NOT NULL REFERENCES babies(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')),
  visited_at TEXT NOT NULL, hospital TEXT, age_months REAL, weight_kg REAL, height_cm REAL, head_cm REAL, summary TEXT, advice TEXT
);
CREATE TABLE IF NOT EXISTS medication_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, baby_id INTEGER NOT NULL REFERENCES babies(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')),
  name TEXT NOT NULL, dose TEXT, started_at TEXT, ended_at TEXT, reason TEXT, note TEXT
);
CREATE TABLE IF NOT EXISTS allergy_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, baby_id INTEGER NOT NULL REFERENCES babies(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')),
  allergen TEXT NOT NULL, reaction TEXT, severity TEXT, first_found_at TEXT, status TEXT, note TEXT
);
CREATE TABLE IF NOT EXISTS allergen_introductions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, baby_id INTEGER NOT NULL REFERENCES babies(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')),
  food TEXT NOT NULL, introduced_at TEXT NOT NULL, reaction TEXT, severity TEXT, note TEXT
);
CREATE TABLE IF NOT EXISTS quotes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, baby_id INTEGER NOT NULL REFERENCES babies(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now')),
  said_at TEXT NOT NULL, content TEXT NOT NULL, context TEXT, speaker TEXT, tag TEXT, note TEXT
);
`;

/**
 * 幂等升级：旧版本数据库只有 users 的 6 个基础列。
 * CREATE TABLE IF NOT EXISTS 不会给已有表加列，这里按 PRAGMA 结果逐列补齐，
 * 保证从旧版本平滑升级时既有账号与记录一行不动。
 */
export function migrateUsers(db) {
  const cols = new Set(db.prepare('PRAGMA table_info(users)').all().map(r => r.name));
  const additions = {
    is_admin: 'INTEGER NOT NULL DEFAULT 0',
    enabled: 'INTEGER NOT NULL DEFAULT 1',
    must_change_password: 'INTEGER NOT NULL DEFAULT 0'
  };
  for (const [name, decl] of Object.entries(additions)) {
    if (!cols.has(name)) db.exec(`ALTER TABLE users ADD COLUMN ${name} ${decl}`);
  }
}

/** 幂等升级：旧库的排泄表没有照片列，CREATE TABLE IF NOT EXISTS 不会补列 */
export function migrateDiaperPhoto(db) {
  const cols = new Set(db.prepare('PRAGMA table_info(diaper_records)').all().map(r => r.name));
  if (!cols.has('photo')) db.exec('ALTER TABLE diaper_records ADD COLUMN photo TEXT');
}

export const BABY_ROLES = ['owner', 'editor', 'viewer'];
export const USERNAME_RE = /^[\w\u4e00-\u9fa5.-]{2,32}$/;

export function addIndexes(db) {
  for (const def of Object.values(COLLECTIONS)) {
    db.exec(`CREATE INDEX IF NOT EXISTS idx_${def.table}_baby_time ON ${def.table}(baby_id, ${def.timeField} DESC)`);
  }
}
