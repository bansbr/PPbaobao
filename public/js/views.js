/** 页面视图与表单配置 */
import {
  esc, todayStr, nowLocal, fmtDateTime, fmtDate, fmtDuration, fmtAge, monthAge,
  labelOf, renderFields, emptyState, statCard, iconBubble
} from './ui.js';
import { growthChart } from './chart.js';

const D = (meta, key) => (meta.dicts?.[key] || []);
const opts = arr => arr.map(x => typeof x === 'string' ? { value: x, label: x } : x);

/* ------------------------------------------------------------------ 自定义里程碑
 * 复用 milestone_records 表：milestone_key 用 custom: 前缀存自定义名称，
 * 因此不必新增表 / 字段 / 接口，导出备份与换机导入天然兼容，旧记录一行不动。
 * 预设里程碑的 key 均不带该前缀，两者不会互相串数据。
 */
export const CUSTOM_MS_PREFIX = 'custom:';
export const isCustomMilestone = r => String(r?.milestone_key || '').startsWith(CUSTOM_MS_PREFIX);
export const customMilestoneName = r => String(r?.milestone_key || '').slice(CUSTOM_MS_PREFIX.length);
export const customMilestoneKey = name => CUSTOM_MS_PREFIX + String(name).trim();

/* ------------------------------------------------------------------ 表单定义 */
export function makeFormDefs(meta) {
  const reactions = [{ value: 'none', label: '无反应' }, { value: 'mild', label: '轻微' }, { value: 'moderate', label: '明显' }, { value: 'severe', label: '严重（建议就医）' }];
  const time = (name = 'occurred_at', label = '时间') => ({ name, label, type: 'datetime-local', required: true, default: () => nowLocal() });
  const note = { name: 'note', label: '备注', type: 'textarea', span: 2, placeholder: '随手记一句当时的情况…' };
  return {
    feeding: [
      time(),
      { name: 'type', label: '喂养类型', type: 'select', required: true, options: D(meta, 'feedTypes'), default: 'breast' },
      { name: 'amount_ml', label: '奶量 / 进食量', type: 'number', step: '1', placeholder: '例如 120', hint: '单位 ml（辅食可填克数近似）', showIf: v => ['formula', 'breast_bottle', 'solid', 'water'].includes(v.type) },
      { name: 'duration_min', label: '亲喂时长', type: 'number', step: '1', placeholder: '例如 15', hint: '单位分钟', showIf: v => ['breast', 'breast_bottle'].includes(v.type) },
      { name: 'breast_side', label: '喂哺侧', type: 'select', options: D(meta, 'breastSides'), showIf: v => v.type === 'breast' },
      { name: 'food_name', label: '辅食 / 食物名称', type: 'text', placeholder: '例如 米粉、南瓜泥', showIf: v => v.type === 'solid' },
      { name: 'is_first_intro', label: '首次引入过敏原', type: 'checkbox', hint: '勾选后自动写入「过敏原引入台账」', showIf: v => v.type === 'solid' },
      { name: 'allergen_name', label: '过敏原', type: 'select', options: opts(meta.allergens || []), showIf: v => Number(v.is_first_intro) === 1 },
      { name: 'reaction', label: '引入后反应', type: 'select', options: reactions, default: 'none', showIf: v => Number(v.is_first_intro) === 1 },
      { name: 'reaction_note', label: '反应描述', type: 'text', placeholder: '例如 口周红疹，2 小时消退', showIf: v => Number(v.is_first_intro) === 1 && v.reaction !== 'none' },
      note
    ],
    sleep: [
      time('started_at', '开始时间'),
      { name: 'kind', label: '记录类型', type: 'select', required: true, options: D(meta, 'sleepKinds'), default: 'night' },
      { name: 'ended_at', label: '结束时间', type: 'datetime-local', hint: '填写后自动计算时长', showIf: v => v.kind !== 'night_wake' },
      { name: 'duration_min', label: '时长 / 清醒时长', type: 'number', step: '1', placeholder: '留空可由起止时间自动计算', hint: '单位分钟' },
      { name: 'night_wakings', label: '夜醒次数', type: 'number', step: '1', placeholder: '0', showIf: v => v.kind === 'night' },
      { name: 'quality', label: '睡眠质量', type: 'select', options: D(meta, 'qualities'), showIf: v => v.kind !== 'night_wake' },
      note
    ],
    diaper: [
      time(),
      { name: 'type', label: '类型', type: 'select', required: true, options: D(meta, 'diaperTypes'), default: 'pee' },
      { name: 'urine_amount', label: '尿量', type: 'select', options: D(meta, 'urineAmounts'), showIf: v => ['pee', 'both'].includes(v.type) },
      { name: 'stool_color', label: '便便颜色', type: 'select', options: D(meta, 'stoolColors'), showIf: v => ['poo', 'both'].includes(v.type) },
      { name: 'stool_texture', label: '性状', type: 'select', options: D(meta, 'stoolTextures'), showIf: v => ['poo', 'both'].includes(v.type) },
      { name: 'stool_amount', label: '便量', type: 'select', options: opts(['少', '中', '多']), showIf: v => ['poo', 'both'].includes(v.type) },
      note,
      { name: 'photo', label: '照片（选填）', type: 'photo', span: 2,
        hint: '拍下尿布或便便状态，图片自动压缩后存入本机数据库，导出备份时会一起带走' }
    ],
    jaundice: [
      time(),
      { name: 'value_mgdl', label: '经皮胆红素', type: 'number', step: '0.1', placeholder: '例如 8.5', hint: '单位 mg/dL，可留空' },
      { name: 'site', label: '黄染部位', type: 'select', options: D(meta, 'jaundiceSites') },
      { name: 'severity', label: '程度', type: 'select', options: D(meta, 'jaundiceLevels') },
      { name: 'is_resolved', label: '黄疸状态', type: 'checkbox', hint: '勾选表示已消退' },
      note
    ],
    growth: [
      { ...time('measured_at', '测量日期'), type: 'date', default: () => todayStr() },
      { name: 'weight_kg', label: '体重', type: 'number', step: '0.01', placeholder: 'kg', hint: '与 WHO 体重曲线对照' },
      { name: 'height_cm', label: '身长 / 身高', type: 'number', step: '0.1', placeholder: 'cm', hint: '2 岁前量躺长，2 岁后量站高' },
      { name: 'head_cm', label: '头围', type: 'number', step: '0.1', placeholder: 'cm', hint: '与 WHO 头围曲线对照' },
      note
    ],
    milestone: [
      { name: 'milestone_key', label: '里程碑', type: 'select', required: true, options: (meta.milestones || []).map(m => ({ value: m.key, label: `${m.icon} ${m.label}` })) },
      { ...time('achieved_at', '达成日期'), type: 'date', default: () => todayStr() },
      note
    ],
    vaccination: [
      { name: 'vaccine_key', label: '疫苗', type: 'select', options: (meta.vaccineSchedule || []).map(v => ({ value: v.key, label: v.name })).concat([{ value: 'other', label: '其他 / 自费苗' }]) },
      { name: 'dose_label', label: '剂次', type: 'text', placeholder: '例如 第 1 剂' },
      { ...time('administered_at', '接种日期'), type: 'date', required: true, default: () => todayStr() },
      { name: 'hospital', label: '接种门诊', type: 'text', placeholder: '例如 XX 社区卫生服务中心' },
      { name: 'batch_no', label: '疫苗批号', type: 'text', placeholder: '选填' },
      { name: 'reaction', label: '接种后反应', type: 'select', options: reactions, default: 'none' },
      note
    ],
    checkup: [
      { ...time('visited_at', '体检日期'), type: 'date', required: true, default: () => todayStr() },
      { name: 'hospital', label: '体检机构', type: 'text', placeholder: '例如 妇幼保健院' },
      { name: 'age_months', label: '月龄', type: 'number', step: '0.1', placeholder: '自动按生日推算也可手填' },
      { name: 'weight_kg', label: '体重 kg', type: 'number', step: '0.01' },
      { name: 'height_cm', label: '身长 cm', type: 'number', step: '0.1' },
      { name: 'head_cm', label: '头围 cm', type: 'number', step: '0.1' },
      { name: 'summary', label: '体检结论', type: 'textarea', span: 2, placeholder: '医生结论、发育评估…' },
      { name: 'advice', label: '医嘱 / 提醒', type: 'textarea', span: 2, placeholder: '补充维 D、复查时间…' }
    ],
    medication: [
      { name: 'name', label: '药品名称', type: 'text', required: true, placeholder: '例如 维生素 D 滴剂' },
      { name: 'dose', label: '剂量', type: 'text', placeholder: '例如 400 IU / 每日 1 粒' },
      { ...time('started_at', '开始日期'), type: 'date', default: () => todayStr() },
      { name: 'ended_at', label: '结束日期', type: 'date' },
      { name: 'reason', label: '用药原因', type: 'text', placeholder: '例如 医生建议补充' },
      note
    ],
    allergy: [
      { name: 'allergen', label: '过敏原', type: 'text', required: true, placeholder: '例如 鸡蛋 / 青霉素' },
      { name: 'reaction', label: '过敏反应', type: 'text', placeholder: '例如 全身荨麻疹' },
      { name: 'severity', label: '严重程度', type: 'select', options: D(meta, 'severities') },
      { ...time('first_found_at', '首次发现日期'), type: 'date', default: () => todayStr() },
      { name: 'status', label: '当前状态', type: 'select', options: D(meta, 'allergyStatus'), default: 'active' },
      note
    ],
    allergen_intro: [
      { name: 'food', label: '食物 / 过敏原', type: 'select', required: true, options: opts(meta.allergens || []) },
      { ...time('introduced_at', '引入日期'), type: 'date', required: true, default: () => todayStr() },
      { name: 'reaction', label: '反应', type: 'select', options: reactions, default: 'none' },
      { name: 'severity', label: '程度', type: 'select', options: D(meta, 'severities') },
      note
    ],
    quote: [
      { ...time('said_at', '说话时间'), required: true },
      { name: 'content', label: '宝宝原话', type: 'textarea', span: 2, required: true, placeholder: '一字不改地记下来，包括发音和语法错误…' },
      { name: 'context', label: '当时语境', type: 'textarea', span: 2, placeholder: '在哪、和谁、发生了什么、为什么好笑…' },
      { name: 'speaker', label: '谁说的', type: 'text', placeholder: '宝宝昵称，默认即可' },
      { name: 'tag', label: '标签', type: 'text', placeholder: '例如 第一次叫妈妈 / 神逻辑' },
      note
    ]
  };
}

/** 仅字段区，供弹窗表单复用（弹窗自带 form，避免嵌套表单） */
export function recordFieldsHtml(collection, defs, values = {}) {
  return `<div class="form-grid">${renderFields(defs[collection] || [], values)}</div>`;
}

export function recordForm(collection, defs, values = {}, opts = {}) {
  return `<form data-form="${collection}" ${opts.editId ? `data-edit-id="${opts.editId}"` : ''} autocomplete="off">
    ${recordFieldsHtml(collection, defs, values)}
    <div class="row between" style="margin-top:16px">
      <span class="tiny">带 * 为必填；记录会自动归属当前宝宝与照护者</span>
      <button type="submit" class="btn primary">${opts.editId ? '💾 保存修改' : '➕ 保存记录'}</button>
    </div>
  </form>`;
}

/* ------------------------------------------------------------------ 记录描述 */
export function describeItem(collection, r, meta) {
  const chips = [], parts = [];
  let icon = '📝', tint = 'pink', title = '', time = r.created_at || '';
  const feedLabel = v => labelOf(D(meta, 'feedTypes'), v);
  const reactionLabel = v => labelOf([{ value: 'none', label: '无反应' }, { value: 'mild', label: '轻微反应' }, { value: 'moderate', label: '明显反应' }, { value: 'severe', label: '严重反应' }], v);
  switch (collection) {
    case 'feeding': {
      const map = { breast: '🤱', breast_bottle: '🍼', formula: '🍼', solid: '🥣', water: '💧', other: '🍽️' };
      icon = map[r.type] || '🍼';
      tint = { breast: 'pink', breast_bottle: 'pink', formula: 'purple', solid: 'amber', water: 'mint' }[r.type] || 'pink';
      title = feedLabel(r.type);
      time = r.occurred_at;
      if (r.amount_ml != null) chips.push({ text: `${r.amount_ml} ml`, tone: 'purple' });
      if (r.duration_min != null) chips.push({ text: `${r.duration_min} 分钟`, tone: 'pink' });
      if (r.breast_side) parts.push(labelOf(D(meta, 'breastSides'), r.breast_side));
      if (r.food_name) parts.push(`食物：${r.food_name}`);
      if (r.is_first_intro && r.allergen_name) {
        chips.push({ text: `首次引入 ${r.allergen_name}`, tone: 'amber' });
        if (r.reaction && r.reaction !== 'none') chips.push({ text: reactionLabel(r.reaction), tone: r.reaction === 'severe' ? 'danger' : 'warn' });
        if (r.reaction_note) parts.push(r.reaction_note);
      }
      break;
    }
    case 'sleep': {
      icon = r.kind === 'night_wake' ? '🌙' : r.kind === 'nap' ? '😴' : '🛏️';
      tint = r.kind === 'night_wake' ? 'purple' : 'mint';
      title = labelOf(D(meta, 'sleepKinds'), r.kind);
      time = r.started_at;
      if (r.duration_min != null) chips.push({ text: fmtDuration(r.duration_min), tone: 'mint' });
      if (r.night_wakings > 0) chips.push({ text: `夜醒 ${r.night_wakings} 次`, tone: 'amber' });
      if (r.quality) chips.push({ text: `睡眠${labelOf(D(meta, 'qualities'), r.quality)}`, tone: 'purple' });
      if (r.ended_at) parts.push(`${fmtDateTime(r.started_at)} → ${fmtDateTime(r.ended_at)}`);
      break;
    }
    case 'diaper': {
      icon = r.type === 'pee' ? '💧' : r.type === 'poo' ? '💩' : '🚽';
      tint = 'lemon';
      title = labelOf(D(meta, 'diaperTypes'), r.type);
      time = r.occurred_at;
      if (r.urine_amount) parts.push(`尿量 ${r.urine_amount}`);
      if (r.stool_color) parts.push(`颜色 ${r.stool_color}`);
      if (r.stool_texture) parts.push(`性状 ${r.stool_texture}`);
      if (r.stool_amount) parts.push(`便量 ${r.stool_amount}`);
      if (r.stool_color === '灰白' || r.stool_color === '带血丝') chips.push({ text: '建议关注', tone: 'danger' });
      if (r.photo) chips.push({ text: '📷 有照片', tone: 'mint' });
      break;
    }
    case 'jaundice': {
      icon = '🌕'; tint = 'amber'; title = '黄疸记录'; time = r.occurred_at;
      if (r.value_mgdl != null) chips.push({ text: `${r.value_mgdl} mg/dL`, tone: 'amber' });
      if (r.site) parts.push(`部位 ${r.site}`);
      if (r.severity) parts.push(r.severity);
      if (r.is_resolved) chips.push({ text: '已消退', tone: 'mint' });
      if (r.severity === '重度' || (r.value_mgdl != null && r.value_mgdl >= 15)) chips.push({ text: '建议就医评估', tone: 'danger' });
      break;
    }
    case 'growth': {
      icon = '📏'; tint = 'purple'; title = '生长测量'; time = r.measured_at;
      if (r.weight_kg != null) chips.push({ text: `${r.weight_kg} kg`, tone: 'pink' });
      if (r.height_cm != null) chips.push({ text: `${r.height_cm} cm`, tone: 'purple' });
      if (r.head_cm != null) chips.push({ text: `头围 ${r.head_cm} cm`, tone: 'mint' });
      break;
    }
    case 'milestone': {
      const custom = isCustomMilestone(r);
      const m = custom ? null : (meta.milestones || []).find(x => x.key === r.milestone_key);
      icon = m?.icon || '⭐'; tint = custom ? 'purple' : 'mint';
      title = custom ? `达成：${customMilestoneName(r) || '自定义里程碑'}` : `达成：${m?.label || r.milestone_key}`;
      time = r.achieved_at;
      if (custom) chips.push({ text: '自定义', tone: 'purple' });
      break;
    }
    case 'vaccination': {
      const v = (meta.vaccineSchedule || []).find(x => x.key === r.vaccine_key);
      icon = '💉'; tint = 'mint'; title = v?.name || r.vaccine_key || '其他疫苗'; time = r.administered_at;
      if (r.dose_label) chips.push({ text: r.dose_label, tone: 'purple' });
      if (r.hospital) parts.push(r.hospital);
      if (r.batch_no) parts.push(`批号 ${r.batch_no}`);
      if (r.reaction && r.reaction !== 'none') chips.push({ text: reactionLabel(r.reaction), tone: r.reaction === 'severe' ? 'danger' : 'warn' });
      break;
    }
    case 'checkup': {
      icon = '🩺'; tint = 'purple'; title = r.hospital ? `儿保体检 · ${r.hospital}` : '儿保体检'; time = r.visited_at;
      if (r.age_months != null) chips.push({ text: `${r.age_months} 月龄`, tone: 'purple' });
      const g = [r.weight_kg != null && `${r.weight_kg}kg`, r.height_cm != null && `${r.height_cm}cm`, r.head_cm != null && `头围${r.head_cm}cm`].filter(Boolean);
      if (g.length) parts.push(g.join(' · '));
      if (r.summary) parts.push(`结论：${r.summary}`);
      if (r.advice) parts.push(`医嘱：${r.advice}`);
      break;
    }
    case 'medication': {
      icon = '💊'; tint = 'orange'; title = r.name; time = r.started_at || r.created_at;
      if (r.dose) chips.push({ text: r.dose, tone: 'orange' });
      if (r.started_at) parts.push(`开始 ${fmtDate(r.started_at)}`);
      if (r.ended_at) parts.push(`结束 ${fmtDate(r.ended_at)}`);
      if (r.reason) parts.push(r.reason);
      break;
    }
    case 'allergy': {
      icon = '⚠️'; tint = 'pink'; title = `过敏：${r.allergen}`; time = r.first_found_at || r.created_at;
      if (r.severity) chips.push({ text: r.severity, tone: r.severity === '严重' ? 'danger' : 'warn' });
      chips.push({ text: labelOf(D(meta, 'allergyStatus'), r.status), tone: r.status === 'active' ? 'danger' : 'mint' });
      if (r.reaction) parts.push(r.reaction);
      break;
    }
    case 'allergen_intro': {
      icon = '🥄'; tint = 'amber'; title = `首次引入：${r.food}`; time = r.introduced_at;
      if (r.severity) chips.push({ text: r.severity, tone: 'danger' });
      chips.push({ text: reactionLabel(r.reaction), tone: r.reaction === 'none' ? 'mint' : (r.reaction === 'severe' ? 'danger' : 'warn') });
      break;
    }
    case 'quote': {
      icon = '💬'; tint = 'lemon'; title = r.tag || '童言一则'; time = r.said_at;
      parts.push(r.content || '');
      break;
    }
    default: title = collection;
  }
  return { icon, tint, title, time, chips, meta: parts.join(' · '), note: r.note || '', photo: r.photo || '' };
}

export function renderTimeline(items, collection, ctx) {
  if (!items?.length) return emptyState('还没有记录，从上面的表单记下第一条吧', '🌱');
  const canWrite = ctx.canWrite;
  const map = { feeding: '🍼', sleep: '😴', diaper: '🚽', jaundice: '🌕', checkup: '🩺', medication: '💊', allergy: '⚠️', allergen_intro: '🥄', vaccination: '💉', quote: '💬', milestone: '⭐', growth: '📏' };
  return `<div class="timeline">${items.map(r => {
    const d = describeItem(collection, r, ctx.meta);
    return `<div class="tl-item">
      <div class="tl-icon tint ${d.tint}">${d.icon}</div>
      <div class="tl-body">
        <div class="tl-title">${esc(d.title)} ${d.chips.map(c => `<span class="chip ${esc(c.tone)}">${esc(c.text)}</span>`).join('')}</div>
        <div class="tl-time">${esc(fmtDateTime(d.time))}${r.created_by_name ? ` · ${esc(r.created_by_name)} 记录` : ''}</div>
        ${d.meta ? `<div class="tl-meta">${esc(d.meta)}</div>` : ''}
        ${d.note ? `<div class="tl-note">“${esc(d.note)}”</div>` : ''}
        ${d.photo ? `<button type="button" class="photo-thumb" data-action="view-photo" data-col="${collection}" data-id="${r.id}" title="点击查看照片"><img src="${esc(d.photo)}" alt="记录照片"></button>` : ''}
      </div>
      ${canWrite ? `<div class="tl-actions">
        <button class="btn small ghost" data-action="edit" data-col="${collection}" data-id="${r.id}" title="编辑">✏️</button>
        <button class="btn small ghost danger" data-action="delete" data-col="${collection}" data-id="${r.id}" title="删除">🗑</button>
      </div>` : ''}
    </div>`;
  }).join('')}</div>`;
}

/* ------------------------------------------------------------------ 通用区块 */
export function topbar({ title, desc, icon, tint = 'pink', actions = '' }) {
  return `<div class="topbar"><div class="title">
    ${iconBubble(icon, tint)}<div><h1>${esc(title)}</h1><div class="desc">${esc(desc)}</div></div>
  </div><div class="actions">${actions}</div></div>`;
}

function card(title, icon, tint, body, sub = '', extra = '') {
  return `<section class="card clay"><div class="card-head">
    <div class="left">${iconBubble(icon, tint)}<div><h3>${esc(title)}</h3>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div></div>
    ${extra}</div>${body}</section>`;
}

/* ------------------------------------------------------------------ 今日概览 */
export function renderDashboard(ctx, d) {
  const b = ctx.baby;
  const quick = ctx.canWrite ? `
    <button class="btn small" data-action="quick" data-col="feeding">🍼 记喂养</button>
    <button class="btn small" data-action="quick" data-col="sleep">😴 记睡眠</button>
    <button class="btn small" data-action="quick" data-col="diaper">🚽 记便便</button>
    <button class="btn small" data-action="quick" data-col="quote">💬 记童言</button>` : '';
  const ageText = fmtAge(b.birth_date, d.date);
  const pending = d.vaccineCount === 0
    ? `<div class="alert-box ok">📋 还没有登记任何接种记录。可先在「接种表」按预防接种证补录历史剂次，之后系统才会提示到期未登记的剂次。</div>`
    : d.pendingVaccines?.length
      ? `<div class="alert-box warn">📋 有 ${d.pendingCount} 剂免疫规划疫苗<strong>尚未登记</strong>（不等于漏种）：${d.pendingVaccines.map(v => esc(`${v.name} ${v.dose}`)).join('、')}${d.pendingCount > 6 ? ' 等' : ''}。请以接种门诊记录为准。</div>`
      : `<div class="alert-box ok">✅ 当前月龄内的免疫规划剂次均已登记</div>`;
  const quotes = d.quotes?.length ? d.quotes.map((q, i) => `<div class="quote-card clay-soft tint ${['pink', 'amber', 'mint'][i % 3]} rise" style="margin-top:12px">
    <div class="mark">“</div><div class="content">${esc(q.content)}</div>
    ${q.context ? `<div class="context">📍 ${esc(q.context)}</div>` : ''}
    <div class="foot"><span>${esc(fmtDateTime(q.said_at))} · ${esc(ageText)}时</span><span>${esc(q.tag || '童言')}</span></div></div>`).join('') : emptyState('还没有童言，第一句往往最珍贵', '💬');
  return topbar({
    title: `${b.name} 的今天`, desc: `${fmtDate(d.date)} · 出生 ${fmtDate(b.birth_date)} · ${ageText} · 记录者 ${ctx.user.display_name}`,
    icon: '🏠', tint: 'pink', actions: `<input type="date" class="input" style="width:170px" value="${esc(d.date)}" data-action="date-change">`
  }) + `<div class="grid-4">
      ${statCard({ label: '今日奶量 / 进食量', value: d.feeding.milk_ml, unit: 'ml', foot: `共 ${d.feeding.times} 次喂养`, tint: 'pink' })}
      ${statCard({ label: '亲喂时长', value: d.feeding.nursing_min, unit: '分钟', foot: '母乳亲喂累计', tint: 'amber' })}
      ${statCard({ label: '今日睡眠', value: Math.round(d.sleep.sleep_min / 6) / 10, unit: '小时', foot: `夜醒 ${d.sleep.wakings + d.sleep.wake_records} 次`, tint: 'mint' })}
      ${statCard({ label: '大小便', value: d.diaper.total, unit: '次', foot: `其中大便 ${d.diaper.poo} 次`, tint: 'purple' })}
    </div>
    <div class="grid-2" style="margin-top:18px">
      <section class="card clay"><div class="card-head"><div class="left">${iconBubble('✨', 'purple')}<div><h3>成长速览</h3><div class="sub">${esc(ageText)} · ${d.ageDays ?? '—'} 天</div></div></div></div>
        <div class="stack" style="gap:10px">
          <div class="row between"><span class="muted">最近一次测量</span><strong>${d.lastGrowth ? esc(`${fmtDate(d.lastGrowth.measured_at)} · ${d.lastGrowth.weight_kg ?? '—'} kg / ${d.lastGrowth.height_cm ?? '—'} cm`) : '暂无'}</strong></div>
          <div class="divider" style="margin:2px 0"></div>
          <div class="row between"><span class="muted">已达成里程碑</span><strong>${d.milestoneCount} 项</strong></div>
          <div class="row between"><span class="muted">已登记接种</span><strong>${d.vaccineCount} 剂</strong></div>
          <div class="row between"><span class="muted">照护者身份</span><span class="chip ${ctx.role === 'viewer' ? '' : 'pink'}">${esc(labelOf(ctx.meta.dicts.roles, ctx.role))}</span></div>
        </div>
        <div class="divider"></div>${ctx.canWrite ? `<div class="row">${quick}</div>` : '<div class="muted">只读成员可查看全部记录</div>'}
      </section>
      <section class="card clay"><div class="card-head"><div class="left">${iconBubble('💉', 'mint')}<div><h3>接种提醒</h3><div class="sub">对照国家免疫规划程序（2021 版）</div></div></div>
        <button class="btn small ghost" data-action="goto" data-page="medical" data-tab="vaccine">查看接种表</button></div>
        ${pending}<div class="disclaimer">提醒仅按出生月龄推算，漏种、延迟、禁忌与补种请以接种门诊的接种证为准。</div>
      </section>
    </div>
    <div style="margin-top:18px">${card('最近的童言童语', '💬', 'lemon', quotes, '原话 + 当时的语境，长大后再看最值钱', '<button class="btn small ghost" data-action="goto" data-page="quotes">全部记录</button>')}</div>`;
}

/* ------------------------------------------------------------------ 喂养 */
export function renderFeeding(ctx, data) {
  const form = ctx.canWrite ? card('记一次喂养', '🍼', 'pink', recordForm('feeding', ctx.defs), '母乳 / 配方 / 辅食，可同时登记首次引入的过敏原') : '';
  const intro = data.intro || [];
  const introBody = intro.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>食物</th><th>引入日期</th><th>月龄</th><th>反应</th><th>程度</th><th>备注</th><th></th></tr></thead><tbody>
    ${intro.map(r => `<tr class="${r.severity === '严重' || r.reaction === 'severe' ? 'row-danger' : ''}"><td><strong>${esc(r.food)}</strong></td><td>${esc(fmtDate(r.introduced_at))}</td><td>${monthAge(ctx.baby.birth_date, r.introduced_at) ?? '—'} 月</td><td>${esc(labelOf([{ value: 'none', label: '无反应' }, { value: 'mild', label: '轻微' }, { value: 'moderate', label: '明显' }, { value: 'severe', label: '严重' }], r.reaction))}</td><td>${esc(r.severity || '—')}</td><td>${esc(r.note || '—')}</td><td>${ctx.canWrite ? `<button class="btn small ghost danger" data-action="delete" data-col="allergen_intro" data-id="${r.id}">删除</button>` : ''}</td></tr>`).join('')}
    </tbody></table></div>` : emptyState('还没有首次引入记录；在喂养表单里勾选「首次引入过敏原」即可自动写入', '🥄');
  return topbar({ title: '喂养记录', desc: '母乳 · 配方 · 辅食 · 奶量时长 · 过敏原引入台账', icon: '🍼', tint: 'pink',
    actions: ctx.canWrite ? `<button class="btn small ghost" data-action="quick" data-col="allergen_intro">🥄 补录过敏原引入</button>` : '' })
    + `<div class="grid-2"><div>${form}${card('过敏原引入台账', '🥄', 'amber', introBody, '建议每次只引入一种新食物，连续观察 2–3 天')}</div>
    <div>${card('喂养时间线', '🕒', 'purple', renderTimeline(data.feeding, 'feeding', ctx), `共 ${data.feeding.length} 条`)}</div></div>`;
}

/* ------------------------------------------------------------------ 睡眠 / 大小便 / 黄疸：三个独立页面 */
const TRACK_PAGES = {
  sleep: {
    title: '睡眠记录', desc: '夜间睡眠 · 白天小睡 · 夜醒次数 · 睡眠质量',
    icon: '😴', tint: 'mint', formTitle: '记一次睡眠', formSub: '夜间睡眠 / 小睡 / 夜醒',
    timeline: '睡眠时间线',
    tip: '填写起止时间会自动计算时长；夜醒次数记在夜间睡眠记录里，单独的「夜醒」记录用于标记中途醒来。'
  },
  diaper: {
    title: '大小便', desc: '尿量 · 颜色 · 性状 · 便量 · 照片',
    icon: '🚽', tint: 'lemon', formTitle: '记一次大小便', formSub: '尿布状态可拍照留存',
    timeline: '排泄时间线',
    tip: '照片会自动压缩后存入本机数据库，导出备份时一并带走；颜色为灰白或带血丝会自动标记「建议关注」。'
  },
  jaundice: {
    title: '黄疸观察', desc: '经皮胆红素值 · 黄染部位 · 程度 · 消退状态',
    icon: '🌕', tint: 'amber', formTitle: '记一次黄疸观察', formSub: '数值与黄染范围',
    timeline: '黄疸时间线',
    tip: '趋势只按已登记的胆红素数值比较，是否就医请以医生结合日龄的判断为准。'
  }
};

/** kind 与记录集合名一致（sleep / diaper / jaundice），一个页面只渲染一类记录 */
export function renderTrack(ctx, items, kind) {
  const key = TRACK_PAGES[kind] ? kind : 'sleep';
  const conf = TRACK_PAGES[key];
  const list = items || [];
  const form = ctx.canWrite
    ? card(conf.formTitle, conf.icon, conf.tint, recordForm(key, ctx.defs), conf.formSub)
    : '';
  let extra = '';
  if (key === 'jaundice') {
    const vals = [...list].reverse().filter(r => r.value_mgdl != null);
    if (vals.length >= 2) {
      const rising = vals[vals.length - 1].value_mgdl > vals[0].value_mgdl;
      extra = `<div class="alert-box ${rising ? 'warn' : 'ok'}">${rising ? '📈 数值较首次记录上升，建议结合日龄与医生意见判断' : '📉 数值较首次记录下降，趋势向好'}</div>`;
    }
  }
  return topbar({ title: conf.title, desc: conf.desc, icon: conf.icon, tint: conf.tint })
    + `<div class="grid-2"><div>${form}${extra}
        <div class="disclaimer">${esc(conf.tip)}</div></div>
      <div>${card(conf.timeline, '🕒', conf.tint, renderTimeline(list, key, ctx), `共 ${list.length} 条`)}</div></div>`;
}

/* ------------------------------------------------------------------ 生长曲线 */
export function renderGrowth(ctx, d) {
  const inds = ctx.meta.indicators;
  const key = ctx.indicator || 'weight';
  const ind = inds[key];
  const range = ctx.range || 24;
  const items = d.items || [];
  const points = items.map(i => ({
    ageMonths: i.ageMonths, value: i[ind.field], level: i.eval?.[key]?.level,
    eval: i.eval?.[key], date: fmtDate(i.measured_at),
    alerts: (i.alerts || []).filter(a => a.startsWith(ind.label))
  })).filter(p => p.value != null);
  const { svg, legend } = growthChart({ lines: d.lines?.[key] || [], points, indicator: ind.label, unit: ind.unit, maxAge: range });
  const alerts = items.filter(i => i.level !== 'ok');
  const alertHtml = !items.length
    ? `<div class="alert-box ok">📏 还没有测量数据。录入体重 / 身长 / 头围后，会自动叠加 WHO 百分位并标红偏离。</div>`
    : alerts.length
      ? `<div class="alert-box danger">⚠️ ${alerts.length} 次测量出现偏离提示：<br>${alerts.slice(0, 4).map(i => `${esc(fmtDate(i.measured_at))}：${esc(i.alerts.join('；'))}`).join('<br>')}</div>`
      : `<div class="alert-box ok">✅ 目前所有测量值都在 WHO P3–P97 范围内，且未出现明显跨线下降</div>`;
  const rows = items.map(i => {
    const e = i.eval || {};
    const cell = k => e[k] ? `<span class="chip ${e[k].level === 'danger' ? 'danger' : e[k].level === 'warn' ? 'warn' : 'mint'}">P${e[k].percentile}</span>` : '<span class="tiny">—</span>';
    return `<tr class="${i.level === 'danger' ? 'row-danger' : i.level === 'warn' ? 'row-warn' : ''}">
      <td>${esc(fmtDate(i.measured_at))}</td><td>${i.ageMonths ?? '—'} 月</td>
      <td>${i.weight_kg ?? '—'}</td><td>${e.weight ? cell('weight') : ''}</td>
      <td>${i.height_cm ?? '—'}</td><td>${e.height ? cell('height') : ''}</td>
      <td>${i.head_cm ?? '—'}</td><td>${e.head ? cell('head') : ''}</td>
      <td>${ctx.canWrite ? `<button class="btn small ghost" data-action="edit" data-col="growth" data-id="${i.id}">✏️</button> <button class="btn small ghost danger" data-action="delete" data-col="growth" data-id="${i.id}">🗑</button>` : ''}</td></tr>`;
  }).join('');
  const form = ctx.canWrite ? card('录入测量值', '📏', 'purple', recordForm('growth', ctx.defs), '三项可只填其中一项，系统按当天月龄自动对照 WHO 标准') : '';
  return topbar({ title: '生长曲线', desc: `身高 / 体重 / 头围 · 叠加 WHO 百分位 · 偏离自动标红 · ${d.sex === 'male' ? '男宝' : '女宝'}标准`, icon: '📈', tint: 'purple' })
    + `<div class="tabs">${Object.values(inds).map(v => `<button class="tab ${key === v.key ? 'active' : ''}" data-action="indicator" data-key="${v.key}">${esc(v.label)}</button>`).join('')}
      <span style="flex:1"></span>
      ${[12, 24, 36, 60].map(r => `<button class="tab ${Number(range) === r ? 'active' : ''}" data-action="range" data-key="${r}">0–${r} 月</button>`).join('')}</div>
    <section class="card clay"><div class="card-head"><div class="left">${iconBubble('📊', 'purple')}<div><h3>${esc(ind.label)} · WHO 百分位</h3><div class="sub">${esc(d.whoMeta.source)}${d.correctionDays ? ` · 已按预产期校正胎龄 ${d.correctionDays} 天` : ''}</div></div></div></div>
      <div class="chart-box">${svg}${legend}</div>
      ${alertHtml}
      <div class="disclaimer">偏离判定：单次低于 P3 / 高于 P97，或相邻两次 z 值下降 ≥ 1.0（约跨越两条主百分位带）标红，下降 ≥ 0.67 标黄。
      本功能用于家庭趋势观察，<strong>不构成医学诊断</strong>；生长评估请以儿保医生结合胎龄、喂养与病史的判断为准。2 岁前后身长与身高测量方式不同（约 0.7 cm 差异）。</div>
    </section>
    <div class="grid-2" style="margin-top:18px"><div>${form}</div>
      <div>${card('测量数据表', '🗂', 'mint', `<div class="table-wrap"><table class="data"><thead><tr><th>日期</th><th>月龄</th><th>体重</th><th>百分位</th><th>身长</th><th>百分位</th><th>头围</th><th>百分位</th><th></th></tr></thead><tbody>${rows || `<tr><td colspan="9">${emptyState('还没有测量数据', '📏')}</td></tr>`}</tbody></table></div>`, '红色行表示存在偏离提示')}</div>
    </div>`;
}

/* ------------------------------------------------------------------ 发育里程碑 */
export function renderMilestones(ctx, data) {
  const now = todayStr();
  const age = monthAge(ctx.baby.birth_date, now) ?? 0;
  const all = data.milestone || [];
  // 对照表只认预设 key；自定义里程碑单独成区，不参与窗口判定与统计
  const records = all.filter(r => !isCustomMilestone(r));
  const customs = all.filter(isCustomMilestone);
  const byKey = new Map(records.map(r => [r.milestone_key, r]));
  const done = records.length;
  const presetCount = (ctx.meta.milestones || []).length;
  const tiles = (ctx.meta.milestones || []).map(m => {
    const r = byKey.get(m.key);
    let cls = '', status = `<span class="chip">参考 ${m.typical}</span>`, date = '';
    if (r) {
      const mo = monthAge(ctx.baby.birth_date, r.achieved_at);
      date = `✅ ${fmtDate(r.achieved_at)} · ${mo ?? '—'} 月龄`;
      if (mo != null && mo < m.min) { cls = 'early'; status = `<span class="chip purple">早于参考窗口</span>`; }
      else if (mo != null && mo > m.max) { cls = 'late'; status = `<span class="chip warn">晚于参考窗口</span>`; }
      else { cls = 'done'; status = `<span class="chip mint">窗口内达成</span>`; }
    } else if (age > m.max) {
      cls = 'late'; status = `<span class="chip danger">已超参考窗口，建议咨询儿保</span>`;
    } else if (age >= m.min) { status = `<span class="chip amber">当前处于参考窗口</span>`; }
    return `<div class="tile ${cls}"><div class="tile-top"><div class="tile-emoji tint ${cls === 'done' ? 'mint' : cls === 'late' ? 'pink' : 'purple'}">${m.icon}</div>
      <div><div class="tile-name">${esc(m.label)}</div><div class="tile-sub">${esc(m.hint)}</div></div></div>
      <div class="tile-date">${date || '尚未记录'}</div><div style="margin-top:9px">${status}</div>
      ${ctx.canWrite ? `<div class="row" style="margin-top:12px">
        <button class="btn small ghost" data-action="milestone" data-key="${m.key}" ${r ? `data-rid="${r.id}" data-date="${esc(r.achieved_at)}" data-note="${esc(r.note || '')}"` : ''}>${r ? '修改日期' : '记录达成'}</button>
        ${r ? `<button class="btn small ghost danger" data-action="delete" data-col="milestone" data-id="${r.id}">删除</button>` : ''}</div>` : ''}</div>`;
  }).join('');
  const customTiles = customs.map(r => {
    const name = customMilestoneName(r) || '自定义里程碑';
    const mo = monthAge(ctx.baby.birth_date, r.achieved_at);
    return `<div class="tile done"><div class="tile-top"><div class="tile-emoji tint mint">⭐</div>
      <div><div class="tile-name">${esc(name)}</div><div class="tile-sub">自定义 · 不参与参考窗口对照</div></div></div>
      <div class="tile-date">✅ ${esc(fmtDate(r.achieved_at))} · ${mo ?? '—'} 月龄</div>
      <div style="margin-top:9px"><span class="chip purple">自定义里程碑</span></div>
      ${r.note ? `<div class="tile-sub" style="margin-top:9px;line-height:1.6;word-break:break-word">${esc(r.note)}</div>` : ''}
      ${ctx.canWrite ? `<div class="row" style="margin-top:12px">
        <button class="btn small ghost" data-action="custom-milestone" data-id="${r.id}">修改</button>
        <button class="btn small ghost danger" data-action="delete" data-col="milestone" data-id="${r.id}">删除</button></div>` : ''}</div>`;
  }).join('');
  const customBody = customs.length
    ? `<div class="tile-grid">${customTiles}</div>`
    : emptyState(ctx.canWrite ? '还没有自定义里程碑，点右上角「＋ 添加自定义里程碑」记下第一个专属瞬间' : '还没有自定义里程碑', '✨');
  const addBtn = ctx.canWrite ? `<button class="btn small primary" data-action="custom-milestone">＋ 添加自定义里程碑</button>` : '';
  return topbar({ title: '发育里程碑', desc: `${ctx.baby.name} 当前 ${fmtAge(ctx.baby.birth_date)} · 按月龄对照常用儿保参考窗口`, icon: '⭐', tint: 'mint' })
    + `<div class="grid-4" style="margin-bottom:18px">
      ${statCard({ label: '已达成', value: done, unit: ` / ${presetCount}`, foot: customs.length ? `另有 ${customs.length} 项自定义里程碑` : '点击格子记录达成日期', tint: 'mint' })}
      ${statCard({ label: '当前月龄', value: age.toFixed(1), unit: '月', foot: `出生 ${fmtDate(ctx.baby.birth_date)}`, tint: 'purple' })}
      ${statCard({ label: '本月窗口内', value: (ctx.meta.milestones || []).filter(m => age >= m.min && age <= m.max && !byKey.has(m.key)).length, unit: '项', foot: '可重点观察', tint: 'amber' })}
      ${statCard({ label: '超窗口未达成', value: (ctx.meta.milestones || []).filter(m => age > m.max && !byKey.has(m.key)).length, unit: '项', foot: '建议咨询儿保医生', tint: 'pink' })}
    </div>
    <section class="card clay"><div class="card-head"><div class="left">${iconBubble('🧩', 'mint')}<div><h3>里程碑对照表</h3><div class="sub">抬头 · 翻身 · 独坐 · 爬 · 第一颗牙 · 第一次发声 等</div></div></div></div>
      <div class="tile-grid">${tiles}</div>
      <div class="disclaimer">参考窗口取自国内儿保常用月龄范围，个体差异很大；「超窗口」仅作为提醒，不表示发育异常，请以儿保医生评估为准。</div>
    </section>
    <section class="card clay" style="margin-top:18px"><div class="card-head"><div class="left">${iconBubble('✨', 'purple')}<div><h3>自定义里程碑</h3><div class="sub">对照表之外值得纪念的成长瞬间：名称、达成日期与当时的备注</div></div></div>${addBtn}</div>
      ${customBody}
      <div class="disclaimer">自定义里程碑与上方参考窗口相互独立：不参与「窗口内 / 偏早 / 偏晚」判定，也不会改变儿保提示；导出备份与换机导入会一并带走。</div>
    </section>`;
}

/* ------------------------------------------------------------------ 医疗档案 */
export function renderMedical(ctx, data) {
  const tab = ctx.tab || 'vaccine';
  const tabs = [['vaccine', '💉 接种表'], ['checkup', '🩺 儿保体检'], ['medication', '💊 用药记录'], ['allergy', '⚠️ 过敏史']];
  const age = monthAge(ctx.baby.birth_date, todayStr()) ?? 0;
  let body = '';
  if (tab === 'vaccine') {
    const records = data.vaccination || [];
    const find = (key, dose) => records.find(r => r.vaccine_key === key && r.dose_label === dose);
    const groups = (ctx.meta.vaccineSchedule || []).map(v => {
      const rows = v.doses.map(dose => {
        const r = find(v.key, dose.label);
        const notYet = dose.age > age;
        const state = r ? 'done' : notYet ? 'future' : (age > dose.age + 2 ? 'late' : 'due');
        const stateChip = {
          future: `<span class="chip">未到月龄</span>`,
          late: `<span class="chip warn">待补录</span>`,
          due: `<span class="chip">未登记</span>`
        }[state];
        return `<div class="row between" style="padding:10px 0;border-bottom:1px dashed rgba(150,120,155,.18)">
          <div><strong>${esc(dose.label)}</strong> <span class="tiny">· 参考 ${dose.age} 月龄</span></div>
          <div class="row">${r ? `<span class="chip mint">✅ ${esc(fmtDate(r.administered_at))}</span>` : stateChip}
            ${ctx.canWrite ? (r
              ? `<button class="btn small ghost danger" data-action="delete" data-col="vaccination" data-id="${r.id}">删除</button>`
              : `<button class="btn small" data-action="vaccine" data-vkey="${v.key}" data-dose="${esc(dose.label)}">登记接种</button>`) : ''}</div></div>`;
      }).join('');
      return `<div class="tile" style="margin-bottom:12px"><div class="tile-top"><div class="tile-emoji tint ${v.optional ? 'amber' : 'mint'}">💉</div>
        <div><div class="tile-name">${esc(v.name)} ${v.optional ? '<span class="chip amber">自费</span>' : ''}</div><div class="tile-sub">预防：${esc(v.protect)}</div></div></div>${rows}</div>`;
    }).join('');
    body = `<div class="grid-2">${groups}</div><div class="disclaimer">剂次月龄参考《国家免疫规划疫苗儿童免疫程序（2021 版）》整理，自费苗为常见方案。实际以当地接种门诊与预防接种证为准。</div>`;
  } else {
    const conf = { checkup: ['🩺', 'purple', '儿保体检'], medication: ['💊', 'orange', '用药记录'], allergy: ['⚠️', 'pink', '过敏史'] }[tab];
    const form = ctx.canWrite ? card(`新增${conf[2]}`, conf[0], conf[1], recordForm(tab, ctx.defs)) : '';
    body = `<div class="grid-2"><div>${form}</div><div>${card(`${conf[2]}时间线`, conf[0], conf[1], renderTimeline(data[tab], tab, ctx), `共 ${data[tab]?.length || 0} 条`)}</div></div>`;
  }
  return topbar({ title: '医疗档案', desc: '接种表 · 儿保体检 · 用药 · 过敏史', icon: '🩺', tint: 'mint' })
    + `<div class="tabs">${tabs.map(([k, l]) => `<button class="tab ${tab === k ? 'active' : ''}" data-action="tab" data-key="${k}">${l}</button>`).join('')}</div>${body}`;
}

/* ------------------------------------------------------------------ 童言童语 */
export function renderQuotes(ctx, data) {
  const items = data.quote || [];
  const form = ctx.canWrite ? card('记下一句原话', '💬', 'lemon', recordForm('quote', ctx.defs), '原话 + 当时语境，尽量一字不改') : '';
  const tints = ['pink', 'amber', 'mint', 'purple', 'lemon'];
  const cards = items.length ? `<div class="grid-2">${items.map((q, i) => `<div class="quote-card clay-soft tint ${tints[i % tints.length]} rise">
      <div class="mark">“</div>
      <div class="content">${esc(q.content)}</div>
      ${q.context ? `<div class="context">📍 ${esc(q.context)}</div>` : ''}
      <div class="foot"><span>${esc(fmtDateTime(q.said_at))} · ${esc(fmtAge(ctx.baby.birth_date, q.said_at))}时 · ${esc(q.speaker || ctx.baby.name)}</span>
        <span class="row">${q.tag ? `<span class="chip">${esc(q.tag)}</span>` : ''}
        ${ctx.canWrite ? `<button class="btn small ghost" data-action="edit" data-col="quote" data-id="${q.id}">✏️</button><button class="btn small ghost danger" data-action="delete" data-col="quote" data-id="${q.id}">🗑</button>` : ''}</span></div>
    </div>`).join('')}</div>` : emptyState('还没有童言。第一次叫妈妈、第一次说错话，都值得记下来', '💬');
  return topbar({ title: '童言童语', desc: '长大后最值钱的一类数据：原话 + 当时语境', icon: '💬', tint: 'lemon',
    actions: items.length ? `<input class="input" style="width:220px" placeholder="搜索原话 / 语境 / 标签" data-action="quote-search">` : '' })
    + `<div class="grid-2"><div>${form}<div style="margin-top:18px">${card('为什么记录语境', '💡', 'purple',
      `<p class="muted" style="line-height:1.9">只记一句「妈妈飞走了」几年后没人看得懂；补上「2 岁 3 个月，下雨天在阳台看见风筝，指着天上说」，这句话才真正活过来。<br><br>字段设计固定为：<strong>原话</strong>（content）+ <strong>当时语境</strong>（context）+ 时间 + 说话人 + 标签，导出时一并保留，不依赖任何云服务。</p>`, '数据结构建议')}</div></div>
    <div id="quote-list">${cards}</div></div>`;
}

/* ------------------------------------------------------------------ 用户管理 */
export function passwordBanner() {
  return `<div class="security-banner"><span>⚠️ 当前账号仍在使用初始密码或管理员重置的临时密码，请尽快修改，避免同一局域网内他人登录。</span>
    <button class="btn small" data-action="change-password">立即修改密码</button></div>`;
}

/** 账号表格：用户管理页与「设置与协作」页共用，操作按钮由 app.js 全局事件代理处理 */
export function userTableHtml(ctx, data, opts = {}) {
  const users = data?.users || [];
  const rows = users.map(u => {
    const isMe = u.id === ctx.user.id;
    const chips = u.roles.length
      ? u.roles.map(r => `<span class="chip ${r.role === 'owner' ? 'pink' : r.role === 'editor' ? 'mint' : ''}">${esc(r.baby_name)} · ${esc(labelOf(ctx.meta.dicts.roles, r.role))}</span>`).join(' ')
      : '<span class="tiny">未加入任何档案</span>';
    return `<tr class="${u.enabled ? '' : 'row-warn'}">
      <td><strong>${esc(u.display_name)}</strong>${isMe ? ' <span class="tiny">（当前登录）</span>' : ''}<div class="tiny">${esc(u.username)}</div></td>
      <td>${u.is_admin ? '<span class="chip purple">🛡️ 系统管理员</span>' : '<span class="chip">普通账号</span>'}</td>
      <td>${u.enabled ? '<span class="chip mint">启用</span>' : '<span class="chip danger">已停用</span>'}
        ${u.must_change_password ? '<span class="chip warn">待改密</span>' : ''}</td>
      <td><div class="row" style="gap:5px">${chips}</div></td>
      <td><div class="row" style="flex-wrap:nowrap">
        ${ctx.user.is_admin ? `<button class="btn small ghost" data-action="edit-user" data-id="${u.id}">编辑</button>
        ${isMe ? '' : `<button class="btn small ghost danger" data-action="delete-user" data-id="${u.id}" data-name="${esc(u.display_name)}">删除</button>`}` : '<span class="tiny">—</span>'}
      </div></td></tr>`;
  }).join('');
  const canCreate = ctx.user.is_admin && opts.showCreate !== false;
  return `<section class="card clay ${opts.className || ''}">
    <div class="card-head"><div class="left">${iconBubble('🛡️', 'purple')}<div><h3>${esc(opts.title || '账号列表')}</h3>
      <div class="sub">${esc(opts.sub || '账号由系统管理员统一创建与分配权限')}</div></div></div>
      ${canCreate ? '<button class="btn primary small" data-action="create-user">＋ 新增账号</button>' : ''}</div>
    <div class="table-wrap"><table class="data"><thead><tr>
      <th>账号</th><th>系统权限</th><th>状态</th><th>档案权限</th><th></th>
    </tr></thead><tbody>${rows}</tbody></table></div>
    <div class="disclaimer">「系统管理员」负责建号、改密、启停与分配档案权限；「档案管理员 / 可记录 / 只读」只作用于单个宝宝的数据。删除账号不会删记录，历史记录人会自动转给执行删除的管理员。</div>
  </section>`;
}

export function renderUsers(ctx, data) {
  const users = data.users || [];
  const babies = data.babies || [];
  const admins = users.filter(u => u.is_admin && u.enabled).length;
  const disabled = users.filter(u => !u.enabled).length;

  return topbar({
    title: '用户管理', desc: '账号由系统管理员统一创建 · 权限集中分配', icon: '👥', tint: 'purple',
    actions: `<button class="btn primary" data-action="create-user">＋ 新增账号</button>`
  })
    + `<div class="grid-4" style="margin-bottom:18px">
      ${statCard({ label: '账号总数', value: users.length, unit: '个', foot: '公开注册已关闭', tint: 'pink' })}
      ${statCard({ label: '系统管理员', value: admins, unit: '人', foot: '至少保留 1 人', tint: 'purple' })}
      ${statCard({ label: '停用账号', value: disabled, unit: '个', foot: '停用后会话立即失效', tint: 'amber' })}
      ${statCard({ label: '宝宝档案', value: babies.length, unit: '份', foot: '按档案分配角色', tint: 'mint' })}
    </div>
    ${userTableHtml(ctx, data, { showCreate: false, title: '账号列表', sub: '只有系统管理员能看到并修改本页' })}
    <section class="card clay" style="margin-top:18px"><div class="card-head"><div class="left">${iconBubble('📖', 'mint')}<div><h3>两级权限说明</h3></div></div></div>
      <div class="table-wrap"><table class="data"><thead><tr><th>层级</th><th>取值</th><th>能做什么</th></tr></thead><tbody>
        <tr><td><strong>系统权限</strong></td><td>系统管理员 / 普通账号</td><td>系统管理员可新增账号、设置系统权限、启停账号、重置密码、删除账号、分配任何宝宝的档案角色</td></tr>
        <tr><td><strong>档案权限</strong></td><td>${esc(D(ctx.meta, 'roles').map(r => r.label).join(' / '))}</td><td>档案管理员可改档案配置、导出、覆盖恢复；可记录可增删改记录；只读仅查看</td></tr>
      </tbody></table></div>
      <div class="disclaimer">初始管理员账号由服务首次启动时创建；部署后请立刻在「设置与协作 → 账号安全」修改初始密码，并按需为家人创建普通账号。备份文件不含任何账号密码，换机时需在用户管理里重建同名账号。</div>
    </section>`;
}

/** 新增 / 编辑账号的弹窗内容。assignments 由 app.js 从 role_* / relation_* 读出 */
export function userFormHtml({ user, babies, meta, isMe }) {
  const editing = !!user;
  const roleOf = id => (user?.roles || []).find(r => r.baby_id === id) || null;
  const roleRows = babies.length ? babies.map(b => {
    const cur = roleOf(b.id);
    const options = [{ value: '', label: '不参与' }, ...D(meta, 'roles')]
      .map(o => `<option value="${esc(o.value)}" ${String(o.value) === String(cur?.role || '') ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
    return `<div class="role-row" data-baby="${b.id}">
      <div><strong>${esc(b.name)}</strong><div class="tiny">${esc(b.birth_date)}</div></div>
      <select class="input" name="role_${b.id}" aria-label="${esc(b.name)} 的档案权限">${options}</select>
      <input class="input" name="relation_${b.id}" maxlength="16" placeholder="身份（选填）" value="${esc(cur?.relation || '')}">
    </div>`;
  }).join('') : '<div class="tiny" style="padding:8px 12px">还没有宝宝档案，可先只创建账号，之后再分配权限。</div>';

  return `<div class="form-grid">
      ${editing
      ? `<div class="field"><label>用户名（不可修改）</label><input class="input" value="${esc(user.username)}" disabled></div>`
      : `<div class="field"><label>用户名 *</label><input class="input" name="username" required autocomplete="off" placeholder="2–32 位，字母 / 数字 / 中文"></div>`}
      <div class="field"><label>昵称（照护者身份）</label><input class="input" name="display_name" maxlength="32" value="${esc(user?.display_name || '')}" placeholder="例如 妈妈、外婆"></div>
      <div class="field"><label>${editing ? '重置密码（留空则不修改）' : '初始密码 *'}</label>
        <input class="input" name="password" type="password" ${editing ? '' : 'required'} autocomplete="new-password" placeholder="至少 6 位"></div>
      ${editing && !isMe
      ? `<div class="field"><label>账号状态</label><select class="input" name="enabled">
          <option value="1" ${user.enabled ? 'selected' : ''}>启用</option>
          <option value="0" ${!user.enabled ? 'selected' : ''}>停用</option></select></div>`
      : ''}
      ${isMe
      ? `<div class="field"><label>系统权限</label><input class="input" value="系统管理员（不能修改自己）" disabled></div>`
      : `<div class="field"><label>系统权限</label><select class="input" name="is_admin">
          <option value="0" ${!user?.is_admin ? 'selected' : ''}>普通账号</option>
          <option value="1" ${user?.is_admin ? 'selected' : ''}>系统管理员（可管理所有账号）</option></select></div>`}
    </div>
    <div class="divider"></div>
    <div style="font-size:12.5px;font-weight:800;color:var(--ink-soft);padding-left:12px;margin-bottom:10px">档案权限（逐个宝宝分配，未列出的会被移除）</div>
    <div class="role-list">${roleRows}</div>
    <div class="disclaimer">系统至少保留一名可用的系统管理员；每个宝宝至少要有一名「档案管理员」。停用或重置密码会立即让对方的登录会话失效。新账号密码请线下告知本人。</div>`;
}

/* ------------------------------------------------------------------ 设置 */
export function renderSettings(ctx, data) {
  const b = ctx.baby;
  const isOwner = ctx.role === 'owner';
  const isAdmin = !!ctx.user.is_admin;
  const themes = (ctx.meta.dicts.babyThemes || []).length
    ? ctx.meta.dicts.babyThemes
    : (ctx.meta.dicts.babyColors || []).map(c => ({ value: c, label: c, sw1: '#f9a8d4', sw2: '#f472b6' }));
  const currentTheme = themes.some(t => t.value === b.color) ? b.color : themes[0]?.value || 'pink';
  const themePicker = `<div class="theme-picker">${themes.map(t => `<button type="button" class="theme-swatch ${t.value === currentTheme ? 'active' : ''}"
      data-action="theme-swatch" data-color="${esc(t.value)}" style="--sw1:${esc(t.sw1)};--sw2:${esc(t.sw2)}" ${isOwner ? '' : 'disabled'} aria-label="${esc(t.label)}">
      <span class="dot"></span><span>${esc(t.label)}</span><span class="tick">✓</span></button>`).join('')}</div>
    <select class="input hidden" name="color" aria-label="主题色">${themes.map(t => `<option value="${esc(t.value)}" ${t.value === currentTheme ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select>
    <div class="theme-note">${isOwner ? '点色卡可立即预览整站配色，点「保存档案」后写入该宝宝；切换宝宝时主题会自动跟随。' : '主题色由档案管理员在「宝宝档案」中设置，当前为只读。'}</div>`;
  const usersSection = isAdmin
    ? (data.admin
      ? userTableHtml(ctx, data.admin, {
        className: 'settings-users',
        title: '用户管理 · 账号与权限',
        sub: '新增账号 / 设置系统权限 / 分配宝宝档案角色 / 停用 / 删除',
        showCreate: true
      })
      : `<section class="card clay settings-users"><div class="card-head"><div class="left">${iconBubble('🛡️', 'purple')}<div><h3>用户管理 · 账号与权限</h3><div class="sub">账号列表加载失败</div></div></div>
          <button class="btn ghost" data-action="nav" data-key="users">前往独立用户管理页重试</button></section>`)
    : `<section class="card clay settings-users"><div class="card-head"><div class="left">${iconBubble('🛡️', 'purple')}<div><h3>用户管理 · 账号与权限</h3><div class="sub">仅系统管理员可增删账号与设置权限</div></div></div></div>
        <p class="muted">当前账号 <strong>${esc(ctx.user.username)}</strong> 是普通账号，无法创建 / 删除账号或调整权限。请用系统管理员账号（初始为 <code>admin</code>）登录后，在此处或「用户管理」页操作。</p>
        <div class="disclaimer">上方「照护者与权限」表只展示本宝宝的成员名单；账号的增删、系统权限、启停与逐宝宝角色分配统一由系统管理员完成。</div>
      </section>`;
  const memberRows = (data.members || []).map(m => `<tr><td><strong>${esc(m.display_name)}</strong></td><td>${esc(m.username)}</td>
    <td>${esc(m.relation || '—')}</td><td><span class="chip ${m.role === 'owner' ? 'pink' : m.role === 'editor' ? 'mint' : ''}">${esc(labelOf(ctx.meta.dicts.roles, m.role))}</span></td></tr>`).join('');
  return topbar({ title: '设置与协作', desc: '主题色 · 照护者权限 · 用户管理 · 导出与恢复', icon: '⚙️', tint: 'purple' })
    + `<div class="grid-2">
      <div><section class="card clay"><div class="card-head"><div class="left">${iconBubble('👶', 'pink')}<div><h3>宝宝档案</h3><div class="sub">仅档案管理员可修改</div></div></div></div>
        ${isOwner ? `<form data-action="baby-form" class="form-grid">
          <div class="field"><label>昵称</label><input class="input" name="name" value="${esc(b.name)}"></div>
          <div class="field"><label>出生日期</label><input class="input" type="date" name="birth_date" value="${esc(b.birth_date)}"></div>
          <div class="field"><label>性别</label><select class="input" name="gender">${ctx.meta.dicts.genders.map(g => `<option value="${g.value}" ${b.gender === g.value ? 'selected' : ''}>${g.label}</option>`).join('')}</select></div>
          <div class="field"><label>预产期（早产校正用）</label><input class="input" type="date" name="due_date" value="${esc(b.due_date || '')}"></div>
          <div class="field span-2"><label>主题色（整站配色）</label>${themePicker}</div>
          <div class="field"><label>备注</label><input class="input" name="note" value="${esc(b.note || '')}"></div>
          <div class="span-2"><button type="submit" class="btn primary">保存档案</button></div></form>` : `<p class="muted">当前身份为 ${esc(labelOf(ctx.meta.dicts.roles, ctx.role))}，档案配置仅可查看。</p><div style="margin-top:14px">${themePicker}</div>`}
      </section>
      ${(isOwner || isAdmin) ? `<section class="card clay danger-zone" style="margin-top:18px">
        <div class="card-head"><div class="left">${iconBubble('🗑', 'pink')}<div><h3>删除宝宝档案</h3><div class="sub">不可撤销 · 仅档案管理员 / 系统管理员</div></div></div></div>
        <div class="alert-box danger">⚠️ 删除「${esc(b.name)}」会同时清除该档案下<strong>全部记录（含照片）</strong>与照护者关系，无法恢复。建议先在下方导出一份完整备份。</div>
        <div class="row" style="margin-top:14px"><button class="btn ghost danger" data-action="delete-baby">🗑 删除「${esc(b.name)}」的档案</button></div>
        <div class="disclaimer">删除时需手动输入宝宝昵称二次确认；其他宝宝档案与账号不受影响。</div>
      </section>` : ''}
      <section class="card clay" style="margin-top:18px"><div class="card-head"><div class="left">${iconBubble('📦', 'mint')}<div><h3>数据导出与备份</h3><div class="sub">导出 JSON · 导入恢复 · 换机迁移</div></div></div></div>
        <p class="muted">导出的 JSON 是一份完整备份包：宝宝档案配置、全部模块记录、照护者名单与原始记录人。<strong>换新机器时先用系统管理员建好同名账号，再导入这份文件即可恢复</strong>，不用重新建档或手工补录。数据库文件位于 <code>data/baby-journal.db</code>，Docker 部署时位于挂载卷中。</p>
        <div class="row" style="margin-top:14px">${isOwner ? `<button class="btn" data-action="export">⬇️ 导出全部记录</button>` : ''}
        <button class="btn ${isOwner ? 'ghost' : ''}" data-action="import">📥 导入配置并恢复</button>
        <button class="btn ghost" data-action="create-baby">➕ 新建宝宝档案</button></div>
        <input type="file" id="import-file-input" accept=".json,application/json" hidden>
        <div class="disclaimer">导入可选三种方式：新建宝宝档案恢复（换机推荐，不影响现有数据）、覆盖当前宝宝（仅档案管理员，会清空原有记录）、追加到当前宝宝（自动跳过重复）。备份文件不含任何账号密码；<strong>账号与权限只能由系统管理员在「用户管理」中创建和分配</strong>。</div>
      </section></div>
      <div><section class="card clay"><div class="card-head"><div class="left">${iconBubble('👨‍👩‍👧', 'amber')}<div><h3>照护者与权限</h3><div class="sub">档案管理员 / 可记录 / 只读</div></div></div>
        ${isAdmin ? `<button class="btn small" data-action="goto-users">🛡️ 前往用户管理</button>` : ''}</div>
        <div class="table-wrap"><table class="data"><thead><tr><th>昵称</th><th>账号</th><th>身份</th><th>权限</th></tr></thead><tbody>${memberRows}</tbody></table></div>
        <div class="disclaimer">公开注册已关闭；此表只读，<strong>增删账号、设置系统权限与逐宝宝角色请在本页下方的「用户管理」区域操作</strong>（仅系统管理员可见），也可打开独立的「用户管理」页。档案管理员可改档案配置、导出数据、覆盖式恢复；可记录成员可增删改记录并追加导入；只读成员（如长辈）只能查看。记录会保留记录人昵称。</div>
      </section>
      <section class="card clay" style="margin-top:18px"><div class="card-head"><div class="left">${iconBubble('🔐', 'lemon')}<div><h3>账号安全</h3><div class="sub">修改自己的登录密码</div></div></div></div>
        <p class="muted">当前登录：<strong>${esc(ctx.user.display_name)}</strong>（${esc(ctx.user.username)}）${ctx.user.is_admin ? ' · 系统管理员' : ''}。修改后其他设备上的登录会立即失效。</p>
        <div class="row" style="margin-top:14px"><button class="btn" data-action="change-password">🔑 修改密码</button>
        <button class="btn ghost danger" data-action="logout">退出登录</button></div>
        ${ctx.user.must_change_password ? '<div class="alert-box warn">⚠️ 建议立即修改初始密码，不要长期使用默认口令。</div>' : ''}
      </section>
      <section class="card clay" style="margin-top:18px"><div class="card-head"><div class="left">${iconBubble('📚', 'purple')}<div><h3>数据与来源</h3></div></div></div>
        <p class="muted" style="line-height:1.9">${esc(ctx.whoMeta?.source || '')}<br>覆盖 0–60 月龄，按性别区分，指标含体重、身长/身高、头围。<br>里程碑窗口与疫苗程序见各页面底部说明。</p>
      </section></div>
    </div>
    ${usersSection}`;
}
