/**
 * 统一 API 客户端（门户壳与三个子系统共用同一单例）。
 *
 * 能力：
 *  1. 超时控制（AbortController，默认 8s）
 *  2. 网络错误 / 5xx / 超时自动重试（指数退避，默认 2 次）
 *  3. 离线（真实断网或壳层模拟离线）时把【写操作】排进持久化队列，
 *     恢复在线后按 FIFO 顺序补发
 *  4. 幂等键：同一业务键重复提交在服务端只产生一条记录
 *  5. 409 版本冲突：保留服务端版本并回传，由 UI 高亮标记
 */
import { store } from './store.js'

const BASE_URL = 'http://localhost:5005'
const QUEUE_KEY = 'portal.offline-queue.v1'

export class ApiError extends Error {
  constructor(message, { status = 0, code = '', serverVersion = null, payload = null } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    /** 冲突时服务端返回的最新版本 */
    this.serverVersion = serverVersion
    this.payload = payload
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function loadQueue() {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]')
  } catch {
    return []
  }
}

function saveQueue(q) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(q))
}

/** 让队列变更可被 UI（壳层队列面板、各页面提示）响应 */
const queueListeners = new Set()
function emitQueue() {
  for (const fn of queueListeners) fn(loadQueue())
}

export function onQueueChange(fn) {
  queueListeners.add(fn)
  fn(loadQueue())
  return () => queueListeners.delete(fn)
}

export function getQueuedOps() {
  return loadQueue()
}

let flushing = false

/**
 * 发一次 HTTP 请求，带超时。
 * 不做重试 —— 重试在 request() 里包一层。
 */
async function rawFetch(path, { method = 'GET', body, headers = {}, signal, timeout = 8000 } = {}) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(new Error('REQUEST_TIMEOUT')), timeout)
  // 外部 signal（如组件卸载）联动
  signal?.addEventListener?.('abort', () => ctrl.abort(signal.reason))

  let res
  try {
    res = await fetch(BASE_URL + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(store.state.token ? { Authorization: `Bearer ${store.state.token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    })
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new ApiError('请求超时，已取消', { code: 'TIMEOUT' })
    }
    throw new ApiError('网络异常，无法连接接口服务', { code: 'NETWORK', payload: err?.message })
  } finally {
    clearTimeout(timer)
  }

  let data = null
  const text = await res.text()
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }

  if (!res.ok) {
    if (res.status === 409) {
      // 版本冲突：服务端版本即权威版本
      throw new ApiError(data?.error || '数据已被他人修改，服务端版本为准', {
        status: 409,
        code: data?.code || 'VERSION_CONFLICT',
        serverVersion: data?.serverVersion ?? null,
        payload: data,
      })
    }
    throw new ApiError(data?.error || `请求失败（HTTP ${res.status}）`, {
      status: res.status,
      code: data?.code || `HTTP_${res.status}`,
      payload: data,
    })
  }
  return data
}

function isRetryable(err) {
  return err instanceof ApiError && (err.code === 'TIMEOUT' || err.code === 'NETWORK' || err.status >= 500)
}

/**
 * 通用请求入口。
 * @param {string} path
 * @param {object} opts
 * @param {'GET'|'POST'|'PATCH'|'DELETE'} [opts.method]
 * @param {object} [opts.body]
 * @param {object} [opts.headers]
 * @param {number} [opts.timeout]
 * @param {number} [opts.retries=2]      额外重试次数
 * @param {AbortSignal} [opts.signal]
 * @param {string} [opts.idempotencyKey] 幂等键，写入 Idempotency-Key 头
 * @param {boolean} [opts.queueWhenOffline=true] 离线时写操作是否排队
 */
export async function request(path, opts = {}) {
  const { method = 'GET', retries = 2, queueWhenOffline = true, headers = {}, idempotencyKey, ...rest } = opts
  const finalHeaders = { ...headers, ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) }
  const mutating = method !== 'GET'

  // 离线：GET 直接失败（无数据可显示）；写操作入队等待补发
  if (!store.online.value) {
    if (mutating && queueWhenOffline) {
      return enqueue(path, { method, body: opts.body, headers: finalHeaders, ...rest })
    }
    throw new ApiError('当前处于离线状态，无法完成该请求', { code: 'OFFLINE' })
  }

  let attempt = 0
  // 总尝试次数 = 1 + retries
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      return await rawFetch(path, { method, body: opts.body, headers: finalHeaders, ...rest })
    } catch (err) {
      const willRetry = isRetryable(err) && attempt < retries
      err.attempts = attempt + 1
      if (!willRetry) throw err
      const backoff = Math.min(400 * 2 ** attempt, 1600)
      attempt++
      await sleep(backoff)
    }
  }
}

/** 离线写操作入队（持久化，刷新页面也不丢） */
function enqueue(path, req) {
  const q = loadQueue()
  q.push({
    id: `op_${Date.now()}_${q.length}_${Math.random().toString(36).slice(2, 8)}`,
    path,
    request: req,
    queuedAt: new Date().toISOString(),
    status: 'waiting',
  })
  saveQueue(q)
  emitQueue()
  return { queued: true, message: '当前离线，操作已排队，恢复网络后自动补发' }
}

/**
 * 恢复在线后按 FIFO 顺序补发队列。
 * 冲突（409）以服务端版本为准，记录 conflict 标记供 UI 高亮。
 */
export async function flushQueue() {
  if (flushing) return
  if (!store.online.value) return
  flushing = true
  try {
    let q = loadQueue()
    while (q.length > 0) {
      const op = q[0]
      try {
        const result = await rawFetch(op.path, op.request)
        q = loadQueue()
        const idx = q.findIndex((x) => x.id === op.id)
        if (idx >= 0) q.splice(idx, 1)
        saveQueue(q)
        emitQueue()
        // 让具体页面能感知“自己排队的操作已补发完成 / 发生冲突”
        window.dispatchEvent(
          new CustomEvent('portal:op-flushed', { detail: { id: op.id, path: op.path, result } }),
        )
      } catch (err) {
        q = loadQueue()
        const target = q.find((x) => x.id === op.id)
        if (target) {
          if (err instanceof ApiError && (err.status === 409 || err.status === 400 || err.status === 404)) {
            // 业务级失败（含版本冲突）：以服务端版本为准，标记后出队，避免死信卡死整个队列
            target.status = err.status === 409 ? 'conflict' : 'failed'
            target.error = err.message
            target.serverVersion = err.serverVersion
            target.resolvedAt = new Date().toISOString()
            const dead = q.shift()
            saveQueue(q)
            emitQueue()
            window.dispatchEvent(
              new CustomEvent('portal:op-flushed', {
                detail: { id: dead.id, path: dead.path, conflict: dead.status === 'conflict', error: dead.error, serverVersion: dead.serverVersion },
              }),
            )
            continue
          }
          target.status = 'waiting'
          target.lastError = err.message
          saveQueue(q)
          emitQueue()
        }
        // 仍是网络问题：停止本轮，等下一次 online 事件 / 手动重试
        break
      }
    }
  } finally {
    flushing = false
  }
}

/** 手动移除一条排队操作 */
export function removeQueuedOp(id) {
  const q = loadQueue().filter((x) => x.id !== id)
  saveQueue(q)
  emitQueue()
}

if (typeof window !== 'undefined') {
  // 真实网络恢复 → 自动补发
  window.addEventListener('online', () => flushQueue())
  // 模拟离线开关被关掉（store 变化）→ 也补发
  // 用轮询订阅 store，避免与 store.js 产生循环依赖
  let wasOnline = store.online.value
  setInterval(() => {
    const now = store.online.value
    if (!wasOnline && now) flushQueue()
    wasOnline = now
  }, 500)
}

export const api = {
  get: (path, opts) => request(path, { ...opts, method: 'GET' }),
  post: (path, body, opts) => request(path, { ...opts, method: 'POST', body }),
  patch: (path, body, opts) => request(path, { ...opts, method: 'PATCH', body }),
  del: (path, opts) => request(path, { ...opts, method: 'DELETE' }),
  baseUrl: BASE_URL,
}

export default api
