/** 后端接口封装：统一处理 JSON、错误信息与未登录跳转 */
async function request(path, { method = 'GET', body, raw = false } = {}) {
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try { res = await fetch(`/api${path}`, opts); }
  catch (e) { throw new Error('无法连接服务器，请确认服务已启动'); }
  if (res.status === 401 && path !== '/me' && !path.startsWith('/auth/')) {
    window.dispatchEvent(new CustomEvent('auth:expired'));
    throw new Error('登录已过期，请重新登录');
  }
  if (raw) {
    if (!res.ok) throw new Error('导出失败');
    return res;
  }
  let data = null;
  try { data = await res.json(); } catch { /* 忽略 */ }
  if (!res.ok) throw new Error(data?.error || `请求失败 (${res.status})`);
  return data;
}

export const api = request;

export const Auth = {
  login: body => request('/auth/login', { method: 'POST', body }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  changePassword: body => request('/auth/change-password', { method: 'POST', body }),
  me: () => request('/me')
};

/** 仅系统管理员可用；后端会二次校验 is_admin */
export const Admin = {
  users: () => request('/admin/users'),
  createUser: body => request('/admin/users', { method: 'POST', body }),
  updateUser: (id, body) => request(`/admin/users/${id}`, { method: 'PATCH', body }),
  removeUser: id => request(`/admin/users/${id}`, { method: 'DELETE' })
};

export const Backup = { import: body => request('/import', { method: 'POST', body }) };

export const Meta = { get: () => request('/meta') };
export const WHO = { get: () => fetch('/data/who-lms.json').then(r => r.json()) };

export const Babies = {
  create: body => request('/babies', { method: 'POST', body }),
  patch: (id, body) => request(`/babies/${id}`, { method: 'PATCH', body }),
  remove: (id, name) => request(`/babies/${id}`, { method: 'DELETE', body: { confirm_name: name } }),
  members: id => request(`/babies/${id}/members`),
  addMember: (id, body) => request(`/babies/${id}/members`, { method: 'POST', body }),
  removeMember: (id, uid) => request(`/babies/${id}/members/${uid}`, { method: 'DELETE' }),
  export: id => request(`/babies/${id}/export`, { raw: true })
};

export const Records = {
  list: (babyId, collection, params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request(`/babies/${babyId}/records/${collection}${q ? `?${q}` : ''}`);
  },
  create: (babyId, collection, body) => request(`/babies/${babyId}/records/${collection}`, { method: 'POST', body }),
  patch: (babyId, collection, id, body) => request(`/babies/${babyId}/records/${collection}/${id}`, { method: 'PATCH', body }),
  remove: (babyId, collection, id) => request(`/babies/${babyId}/records/${collection}/${id}`, { method: 'DELETE' })
};

export const Growth = { eval: babyId => request(`/babies/${babyId}/growth-eval`) };
export const Dashboard = { get: (babyId, date) => request(`/babies/${babyId}/dashboard?date=${encodeURIComponent(date)}`) };
