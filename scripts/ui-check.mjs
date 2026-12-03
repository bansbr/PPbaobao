/**
 * 可选 UI 冒烟测试：用本机 Chrome 无头模式真实渲染并操作页面，截图到 .ui-shots/。
 * 自带临时数据库与独立端口，不影响正式数据。以初始管理员登录，验证登录页、用户管理页与换机恢复。
 * 用法：node scripts/ui-check.mjs   （可用 CHROME_PATH 指定浏览器路径）
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, '.ui-shots');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'baby-journal-ui-'));
fs.mkdirSync(SHOTS, { recursive: true });

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ];
  return candidates.find(p => fs.existsSync(p));
}

const chromePath = findChrome();
if (!chromePath) { console.error('未找到 Chrome/Edge，请设置 CHROME_PATH'); process.exit(1); }

const PORT = 39500 + Math.floor(Math.random() * 400);
const CDP = 39600 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const server = spawn(process.execPath, ['--experimental-sqlite', '--no-warnings=ExperimentalWarning', 'server.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DB_PATH: path.join(TMP, 'ui.db'), ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: '123456' },
  stdio: 'ignore'
});
const chrome = spawn(chromePath, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-allow-origins=*', `--remote-debugging-port=${CDP}`, `--user-data-dir=${path.join(TMP, 'profile')}`,
  '--window-size=1440,1000', 'about:blank'
], { stdio: 'ignore' });

const wait = ms => new Promise(r => setTimeout(r, ms));
const errors = [];
let ws, seq = 0;
const pending = new Map();

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(`CDP 超时: ${method}`)); } }, 12000);
  });
}

async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'JS 执行异常');
  return r.result?.result?.value;
}

async function until(expr, label, timeout = 10000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { if (await evaluate(expr)) return; } catch { /* 页面切换中 */ }
    await wait(120);
  }
  throw new Error(`等待超时：${label}`);
}

async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(r.result.data, 'base64'));
}

try {
  let target = null;
  for (let i = 0; i < 80; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${CDP}/json/list`).then(r => r.json());
      target = list.find(t => t.type === 'page');
      if (target) break;
    } catch { /* 等待 CDP */ }
    await wait(120);
  }
  assert.ok(target, '无法连接 Chrome CDP');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id).resolve(msg); pending.delete(msg.id); return; }
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails?.text || 'exception');
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push(msg.params.args.map(a => a.value || a.description).join(' '));
    }
  };
  await send('Page.enable'); await send('Runtime.enable');
  console.log('浏览器已连接');

  await send('Page.navigate', { url: BASE });
  await until(`!!document.querySelector('.auth-card')`, '登录页');
  assert.ok((await evaluate('document.title')).includes('小芽日记'));
  assert.equal(await evaluate(`document.querySelectorAll('[data-action="auth-mode"]').length`), 0,
    '登录页不应再出现注册切换');
  assert.equal(await evaluate(`document.querySelectorAll('.auth-card .alert-box, .auth-card .disclaimer').length`), 0,
    '登录页不应再出现注册提示横幅与底部说明文字');
  console.log('  ✓ 登录页渲染，注册入口与提示横幅已移除');

  const loginData = await evaluate(`fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:'123456'})}).then(r=>r.json())`);
  assert.equal(loginData.user.is_admin, true, '初始管理员登录失败');
  await send('Page.reload');
  await until(`!!document.querySelector('.security-banner')`, '初始密码横幅');
  assert.ok((await evaluate('document.body.innerText')).includes('先建一个宝宝档案'));
  console.log('  ✓ 初始管理员登录，出现「修改初始密码」安全横幅');

  // 真实操作改密弹窗，确认横幅消失
  await evaluate(`document.querySelector('.security-banner [data-action="change-password"]').click()`);
  await until(`!!document.querySelector('#modal-form [name=old_password]')`, '改密弹窗');
  await evaluate(`(()=>{const f=document.querySelector('#modal-form');
    f.querySelector('[name=old_password]').value='123456';
    f.querySelector('[name=new_password]').value='UiCheck#2026';
    f.querySelector('[name=confirm_password]').value='UiCheck#2026';
    f.querySelector('[type=submit]').click(); return true;})()`);
  await until(`!document.querySelector('.overlay')`, '改密提交完成');
  await until(`!document.querySelector('.security-banner')`, '安全横幅消失');
  console.log('  ✓ 修改密码弹窗可用，改密后横幅消失');

  await evaluate(`document.querySelector('[data-action="create-baby"]').click()`);
  await until(`!!document.querySelector('#modal-form [name=name]')`, '建档弹窗');
  await evaluate(`(()=>{const f=document.querySelector('#modal-form');
    f.querySelector('[name=name]').value='小芽';
    f.querySelector('[name=birth_date]').value='2025-05-10';
    f.querySelector('[name=gender]').value='female';
    f.querySelector('[name=relation]').value='妈妈';
    f.querySelector('[type=submit]').click(); return true;})()`);
  await until(`!!document.querySelector('.stat')`, '今日概览');
  assert.ok((await evaluate('document.body.innerText')).includes('小芽 的今天'));
  await shot('01-dashboard');
  console.log('  ✓ 建档成功，今日概览统计卡渲染');

  // 记一条喂养，验证表单联动 + 时间线
  await evaluate(`document.querySelector('[data-action="quick"][data-col="feeding"]').click()`);
  await until(`!!document.querySelector('#modal-form [name=type]')`, '喂养弹窗');
  await evaluate(`(()=>{const f=document.querySelector('#modal-form');
    f.querySelector('[name=type]').value='formula';
    f.querySelector('[name=type]').dispatchEvent(new Event('change',{bubbles:true}));
    f.querySelector('[name=amount_ml]').value='120';
    f.querySelector('[type=submit]').click(); return true;})()`);
  await until(`!document.querySelector('.overlay')`, '喂养弹窗关闭（提交完成）');
  const feedCount = await evaluate(`fetch('/api/babies/1/records/feeding').then(r=>r.json()).then(d=>d.items.length)`);
  assert.equal(feedCount, 1, `喂养记录未写入，实际 ${feedCount} 条`);
  const amountOk = await evaluate(`fetch('/api/babies/1/records/feeding').then(r=>r.json()).then(d=>d.items[0].amount_ml)`);
  assert.equal(amountOk, 120, '条件字段 amount_ml 未正确提交');
  await shot('02-feeding-quick');
  console.log('  ✓ 快捷录入 + 条件字段联动 + 记录保存');

  const pages = [
    ['feeding', '喂养记录'], ['sleep', '睡眠记录'], ['diaper', '大小便'], ['jaundice', '黄疸观察'],
    ['growth', '生长曲线'], ['milestones', '发育里程碑'], ['medical', '医疗档案'],
    ['quotes', '童言童语'], ['settings', '设置与协作'], ['users', '用户管理']
  ];
  for (const [key, label] of pages) {
    await evaluate(`document.querySelector('[data-action="nav"][data-key="${key}"]').click()`);
    await wait(420);
    const text = await evaluate('document.querySelector(".main h1")?.innerText || ""');
    assert.equal(text, label, `页面 ${key} 标题异常：${text}`);
    const content = await evaluate('document.querySelector(".main").innerHTML.length');
    assert.ok(content > 400, `页面 ${key} 内容为空（${content} 字节）`);
  }
  console.log('  ✓ 10 个功能页面均可渲染（睡眠 / 大小便 / 黄疸已拆为独立页面）');

  // 用户管理：确认账号表 + 真实走一遍「新增账号」弹窗
  await evaluate(`document.querySelector('[data-action="nav"][data-key="users"]').click()`);
  await until(`document.querySelector('.main h1')?.innerText === '用户管理'`, '用户管理页');
  const userRows = await evaluate(`document.querySelectorAll('.main table.data tbody tr').length`);
  assert.ok(userRows >= 1, '账号列表为空');
  const newAccount = `ui_${Math.random().toString(36).slice(2, 8)}`;
  await evaluate(`document.querySelector('[data-action="create-user"]').click()`);
  await until(`!!document.querySelector('#modal-form [name=username]')`, '新增账号弹窗');
  assert.ok((await evaluate(`document.querySelectorAll('#modal-form .role-row').length`)) >= 1,
    '弹窗缺少逐档案权限分配行');
  await shot('13-user-modal');
  await evaluate(`(()=>{const f=document.querySelector('#modal-form');
    f.querySelector('[name=username]').value='${newAccount}';
    f.querySelector('[name=display_name]').value='外婆';
    f.querySelector('[name=password]').value='test12345';
    const sel=f.querySelector('[name=is_admin]'); if(sel) sel.value='0';
    const role=f.querySelector('[name=role_1]'); if(role) role.value='viewer';
    f.querySelector('[type=submit]').click(); return true;})()`);
  await until(`!document.querySelector('.overlay')`, '新增账号提交完成');
  const userText = await evaluate('document.querySelector(".main").innerText');
  assert.ok(userText.includes(newAccount), '新账号未出现在列表中');
  await shot('12-users');
  console.log('  ✓ 用户管理页渲染，新增账号弹窗可真实创建账号并分配只读权限');

  await evaluate(`document.querySelector('[data-action="nav"][data-key="growth"]').click()`);
  await until(`!!document.querySelector('.chart-box svg')`, '生长曲线图');
  const lines = await evaluate('document.querySelectorAll(".chart-box svg polyline").length');
  assert.ok(lines >= 5, `WHO 百分位线数量异常：${lines}`);
  await shot('03-growth');
  console.log(`  ✓ 生长曲线 SVG 渲染（${lines} 条百分位线）`);

  await evaluate(`document.querySelector('[data-action="nav"][data-key="medical"]').click()`);
  await wait(400);
  const vaccineRows = await evaluate('document.querySelectorAll(".main .tile").length');
  assert.ok(vaccineRows >= 10, '接种表未渲染');
  await shot('04-medical');
  console.log(`  ✓ 疫苗接种计划表渲染（${vaccineRows} 组）`);

  await evaluate(`document.querySelector('[data-action="nav"][data-key="quotes"]').click()`);
  await wait(350);
  await shot('05-quotes');
  await evaluate(`document.querySelector('[data-action="nav"][data-key="dashboard"]').click()`);
  await wait(350);
  await shot('06-dashboard-final');

  // ---------- 备份导入：设置页入口、预览弹窗、追加去重、恢复结果 ----------
  await evaluate(`document.querySelector('[data-action="nav"][data-key="settings"]').click()`);
  await wait(420);
  const importEntry = await evaluate(`!!document.querySelector('[data-action="import"]')
    && !!document.querySelector('#import-file-input')
    && document.body.innerText.includes('导入配置并恢复')`);
  assert.ok(importEntry, '设置页缺少导入入口');
  const dump = await evaluate(`fetch('/api/babies/1/export').then(r=>r.json())`);
  assert.equal(dump.schemaVersion, 2, '导出不是 v2 备份格式');
  assert.ok(dump.records.feeding.length >= 1);
  const dumpLiteral = JSON.stringify(JSON.stringify(dump));
  await evaluate(`(()=>{ const dt=new DataTransfer();
    dt.items.add(new File([${dumpLiteral}], '小芽-成长记录.json', {type:'application/json'}));
    const input=document.getElementById('import-file-input'); input.files=dt.files;
    input.dispatchEvent(new Event('change',{bubbles:true})); return true; })()`);
  await until(`!!document.querySelector('#modal-form .backup-mode')`, '导入预览弹窗');
  const modeCount = await evaluate(`document.querySelectorAll('#modal-form .backup-mode').length`);
  assert.equal(modeCount, 3, '管理员在设置页应看到 3 种恢复方式');
  assert.ok((await evaluate('document.querySelector(".overlay").innerText')).includes('可识别记录'));
  await shot('08-import-preview');
  console.log('  ✓ 设置页导入入口与备份预览弹窗（3 种恢复方式）');

  await evaluate(`(()=>{ const r=document.querySelector('#modal-form [name=import-mode][value=merge]');
    r.checked=true; r.dispatchEvent(new Event('change',{bubbles:true}));
    document.querySelector('#modal-form [type=submit]').click(); return true; })()`);
  await until(`document.body.innerText.includes('恢复完成')`, '恢复结果弹窗');
  const resultText = await evaluate('document.querySelector(".overlay").innerText');
  assert.ok(resultText.includes('跳过') && resultText.includes('重复'), '追加导入未提示去重结果');
  await shot('09-import-result');
  await evaluate(`document.querySelector('.overlay [data-close]').click()`);
  await until(`!document.querySelector('.overlay')`, '结果弹窗关闭');
  console.log('  ✓ 追加导入完整跑通并跳过重复记录');

  // ---------- 主题色：色卡点选实时换色 → 保存 → 刷新后保持 ----------
  await evaluate(`document.querySelector('[data-action="nav"][data-key="settings"]').click()`);
  await until(`document.querySelectorAll('.theme-swatch[data-color]').length === 5`, '设置页 5 张主题色卡');
  const themeBefore = await evaluate(`getComputedStyle(document.querySelector('.btn.primary')).backgroundImage`);
  const bodyBefore = await evaluate(`getComputedStyle(document.body).backgroundImage`);
  await evaluate(`document.querySelector('.theme-swatch[data-color="mint"]').click()`);
  await until(`document.documentElement.dataset.theme === 'mint'`, '薄荷绿实时预览');
  const themeAfter = await evaluate(`getComputedStyle(document.querySelector('.btn.primary')).backgroundImage`);
  const bodyAfter = await evaluate(`getComputedStyle(document.body).backgroundImage`);
  assert.notEqual(themeBefore, themeAfter, '点击色卡后主按钮渐变未改变');
  assert.notEqual(bodyBefore, bodyAfter, '点击色卡后页面背景渐变未改变');
  assert.equal(await evaluate(`document.querySelector('form[data-action="baby-form"] select[name=color]').value`), 'mint');
  await shot('14-theme-mint');
  await evaluate(`document.querySelector('form[data-action="baby-form"] [type=submit]').click()`);
  await until(`localStorage.getItem('babyJournal.theme') === 'mint'`, '主题色写入宝宝档案');
  await send('Page.reload');
  await until(`document.documentElement.dataset.theme === 'mint' && !!document.querySelector('.main h1')`, '刷新后主题保持');
  console.log('  ✓ 主题色点击即换整站配色（按钮/背景/导航），保存后跨刷新保持');

  // ---------- 设置页内嵌用户管理：新增 / 编辑 / 删除 / 权限 ----------
  await evaluate(`document.querySelector('[data-action="nav"][data-key="settings"]').click()`);
  await until(`!!document.querySelector('.settings-users')`, '设置页内嵌用户管理区');
  const su = await evaluate(`({create:document.querySelectorAll('.settings-users [data-action="create-user"]').length,
    edit:document.querySelectorAll('.settings-users [data-action="edit-user"]').length,
    del:document.querySelectorAll('.settings-users [data-action="delete-user"]').length,
    title:document.querySelector('.settings-users h3')?.innerText || ''})`);
  assert.ok(su.create >= 1 && su.edit >= 2 && su.del >= 1,
    `设置页缺少增删/权限按钮：${JSON.stringify(su)}`);
  assert.match(su.title, /用户管理/);
  await evaluate(`document.querySelector('.settings-users').scrollIntoView({ block: 'center' })`);
  await wait(350);
  await shot('15-settings-users');
  await evaluate(`document.querySelector('.settings-users [data-action="create-user"]').click()`);
  await until(`!!document.querySelector('#modal-form [name=username]')`, '设置页新增账号弹窗');
  const modalText = await evaluate(`document.querySelector('.overlay').innerText`);
  assert.ok(modalText.includes('系统权限') && modalText.includes('档案权限'), '设置页账号弹窗缺少权限设置项');
  await evaluate(`document.querySelector('.overlay [data-close]').click()`);
  await until(`!document.querySelector('.overlay')`, '设置页账号弹窗关闭');
  console.log('  ✓ 设置页直接提供新增/编辑/删除账号与两级权限设置（弹窗可打开）');

  // 手机视口：检查响应式布局与横向溢出
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await wait(400);
  const overflow = await evaluate('document.documentElement.scrollWidth - window.innerWidth');
  assert.ok(overflow <= 2, `手机端存在横向溢出：${overflow}px`);
  const navCount = await evaluate('document.querySelectorAll(".nav-item").length');
  assert.equal(navCount, 11, '移动端导航项缺失（10 个常规页 + 用户管理）');
  await shot('07-mobile');
  console.log('  ✓ 390px 手机视口无横向溢出、导航完整');

  // ---------- 换机场景：管理员建新账号 → 空状态页直接导入恢复 ----------
  await send('Emulation.clearDeviceMetricsOverride');
  const newUser = `ui_newpc_${Math.random().toString(36).slice(2, 8)}`;
  const created = await evaluate(`fetch('/api/admin/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'${newUser}',password:'test12345',display_name:'妈妈',assignments:[]})}).then(r=>r.json())`);
  assert.ok(created.user?.id, `管理员建号失败：${JSON.stringify(created)}`);
  const switched = await evaluate(`fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'${newUser}',password:'test12345'})}).then(r=>r.json())`);
  assert.equal(switched.user.is_admin, false);
  await send('Page.reload');
  await until(`document.body.innerText.includes('从备份文件恢复')`, '空状态页导入入口');
  assert.equal(await evaluate(`document.querySelectorAll('[data-action="nav"][data-key="users"]').length`), 0,
    '普通账号不应看到用户管理入口');
  console.log('  ✓ 管理员建号后新账号空状态页提供「从备份文件恢复」入口');
  await evaluate(`(()=>{ const dt=new DataTransfer();
    dt.items.add(new File([${dumpLiteral}], '小芽-成长记录.json', {type:'application/json'}));
    const input=document.getElementById('import-file-input'); input.files=dt.files;
    input.dispatchEvent(new Event('change',{bubbles:true})); return true; })()`);
  await until(`!!document.querySelector('#modal-form .backup-mode')`, '换机预览弹窗');
  const newPcModes = await evaluate(`document.querySelectorAll('#modal-form .backup-mode').length`);
  assert.equal(newPcModes, 1, '空状态页只应提供「新建宝宝档案恢复」');
  await evaluate(`document.querySelector('#modal-form [type=submit]').click()`);
  await until(`document.body.innerText.includes('恢复完成')`, '换机恢复结果');
  await shot('10-import-newpc-result');
  await evaluate(`document.querySelector('.overlay [data-close]').click()`);
  await until(`document.body.innerText.includes('小芽 的今天')`, '恢复后的今日概览');
  await shot('11-import-newpc-dashboard');
  console.log('  ✓ 换机空库：管理员建号 → 空状态导入 → 直接进入恢复后的今日概览');

  const realErrors = errors.filter(e => !/favicon/i.test(e));
  if (realErrors.length) console.log('  ⚠ 浏览器控制台错误：', realErrors.slice(0, 5));
  else console.log('  ✓ 无 JS 运行时错误');
  console.log(`\n截图已保存到 ${SHOTS}`);
} catch (e) {
  console.error('UI 验证失败：', e.message);
  if (errors.length) console.error('浏览器错误：', errors.slice(0, 5));
  process.exitCode = 1;
} finally {
  try { ws?.close(); } catch { /* 忽略 */ }
  chrome.kill(); server.kill();
  setTimeout(() => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch { /* 忽略 */ } }, 800);
}
