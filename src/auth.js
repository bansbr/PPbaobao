import crypto from 'node:crypto';
import { db } from './db.js';

const SESSION_DAYS = 30;
export const COOKIE_NAME = 'bb_session';

export function newSalt() { return crypto.randomBytes(16).toString('hex'); }
export function hashPassword(password, salt) { return crypto.scryptSync(String(password), salt, 64).toString('hex'); }
export function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function hashToken(token) { return crypto.createHash('sha256').update(token).digest('hex'); }

export function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = Date.now() + SESSION_DAYS * 86400000;
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(hashToken(token), userId, expires);
  return { token, expires };
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function currentUser(req) {
  const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
  if (!token) return null;
  const row = db.prepare(`SELECT u.id, u.username, u.display_name, u.is_admin, u.enabled,
      u.must_change_password, s.expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?`).get(hashToken(token));
  // 账号被停用后，已签发的会话立即失效
  if (!row || row.expires_at < Date.now() || Number(row.enabled) !== 1) return null;
  return {
    id: row.id, username: row.username, display_name: row.display_name,
    is_admin: Number(row.is_admin) === 1,
    must_change_password: Number(row.must_change_password) === 1
  };
}

/** 修改自己的密码：校验旧密码、换盐、清掉待改密标记，并让其他设备会话失效 */
export function changePassword(req, userId, oldPassword, newPassword) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!row || !safeEqual(hashPassword(String(oldPassword || ''), row.salt), row.password_hash)) {
    return { ok: false, error: '原密码不正确' };
  }
  if (String(newPassword || '').length < 6 || String(newPassword || '').length > 128) {
    return { ok: false, error: '新密码需 6–128 位' };
  }
  const salt = newSalt();
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE users SET password_hash = ?, salt = ?, must_change_password = 0 WHERE id = ?')
      .run(hashPassword(String(newPassword), salt), salt, userId);
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?')
      .run(userId, token ? hashToken(token) : '');
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return { ok: true };
}

export function destroySession(req) {
  const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

export function sessionCookie(token, expires) {
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}; Expires=${new Date(expires).toUTCString()}`;
}
export function clearCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

/** 该用户对某宝宝的角色；无关联返回 null */
export function roleFor(userId, babyId) {
  const row = db.prepare('SELECT role, relation FROM baby_members WHERE baby_id = ? AND user_id = ?').get(babyId, userId);
  return row ? row.role : null;
}

export const CAN_WRITE = new Set(['owner', 'editor']);
