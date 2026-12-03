import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DDL, addIndexes, migrateUsers, migrateDiaperPhoto } from './schema.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'baby-journal.db');

// 使用 Node 22 内置 SQLite（node:sqlite），无需任何原生编译工具链。
export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');
db.exec('PRAGMA busy_timeout = 5000');
db.exec(DDL);
migrateUsers(db);       // 旧库平滑升级：补齐 users 的权限 / 状态列
migrateDiaperPhoto(db); // 旧库平滑升级：补齐排泄记录的照片列
addIndexes(db);

/** node:sqlite 没有内置 transaction 包装，这里做最小等价实现 */
export function transaction(fn) {
  return (...args) => {
    db.exec('BEGIN');
    try {
      const result = fn(...args);
      db.exec('COMMIT');
      return result;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };
}

/** 清理过期会话（每次启动执行一次） */
export function sweepSessions() {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
}
sweepSessions();
