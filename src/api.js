import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, transaction } from './db.js';
import { COLLECTIONS, normalize, BABY_ROLES, USERNAME_RE } from './schema.js';
import { buildBackup, validateBackup, fingerprintOf, BABY_COLUMNS } from './backup.js';
import { MILESTONES, VACCINE_SCHEDULE, ALLERGENS, DICTS, INDICATORS, BABY_COLORS } from './meta.js';
import {
  newSalt, hashPassword, safeEqual, createSession, destroySession,
  sessionCookie, clearCookie, currentUser, roleFor, CAN_WRITE, changePassword
} from './auth.js';
import { evaluateSeries, buildPercentileLines, ageInMonths, ageInDays } from '../public/js/growth.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 标准数据属于源码，放在 src/data；运行时只把 data/ 用于数据库，避免卷挂载覆盖静态数据
const WHO = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'data', 'who-lms.json'), 'utf8'));

const wrap = fn => (req, res, next) => { try { fn(req, res); } catch (e) { next(e); } };
const fail = (res, code, msg) => res.status(code).json({ error: msg });
const cleanName = s => String(s || '').replace(/[\u0000-\u001f]/g, ' ').trim();

function requireUser(req, res, next) {
  const u = currentUser(req);
  if (!u) return fail(res, 401, '请先登录');
  req.user = u;
  next();
}

/** 系统管理员专属：账号创建、启停、权限分配都挂在这里 */
function requireAdmin(req, res, next) {
  if (!req.user?.is_admin) return fail(res, 403, '仅系统管理员可管理账号与权限');
  next();
}

const cleanUsername = v => cleanName(v).toLowerCase();
const validPassword = v => {
  const s = String(v ?? '');
  return s.length >= 6 && s.length <= 128;
};

/** assignments = 该账号的完整档案权限清单；未列出的档案会移除其成员关系 */
function parseAssignments(input) {
  if (!Array.isArray(input)) return { error: '档案权限格式不正确' };
  const out = [], seen = new Set();
  for (const a of input) {
    const babyId = Number(a?.baby_id);
    const raw = a?.role;
    const role = raw == null || raw === '' || raw === 'none' ? null : String(raw);
    if (!Number.isInteger(babyId) || babyId <= 0) return { error: '档案编号不合法' };
    if (role && !BABY_ROLES.includes(role)) return { error: '档案角色不合法' };
    if (!db.prepare('SELECT 1 FROM babies WHERE id = ?').get(babyId)) return { error: `档案 ${babyId} 不存在` };
    if (seen.has(babyId)) return { error: '同一档案不能重复设置' };
    seen.add(babyId);
    out.push({ babyId, role, relation: cleanName(a?.relation).slice(0, 16) || null });
  }
  return { list: out };
}

/** 写入权限清单，返回受影响的档案 id 集合（供 owner 校验） */
function applyAssignments(userId, list) {
  const affected = new Set();
  for (const a of list) {
    affected.add(a.babyId);
    const exists = db.prepare('SELECT 1 FROM baby_members WHERE baby_id = ? AND user_id = ?').get(a.babyId, userId);
    if (a.role === null) {
      if (exists) db.prepare('DELETE FROM baby_members WHERE baby_id = ? AND user_id = ?').run(a.babyId, userId);
    } else if (exists) {
      db.prepare('UPDATE baby_members SET role = ?, relation = ? WHERE baby_id = ? AND user_id = ?')
        .run(a.role, a.relation, a.babyId, userId);
    } else {
      db.prepare('INSERT INTO baby_members (baby_id, user_id, role, relation) VALUES (?, ?, ?, ?)')
        .run(a.babyId, userId, a.role, a.relation);
    }
  }
  for (const row of db.prepare('SELECT baby_id FROM baby_members WHERE user_id = ?').all(userId)) {
    if (!affected.has(row.baby_id)) {
      db.prepare('DELETE FROM baby_members WHERE baby_id = ? AND user_id = ?').run(row.baby_id, userId);
      affected.add(row.baby_id);
    }
  }
  return affected;
}

/** 任何档案都不能变成「没有档案管理员」的孤儿 */
function ensureOwners(babyIds) {
  for (const id of babyIds) {
    const n = db.prepare("SELECT COUNT(*) AS n FROM baby_members WHERE baby_id = ? AND role = 'owner'").get(id).n;
    if (!n) {
      const name = db.prepare('SELECT name FROM babies WHERE id = ?').get(id)?.name || `#${id}`;
      return `「${name}」至少需要一名档案管理员（owner），请先指定给其他账号`;
    }
  }
  return null;
}

function publicUser(row) {
  return {
    id: row.id, username: row.username, display_name: row.display_name,
    is_admin: Number(row.is_admin) === 1, enabled: Number(row.enabled) === 1,
    must_change_password: Number(row.must_change_password) === 1, created_at: row.created_at
  };
}

/** 返回 {baby, role, babyId}；权限不足时已写响应并返回 null */
function scope(req, res, level = 'read') {
  const babyId = Number(req.params.id);
  const baby = db.prepare('SELECT * FROM babies WHERE id = ?').get(babyId);
  if (!baby) { fail(res, 404, '宝宝档案不存在'); return null; }
  const role = roleFor(req.user.id, babyId);
  if (!role) { fail(res, 403, '你不是该宝宝的照护者'); return null; }
  if (level === 'write' && !CAN_WRITE.has(role)) { fail(res, 403, '只读成员不能修改记录'); return null; }
  if (level === 'owner' && role !== 'owner') { fail(res, 403, '仅档案管理员可执行此操作'); return null; }
  return { baby, role, babyId };
}

function defOf(req, res) {
  const key = String(req.params.collection || '');
  const def = COLLECTIONS[key];
  if (!def) { fail(res, 404, '未知记录类型'); return null; }
  return { key, def };
}

export function mountApi(app) {
  const api = express.Router();
  // 导入接口需要容纳整份备份（可达数 MB），含照片的记录写入放宽到 8MB，其余维持 1MB
  const parseSmall = express.json({ limit: '1mb' });
  const parsePhoto = express.json({ limit: '8mb' });
  const parseLarge = express.json({ limit: '25mb' });
  api.use((req, res, next) => {
    if (req.path === '/import') return parseLarge(req, res, next);
    if (/^\/babies\/\d+\/records\//.test(req.path)) return parsePhoto(req, res, next);
    return parseSmall(req, res, next);
  });

  // ---------- 认证（公开注册已关闭） ----------
  api.post('/auth/register', wrap((_req, res) => {
    fail(res, 403, '系统已关闭自主注册，请联系系统管理员在「用户管理」中创建账号');
  }));

  api.post('/auth/login', wrap((req, res) => {
    const username = cleanUsername(req.body.username);
    const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!row || !safeEqual(hashPassword(String(req.body.password || ''), row.salt), row.password_hash)) {
      return fail(res, 401, '用户名或密码不正确');
    }
    if (Number(row.enabled) !== 1) return fail(res, 403, '该账号已被停用，请联系系统管理员');
    const s = createSession(row.id);
    res.setHeader('Set-Cookie', sessionCookie(s.token, s.expires));
    res.json({
      user: {
        id: row.id, username: row.username, display_name: row.display_name,
        is_admin: Number(row.is_admin) === 1,
        must_change_password: Number(row.must_change_password) === 1
      }
    });
  }));

  api.post('/auth/logout', wrap((req, res) => {
    destroySession(req);
    res.setHeader('Set-Cookie', clearCookie());
    res.json({ ok: true });
  }));

  // ---------- 静态元数据（公开） ----------
  api.get('/meta', wrap((_req, res) => {
    res.json({ milestones: MILESTONES, vaccineSchedule: VACCINE_SCHEDULE, allergens: ALLERGENS, dicts: DICTS, indicators: INDICATORS, whoMeta: WHO.meta });
  }));

  api.get('/who', wrap((_req, res) => res.json(WHO)));

  api.use(requireUser);

  // 任何登录用户都能改自己的密码；初始管理员的弱口令靠这条闭环
  api.post('/auth/change-password', wrap((req, res) => {
    const r = changePassword(req, req.user.id, req.body?.old_password, req.body?.new_password);
    if (!r.ok) return fail(res, 400, r.error);
    res.json({ ok: true });
  }));

  // ---------- 当前用户与宝宝 ----------
  api.get('/me', wrap((req, res) => {
    const babies = db.prepare(`SELECT b.*, m.role, m.relation FROM babies b
      JOIN baby_members m ON m.baby_id = b.id WHERE m.user_id = ? ORDER BY b.created_at DESC`).all(req.user.id);
    res.json({ user: req.user, babies, myId: req.user.id });
  }));

  // ---------- 系统管理员：账号与权限 ----------
  const admin = express.Router();
  admin.use(requireAdmin);

  admin.get('/users', wrap((req, res) => {
    const users = db.prepare(`SELECT id, username, display_name, is_admin, enabled,
      must_change_password, created_at FROM users ORDER BY id`).all();
    const babies = db.prepare('SELECT id, name, birth_date, gender FROM babies ORDER BY id').all();
    const links = db.prepare(`SELECT m.user_id, m.baby_id, m.role, m.relation, b.name AS baby_name
      FROM baby_members m JOIN babies b ON b.id = m.baby_id ORDER BY m.baby_id`).all();
    const byUser = new Map();
    for (const l of links) {
      if (!byUser.has(l.user_id)) byUser.set(l.user_id, []);
      byUser.get(l.user_id).push(l);
    }
    res.json({
      users: users.map(u => ({ ...publicUser(u), roles: byUser.get(u.id) || [] })),
      babies, myId: req.user.id
    });
  }));

  admin.post('/users', wrap((req, res) => {
    const body = req.body || {};
    const username = cleanUsername(body.username);
    const display = cleanName(body.display_name) || username;
    const password = String(body.password ?? '');
    if (!USERNAME_RE.test(username)) return fail(res, 400, '用户名需 2–32 位（字母、数字、下划线、中文、点或连字符）');
    if (display.length > 32) return fail(res, 400, '昵称过长');
    if (!validPassword(password)) return fail(res, 400, '密码需 6–128 位');
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return fail(res, 409, '该用户名已存在');
    const isAdmin = body.is_admin === true || body.is_admin === 1;
    const parsed = parseAssignments(body.assignments ?? []);
    if (parsed.error) return fail(res, 400, parsed.error);

    const id = transaction(() => {
      const salt = newSalt();
      const info = db.prepare(`INSERT INTO users
        (username, display_name, password_hash, salt, is_admin, enabled, must_change_password)
        VALUES (?, ?, ?, ?, ?, 1, 0)`)
        .run(username, display, hashPassword(password, salt), salt, isAdmin ? 1 : 0);
      const uid = Number(info.lastInsertRowid);
      const affected = applyAssignments(uid, parsed.list);
      const err = ensureOwners(affected);
      if (err) throw Object.assign(new Error(err), { status: 400 });
      return uid;
    })();
    res.status(201).json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id)) });
  }));

  admin.patch('/users/:userId', wrap((req, res) => {
    const body = req.body || {};
    const id = Number(req.params.userId);
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!target) return fail(res, 404, '账号不存在');
    if (id === req.user.id && (body.is_admin === false || body.enabled === false)) {
      return fail(res, 400, '不能停用或降级自己的系统管理员账号');
    }
    const willLoseAdmin = target.is_admin && (body.is_admin === false || body.enabled === false);
    if (willLoseAdmin) {
      const n = db.prepare('SELECT COUNT(*) AS n FROM users WHERE is_admin = 1 AND enabled = 1').get().n;
      if (n <= 1) return fail(res, 400, '系统至少保留一名可用的系统管理员');
    }
    const sets = [], vals = [];
    if ('display_name' in body) {
      const d = cleanName(body.display_name);
      if (!d || d.length > 32) return fail(res, 400, '昵称需 1–32 字');
      sets.push('display_name = ?'); vals.push(d);
    }
    if ('is_admin' in body) { sets.push('is_admin = ?'); vals.push(body.is_admin === true || body.is_admin === 1 ? 1 : 0); }
    if ('enabled' in body) { sets.push('enabled = ?'); vals.push(body.enabled === true || body.enabled === 1 ? 1 : 0); }
    if ('must_change_password' in body) {
      sets.push('must_change_password = ?'); vals.push(body.must_change_password === true || body.must_change_password === 1 ? 1 : 0);
    }
    if ('password' in body && body.password) {
      if (!validPassword(body.password)) return fail(res, 400, '新密码需 6–128 位');
      const salt = newSalt();
      sets.push('password_hash = ?', 'salt = ?', 'must_change_password = ?');
      vals.push(hashPassword(String(body.password), salt), salt, 1);
    }
    let parsed = null;
    if ('assignments' in body) {
      parsed = parseAssignments(body.assignments);
      if (parsed.error) return fail(res, 400, parsed.error);
    }
    if (!sets.length && !parsed) return fail(res, 400, '没有可更新的字段');

    transaction(() => {
      if (sets.length) db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
      // 改密码 / 停用后踢掉该账号的全部会话，立即生效
      if ((('password' in body) && body.password) || body.enabled === false) {
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      }
      if (parsed) {
        const affected = applyAssignments(id, parsed.list);
        const err = ensureOwners(affected);
        if (err) throw Object.assign(new Error(err), { status: 400 });
      }
    })();
    res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id)) });
  }));

  admin.delete('/users/:userId', wrap((req, res) => {
    const id = Number(req.params.userId);
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!target) return fail(res, 404, '账号不存在');
    if (id === req.user.id) return fail(res, 400, '不能删除当前登录的账号');
    if (Number(target.is_admin) === 1 && Number(target.enabled) === 1) {
      const n = db.prepare('SELECT COUNT(*) AS n FROM users WHERE is_admin = 1 AND enabled = 1').get().n;
      if (n <= 1) return fail(res, 400, '系统至少保留一名可用的系统管理员');
    }
    const reassigned = transaction(() => {
      let n = 0;
      // 历史记录保留，记录人统一转给执行删除的管理员，避免外键悬挂与记录丢失
      for (const def of Object.values(COLLECTIONS)) {
        n += db.prepare(`UPDATE ${def.table} SET user_id = ? WHERE user_id = ?`).run(req.user.id, id).changes;
      }
      const owned = db.prepare("SELECT baby_id FROM baby_members WHERE user_id = ? AND role = 'owner'").all(id);
      db.prepare('DELETE FROM baby_members WHERE user_id = ?').run(id);
      for (const { baby_id } of owned) {
        const left = db.prepare("SELECT COUNT(*) AS n FROM baby_members WHERE baby_id = ? AND role = 'owner'").get(baby_id).n;
        if (!left) {
          // 优先把现有成员提为档案管理员；若该档案已无人，则把执行删除的管理员设为 owner
          const first = db.prepare('SELECT user_id FROM baby_members WHERE baby_id = ? ORDER BY joined_at LIMIT 1').get(baby_id);
          if (first) db.prepare("UPDATE baby_members SET role = 'owner' WHERE baby_id = ? AND user_id = ?").run(baby_id, first.user_id);
          else db.prepare("INSERT INTO baby_members (baby_id, user_id, role, relation) VALUES (?, ?, 'owner', '系统管理员')").run(baby_id, req.user.id);
        }
      }
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM users WHERE id = ?').run(id);
      return n;
    })();
    res.json({ ok: true, reassigned });
  }));

  api.use('/admin', admin);

  api.post('/babies', wrap((req, res) => {
    const name = cleanName(req.body.name).slice(0, 32);
    const birth = String(req.body.birth_date || '').slice(0, 10);
    const gender = req.body.gender === 'female' ? 'female' : 'male';
    if (!name) return fail(res, 400, '请填写宝宝昵称');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(birth) || Number.isNaN(new Date(`${birth}T00:00:00`).getTime())) return fail(res, 400, '出生日期格式应为 YYYY-MM-DD');
    const due = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body.due_date || '')) ? String(req.body.due_date).slice(0, 10) : null;
    const color = BABY_COLORS.includes(req.body.color) ? req.body.color : 'pink';
    const relation = cleanName(req.body.relation).slice(0, 16) || '妈妈';
    const tx = transaction(() => {
      const info = db.prepare('INSERT INTO babies (name, birth_date, gender, due_date, color, note) VALUES (?, ?, ?, ?, ?, ?)')
        .run(name, birth, gender, due, color, cleanName(req.body.note).slice(0, 500) || null);
      db.prepare('INSERT INTO baby_members (baby_id, user_id, role, relation) VALUES (?, ?, ?, ?)')
        .run(info.lastInsertRowid, req.user.id, 'owner', relation);
      return info.lastInsertRowid;
    });
    const id = tx();
    res.json({ baby: db.prepare('SELECT * FROM babies WHERE id = ?').get(id) });
  }));

  api.patch('/babies/:id', wrap((req, res) => {
    const s = scope(req, res, 'owner'); if (!s) return;
    const allowed = ['name', 'birth_date', 'gender', 'due_date', 'color', 'note'];
    if ('color' in req.body && !BABY_COLORS.includes(req.body.color)) {
      return fail(res, 400, '主题色不合法');
    }
    const sets = [], vals = [];
    for (const k of allowed) {
      if (!(k in req.body)) continue;
      sets.push(`${k} = ?`); vals.push(cleanName(req.body[k]).slice(0, 500) || null);
    }
    if (!sets.length) return fail(res, 400, '没有可更新的字段');
    db.prepare(`UPDATE babies SET ${sets.join(', ')} WHERE id = ?`).run(...vals, s.babyId);
    res.json({ baby: db.prepare('SELECT * FROM babies WHERE id = ?').get(s.babyId) });
  }));

  // 删除整份宝宝档案：连同该档案下所有记录（含照片）与照护者关系一并清除
  api.delete('/babies/:id', wrap((req, res) => {
    const babyId = Number(req.params.id);
    const target = db.prepare('SELECT * FROM babies WHERE id = ?').get(babyId);
    if (!target) return fail(res, 404, '宝宝档案不存在');
    const role = roleFor(req.user.id, babyId);
    if (role !== 'owner' && !req.user.is_admin) {
      return fail(res, 403, '仅档案管理员或系统管理员可删除宝宝档案');
    }
    // 二次确认：必须完整输入宝宝昵称，避免误删整份成长记录
    if (String(req.body?.confirm_name ?? '').trim() !== target.name) {
      return fail(res, 400, '请完整输入宝宝昵称以确认删除');
    }
    const result = transaction(() => {
      let records = 0;
      for (const def of Object.values(COLLECTIONS)) {
        records += db.prepare(`DELETE FROM ${def.table} WHERE baby_id = ?`).run(babyId).changes;
      }
      const members = db.prepare('DELETE FROM baby_members WHERE baby_id = ?').run(babyId).changes;
      db.prepare('DELETE FROM babies WHERE id = ?').run(babyId);
      return { records, members };
    })();
    res.json({ ok: true, name: target.name, ...result });
  }));

  api.get('/babies/:id/members', wrap((req, res) => {
    const s = scope(req, res); if (!s) return;
    const members = db.prepare(`SELECT u.id, u.username, u.display_name, m.role, m.relation, m.joined_at
      FROM baby_members m JOIN users u ON u.id = m.user_id WHERE m.baby_id = ? ORDER BY m.joined_at`).all(s.babyId);
    res.json({ members, myRole: s.role });
  }));

  // 账号的创建与档案权限分配统一归系统管理员（/admin/users），
  // 这里保留「按用户名把已有账号加入档案」的兼容入口，但不再隐式创建账号。
  api.post('/babies/:id/members', wrap((req, res) => {
    if (!req.user.is_admin) return fail(res, 403, '账号与权限由系统管理员在「用户管理」中统一分配');
    const babyId = Number(req.params.id);
    if (!db.prepare('SELECT 1 FROM babies WHERE id = ?').get(babyId)) return fail(res, 404, '宝宝档案不存在');
    const username = cleanUsername(req.body.username);
    const role = BABY_ROLES.includes(req.body.role) ? req.body.role : 'viewer';
    const relation = cleanName(req.body.relation).slice(0, 16) || null;
    if (!USERNAME_RE.test(username)) return fail(res, 400, '用户名不合法');
    const user = db.prepare('SELECT id, username, display_name, enabled FROM users WHERE username = ?').get(username);
    if (!user) return fail(res, 404, '该账号不存在，请先到「用户管理」创建账号');
    if (Number(user.enabled) !== 1) return fail(res, 400, '该账号已停用');
    if (db.prepare('SELECT 1 FROM baby_members WHERE baby_id = ? AND user_id = ?').get(babyId, user.id)) {
      return fail(res, 409, '该成员已在档案中');
    }
    db.prepare('INSERT INTO baby_members (baby_id, user_id, role, relation) VALUES (?, ?, ?, ?)')
      .run(babyId, user.id, role, relation);
    res.json({ user, role, relation });
  }));

  api.delete('/babies/:id/members/:userId', wrap((req, res) => {
    if (!req.user.is_admin) return fail(res, 403, '账号与权限由系统管理员在「用户管理」中统一分配');
    const babyId = Number(req.params.id);
    const target = Number(req.params.userId);
    if (!db.prepare('SELECT 1 FROM babies WHERE id = ?').get(babyId)) return fail(res, 404, '宝宝档案不存在');
    const row = db.prepare('SELECT role FROM baby_members WHERE baby_id = ? AND user_id = ?').get(babyId, target);
    if (!row) return fail(res, 404, '成员不存在');
    if (row.role === 'owner') {
      const owners = db.prepare("SELECT COUNT(*) AS n FROM baby_members WHERE baby_id = ? AND role = 'owner'").get(babyId).n;
      if (owners <= 1) return fail(res, 400, '该档案至少需要一名档案管理员');
    }
    db.prepare('DELETE FROM baby_members WHERE baby_id = ? AND user_id = ?').run(babyId, target);
    res.json({ ok: true });
  }));

  // ---------- 通用记录 CRUD ----------
  api.get('/babies/:id/records/:collection', wrap((req, res) => {
    const s = scope(req, res); if (!s) return;
    const d = defOf(req, res); if (!d) return;
    const { def } = d;
    const where = ['baby_id = ?'], args = [s.babyId];
    if (req.query.from) { where.push(`substr(${def.timeField}, 1, 10) >= ?`); args.push(String(req.query.from).slice(0, 10)); }
    if (req.query.to) { where.push(`substr(${def.timeField}, 1, 10) <= ?`); args.push(String(req.query.to).slice(0, 10)); }
    const limit = Math.min(2000, Math.max(1, Number(req.query.limit) || 300));
    const items = db.prepare(`SELECT t.*, (SELECT display_name FROM users WHERE id = t.user_id) AS created_by_name
      FROM ${def.table} t WHERE ${where.join(' AND ')} ORDER BY ${def.order} LIMIT ?`).all(...args, limit);
    res.json({ items, myRole: s.role });
  }));

  api.post('/babies/:id/records/:collection', wrap((req, res) => {
    const s = scope(req, res, 'write'); if (!s) return;
    const d = defOf(req, res); if (!d) return;
    const { key, def } = d;
    const n = normalize(def, req.body);
    if (!n.ok) return fail(res, 400, n.error);
    const data = n.data;
    const cols = ['baby_id', 'user_id', ...Object.keys(data)];
    const vals = [s.babyId, req.user.id, ...Object.values(data)];
    let extra = null;
    const tx = transaction(() => {
      const info = db.prepare(`INSERT INTO ${def.table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...vals);
      // 喂养记录中标记「首次引入过敏原」时，同步写入过敏原引入台账
      if (key === 'feeding' && data.is_first_intro && data.allergen_name) {
        const it = db.prepare(`INSERT INTO allergen_introductions
          (baby_id, user_id, food, introduced_at, reaction, severity, note) VALUES (?, ?, ?, ?, ?, ?, ?)`)
          .run(s.babyId, req.user.id, data.allergen_name, data.occurred_at, data.reaction || 'none',
            data.reaction === 'severe' ? '严重' : (data.reaction === 'moderate' ? '中度' : null), data.reaction_note || data.note || null);
        extra = { collection: 'allergen_intro', id: Number(it.lastInsertRowid) };
      }
      return Number(info.lastInsertRowid);
    });
    const id = tx();
    const item = db.prepare(`SELECT * FROM ${def.table} WHERE id = ?`).get(id);
    res.status(201).json({ item, extra });
  }));

  api.patch('/babies/:id/records/:collection/:recId', wrap((req, res) => {
    const s = scope(req, res, 'write'); if (!s) return;
    const d = defOf(req, res); if (!d) return;
    const { def } = d;
    const n = normalize(def, req.body, { partial: true });
    if (!n.ok) return fail(res, 400, n.error);
    const keys = Object.keys(n.data);
    if (!keys.length) return fail(res, 400, '没有可更新的字段');
    const old = db.prepare(`SELECT * FROM ${def.table} WHERE id = ? AND baby_id = ?`).get(Number(req.params.recId), s.babyId);
    if (!old) return fail(res, 404, '记录不存在');
    db.prepare(`UPDATE ${def.table} SET ${keys.map(k => `${k} = ?`).join(', ')} WHERE id = ?`)
      .run(...keys.map(k => n.data[k]), old.id);
    res.json({ item: db.prepare(`SELECT * FROM ${def.table} WHERE id = ?`).get(old.id) });
  }));

  api.delete('/babies/:id/records/:collection/:recId', wrap((req, res) => {
    const s = scope(req, res, 'write'); if (!s) return;
    const d = defOf(req, res); if (!d) return;
    const info = db.prepare(`DELETE FROM ${d.def.table} WHERE id = ? AND baby_id = ?`).run(Number(req.params.recId), s.babyId);
    if (!info.changes) return fail(res, 404, '记录不存在');
    res.json({ ok: true });
  }));

  // ---------- 生长曲线评估 ----------
  api.get('/babies/:id/growth-eval', wrap((req, res) => {
    const s = scope(req, res); if (!s) return;
    const sex = s.baby.gender === 'female' ? 'female' : 'male';
    const correction = s.baby.due_date ? Math.round((new Date(`${s.baby.due_date}T00:00:00`) - new Date(`${s.baby.birth_date}T00:00:00`)) / 86400000) : 0;
    const rows = db.prepare('SELECT * FROM growth_records WHERE baby_id = ? ORDER BY measured_at ASC').all(s.babyId);
    const items = rows.map(r => ({
      ...r,
      ageMonths: ageInMonths(s.baby.birth_date, r.measured_at, correction > 0 ? correction : 0),
      eval: {}, alerts: [], level: 'ok'
    }));
    const lines = {};
    for (const [key, ind] of Object.entries(INDICATORS)) {
      // 一次给全 0–60 月，前端按所选范围裁剪，切换范围无需重新请求
      lines[key] = buildPercentileLines(WHO, key, sex, 0, 60, 0.5);
      const valid = items.filter(i => i.ageMonths != null && i.ageMonths >= 0 && i[ind.field] != null)
        .map(i => ({ id: i.id, measured_at: i.measured_at, ageMonths: i.ageMonths, value: i[ind.field] }));
      const evaluated = evaluateSeries(WHO, key, sex, valid);
      const byId = new Map(evaluated.map(e => [e.id, e]));
      for (const item of items) {
        const e = byId.get(item.id);
        if (!e) continue;
        item.eval[key] = { z: e.eval.z, percentile: e.eval.percentile, band: e.eval.band, median: e.eval.median, level: e.level };
        for (const a of e.alerts) item.alerts.push(`${ind.label}：${a}`);
        if (e.level === 'danger') item.level = 'danger';
        else if (e.level === 'warn' && item.level !== 'danger') item.level = 'warn';
      }
    }
    res.json({ baby: s.baby, sex, correctionDays: correction > 0 ? correction : 0, items: items.reverse(), lines, whoMeta: WHO.meta, myRole: s.role });
  }));

  // ---------- 今日概览 ----------
  api.get('/babies/:id/dashboard', wrap((req, res) => {
    const s = scope(req, res); if (!s) return;
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? String(req.query.date) : new Date().toLocaleDateString('sv-SE');
    const q = (sql, ...args) => db.prepare(sql).get(...args);
    const feeding = q(`SELECT COUNT(*) AS times, COALESCE(SUM(CASE WHEN type IN ('formula','breast_bottle') THEN amount_ml ELSE 0 END),0) AS milk_ml,
      COALESCE(SUM(duration_min),0) AS nursing_min
      FROM feedings WHERE baby_id = ? AND substr(occurred_at,1,10) = ?`, s.babyId, day);
    const sleep = q(`SELECT COALESCE(SUM(CASE WHEN kind != 'night_wake' THEN duration_min ELSE 0 END),0) AS sleep_min,
      COUNT(CASE WHEN kind = 'night_wake' THEN 1 END) AS wake_records,
      COALESCE(SUM(night_wakings),0) AS wakings
      FROM sleep_records WHERE baby_id = ? AND substr(started_at,1,10) = ?`, s.babyId, day);
    const diaper = q(`SELECT COUNT(*) AS total, COUNT(CASE WHEN type IN ('poo','both') THEN 1 END) AS poo
      FROM diaper_records WHERE baby_id = ? AND substr(occurred_at,1,10) = ?`, s.babyId, day);
    const lastGrowth = q('SELECT * FROM growth_records WHERE baby_id = ? ORDER BY measured_at DESC LIMIT 1', s.babyId);
    const quotes = db.prepare('SELECT * FROM quotes WHERE baby_id = ? ORDER BY said_at DESC LIMIT 3').all(s.babyId);
    const milestoneCount = q('SELECT COUNT(*) AS n FROM milestone_records WHERE baby_id = ?', s.babyId).n;
    const vaccineCount = q('SELECT COUNT(*) AS n FROM vaccination_records WHERE baby_id = ?', s.babyId).n;
    const ageMonths = ageInMonths(s.baby.birth_date, day);
    const ageDays = ageInDays(s.baby.birth_date, day);
    const pending = [];
    const doneKeys = new Set(db.prepare("SELECT vaccine_key || '|' || COALESCE(dose_label, '') AS k FROM vaccination_records WHERE baby_id = ?").all(s.babyId).map(r => r.k));
    // 只统计免疫规划（非自费）且已到月龄、尚未登记的剂次；「未登记」不等于「漏种」
    for (const v of VACCINE_SCHEDULE) {
      if (v.optional) continue;
      for (const dose of v.doses) {
        if (!doneKeys.has(`${v.key}|${dose.label}`) && dose.age <= Math.max(0, ageMonths)) {
          pending.push({ name: v.name, dose: dose.label, age: dose.age, optional: false });
        }
      }
    }
    res.json({
      date: day, ageMonths, ageDays, feeding, sleep, diaper, lastGrowth, quotes, milestoneCount, vaccineCount,
      pendingVaccines: pending.slice(0, 6), pendingCount: pending.length, myRole: s.role
    });
  }));

  // ---------- 全量导出（档案管理员）：v2 可移植备份包 ----------
  api.get('/babies/:id/export', wrap((req, res) => {
    const s = scope(req, res, 'owner'); if (!s) return;
    const members = db.prepare(`SELECT u.username, u.display_name, m.role, m.relation
      FROM baby_members m JOIN users u ON u.id = m.user_id WHERE m.baby_id = ? ORDER BY m.joined_at`).all(s.babyId);
    const records = {};
    for (const [key, def] of Object.entries(COLLECTIONS)) {
      records[key] = db.prepare(`SELECT t.*,
        (SELECT u.username FROM users u WHERE u.id = t.user_id) AS created_by_username,
        (SELECT u.display_name FROM users u WHERE u.id = t.user_id) AS created_by_name
        FROM ${def.table} t WHERE t.baby_id = ? ORDER BY ${def.order}`).all(s.babyId);
    }
    const data = buildBackup({ baby: s.baby, members, records, whoSource: WHO.meta.source });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="baby-${s.babyId}-${new Date().toISOString().slice(0, 10)}.json"`);
    res.send(JSON.stringify(data, null, 2));
  }));

  // ---------- 导入恢复（登录后即可，不要求已有宝宝） ----------
  // mode=create  新建宝宝档案并恢复全部记录（换机部署用，默认）
  // mode=replace 覆盖指定宝宝的档案配置与全部记录（仅 owner）
  // mode=merge   追加到指定宝宝，按内容指纹跳过重复（owner / editor）
  api.post('/import', wrap((req, res) => {
    const body = req.body || {};
    const mode = ['create', 'replace', 'merge'].includes(body.mode) ? body.mode : 'create';
    const targetBabyId = Number(body.targetBabyId);
    const v = validateBackup(body.payload);
    if (!v.ok) return fail(res, 400, v.error);

    let targetId = null;
    let canRestoreMembers = mode === 'create';
    if (mode !== 'create') {
      if (!Number.isInteger(targetBabyId) || targetBabyId <= 0) return fail(res, 400, '请选择要恢复到的宝宝档案');
      if (!db.prepare('SELECT 1 FROM babies WHERE id = ?').get(targetBabyId)) return fail(res, 404, '宝宝档案不存在');
      const role = roleFor(req.user.id, targetBabyId);
      if (!role) return fail(res, 403, '你不是该宝宝的照护者');
      if (mode === 'replace' && role !== 'owner') return fail(res, 403, '仅档案管理员可覆盖恢复');
      if (mode === 'merge' && !CAN_WRITE.has(role)) return fail(res, 403, '只读成员不能导入记录');
      // 成员关系属于账号权限：只有系统管理员或该档案的 owner 能通过备份改写，
      // 避免可记录成员用一份自造备份把自己/他人提升为 owner
      canRestoreMembers = req.user.is_admin || role === 'owner';
      targetId = targetBabyId;
    }

    // 事务外先算好用户映射，缩短写锁时间
    const nowCreated = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const babyCols = BABY_COLUMNS;
    const babyVals = babyCols.map(k => v.baby[k]);

    const result = transaction(() => {
      let babyId;
      if (mode === 'create') {
        const info = db.prepare(`INSERT INTO babies (${babyCols.join(', ')}) VALUES (${babyCols.map(() => '?').join(', ')})`)
          .run(...babyVals);
        babyId = Number(info.lastInsertRowid);
        const mine = v.members.find(m => m.username.toLowerCase() === req.user.username.toLowerCase());
        db.prepare('INSERT INTO baby_members (baby_id, user_id, role, relation) VALUES (?, ?, ?, ?)')
          .run(babyId, req.user.id, 'owner', mine?.relation || '妈妈');
      } else {
        babyId = targetId;
        if (mode === 'replace') {
          for (const def of Object.values(COLLECTIONS)) {
            db.prepare(`DELETE FROM ${def.table} WHERE baby_id = ?`).run(babyId);
          }
          db.prepare(`UPDATE babies SET ${babyCols.map(k => `${k} = ?`).join(', ')} WHERE id = ?`)
            .run(...babyVals, babyId);
        }
      }

      // 协作配置：按用户名匹配本机已有账号，自动重建成员关系；本机不存在的账号不伪造，列出来提示补邀请
      const restored = [], missing = [], deferred = [];
      for (const m of v.members) {
        if (!canRestoreMembers) { deferred.push(m.display_name || m.username); continue; }
        const u = db.prepare('SELECT id FROM users WHERE username = ?').get(m.username);
        if (!u) { missing.push(m.display_name || m.username); continue; }
        const exists = db.prepare('SELECT 1 FROM baby_members WHERE baby_id = ? AND user_id = ?').get(babyId, u.id);
        if (!exists) {
          // 新建档案时当前用户已强制为 owner，这里跳过重复插入
          let role = m.role;
          if (u.id === req.user.id) role = 'owner';
          db.prepare('INSERT INTO baby_members (baby_id, user_id, role, relation) VALUES (?, ?, ?, ?)')
            .run(babyId, u.id, role, m.relation);
          restored.push(m.display_name || m.username);
        }
      }

      // merge 才去重；create / replace 是完整恢复，忠实保留备份中每一条（含业务上完全相同的两条）
      const dedupe = mode === 'merge';
      const seen = new Set();
      if (dedupe) {
        for (const [key, def] of Object.entries(COLLECTIONS)) {
          for (const row of db.prepare(`SELECT * FROM ${def.table} WHERE baby_id = ?`).all(babyId)) {
            const n = normalize(def, row);
            if (n.ok) seen.add(fingerprintOf(key, def, n.data));
          }
        }
      }

      const perCollection = {};
      let inserted = 0, duplicates = 0, unmatchedAuthors = 0;
      for (const [key, def] of Object.entries(COLLECTIONS)) {
        const rows = v.records[key] || [];
        perCollection[key] = 0;
        if (!rows.length) continue;
        // 列固定取白名单，缺失字段补 null，避免各条记录键集合不一致导致参数数量不匹配
        const fieldCols = Object.keys(def.fields);
        const cols = ['baby_id', 'user_id', 'created_at', ...fieldCols];
        const stmt = db.prepare(`INSERT INTO ${def.table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`);
        for (const row of rows) {
          if (dedupe && seen.has(row.fingerprint)) { duplicates++; continue; }
          let uid = null;
          if (row.authorUsername) uid = db.prepare('SELECT id FROM users WHERE username = ?').get(row.authorUsername)?.id;
          if (!uid && row.authorName) uid = db.prepare('SELECT id FROM users WHERE display_name = ?').get(row.authorName)?.id;
          if (!uid) { uid = req.user.id; unmatchedAuthors++; }
          stmt.run(babyId, uid, row.createdAt || nowCreated, ...fieldCols.map(k => row.data[k] ?? null));
          if (dedupe) seen.add(row.fingerprint);
          perCollection[key]++; inserted++;
        }
      }

      return {
        ok: true, mode, baby: db.prepare('SELECT * FROM babies WHERE id = ?').get(babyId),
        stats: {
          inserted, duplicates, perCollection, total: v.stats.total,
          version: v.version, unknownKeys: v.stats.unknownKeys, exportedAt: v.stats.exportedAt
        },
        members: { restored, missing, deferred },
        authors: { unmatched: unmatchedAuthors, fallback: req.user.display_name }
      };
    })();
    res.json(result);
  }));

  app.use('/api', api);
}
