const BASE = '/api';

async function request(path, options = {}) {
  const res = await fetch(BASE + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
  return data;
}

export const api = {
  // 装备库
  listEquipment: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
    return request('/equipment' + (qs ? `?${qs}` : ''));
  },

  // 搭配单
  listPlans: (status) => request('/plans' + (status ? `?status=${status}` : '')),
  getPlan: (id) => request(`/plans/${id}`),
  createPlan: (body) => request('/plans', { method: 'POST', body: JSON.stringify(body) }),
  updatePlan: (id, body) => request(`/plans/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  submitPlan: (id, actor) => request(`/plans/${id}/submit`, { method: 'POST', body: JSON.stringify({ actor }) }),
  approvePlan: (id, actor) => request(`/plans/${id}/approve`, { method: 'POST', body: JSON.stringify({ actor }) }),
  returnPlan: (id, body) => request(`/plans/${id}/return`, { method: 'POST', body: JSON.stringify(body) }),

  // 版本 / 快照 / 时间线
  listVersions: (id) => request(`/plans/${id}/versions`),
  getVersion: (id, v) => request(`/plans/${id}/versions/${v}`),
  listEvents: (id) => request(`/plans/${id}/events`),
};
