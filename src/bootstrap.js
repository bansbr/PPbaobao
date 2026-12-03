/**
 * 初始系统管理员的幂等初始化。
 *
 * 只在「一个管理员都没有」时动作，且绝不删除 / 改写任何既有账号：
 *   - 全新空库：创建 admin / 123456（is_admin=1）
 *   - 旧版本升级（已有账号但没有管理员）：若 admin 这个名字还空着，就新增 admin / 123456；
 *     若已被占用（旧版本里有人注册了 admin），则把该账号提升为管理员，不重置它的密码。
 *   - 已经存在管理员：什么都不做，正常升级重启也不会重复创建。
 *
 * 可通过 ADMIN_USERNAME / ADMIN_PASSWORD 覆盖初始凭据（建议部署后立即改掉）。
 */
import { db } from './db.js';
import { newSalt, hashPassword } from './auth.js';
import { USERNAME_RE } from './schema.js';

export const DEFAULT_ADMIN_USERNAME = 'admin';
export const DEFAULT_ADMIN_PASSWORD = '123456';

export function bootstrapAdmin() {
  const hasAdmin = db.prepare('SELECT 1 FROM users WHERE is_admin = 1 LIMIT 1').get();
  if (hasAdmin) return { action: 'none', username: null, usingDefaultPassword: false };

  const rawName = String(process.env.ADMIN_USERNAME || DEFAULT_ADMIN_USERNAME).trim().toLowerCase();
  const username = USERNAME_RE.test(rawName) ? rawName : DEFAULT_ADMIN_USERNAME;
  const password = String(process.env.ADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD);
  const usingDefaultPassword = password === DEFAULT_ADMIN_PASSWORD;

  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existing) {
    // 名字被旧账号占用：只提升权限，不碰它的密码与记录
    db.prepare('UPDATE users SET is_admin = 1, enabled = 1 WHERE id = ?').run(existing.id);
    return { action: 'promoted', username, usingDefaultPassword: false };
  }

  const salt = newSalt();
  db.prepare(`INSERT INTO users (username, display_name, password_hash, salt, is_admin, enabled, must_change_password)
    VALUES (?, ?, ?, ?, 1, 1, ?)`).run(
    username, '系统管理员', hashPassword(password, salt), salt, usingDefaultPassword ? 1 : 0
  );
  return { action: 'created', username, usingDefaultPassword };
}
