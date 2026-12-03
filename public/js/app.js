import { Auth, Meta, WHO, Babies, Records, Growth, Dashboard, Backup, Admin } from './api.js';
import * as V from './views.js';
import {
  esc, todayStr, monthAge, readFields, renderFields, openModal,
  confirmModal, toast, labelOf
} from './ui.js';

const root = () => document.getElementById('root');
const state = {
  user: null, babies: [], babyId: null, meta: null, who: null, defs: null,
  page: 'dashboard', tab: null, indicator: 'weight', range: 24, date: todayStr(),
  cache: {}, role: 'viewer', canWrite: false
};
let renderSeq = 0;

const BASE_NAV = [
  ['dashboard', '🏠', '今日概览'],
  ['feeding', '🍼', '喂养记录'],
  ['sleep', '😴', '睡眠记录'],
  ['diaper', '🚽', '大小便'],
  ['jaundice', '🌕', '黄疸观察'],
  ['growth', '📈', '生长曲线'],
  ['milestones', '⭐', '发育里程碑'],
  ['medical', '🩺', '医疗档案'],
  ['quotes', '💬', '童言童语'],
  ['settings', '⚙️', '设置与协作']
];
/** 「用户管理」只对系统管理员可见；后端同样二次校验 */
const navItems = () => state.user?.is_admin
  ? [...BASE_NAV, ['users', '👥', '用户管理']]
  : BASE_NAV;

const baby = () => state.babies.find(b => String(b.id) === String(state.babyId)) || state.babies[0] || null;

/** 主题色跟随「当前宝宝」：写入 html[data-theme]，CSS 用 --accent-* 全局换色 */
const VALID_THEMES = ['pink', 'amber', 'mint', 'purple', 'lemon'];
const themeOptions = () => {
  const list = state.meta?.dicts?.babyThemes;
  return Array.isArray(list) && list.length
    ? list.map(t => ({ value: t.value, label: t.label }))
    : VALID_THEMES.map(c => ({ value: c, label: c }));
};
function applyTheme(color, persist = true) {
  const theme = VALID_THEMES.includes(color) ? color : 'pink';
  document.documentElement.dataset.theme = theme;
  if (persist) { try { localStorage.setItem('babyJournal.theme', theme); } catch (e) { /* 忽略 */ } }
  return theme;
}
/** 供设置页色卡实时预览：只改当前页面，保存成功后才真正持久化 */
function previewTheme(color) {
  applyTheme(color, false);
  document.querySelectorAll('.theme-swatch[data-color]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.color === color);
  });
  const sel = document.querySelector('form[data-action="baby-form"] select[name="color"]');
  if (sel) sel.value = color;
}
const ctx = () => ({
  baby: baby(), user: state.user, meta: state.meta, who: state.who, whoMeta: state.who?.meta,
  defs: state.defs, role: state.role, canWrite: state.canWrite, tab: state.tab,
  indicator: state.indicator, range: state.range, date: state.date
});

/* ------------------------------------------------------------ 登录 / 空状态 */
function authHtml() {
  return `<div class="auth-wrap"><div class="clay auth-card rise">
    <div class="logo tint accent">🌱</div>
    <h2>欢迎回到小芽日记</h2>
    <p class="muted" style="margin-top:6px">喂养、睡眠、生长曲线、里程碑、医疗档案和童言童语，全都存在自己的机器里。</p>
    <form data-auth-form class="fields">
      <div class="field"><label>用户名</label><input class="input" name="username" required autocomplete="username" placeholder="由系统管理员分配"></div>
      <div class="field"><label>密码</label><input class="input" name="password" type="password" required autocomplete="current-password" placeholder="请输入密码"></div>
      <div class="error-text" data-auth-error></div>
      <button class="btn primary" type="submit" style="width:100%">登录</button>
    </form>
  </div></div>`;
}

function noBabyHtml() {
  return `<div class="auth-wrap"><div class="clay auth-card rise center">
    <div class="logo tint mint" style="margin:0 auto 16px">👶</div>
    <h2>先建一个宝宝档案吧</h2>
    ${state.user?.must_change_password ? V.passwordBanner() : ''}
    <p class="muted" style="margin:10px 0 22px">所有记录都挂在宝宝档案下，支持多宝宝切换与多位照护者协作。<br>如果是换机迁移，先由系统管理员建好同名账号，再导入旧机器导出的备份文件即可完整恢复。</p>
    <button class="btn primary" data-action="create-baby">＋ 创建宝宝档案</button>
    <div style="margin-top:12px"><button class="btn" data-action="import">📥 从备份文件恢复（换机迁移）</button></div>
    ${state.user?.is_admin ? `<div class="alert-box ok">🛡️ 系统管理员默认不自动加入任何宝宝档案，也不会自动看到既有记录。若要查看，请到「用户管理」编辑自己的账号并分配档案权限。</div>
      <div style="margin-top:12px"><button class="btn ghost" data-action="nav" data-key="users">🛡️ 用户管理（创建账号 / 分配权限）</button></div>` : ''}
    <input type="file" id="import-file-input" accept=".json,application/json" hidden>
    <div style="margin-top:18px"><button class="btn small ghost danger" data-action="logout">退出登录</button></div>
  </div></div>`;
}

function sidebarHtml() {
  const b = baby();
  const pills = state.babies.map(x => `<button class="baby-pill ${String(x.id) === String(state.babyId) ? 'active' : ''}" data-action="baby" data-id="${x.id}">${esc(x.name)}</button>`).join('');
  const nav = navItems().map(([k, ico, label]) => `<button class="nav-item ${state.page === k ? 'active' : ''}" data-action="nav" data-key="${k}"><span class="ico">${ico}</span>${label}</button>`).join('');
  return `<aside class="sidebar">
    <div class="brand"><div class="logo tint accent">🌱</div><div><div class="name">小芽日记</div><div class="sub">BABY JOURNAL</div></div></div>
    <div class="clay baby-switch"><div class="caption">当前宝宝 · ${esc(b?.name || '')}</div>
      <div class="baby-pills">${pills}<button class="baby-pill add" data-action="create-baby" title="新建宝宝档案">＋</button></div></div>
    <nav class="nav">${nav}</nav>
    <div class="sidebar-foot"><div class="user-line"><span class="chip ${state.role === 'viewer' ? '' : 'accent'}">${esc(labelOf(state.meta.dicts.roles, state.role))}</span>
      <button class="btn small ghost" data-action="logout">退出</button></div>
      ${esc(state.user.display_name)} · 本地自托管<br>WHO 0–5 岁标准内置</div>
  </aside>`;
}

/* ------------------------------------------------------------ 主渲染 */
export async function render() {
  const my = ++renderSeq;
  const el = root();
  if (baby()) applyTheme(baby().color); // 切换宝宝 / 保存档案 / 任何刷新都会重新套用主题
  if (state.babyId) localStorage.setItem('babyJournal.babyId', String(state.babyId));
  if (!state.user) { el.innerHTML = authHtml(); return; }
  if (state.page === 'users' && !state.user.is_admin) state.page = 'dashboard';
  // 系统管理员即使还没加入任何宝宝档案，也要能进入用户管理建号；
  // 其余无档案状态统一回到引导页，避免带着空 babyId 去请求各模块接口
  const adminUsersPage = state.user.is_admin && state.page === 'users';
  if (!adminUsersPage && (!state.babies.length || !state.babyId)) { el.innerHTML = noBabyHtml(); return; }
  const b = baby();
  state.role = b?.role || 'viewer';
  state.canWrite = state.role === 'owner' || state.role === 'editor';
  state.cache = {};
  const c = ctx();
  let content = '';
  try {
    switch (state.page) {
      case 'dashboard': {
        const d = await Dashboard.get(state.babyId, state.date);
        content = V.renderDashboard(c, d); break;
      }
      case 'feeding': {
        const [f, i] = await Promise.all([Records.list(state.babyId, 'feeding'), Records.list(state.babyId, 'allergen_intro')]);
        state.cache.feeding = f.items; state.cache.allergen_intro = i.items;
        content = V.renderFeeding(c, { feeding: f.items, intro: i.items }); break;
      }
      // 睡眠 / 大小便 / 黄疸拆成三个独立页面，各自只加载自己的记录集合
      case 'sleep':
      case 'diaper':
      case 'jaundice': {
        const r = await Records.list(state.babyId, state.page);
        state.cache[state.page] = r.items;
        content = V.renderTrack(c, r.items, state.page); break;
      }
      case 'growth': {
        const d = await Growth.eval(state.babyId);
        state.cache.growth = d.items;
        content = V.renderGrowth(c, d); break;
      }
      case 'milestones': {
        const r = await Records.list(state.babyId, 'milestone');
        state.cache.milestone = r.items;
        content = V.renderMilestones(c, { milestone: r.items }); break;
      }
      case 'medical': {
        const keys = ['vaccination', 'checkup', 'medication', 'allergy'];
        const results = await Promise.all(keys.map(k => Records.list(state.babyId, k)));
        const data = {}; keys.forEach((k, idx) => { data[k] = results[idx].items; state.cache[k] = results[idx].items; });
        content = V.renderMedical(c, data); break;
      }
      case 'quotes': {
        const r = await Records.list(state.babyId, 'quote', { limit: 500 });
        state.cache.quote = r.items;
        content = V.renderQuotes(c, { quote: r.items }); break;
      }
      case 'settings': {
        const [m, admin] = await Promise.all([
          Babies.members(state.babyId),
          state.user.is_admin ? Admin.users().catch(() => null) : Promise.resolve(null)
        ]);
        content = V.renderSettings(c, { members: m.members, admin }); break;
      }
      case 'users': {
        const d = await Admin.users();
        content = V.renderUsers(c, d); break;
      }
      default: content = V.topbar({ title: '页面不存在', desc: '', icon: '❓' });
    }
  } catch (e) {
    if (my !== renderSeq) return;
    el.innerHTML = `<div class="app">${sidebarHtml()}<main class="main"><div class="card clay"><h3>加载失败</h3><p class="muted">${esc(e.message)}</p>
      <button class="btn" data-action="nav" data-key="dashboard" style="margin-top:14px">返回今日概览</button></div></main></div>`;
    return;
  }
  if (my !== renderSeq) return;
  const banner = state.user.must_change_password ? V.passwordBanner() : '';
  el.innerHTML = `<div class="app">${sidebarHtml()}<main class="main">${banner}${content}</main></div>`;
  el.querySelectorAll('form[data-form]').forEach(updateConditional);
}

/* ------------------------------------------------------------ 表单逻辑 */
/** 与后端 schema.js 的 maxText.photo 保持一致：压缩后 data URL 的字符上限 */
const PHOTO_MAX_CHARS = 3000000;
const PHOTO_MAX_SIDE = 1280;

/** 选图后等比缩放并转 JPEG data URL：照片不大、也不依赖额外上传目录，备份能原样带走 */
async function photoToDataUrl(file) {
  if (!file || !String(file.type || '').startsWith('image/')) throw new Error('请选择图片文件');
  if (file.size > 12 * 1024 * 1024) throw new Error('原图超过 12MB，请换一张较小的照片');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('无法读取这张图片'));
      img.src = url;
    });
    const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const g = canvas.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    let quality = 0.78;
    let data = canvas.toDataURL('image/jpeg', quality);
    while (data.length > PHOTO_MAX_CHARS && quality > 0.4) {
      quality = Math.max(0.4, quality - 0.12);
      data = canvas.toDataURL('image/jpeg', quality);
    }
    if (data.length > PHOTO_MAX_CHARS) throw new Error('照片压缩后仍然过大，请换一张');
    return data;
  } finally { URL.revokeObjectURL(url); }
}

function updateConditional(form, explicitDefs) {
  const defs = explicitDefs || state.defs?.[form.dataset.form];
  if (!defs) return;
  const values = readFields(form, defs, true);
  for (const f of defs) {
    if (!f.showIf) continue;
    const wrap = form.querySelector(`[data-field="${f.name}"]`);
    if (wrap) wrap.classList.toggle('hidden', !f.showIf(values));
  }
}

async function submitRecord(form, col, editId) {
  const defs = state.defs[col];
  if (!defs) throw new Error('未知记录类型');
  const vals = readFields(form, defs, true);
  if (col === 'sleep' && vals.started_at && vals.ended_at && !vals.duration_min) {
    const ms = new Date(vals.ended_at) - new Date(vals.started_at);
    if (ms > 0 && ms < 48 * 3600 * 1000) vals.duration_min = String(Math.round(ms / 60000));
  }
  if (col === 'checkup' && !vals.age_months && vals.visited_at) {
    const m = monthAge(baby().birth_date, vals.visited_at);
    if (m != null) vals.age_months = String(m);
  }
  if (editId) await Records.patch(state.babyId, col, editId, vals);
  else await Records.create(state.babyId, col, vals);
  toast(editId ? '已保存修改' : '记录已保存 ✅');
  await render();
}

const COL_LABELS = {
  feeding: '喂养记录', sleep: '睡眠 / 夜醒', diaper: '大小便', jaundice: '黄疸记录',
  growth: '生长测量', milestone: '发育里程碑', vaccination: '登记接种', checkup: '儿保体检',
  medication: '用药记录', allergy: '过敏史', allergen_intro: '过敏原首次引入', quote: '童言童语'
};

function openRecordModal(col, values = {}, editId = null) {
  return openModal({
    title: `${editId ? '编辑' : '新增'} · ${COL_LABELS[col] || col}`,
    body: V.recordFieldsHtml(col, state.defs, values),
    wide: true,
    formAttrs: { 'data-form': col, 'data-edit-id': editId },
    onSubmit: async form => { await submitRecord(form, col, editId); },
    onReady: (_overlay, form) => updateConditional(form, state.defs[col])
  });
}

function findCached(col, id) {
  return (state.cache[col] || []).find(r => String(r.id) === String(id)) || null;
}

/** 自定义里程碑：与预设里程碑共用 milestone_records 表，名称编码在 custom: 前缀里 */
async function customMilestoneModal(editItem = null) {
  const editing = !!editItem;
  const fields = [
    { name: 'ms_name', label: '里程碑名称', type: 'text', required: true, span: 2,
      placeholder: '例如 第一次自己拿勺子、第一次叫外公',
      hint: '最多 30 个字，可自由填写对照表里没有的成长瞬间' },
    { name: 'achieved_at', label: '达成日期', type: 'date', required: true, default: () => todayStr() },
    { name: 'note', label: '备注（选填）', type: 'textarea', span: 2, placeholder: '当时的情景、谁在场、为什么值得记下来…' }
  ];
  const values = editing
    ? { ms_name: V.customMilestoneName(editItem), achieved_at: editItem.achieved_at, note: editItem.note || '' }
    : {};
  return openModal({
    title: editing ? '编辑自定义里程碑' : '添加自定义里程碑',
    okText: editing ? '保存修改' : '添加记录', wide: true,
    body: `<div class="form-grid">${renderFields(fields, values)}</div>
      <div class="disclaimer">自定义里程碑只作纪念记录，不参与月龄参考窗口判定；与预设里程碑一样会随备份导出、换机导入一起恢复。</div>`,
    onSubmit: async form => {
      const v = readFields(form, fields);
      const name = String(v.ms_name || '').replace(/[\u0000-\u001f]/g, ' ').trim();
      if (!name) throw new Error('请填写里程碑名称');
      if (name.length > 30) throw new Error('里程碑名称最多 30 个字');
      if (!v.achieved_at) throw new Error('请选择达成日期');
      const body = { milestone_key: V.customMilestoneKey(name), achieved_at: v.achieved_at, note: v.note || '' };
      if (editing) await Records.patch(state.babyId, 'milestone', editItem.id, body);
      else await Records.create(state.babyId, 'milestone', body);
      toast(editing ? '自定义里程碑已更新 ✅' : '自定义里程碑已记录 ✨');
      await render();
    }
  });
}

/* ------------------------------------------------------------ 弹窗表单 */
function createBabyModal() {
  const fields = [
    { name: 'name', label: '宝宝昵称', type: 'text', required: true, placeholder: '例如 小芽' },
    { name: 'birth_date', label: '出生日期', type: 'date', required: true, default: () => todayStr() },
    { name: 'gender', label: '性别', type: 'select', options: state.meta.dicts.genders, default: 'male' },
    { name: 'due_date', label: '预产期（早产校正，选填）', type: 'date' },
    { name: 'color', label: '主题色（决定整个界面配色）', type: 'select', options: themeOptions(), default: 'pink' },
    { name: 'relation', label: '你的身份', type: 'select', options: state.meta.dicts.relations.map(r => ({ value: r, label: r })), default: '妈妈' },
    { name: 'note', label: '备注', type: 'textarea', span: 2 }
  ];
  return openModal({
    title: '创建宝宝档案', wide: true, body: `<div class="form-grid">${renderFields(fields)}</div>
      <div class="disclaimer">性别用于选择 WHO 生长标准曲线；预产期用于早产宝宝的校正月龄。</div>`,
    onSubmit: async form => {
      const v = readFields(form, fields);
      await Babies.create(v);
      const me = await Auth.me();
      state.babies = me.babies;
      state.babyId = state.babies[state.babies.length - 1]?.id || null;
      state.page = 'dashboard';
      toast('宝宝档案已创建 🌱');
      await render();
    }
  });
}

/** 删除整份档案：输入宝宝昵称二次确认 + 后端再校验一次，避免误删 */
async function deleteBabyAction() {
  const b = baby();
  if (!b) return;
  await openModal({
    title: '删除宝宝档案', okText: '确认永久删除',
    body: `<div class="alert-box danger">⚠️ 即将永久删除「${esc(b.name)}」的整份档案：全部喂养、睡眠、大小便（含照片）、生长、里程碑、医疗与童言记录，以及所有照护者关系都会一并清除，且无法撤销。</div>
      <div class="field" style="margin-top:16px"><label>请输入宝宝昵称「${esc(b.name)}」以确认</label>
        <input class="input" name="confirm_name" autocomplete="off" placeholder="${esc(b.name)}"></div>
      <div class="disclaimer">删除只影响当前档案，其他宝宝与账号不受影响。若还没导出过备份，建议先取消并到「数据导出与备份」下载一份。</div>`,
    onSubmit: async form => {
      const typed = String(new FormData(form).get('confirm_name') || '').trim();
      if (typed !== b.name) throw new Error('输入的宝宝昵称不一致');
      const r = await Babies.remove(state.babyId, b.name);
      toast(`已删除「${b.name}」及 ${r.records || 0} 条记录`);
      const me = await Auth.me();
      state.babies = me.babies;
      state.babyId = state.babies[0]?.id || null;
      if (state.babyId) localStorage.setItem('babyJournal.babyId', String(state.babyId));
      else localStorage.removeItem('babyJournal.babyId');
      state.page = 'dashboard'; state.tab = null;
      await render();
    }
  });
}

/* ------------------------------------------------------------ 账号相关弹窗 */
function changePasswordModal() {
  const fields = [
    { name: 'old_password', label: '原密码', type: 'password', required: true },
    { name: 'new_password', label: '新密码', type: 'password', required: true, hint: '至少 6 位' },
    { name: 'confirm_password', label: '确认新密码', type: 'password', required: true }
  ];
  return openModal({
    title: '修改登录密码', body: `<div class="form-grid">${renderFields(fields)}</div>
      <div class="disclaimer">修改后其他设备上的登录会话会立即失效，当前设备保持登录。</div>`,
    okText: '保存新密码',
    onSubmit: async form => {
      const v = readFields(form, fields);
      if (v.new_password !== v.confirm_password) throw new Error('两次输入的新密码不一致');
      await Auth.changePassword({ old_password: v.old_password, new_password: v.new_password });
      state.user.must_change_password = false;
      toast('密码已修改 ✅');
      await render();
    }
  });
}

async function userModal(user = null) {
  const d = await Admin.users();
  const target = user ? d.users.find(u => u.id === Number(user.id)) : null;
  if (user && !target) { toast('账号已不存在，请刷新', 'danger'); return; }
  const isMe = !!target && target.id === state.user.id;
  return openModal({
    title: target ? `编辑账号 · ${target.display_name}` : '新增账号',
    wide: true, okText: target ? '保存修改' : '创建账号',
    body: V.userFormHtml({ user: target, babies: d.babies, meta: state.meta, isMe }),
    onSubmit: async form => {
      const fd = new FormData(form);
      const assignments = d.babies.map(b => ({
        baby_id: b.id,
        role: String(fd.get(`role_${b.id}`) || ''),
        relation: String(fd.get(`relation_${b.id}`) || '').trim()
      }));
      const display = String(fd.get('display_name') || '').trim();
      if (target) {
        const payload = { display_name: display || target.display_name, assignments };
        const pwd = String(fd.get('password') || '');
        if (pwd) payload.password = pwd;
        if (!isMe) {
          payload.is_admin = fd.get('is_admin') === '1';
          payload.enabled = fd.get('enabled') === '1';
        }
        await Admin.updateUser(target.id, payload);
        toast('账号已更新 ✅');
      } else {
        const username = String(fd.get('username') || '').trim();
        const pwd = String(fd.get('password') || '');
        if (!username || !pwd) throw new Error('请填写用户名与初始密码');
        await Admin.createUser({
          username, password: pwd, display_name: display || username,
          is_admin: fd.get('is_admin') === '1', assignments
        });
        toast('账号已创建 ✅');
      }
      await render();
    }
  });
}

async function deleteUserAction(id, name) {
  const ok = await confirmModal(`确定永久删除账号「${name}」吗？该账号的登录会话会被清除，历史记录不会删除，记录人将转为当前管理员。此操作不可撤销。`);
  if (!ok) return;
  const r = await Admin.removeUser(id);
  toast(`账号已删除，${r.reassigned || 0} 条历史记录已保留`);
  await render();
}

/* ------------------------------------------------------------ 备份导入 / 换机恢复 */
const BACKUP_LABELS = {
  feeding: '喂养', sleep: '睡眠夜醒', diaper: '大小便', jaundice: '黄疸',
  growth: '生长测量', milestone: '发育里程碑', vaccination: '接种', checkup: '儿保体检',
  medication: '用药', allergy: '过敏史', allergen_intro: '过敏原引入', quote: '童言童语'
};
const MAX_IMPORT_BYTES = 25 * 1024 * 1024;

function backupSummary(p) {
  const per = {}; let total = 0, unknown = 0;
  for (const [k, v] of Object.entries(p.records || {})) {
    if (!Array.isArray(v)) continue;
    if (!BACKUP_LABELS[k]) { unknown++; continue; }
    per[k] = v.length; total += v.length;
  }
  const b = p.baby || {};
  let exportedAt = '未知';
  if (p.exportedAt) {
    const d = new Date(p.exportedAt);
    if (!Number.isNaN(d.getTime())) exportedAt = d.toLocaleString('zh-CN', { hour12: false });
  }
  return {
    per, total, unknown, exportedAt, version: Number(p.schemaVersion) || 1,
    members: Array.isArray(p.members) ? p.members.length : 0,
    baby: {
      name: String(b.name || '—'), birth_date: String(b.birth_date || '—'),
      gender: b.gender === 'female' ? '女宝' : '男宝', due_date: b.due_date || '未填写'
    }
  };
}

function importModes() {
  const name = baby()?.name || '当前宝宝';
  const modes = [['create', '新建宝宝档案恢复（换机推荐）',
    '用备份里的昵称、出生日期、性别、预产期、主题色新建档案，并恢复全部记录；不影响现有任何数据。新机器由管理员建好同名账号后选这个。']];
  if (state.babyId && state.role === 'owner') {
    modes.push(['replace', '覆盖当前宝宝', `把「${name}」的档案配置与全部现有记录清空，替换为备份内容。此操作不可撤销，建议先导出当前数据。`]);
  }
  if (state.babyId && state.canWrite) {
    modes.push(['merge', '追加到当前宝宝', `保留「${name}」现有记录，只追加备份中的记录；内容完全相同的会自动跳过，重复导入不会翻倍。`]);
  }
  return modes;
}

async function handleImportFile(file) {
  if (!file) return;
  if (file.size > MAX_IMPORT_BYTES) { toast('备份文件超过 25MB 上限', 'danger'); return; }
  let payload;
  try { payload = JSON.parse(await file.text()); }
  catch { toast('无法解析：请确认选择的是导出的 .json 备份文件', 'danger'); return; }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)
    || payload.app !== 'baby-journal' || !payload.records || !payload.baby) {
    toast('这不是小芽日记的备份文件（缺少 app / baby / records）', 'danger'); return;
  }
  const s = backupSummary(payload);
  const sizeText = file.size > 1024 * 1024
    ? `${(file.size / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(file.size / 1024))} KB`;
  const kv = [
    ['宝宝昵称', s.baby.name], ['出生日期', s.baby.birth_date],
    ['性别', s.baby.gender], ['预产期', s.baby.due_date],
    ['备份格式', `v${s.version}${s.version < 2 ? '（旧格式，兼容）' : ''}`], ['导出时间', s.exportedAt],
    ['照护者名单', `${s.members} 位`], ['可识别记录', `${s.total} 条`]
  ];
  const chips = Object.entries(s.per).filter(([, n]) => n > 0)
    .map(([k, n]) => `<span class="chip">${esc(BACKUP_LABELS[k])} ${n}</span>`).join('')
    || '<span class="tiny">没有发现可识别的记录</span>';
  const modes = importModes().map(([value, title, desc], i) => `<label class="backup-mode ${value === 'replace' ? 'danger-mode' : ''}">
      <input type="radio" name="import-mode" value="${value}" ${i === 0 ? 'checked' : ''}>
      <span><span class="t">${esc(title)}</span><br><span class="d">${esc(desc)}</span></span></label>`).join('');

  const result = await openModal({
    title: '导入备份并恢复', wide: true, okText: '开始恢复',
    body: `<div class="alert-box ok">✅ 已识别备份文件：${esc(file.name)}（${sizeText}）</div>
      <div class="backup-panel"><div class="backup-kv">${kv.map(([k, v]) =>
        `<div class="kv"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`).join('')}</div>
        <div class="backup-modules">${chips}</div></div>
      <div class="divider"></div>
      <div style="font-size:12.5px;font-weight:800;color:var(--ink-soft);padding-left:12px">恢复方式</div>
      <div class="backup-modes">${modes}</div>
      <div data-replace-warning class="hidden">
        <div class="alert-box danger">⚠️ 覆盖会删除当前宝宝的<strong>全部现有记录</strong>并同步改写档案配置，无法撤销。</div>
        <label class="check-row"><input type="checkbox" name="confirm-replace"> 我已确认，执行覆盖恢复</label>
      </div>
      ${s.unknown ? `<div class="alert-box warn">文件中有 ${s.unknown} 个无法识别的记录集合，导入时会被忽略。</div>` : ''}
      <div class="disclaimer">服务器会逐条校验字段，整个恢复在一个事务里完成，任何一条不合法都会整体回滚，不会留下半成品。备份不含账号密码；新机器上不存在的照护者账号不会被伪造，会在恢复结果里列出，需要由系统管理员到「用户管理」创建同名账号并分配权限。</div>`,
    onReady: (_overlay, form) => {
      const toggle = () => {
        const mode = form.querySelector('[name=import-mode]:checked')?.value;
        form.querySelector('[data-replace-warning]')?.classList.toggle('hidden', mode !== 'replace');
      };
      form.addEventListener('change', toggle); toggle();
    },
    onSubmit: async form => {
      const mode = form.querySelector('[name=import-mode]:checked')?.value;
      if (!mode) throw new Error('请选择恢复方式');
      if (mode === 'replace' && !form.querySelector('[name=confirm-replace]')?.checked) {
        throw new Error('请先勾选覆盖确认');
      }
      return await Backup.import({ payload, mode, targetBabyId: mode === 'create' ? null : state.babyId });
    }
  });
  if (!result?.ok) return;
  await showImportResult(result, file.name);
}

async function showImportResult(r, fileName) {
  const me = await Auth.me();
  state.babies = me.babies;
  if (r.baby?.id && state.babies.some(b => String(b.id) === String(r.baby.id))) {
    state.babyId = r.baby.id;
    localStorage.setItem('babyJournal.babyId', String(r.baby.id));
  }
  state.page = 'dashboard'; state.tab = null;
  await render();
  const s = r.stats;
  const chips = Object.entries(s.perCollection).filter(([, n]) => n > 0)
    .map(([k, n]) => `<span class="chip mint">${esc(BACKUP_LABELS[k] || k)} +${n}</span>`).join('');
  const modeText = { create: '新建宝宝档案', replace: '覆盖当前宝宝', merge: '追加到当前宝宝' }[r.mode];
  await openModal({
    title: '恢复完成 🎉', cancelText: '完成', wide: true,
    body: `<div class="alert-box ok">✅ 从 ${esc(fileName)} 恢复完成，共写入 <strong>${s.inserted}</strong> 条记录${s.duplicates ? `，跳过 ${s.duplicates} 条重复` : ''}。</div>
      <div class="backup-panel"><div class="backup-kv">
        <div class="kv"><span class="k">恢复方式</span><span class="v">${esc(modeText)}</span></div>
        <div class="kv"><span class="k">宝宝档案</span><span class="v">${esc(r.baby.name)} · ${esc(r.baby.birth_date)}</span></div>
        <div class="kv"><span class="k">备份记录数</span><span class="v">${s.total} 条（v${s.version}）</span></div>
        <div class="kv"><span class="k">协作成员</span><span class="v">恢复 ${r.members.restored.length} 位 / 待补 ${r.members.missing.length} 位</span></div>
      </div><div class="backup-modules">${chips}</div></div>
      ${r.members.missing.length ? `<div class="alert-box warn">👨‍👩‍👧 这些照护者账号在本机还不存在，需由系统管理员到「用户管理」创建同名账号并分配权限：${esc(r.members.missing.join('、'))}</div>` : ''}
      ${r.members.deferred?.length ? `<div class="alert-box warn">🛡️ 当前账号无权改写协作成员关系，以下成员需由系统管理员在「用户管理」中分配：${esc(r.members.deferred.join('、'))}</div>` : ''}
      ${r.authors.unmatched ? `<div class="disclaimer">有 ${r.authors.unmatched} 条记录的原始记录人在本机找不到同名账号，已归入「${esc(r.authors.fallback)}」；原始昵称仍完整保存在备份文件里，可随时查证。</div>` : ''}
      ${s.unknownKeys?.length ? `<div class="disclaimer">已忽略无法识别的集合：${esc(s.unknownKeys.join('、'))}</div>` : ''}
      <div class="disclaimer">恢复后的数据已可正常使用；关闭本窗口即可查看今日概览。</div>`
  });
}

/* ------------------------------------------------------------ 事件 */
document.addEventListener('submit', async e => {
  const form = e.target;
  if (form.matches('form[data-form]')) {
    if (form.closest('.overlay')) return; // 弹窗内由 openModal 自己处理
    e.preventDefault();
    const btn = form.querySelector('[type=submit]'); if (btn) btn.disabled = true;
    try { await submitRecord(form, form.dataset.form, form.dataset.editId); } catch (err) { toast(err.message, 'danger'); }
    finally { if (btn && btn.isConnected) btn.disabled = false; }
    return;
  }
  if (form.matches('[data-auth-form]')) {
    e.preventDefault();
    const errEl = form.querySelector('[data-auth-error]'); if (errEl) errEl.textContent = '';
    const btn = form.querySelector('[type=submit]'); btn.disabled = true;
    try {
      const fd = new FormData(form);
      await Auth.login({ username: fd.get('username'), password: fd.get('password') });
      const me = await Auth.me();
      state.user = me.user; state.babies = me.babies;
      state.babyId = state.babies[0]?.id || null;
      state.page = 'dashboard'; state.tab = null;
      await render();
    } catch (err) { if (errEl) errEl.textContent = err.message; }
    finally { if (btn.isConnected) btn.disabled = false; }
    return;
  }
  if (form.matches('[data-action="baby-form"]')) {
    e.preventDefault();
    const fd = new FormData(form);
    const body = Object.fromEntries([...fd.entries()]);
    try {
      await Babies.patch(state.babyId, body);
      const me = await Auth.me();
      state.babies = me.babies;
      toast(`档案已更新 · 主题色已切换为「${themeOptions().find(t => t.value === body.color)?.label || body.color}」`);
      await render(); // render 会按新 color 重新套用整站主题
    } catch (err) { applyTheme(baby()?.color); toast(err.message, 'danger'); }
  }
});

document.addEventListener('input', e => {
  const form = e.target.closest('form[data-form]');
  if (form) updateConditional(form);
  if (e.target.matches('[data-action="quote-search"]')) {
    const q = String(e.target.value || '').trim().toLowerCase();
    document.querySelectorAll('#quote-list .quote-card').forEach(card => {
      card.classList.toggle('hidden', !!q && !card.textContent.toLowerCase().includes(q));
    });
  }
});

document.addEventListener('change', async e => {
  if (e.target.matches('input[data-photo-input]')) {
    const input = e.target;
    const field = input.closest('[data-photo-field]');
    const file = input.files?.[0];
    input.value = ''; // 允许连续选择同一张照片
    if (!file || !field) return;
    const tip = field.querySelector('[data-photo-tip]');
    try {
      if (tip) tip.textContent = '正在压缩照片…';
      const data = await photoToDataUrl(file);
      field.querySelector('input[type=hidden]').value = data;
      const preview = field.querySelector('[data-photo-preview]');
      preview.innerHTML = `<img src="${esc(data)}" alt="照片预览">`;
      preview.classList.remove('hidden');
      field.querySelector('[data-photo-clear]').classList.remove('hidden');
      if (tip) tip.textContent = `照片已就绪（约 ${Math.max(1, Math.round(data.length / 1024))} KB），保存记录后生效`;
    } catch (err) {
      if (tip) tip.textContent = '照片处理失败，可换一张重试';
      toast(err.message || '照片处理失败', 'danger');
    }
    return;
  }
  if (e.target.id === 'import-file-input') {
    const f = e.target.files?.[0];
    e.target.value = ''; // 允许连续选择同一个文件
    if (f) handleImportFile(f).catch(err => toast(err.message || '导入失败', 'danger'));
    return;
  }
  if (e.target.matches('form[data-action="baby-form"] select[name="color"]')) {
    previewTheme(e.target.value);
  }
  const form = e.target.closest('form[data-form]');
  if (form) updateConditional(form);
  if (e.target.matches('[data-action="date-change"]')) {
    state.date = e.target.value || todayStr();
    render();
  }
});

document.addEventListener('click', async e => {
  const t = e.target.closest('[data-action]');
  if (!t) return;
  const a = t.dataset.action;
  try {
    switch (a) {
      case 'nav':
        state.page = t.dataset.key;
        state.tab = state.page === 'medical' ? 'vaccine' : null;
        render(); break;
      case 'goto':
        state.page = t.dataset.page; state.tab = t.dataset.tab || null; render(); break;
      case 'tab': state.tab = t.dataset.key; render(); break;
      case 'indicator': state.indicator = t.dataset.key; render(); break;
      case 'range': state.range = Number(t.dataset.key); render(); break;
      case 'baby':
        state.babyId = Number(t.dataset.id); state.page = 'dashboard'; state.tab = null; render(); break;
      case 'create-baby': await createBabyModal(); break;
      case 'quick': await openRecordModal(t.dataset.col); break;
      case 'vaccine':
        await openRecordModal('vaccination', {
          vaccine_key: t.dataset.vkey, dose_label: t.dataset.dose, administered_at: todayStr()
        }); break;
      case 'milestone':
        await openRecordModal('milestone', {
          milestone_key: t.dataset.key, achieved_at: t.dataset.date || todayStr(), note: t.dataset.note || ''
        }, t.dataset.rid || null); break;
      case 'custom-milestone': {
        const item = t.dataset.id ? findCached('milestone', t.dataset.id) : null;
        if (t.dataset.id && !item) { toast('记录已刷新，请重试', 'danger'); break; }
        await customMilestoneModal(item); break;
      }
      case 'edit': {
        const item = findCached(t.dataset.col, t.dataset.id);
        if (!item) { toast('记录已刷新，请重试', 'danger'); break; }
        await openRecordModal(t.dataset.col, item, item.id); break;
      }
      case 'delete': {
        const ok = await confirmModal(`确定删除这条「${COL_LABELS[t.dataset.col] || t.dataset.col}」记录吗？删除后无法恢复。`);
        if (!ok) break;
        await Records.remove(state.babyId, t.dataset.col, t.dataset.id);
        toast('已删除'); await render(); break;
      }
      case 'clear-photo': {
        const field = t.closest('[data-photo-field]');
        if (!field) break;
        field.querySelector('input[type=hidden]').value = '';
        const preview = field.querySelector('[data-photo-preview]');
        preview.innerHTML = ''; preview.classList.add('hidden');
        t.classList.add('hidden');
        const tip = field.querySelector('[data-photo-tip]');
        if (tip) tip.textContent = '照片已移除，保存记录后生效';
        break;
      }
      case 'view-photo': {
        const item = findCached(t.dataset.col, t.dataset.id);
        if (!item?.photo) { toast('照片已刷新，请重试', 'danger'); break; }
        await openModal({
          title: '记录照片', cancelText: '关闭', wide: true,
          body: `<div class="photo-large"><img src="${esc(item.photo)}" alt="记录照片"></div>`
        });
        break;
      }
      case 'delete-baby': await deleteBabyAction(); break;
      case 'import': document.getElementById('import-file-input')?.click(); break;
      case 'goto-users': state.page = 'users'; state.tab = null; render(); break;
      case 'theme-swatch': if (!t.disabled) previewTheme(t.dataset.color); break;
      case 'create-user': await userModal(null); break;
      case 'edit-user': await userModal({ id: t.dataset.id }); break;
      case 'delete-user': await deleteUserAction(t.dataset.id, t.dataset.name); break;
      case 'change-password': await changePasswordModal(); break;
      case 'export': {
        const res = await Babies.export(state.babyId);
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url; link.download = `${baby()?.name || 'baby'}-成长记录-${todayStr()}.json`;
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast('导出完成 ⬇️'); break;
      }
      case 'logout':
        await Auth.logout(); state.user = null; state.babies = []; state.babyId = null; state.page = 'dashboard'; render(); break;
    }
  } catch (err) { toast(err.message || '操作失败', 'danger'); }
});

window.addEventListener('auth:expired', () => {
  state.user = null; state.babies = []; state.babyId = null; render();
});

/* ------------------------------------------------------------ 启动 */
(async function boot() {
  try {
    [state.meta, state.who] = await Promise.all([Meta.get(), WHO.get()]);
    state.defs = V.makeFormDefs(state.meta);
    const me = await Auth.me();
    state.user = me.user; state.babies = me.babies;
    const saved = Number(localStorage.getItem('babyJournal.babyId'));
    state.babyId = state.babies.some(b => b.id === saved) ? saved : (state.babies[0]?.id || null);
  } catch (e) {
    if (!state.meta || !state.who) {
      root().innerHTML = `<div class="auth-wrap"><div class="clay auth-card"><h3>初始化失败</h3><p class="muted">${esc(e.message)}</p></div></div>`;
      return;
    }
  }
  await render();
})();
