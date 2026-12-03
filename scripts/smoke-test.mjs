/**
 * 端到端冒烟测试（零额外依赖、零副作用）
 * 启动两个使用独立临时数据库的服务实例，验证：
 *   初始管理员 / 关闭公开注册 / 管理员建号设权 / 两级权限隔离 / 六类记录 /
 *   WHO 百分位 / v2 备份导出 / 跨实例换机恢复 / 三种导入模式 / 去重 / 事务与非法文件防护 /
 *   改密、停用、重置、删号记录转移、最后一名管理员与 owner 保护。
 * 结束后关闭进程并删除临时数据，不会污染正式数据库。
 * 用法：node scripts/smoke-test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'baby-journal-smoke-'));
const TMP2 = fs.mkdtempSync(path.join(os.tmpdir(), 'baby-journal-smoke-newpc-'));
const randomPort = offset => offset + Math.floor(Math.random() * 900);
const PORT = randomPort(39000);
const PORT2 = randomPort(41000);
const BASE = `http://127.0.0.1:${PORT}`;
const BASE2 = `http://127.0.0.1:${PORT2}`;
let serverLog = '';
const children = [];

function startInstance(port, dbPath) {
  const child = spawn(process.execPath, ['--experimental-sqlite', '--no-warnings=ExperimentalWarning', 'server.js'], {
    cwd: ROOT,
    // 固定初始凭据，避免继承宿主机的 ADMIN_* 变量干扰断言
    env: { ...process.env, PORT: String(port), DB_PATH: dbPath, HOST: '127.0.0.1', ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: '123456' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', d => { serverLog += d; });
  child.stderr.on('data', d => { serverLog += d; });
  children.push(child);
  return child;
}
startInstance(PORT, path.join(TMP, 'test.db'));

const wait = ms => new Promise(r => setTimeout(r, ms));
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log(`  ✓ ${name}`); };

async function call(method, url, body, { cookie = '', expect = 200, base = BASE } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const setCookie = res.headers.get('set-cookie') || '';
  let data = null;
  try { data = await res.json(); } catch { data = (await res.text().catch(() => '')); }
  assert.equal(res.status, expect, `${method} ${url} 期望 ${expect}，实际 ${res.status}：${JSON.stringify(data).slice(0, 240)}`);
  return { data, setCookie: setCookie.split(';')[0] };
}

async function waitReady(base) {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${base}/api/health`); if (r.ok) return; } catch { /* 等待启动 */ }
    await wait(120);
  }
  throw new Error(`服务未能启动：${serverLog.slice(-600)}`);
}

const today = new Date().toISOString().slice(0, 10);
const at = `${today}T09:30`;
const suffix = Math.random().toString(36).slice(2, 8);
const mamaName = `mama_${suffix}`;
const grandmaName = `grandma_${suffix}`;
const papaName = `papa_${suffix}`;
const ADMIN_PW = '123456';
const MAMA_PW = 'test12345';

try {
  await waitReady(BASE);
  check('服务启动与健康检查', () => {});

  /* ------------------------------------------------------ 初始管理员与注册关闭 */
  const reg = await call('POST', '/api/auth/register', { username: `intruder_${suffix}`, password: 'abc12345' }, { expect: 403 });
  assert.match(reg.data.error, /关闭自主注册/);
  check('公开注册接口已关闭（403）', () => {});

  const adminLogin = await call('POST', '/api/auth/login', { username: 'admin', password: ADMIN_PW });
  const adminCookie = adminLogin.setCookie;
  assert.ok(adminCookie.startsWith('bb_session='));
  assert.equal(adminLogin.data.user.is_admin, true);
  assert.equal(adminLogin.data.user.must_change_password, true);
  const meAdmin = await call('GET', '/api/me', undefined, { cookie: adminCookie });
  assert.equal(meAdmin.data.user.is_admin, true);
  assert.equal(meAdmin.data.babies.length, 0, '初始管理员不应被硬塞进任何宝宝档案');
  check('初始管理员 admin/123456 登录、is_admin 与待改密标记', () => {});

  const list0 = await call('GET', '/api/admin/users', undefined, { cookie: adminCookie });
  assert.equal(list0.data.users.length, 1);
  assert.equal(list0.data.users[0].username, 'admin');
  assert.ok(Array.isArray(list0.data.babies));
  check('管理员可见全局账号列表与档案清单', () => {});

  const createdMama = await call('POST', '/api/admin/users', {
    username: mamaName, password: MAMA_PW, display_name: '妈妈', is_admin: false, assignments: []
  }, { cookie: adminCookie, expect: 201 });
  const mamaId = createdMama.data.user.id;
  assert.equal(createdMama.data.user.is_admin, false);
  check('管理员创建普通账号（无需也不允许自助注册）', () => {});

  const mamaLogin = await call('POST', '/api/auth/login', { username: mamaName, password: MAMA_PW });
  const cookie = mamaLogin.setCookie;
  assert.equal(mamaLogin.data.user.is_admin, false);
  check('普通账号可登录，但不具备系统管理员权限', () => {});

  await call('GET', '/api/admin/users', undefined, { cookie, expect: 403 });
  await call('POST', '/api/admin/users', { username: `evil_${suffix}`, password: 'abc12345' }, { cookie, expect: 403 });
  check('普通账号访问 / 调用管理员接口全部被拒绝', () => {});

  const born = '2025-05-10';
  const created = await call('POST', '/api/babies', { name: '小芽', birth_date: born, gender: 'female', relation: '妈妈' }, { cookie });
  const babyId = created.data.baby.id;
  const me1 = await call('GET', '/api/me', undefined, { cookie });
  assert.equal(me1.data.babies[0].role, 'owner');
  check('创建宝宝档案，创建者自动成为档案管理员 owner', () => {});

  /* 主题色：字典、保存回读、非法值拒绝 */
  const metaRes = await call('GET', '/api/meta');
  assert.deepEqual(metaRes.data.dicts.babyColors, ['pink', 'amber', 'mint', 'purple', 'lemon']);
  assert.equal(metaRes.data.dicts.babyThemes.length, 5);
  assert.equal(metaRes.data.dicts.babyThemes[2].label, '薄荷绿');
  check('元数据提供主题色白名单与中文色卡', () => {});

  await call('PATCH', `/api/babies/${babyId}`, { color: 'purple' }, { cookie });
  assert.equal((await call('GET', '/api/me', undefined, { cookie })).data.babies[0].color, 'purple');
  await call('PATCH', `/api/babies/${babyId}`, { color: '<script>alert(1)</script>' }, { cookie, expect: 400 });
  assert.equal((await call('GET', '/api/me', undefined, { cookie })).data.babies[0].color, 'purple', '非法主题色不得改动原值');
  const dumpColor = await call('GET', `/api/babies/${babyId}/export`, undefined, { cookie });
  assert.equal(dumpColor.data.baby.color, 'purple', '导出的配置包应带主题色');
  await call('PATCH', `/api/babies/${babyId}`, { color: 'pink' }, { cookie });
  check('主题色可保存并回读，非法值整条拒绝，导出包含主题色', () => {});

  const createdGrandma = await call('POST', '/api/admin/users', {
    username: grandmaName, password: 'test12345', display_name: '外婆', is_admin: false,
    assignments: [{ baby_id: babyId, role: 'viewer', relation: '外婆' }]
  }, { cookie: adminCookie, expect: 201 });
  const grandmaId = createdGrandma.data.user.id;
  const list1 = await call('GET', '/api/admin/users', undefined, { cookie: adminCookie });
  const grandmaRow = list1.data.users.find(u => u.id === grandmaId);
  assert.equal(grandmaRow.roles.length, 1);
  assert.equal(grandmaRow.roles[0].role, 'viewer');
  const vLogin = await call('POST', '/api/auth/login', { username: grandmaName, password: 'test12345' });
  const vCookie = vLogin.setCookie;
  check('管理员建号时一步分配「只读」档案权限', () => {});

  /* ------------------------------------------------------ 六大模块与 WHO 评估 */
  const f1 = await call('POST', `/api/babies/${babyId}/records/feeding`, {
    occurred_at: at, type: 'solid', food_name: '蛋黄泥', is_first_intro: 1,
    allergen_name: '鸡蛋', reaction: 'mild', reaction_note: '口周轻微红疹'
  }, { cookie, expect: 201 });
  assert.ok(f1.data.extra?.collection === 'allergen_intro');
  const intro = await call('GET', `/api/babies/${babyId}/records/allergen_intro`, undefined, { cookie });
  assert.equal(intro.data.items.length, 1);
  assert.equal(intro.data.items[0].food, '鸡蛋');
  check('辅食记录联动写入过敏原引入台账', () => {});

  await call('POST', `/api/babies/${babyId}/records/feeding`, { occurred_at: at, type: 'formula', amount_ml: 120 }, { cookie, expect: 201 });
  await call('POST', `/api/babies/${babyId}/records/sleep`, { started_at: `${today}T21:00`, ended_at: `${today}T22:00`, kind: 'night', duration_min: 480, night_wakings: 2 }, { cookie, expect: 201 });
  await call('POST', `/api/babies/${babyId}/records/diaper`, { occurred_at: at, type: 'poo', stool_color: '金黄' }, { cookie, expect: 201 });
  await call('POST', `/api/babies/${babyId}/records/jaundice`, { occurred_at: at, value_mgdl: 8.5, site: '面部' }, { cookie, expect: 201 });
  check('喂养/睡眠夜醒/排泄/黄疸记录写入', () => {});

  await call('POST', `/api/babies/${babyId}/records/growth`, { measured_at: '2026-05-10', weight_kg: 9.2, height_cm: 74, head_cm: 45 }, { cookie, expect: 201 });
  await call('POST', `/api/babies/${babyId}/records/growth`, { measured_at: '2026-08-10', weight_kg: 6.1, height_cm: 78, head_cm: 46 }, { cookie, expect: 201 });
  const ge = await call('GET', `/api/babies/${babyId}/growth-eval`, undefined, { cookie });
  assert.equal(ge.data.items.length, 2);
  assert.equal(ge.data.sex, 'female');
  const bad = ge.data.items.find(i => i.weight_kg === 6.1);
  assert.ok(bad.eval.weight.percentile < 3, '低体重应落在 P3 以下');
  assert.equal(bad.level, 'danger');
  assert.equal(ge.data.lines.weight.length, 5);
  check('WHO 百分位计算、跨线下移与标红判定', () => {});

  await call('POST', `/api/babies/${babyId}/records/milestone`, { milestone_key: 'first_tooth', achieved_at: '2026-01-10' }, { cookie, expect: 201 });
  await call('POST', `/api/babies/${babyId}/records/vaccination`, { vaccine_key: 'mmr', dose_label: '第 1 剂', administered_at: '2026-01-10' }, { cookie, expect: 201 });
  await call('POST', `/api/babies/${babyId}/records/checkup`, { visited_at: '2026-05-10', hospital: '妇幼保健院', weight_kg: 9.2 }, { cookie, expect: 201 });
  await call('POST', `/api/babies/${babyId}/records/medication`, { name: '维生素 D', dose: '400 IU' }, { cookie, expect: 201 });
  await call('POST', `/api/babies/${babyId}/records/allergy`, { allergen: '鸡蛋', status: 'active', severity: '轻微' }, { cookie, expect: 201 });
  await call('POST', `/api/babies/${babyId}/records/quote`, { said_at: at, content: '月亮在跟着我走', context: '晚上回家路上，指着天上的月亮' }, { cookie, expect: 201 });
  check('里程碑/接种/儿保/用药/过敏史/童言写入', () => {});

  const dash = await call('GET', `/api/babies/${babyId}/dashboard?date=${today}`, undefined, { cookie });
  assert.equal(dash.data.feeding.times, 2);
  assert.equal(dash.data.feeding.milk_ml, 120);
  assert.equal(dash.data.diaper.total, 1);
  assert.equal(dash.data.sleep.wakings, 2);
  assert.equal(dash.data.quotes.length, 1);
  check('今日概览统计与童言快照', () => {});

  const injection = await call('POST', `/api/babies/${babyId}/records/feeding`, { occurred_at: at, type: 'formula', amount_ml: 90, evil_col: 'DROP TABLE feedings;' }, { cookie, expect: 201 });
  assert.ok(!('evil_col' in injection.data.item));
  assert.equal((await call('GET', `/api/babies/${babyId}/records/feeding`, undefined, { cookie })).data.items.length, 3);
  await call('PATCH', `/api/babies/${babyId}/records/feeding/${injection.data.item.id}`, { amount_ml: 150 }, { cookie });
  await call('DELETE', `/api/babies/${babyId}/records/feeding/${injection.data.item.id}`, undefined, { cookie });
  check('未知字段白名单过滤、记录编辑与删除', () => {});

  await call('GET', `/api/babies/${babyId}/records/feeding`, undefined, { cookie: vCookie });
  await call('POST', `/api/babies/${babyId}/records/feeding`, { occurred_at: at, type: 'formula' }, { cookie: vCookie, expect: 403 });
  await call('GET', `/api/babies/${babyId}/export`, undefined, { cookie: vCookie, expect: 403 });
  await call('PATCH', `/api/babies/${babyId}`, { name: '篡改' }, { cookie: vCookie, expect: 403 });
  await call('POST', `/api/babies/${babyId}/members`, { username: 'admin', role: 'owner' }, { cookie: vCookie, expect: 403 });
  check('只读成员可查看，不可写入/导出/改档案/分配权限', () => {});

  /* ------------------------------------------------------ v2 备份包 */
  const exported = await fetch(`${BASE}/api/babies/${babyId}/export`, { headers: { Cookie: cookie } });
  assert.equal(exported.status, 200);
  const dump = await exported.json();
  assert.ok(dump.records.quote.length === 1 && dump.records.growth.length === 2);
  assert.equal(dump.schemaVersion, 2);
  assert.equal(dump.scope, 'baby');
  assert.equal(dump.members.length, 2);
  assert.ok(dump.members.some(m => m.role === 'owner') && dump.members.some(m => m.role === 'viewer'));
  assert.equal(dump.records.quote[0].created_by_username, mamaName);
  assert.equal(dump.records.quote[0].created_by_name, '妈妈');
  assert.ok(!JSON.stringify(dump).includes('password_hash'));
  check('管理员全量导出 v2 备份（含档案/成员/记录人，不含密码哈希）', () => {});
  const totalRecords = Object.values(dump.records).reduce((n, arr) => n + arr.length, 0);

  /* ---------------------------------------------- 第二个独立实例 = 换机后的新机器 */
  startInstance(PORT2, path.join(TMP2, 'test.db'));
  await waitReady(BASE2);
  const admin2 = await call('POST', '/api/auth/login', { username: 'admin', password: ADMIN_PW }, { base: BASE2 });
  const adminCookie2 = admin2.setCookie;
  await call('POST', '/api/admin/users', {
    username: mamaName, password: 'brandnew', display_name: '妈妈', assignments: []
  }, { cookie: adminCookie2, base: BASE2, expect: 201 });
  const newPcLogin = await call('POST', '/api/auth/login', { username: mamaName, password: 'brandnew' }, { base: BASE2 });
  const cookie2 = newPcLogin.setCookie;
  assert.equal((await call('GET', '/api/me', undefined, { cookie: cookie2, base: BASE2 })).data.babies.length, 0);
  const imp = await call('POST', '/api/import', { payload: dump, mode: 'create' }, { cookie: cookie2, base: BASE2 });
  const newBabyId = imp.data.baby.id;
  assert.equal(imp.data.stats.inserted, totalRecords);
  assert.equal(imp.data.baby.name, '小芽');
  assert.equal(imp.data.baby.birth_date, born);
  assert.equal(imp.data.baby.gender, 'female');
  assert.equal(imp.data.authors.unmatched, 0, '同名账号应自动对上原始记录人');
  assert.equal(imp.data.members.missing.length, 1, '本机不存在的照护者应列出待补');
  check('换机部署：新库用管理员建同名账号 → 空状态直接导入恢复', () => {});

  const me2 = await call('GET', '/api/me', undefined, { cookie: cookie2, base: BASE2 });
  assert.equal(me2.data.babies.length, 1);
  assert.equal(me2.data.babies[0].role, 'owner');
  for (const [key, arr] of Object.entries(dump.records)) {
    const r = await call('GET', `/api/babies/${newBabyId}/records/${key}`, undefined, { cookie: cookie2, base: BASE2 });
    assert.equal(r.data.items.length, arr.length, `集合 ${key} 恢复数量不一致`);
  }
  const quote2 = await call('GET', `/api/babies/${newBabyId}/records/quote`, undefined, { cookie: cookie2, base: BASE2 });
  assert.equal(quote2.data.items[0].content, '月亮在跟着我走');
  assert.equal(quote2.data.items[0].context, '晚上回家路上，指着天上的月亮');
  assert.equal(quote2.data.items[0].created_by_name, '妈妈');
  const ge2 = await call('GET', `/api/babies/${newBabyId}/growth-eval`, undefined, { cookie: cookie2, base: BASE2 });
  assert.equal(ge2.data.items.find(i => i.weight_kg === 6.1).level, 'danger');
  check('恢复后 12 个集合数量、童言语境、记录人、WHO 评估全部一致', () => {});

  const merge1 = await call('POST', '/api/import', { payload: dump, mode: 'merge', targetBabyId: newBabyId }, { cookie: cookie2, base: BASE2 });
  assert.equal(merge1.data.stats.inserted, 0);
  assert.equal(merge1.data.stats.duplicates, totalRecords);
  assert.equal((await call('GET', `/api/babies/${newBabyId}/records/feeding`, undefined, { cookie: cookie2, base: BASE2 })).data.items.length, dump.records.feeding.length);
  check('追加模式按内容指纹去重，重复导入不翻倍', () => {});

  await call('POST', `/api/babies/${babyId}/records/quote`, { said_at: at, content: '会被覆盖掉的临时记录' }, { cookie, expect: 201 });
  const replace = await call('POST', '/api/import', { payload: dump, mode: 'replace', targetBabyId: babyId }, { cookie });
  assert.equal(replace.data.stats.inserted, totalRecords);
  const quoteAfterReplace = await call('GET', `/api/babies/${babyId}/records/quote`, undefined, { cookie });
  assert.equal(quoteAfterReplace.data.items.length, 1);
  assert.equal(quoteAfterReplace.data.items[0].content, '月亮在跟着我走');
  check('覆盖模式清空原有记录并同步恢复档案配置', () => {});

  await call('POST', '/api/import', { payload: dump, mode: 'replace', targetBabyId: babyId }, { cookie: vCookie, expect: 403 });
  await call('POST', '/api/import', { payload: dump, mode: 'merge', targetBabyId: babyId }, { cookie: vCookie, expect: 403 });
  await call('POST', '/api/import', { payload: dump, mode: 'create' }, { cookie: '', expect: 401, base: BASE2 });
  check('导入权限隔离：只读不可覆盖/追加，未登录被拒绝', () => {});

  const babiesBefore = (await call('GET', '/api/me', undefined, { cookie: cookie2, base: BASE2 })).data.babies.length;
  const badCases = [
    { app: 'not-this-app', baby: { name: 'x', birth_date: born }, records: { quote: [] } },
    { app: 'baby-journal', baby: { name: 'x' }, records: { quote: [{ said_at: at, content: 'a' }] } },
    { app: 'baby-journal', baby: { name: 'x', birth_date: born }, records: { feeding: [{ occurred_at: at, type: 'BAD_ENUM' }] } },
    { app: 'baby-journal', baby: { name: 'x', birth_date: born }, records: { feeding: 'not-an-array' } },
    { app: 'baby-journal', baby: { name: 'x', birth_date: born }, records: { unknown_collection: [{ a: 1 }] } }
  ];
  for (const payload of badCases) {
    await call('POST', '/api/import', { payload, mode: 'create' }, { cookie: cookie2, expect: 400, base: BASE2 });
  }
  assert.equal((await call('GET', '/api/me', undefined, { cookie: cookie2, base: BASE2 })).data.babies.length, babiesBefore);
  check('5 类非法备份被拒绝，且不留半成品', () => {});

  const v1 = { app: 'baby-journal', exportedAt: new Date().toISOString(), baby: dump.baby, whoSource: '', records: dump.records };
  const legacy = await call('POST', '/api/import', { payload: v1, mode: 'create' }, { cookie: cookie2, base: BASE2 });
  assert.equal(legacy.data.stats.version, 1);
  assert.equal(legacy.data.stats.inserted, totalRecords);
  const bigPayload = { ...dump, padding: 'x'.repeat(1200000) };
  const big = await call('POST', '/api/import', { payload: bigPayload, mode: 'create' }, { cookie: cookie2, base: BASE2 });
  assert.ok(big.data.stats.inserted > 0);
  check('兼容 v1 旧导出文件；>1MB 备份体可正常导入', () => {});

  /* ------------------------------------------------------ 账号管理完整流程 */
  const adminId = list0.data.users[0].id;
  await call('PATCH', `/api/admin/users/${adminId}`, { enabled: false }, { cookie: adminCookie, expect: 400 });
  await call('PATCH', `/api/admin/users/${adminId}`, { is_admin: false }, { cookie: adminCookie, expect: 400 });
  await call('DELETE', `/api/admin/users/${adminId}`, undefined, { cookie: adminCookie, expect: 400 });
  await call('POST', '/api/admin/users', { username: mamaName, password: 'abc12345' }, { cookie: adminCookie, expect: 409 });
  await call('POST', '/api/admin/users', { username: 'x', password: 'abc12345' }, { cookie: adminCookie, expect: 400 });
  check('最后一名管理员保护、重名与非法用户名拒绝', () => {});

  const beforeOwner = await call('PATCH', `/api/admin/users/${mamaId}`, {
    display_name: '妈妈', assignments: [{ baby_id: babyId, role: 'viewer' }]
  }, { cookie: adminCookie, expect: 400 });
  assert.match(beforeOwner.data.error, /至少需要一名档案管理员/);
  const stillOwner = await call('GET', `/api/me`, undefined, { cookie });
  assert.equal(stillOwner.data.babies[0].role, 'owner', '校验失败应整体回滚，不能留下半改状态');
  check('每个宝宝至少保留一名 owner，失败时事务整体回滚', () => {});

  await call('POST', `/api/babies/${babyId}/members`, { username: papaName, password: 'abc12345' }, { cookie: adminCookie, expect: 404 });
  const addedAdmin = await call('POST', `/api/babies/${babyId}/members`, { username: 'admin', role: 'viewer' }, { cookie: adminCookie });
  assert.equal(addedAdmin.data.role, 'viewer');
  await call('GET', `/api/babies/${babyId}/records/quote`, undefined, { cookie: adminCookie });
  check('兼容入口只接受已存在账号，且仅系统管理员可调用', () => {});

  await call('POST', '/api/admin/users', {
    username: papaName, password: 'test12345', display_name: '爸爸', is_admin: false,
    assignments: [{ baby_id: babyId, role: 'editor', relation: '爸爸' }]
  }, { cookie: adminCookie, expect: 201 });
  const papaLogin = await call('POST', '/api/auth/login', { username: papaName, password: 'test12345' });
  const papaCookie = papaLogin.setCookie;
  const papaQuote = await call('POST', `/api/babies/${babyId}/records/quote`, {
    said_at: at, content: '爸爸写的临时记录', context: '测试记录归属转移'
  }, { cookie: papaCookie, expect: 201 });
  const papaRow = (await call('GET', '/api/admin/users', undefined, { cookie: adminCookie })).data.users.find(u => u.username === papaName);
  const deleted = await call('DELETE', `/api/admin/users/${papaRow.id}`, undefined, { cookie: adminCookie });
  assert.ok(deleted.data.reassigned >= 1);
  const quotesAfterDelete = await call('GET', `/api/babies/${babyId}/records/quote`, undefined, { cookie });
  assert.ok(quotesAfterDelete.data.items.some(q => q.id === papaQuote.data.item.id));
  await call('GET', `/api/babies/${babyId}/records/quote`, undefined, { cookie: papaCookie, expect: 401 });
  check('删除账号：历史记录保留、记录人转移、被删账号会话立即失效', () => {});

  await call('PATCH', `/api/admin/users/${grandmaId}`, { enabled: false }, { cookie: adminCookie });
  await call('GET', `/api/me`, undefined, { cookie: vCookie, expect: 401 });
  await call('POST', '/api/auth/login', { username: grandmaName, password: 'test12345' }, { expect: 403 });
  await call('PATCH', `/api/admin/users/${grandmaId}`, { enabled: true }, { cookie: adminCookie });
  await call('POST', '/api/auth/login', { username: grandmaName, password: 'test12345' });
  check('停用账号即时踢下线、禁止登录，重新启用后可恢复', () => {});

  await call('PATCH', `/api/admin/users/${mamaId}`, { password: 'reset98765' }, { cookie: adminCookie });
  await call('GET', '/api/me', undefined, { cookie, expect: 401 });
  const mamaRelogin = await call('POST', '/api/auth/login', { username: mamaName, password: 'reset98765' });
  assert.equal(mamaRelogin.data.user.must_change_password, true);
  check('管理员重置密码：旧会话作废、新密码生效并标记待改密', () => {});

  const changed = await call('POST', '/api/auth/change-password', { old_password: ADMIN_PW, new_password: 'Admin#2026' }, { cookie: adminCookie });
  assert.equal(changed.data.ok, true);
  const meAfter = await call('GET', '/api/me', undefined, { cookie: adminCookie });
  assert.equal(meAfter.data.user.must_change_password, false);
  await call('POST', '/api/auth/login', { username: 'admin', password: ADMIN_PW }, { expect: 401 });
  await call('POST', '/api/auth/login', { username: 'admin', password: 'Admin#2026' });
  await call('POST', '/api/auth/change-password', { old_password: 'wrong', new_password: 'Admin#2027' }, { cookie: adminCookie, expect: 400 });
  check('自助修改初始管理员密码闭环，旧密码立即失效', () => {});

  const noAuth = await call('GET', '/api/me', undefined, { expect: 401 });
  assert.ok(noAuth.data.error);
  await call('GET', '/api/admin/users', undefined, { expect: 401 });
  check('未登录访问（含管理员接口）被拒绝', () => {});

  console.log(`\n全部通过：${passed} 组断言，两个临时实例与数据已清理。`);
} catch (e) {
  console.error('\n测试失败：', e.message);
  console.error(serverLog.slice(-1000));
  process.exitCode = 1;
} finally {
  children.forEach(c => c.kill());
  for (const dir of [TMP, TMP2]) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows 文件句柄稍后释放 */ }
  }
}
