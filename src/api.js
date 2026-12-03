/** 接口客户端：所有数据经本地模拟接口服务落 SQLite */
const BASE = '/api'

async function request(path, options = {}) {
  const res = await fetch(BASE + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options.body
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data.error || `请求失败（${res.status}）`)
    err.status = res.status
    err.data = data
    throw err
  }
  return data
}

const qs = (params) =>
  Object.entries(params)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&')

export const api = {
  health: () => request('/health'),
  state: () => request('/state'),
  instances: (from, to, tz) => request(`/instances?${qs({ from, to, tz })}`),
  audit: (weeks = 8) => request(`/audit?${qs({ weeks })}`),
  auditLog: () => request('/audit-log'),
  resetDemo: () => request('/seed/reset', { method: 'POST' }),
  saveAvailability: (boosterId, windows, actor) =>
    request(`/availability/${encodeURIComponent(boosterId)}`, {
      method: 'PUT',
      body: JSON.stringify({ windows, actor })
    }),
  createEvent: (payload) => request('/events', { method: 'POST', body: JSON.stringify(payload) }),
  updateEvent: (id, payload) =>
    request(`/events/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteEvent: (id) => request(`/events/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  cancelInstance: (eventId, key, cancelled, actor) =>
    request(`/instances/${encodeURIComponent(eventId)}/${encodeURIComponent(key)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ cancelled, actor })
    }),
  moveInstance: (eventId, key, payload) =>
    request(`/instances/${encodeURIComponent(eventId)}/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    }),
  signup: (payload) => request('/signups', { method: 'POST', body: JSON.stringify(payload) }),
  removeSignup: (id) => request(`/signups/${encodeURIComponent(id)}`, { method: 'DELETE' })
}
