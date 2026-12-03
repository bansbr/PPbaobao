/**
 * 备份文件（v2）的构建、校验与去重指纹。
 *
 * 设计目标：导出文件本身就是一份可移植的「配置 + 数据」包，换机后不需要先手工建档，
 * 直接导入即可恢复宝宝档案、全部模块记录、协作成员名单与原始记录人。
 * 兼容 v1：早期导出为 { exportedAt, app, baby, whoSource, records }，无 schemaVersion / members。
 *
 * 本文件是纯函数，不触碰数据库；所有写入仍只经过 schema.js 的字段白名单。
 */
import crypto from 'node:crypto';
import { COLLECTIONS, normalize } from './schema.js';
import { BABY_COLORS } from './meta.js';

export const BACKUP_VERSION = 2;
export const MAX_PER_COLLECTION = 50000;
export const MAX_TOTAL_RECORDS = 200000;

const BAD_CHARS = /[\u0000-\u001f]/g;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CREATED_AT_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const USERNAME_RE = /^[\w\u4e00-\u9fa5.-]{2,32}$/;
const ROLES = ['owner', 'editor', 'viewer'];
export const BABY_COLUMNS = ['name', 'birth_date', 'gender', 'due_date', 'color', 'note'];

const cleanText = (v, max) => String(v ?? '').replace(BAD_CHARS, ' ').trim().slice(0, max) || null;
const isDate = s => DATE_RE.test(String(s || '')) && !Number.isNaN(new Date(`${s}T00:00:00`).getTime());

/** 只保留档案配置字段，剥离 id / created_at 等本机专属字段 */
export function cleanBaby(input) {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const due = String(src.due_date ?? '').slice(0, 10);
  return {
    name: cleanText(src.name, 32) || '',
    birth_date: isDate(String(src.birth_date ?? '').slice(0, 10)) ? String(src.birth_date).slice(0, 10) : '',
    gender: src.gender === 'female' ? 'female' : 'male',
    due_date: isDate(due) ? due : null,
    color: BABY_COLORS.includes(src.color) ? src.color : 'pink',
    note: cleanText(src.note, 500)
  };
}

/** 构建 v2 备份对象。records 由调用方按白名单一一查出（可含 created_by_name / created_by_username） */
export function buildBackup({ baby, members = [], records = {}, whoSource = '' }) {
  const safeMembers = (Array.isArray(members) ? members : []).map(m => ({
    username: cleanText(m.username, 32) || '',
    display_name: cleanText(m.display_name, 32) || '',
    role: ROLES.includes(m.role) ? m.role : 'viewer',
    relation: cleanText(m.relation, 16)
  })).filter(m => m.username);
  return {
    app: 'baby-journal',
    schemaVersion: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    whoSource,
    scope: 'baby',
    baby: cleanBaby(baby),
    members: safeMembers,
    records: records && typeof records === 'object' && !Array.isArray(records) ? records : {}
  };
}

/**
 * 内容指纹：用「集合名 + 白名单字段的稳定键值对」生成。
 * 刻意排除 id / baby_id / user_id / created_at / 记录人 —— 这些是本机专属字段，
 * 换机后必然不同，但业务内容相同的记录应被视为同一条（merge 模式据此去重）。
 */
export function fingerprintOf(key, def, data) {
  const stable = JSON.stringify(Object.keys(def.fields).sort().map(k => [k, data[k] ?? null]));
  return crypto.createHash('sha1').update(`${key}|${stable}`).digest('hex');
}

/**
 * 严格校验一份备份文件。全部记录先归一化、全部通过才允许写库，避免部分导入。
 * 返回 { ok, error, baby, members, records, stats, version }
 */
export function validateBackup(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, error: '备份内容必须是 JSON 对象' };
  }
  if (payload.app !== 'baby-journal') {
    return { ok: false, error: '这不是小芽日记的备份文件（缺少 app 标识）' };
  }
  const baby = cleanBaby(payload.baby);
  if (!baby.name) return { ok: false, error: '备份文件缺少宝宝昵称' };
  if (!baby.birth_date) return { ok: false, error: '备份文件中的出生日期不合法（应为 YYYY-MM-DD）' };
  if (!payload.records || typeof payload.records !== 'object' || Array.isArray(payload.records)) {
    return { ok: false, error: '备份文件缺少 records 记录区' };
  }

  const version = Number(payload.schemaVersion) || 1;
  const members = (Array.isArray(payload.members) ? payload.members : []).map(m => ({
    username: cleanText(m?.username, 32) || '',
    display_name: cleanText(m?.display_name, 32) || '',
    role: ROLES.includes(m?.role) ? m.role : 'viewer',
    relation: cleanText(m?.relation, 16)
  })).filter(m => USERNAME_RE.test(m.username));

  const records = {};
  const perCollection = {};
  const unknownKeys = [];
  let total = 0;

  for (const key of Object.keys(payload.records)) {
    if (!COLLECTIONS[key]) { unknownKeys.push(key); continue; }
    const rows = payload.records[key];
    if (rows == null) continue;
    if (!Array.isArray(rows)) return { ok: false, error: `记录集合 ${key} 格式不正确` };
    if (rows.length > MAX_PER_COLLECTION) return { ok: false, error: `记录集合 ${key} 超过 ${MAX_PER_COLLECTION} 条上限` };
    total += rows.length;
    if (total > MAX_TOTAL_RECORDS) return { ok: false, error: `备份记录总数超过 ${MAX_TOTAL_RECORDS} 条上限` };
    const def = COLLECTIONS[key];
    const normalized = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        return { ok: false, error: `${def.label}第 ${i + 1} 条记录格式不正确` };
      }
      const n = normalize(def, row);
      if (!n.ok) return { ok: false, error: `${def.label}第 ${i + 1} 条记录不合法：${n.error}` };
      normalized.push({
        data: n.data,
        fingerprint: fingerprintOf(key, def, n.data),
        createdAt: CREATED_AT_RE.test(String(row.created_at || '')) ? String(row.created_at) : null,
        authorUsername: cleanText(row.created_by_username, 32),
        authorName: cleanText(row.created_by_name, 32)
      });
    }
    records[key] = normalized;
    perCollection[key] = normalized.length;
  }
  if (!total) return { ok: false, error: '备份文件里没有可识别的记录，可能选错了文件' };

  return {
    ok: true, baby, members, records, version,
    stats: { total, perCollection, unknownKeys, exportedAt: payload.exportedAt || null, whoSource: payload.whoSource || '' }
  };
}
