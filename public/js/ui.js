/** 通用 UI 工具：转义、时间格式、表单生成、弹窗、提示 */

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');

export function todayStr(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export function nowLocal(d = new Date()) { return `${todayStr(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; }
export function dateOnly(s) { return String(s || '').slice(0, 10); }
export function fmtDateTime(s) {
  const v = String(s || '');
  return v ? `${dateOnly(v)} ${v.slice(11, 16) || ''}`.trim() : '未填时间';
}
export function fmtDate(s) { return dateOnly(s) || '—'; }
export function fmtDuration(min) {
  const n = Number(min) || 0;
  if (n < 60) return `${n} 分钟`;
  return `${Math.floor(n / 60)} 小时 ${n % 60 ? `${n % 60} 分` : ''}`.trim();
}
export function fmtAge(birth, at = todayStr()) {
  const days = Math.floor((new Date(`${dateOnly(at)}T00:00:00`) - new Date(`${dateOnly(birth)}T00:00:00`)) / 86400000);
  if (Number.isNaN(days)) return '—';
  if (days < 0) return '未出生';
  if (days < 31) return `${days} 天`;
  const months = Math.floor(days / (365.25 / 12));
  if (months < 24) return `${months} 个月`;
  return `${Math.floor(months / 12)} 岁 ${months % 12} 个月`;
}
export function monthAge(birth, at) {
  const days = Math.floor((new Date(`${dateOnly(at)}T00:00:00`) - new Date(`${dateOnly(birth)}T00:00:00`)) / 86400000);
  return Number.isNaN(days) ? null : +(days / (365.25 / 12)).toFixed(2);
}
export function labelOf(options, value) {
  const hit = (options || []).find(o => String(o.value) === String(value));
  return hit ? hit.label : (value ?? '—');
}

export function toast(message, type = 'ok', ms = 2600) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

/** 弹窗：onSubmit(formEl) 返回 false 表示保持打开；抛错时自动 toast */
export function openModal({ title, body, okText = '保存', cancelText = '取消', wide = false, onSubmit, extraButtons = '', onReady, formAttrs = {} }) {
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    const attrs = Object.entries(formAttrs).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}="${esc(v)}"`).join(' ');
    overlay.innerHTML = `<div class="clay modal ${wide ? 'wide' : ''} rise">
      <div class="card-head"><div class="left"><h3>${esc(title)}</h3></div>
        <button type="button" class="btn icon ghost" data-close aria-label="关闭">✕</button></div>
      <form id="modal-form" ${attrs}>${body}
        <div class="error-text" data-error></div>
        <div class="row between" style="margin-top:18px">
          <span>${extraButtons}</span>
          <div class="row"><button type="button" class="btn ghost" data-close>${esc(cancelText)}</button>
          ${onSubmit ? `<button type="submit" class="btn primary">${esc(okText)}</button>` : ''}</div>
        </div>
      </form></div>`;
    document.body.appendChild(overlay);
    const close = val => { overlay.remove(); resolve(val); };
    overlay.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => close(null)));
    overlay.addEventListener('click', e => { if (e.target === overlay) close(null); });
    const form = overlay.querySelector('#modal-form');
    if (onSubmit) form.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = form.querySelector('[type=submit]');
      btn.disabled = true;
      try {
        const r = await onSubmit(form, overlay);
        if (r !== false) close(r ?? true);
      } catch (err) {
        form.querySelector('[data-error]').textContent = err.message || '操作失败';
        form.querySelector('.row.between')?.scrollIntoView({ block: 'end' });
      } finally { btn.disabled = false; }
    });
    onReady?.(overlay, form);
    const first = form.querySelector('input:not([type=hidden]), select, textarea');
    if (first) setTimeout(() => first.focus(), 60);
  });
}

export function confirmModal(message, title = '确认操作') {
  return openModal({
    title,
    body: `<p class="muted" style="font-size:14px;line-height:1.8">${esc(message)}</p>`,
    okText: '确认删除',
    onSubmit: () => true
  });
}

/** 字段渲染：type = datetime-local | date | time | text | number | select | textarea | checkbox */
export function renderFields(fields, values = {}) {
  return fields.map(f => {
    const v = values[f.name] ?? (typeof f.default === 'function' ? f.default() : f.default) ?? '';
    const span = f.span === 2 ? ' span-2' : '';
    if (f.type === 'checkbox') {
      return `<div class="field${span}" data-field="${f.name}"><label>${esc(f.label)}</label>
        <label class="check-row"><input type="checkbox" name="${f.name}" ${v ? 'checked' : ''}> ${esc(f.hint || '是')}</label></div>`;
    }
    if (f.type === 'photo') {
      // 压缩后的 data URL 放在同名 hidden input 里，readFields 无需改动即可读到；
      // 选图 / 预览 / 清除由 app.js 的全局事件统一处理
      const has = !!v;
      return `<div class="field${span}" data-field="${esc(f.name)}"><label>${esc(f.label)}${f.required ? ' *' : ''}</label>
        <div class="photo-field" data-photo-field>
          <input type="hidden" name="${esc(f.name)}" value="${esc(v)}">
          <div class="photo-tools">
            <label class="btn small ghost photo-pick">📷 选择照片<input class="photo-file" type="file" accept="image/*" data-photo-input></label>
            <button type="button" class="btn small ghost danger ${has ? '' : 'hidden'}" data-photo-clear>移除照片</button>
            <span class="tiny" data-photo-tip>${has ? '已保留原照片，可重新选择覆盖' : '支持 JPG / PNG / WebP，自动压缩后随记录保存'}</span>
          </div>
          <div class="photo-preview ${has ? '' : 'hidden'}" data-photo-preview>${has ? `<img src="${esc(v)}" alt="照片预览">` : ''}</div>
        </div>
        ${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ''}</div>`;
    }
    let control;
    if (f.type === 'select') {
      const opts = (typeof f.options === 'function' ? f.options() : f.options || []).map(o =>
        `<option value="${esc(o.value)}" ${String(o.value) === String(v) ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
      control = `<select class="input" name="${f.name}">${opts}</select>`;
    } else if (f.type === 'textarea') {
      control = `<textarea class="input" name="${f.name}" placeholder="${esc(f.placeholder || '')}">${esc(v)}</textarea>`;
    } else {
      const step = f.step ? ` step="${esc(f.step)}"` : '';
      const min = f.min != null ? ` min="${f.min}"` : '';
      const extra = f.type === 'number' ? `${step}${min}` : '';
      control = `<input class="input" type="${esc(f.type)}" name="${f.name}" value="${esc(v)}" placeholder="${esc(f.placeholder || '')}"${extra}>`;
    }
    return `<div class="field${span}" data-field="${esc(f.name)}"><label>${esc(f.label)}${f.required ? ' *' : ''}</label>
      ${control}${f.hint && f.type !== 'checkbox' ? `<div class="hint">${esc(f.hint)}</div>` : ''}</div>`;
  }).join('');
}

/** 读取表单值；skipHidden=true 时忽略被条件隐藏的字段 */
export function readFields(root, fields, skipHidden = false) {
  const out = {};
  for (const f of fields) {
    const wrap = root.querySelector(`[data-field="${f.name}"]`);
    if (!wrap || (skipHidden && wrap.classList.contains('hidden'))) continue;
    const el = root.querySelector(`[name="${f.name}"]`);
    if (!el) continue;
    if (f.type === 'checkbox') out[f.name] = el.checked ? 1 : 0;
    else out[f.name] = String(el.value || '').trim();
  }
  return out;
}

export function emptyState(text, emoji = '🌱') {
  return `<div class="empty"><span class="emoji">${emoji}</span>${esc(text)}</div>`;
}

export function statCard({ label, value, unit = '', foot = '', tint = 'pink' }) {
  return `<div class="stat clay tint ${tint}"><div class="blob"></div>
    <div class="label">${esc(label)}</div>
    <div class="value">${esc(value)}${unit ? `<small>${esc(unit)}</small>` : ''}</div>
    <div class="foot">${esc(foot)}</div></div>`;
}

export function iconBubble(emoji, tint = 'pink') {
  return `<div class="icon-bubble tint ${tint}">${emoji}</div>`;
}
