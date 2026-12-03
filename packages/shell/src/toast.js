import { reactive } from 'vue'

/** 壳层全局轻提示（队列补发、冲突标记等系统级事件使用） */
const toasts = reactive([])
let seq = 0

export function pushToast(message, type = 'info', timeout = 3600) {
  const id = ++seq
  toasts.push({ id, message, type })
  if (timeout > 0) setTimeout(() => dismissToast(id), timeout)
  return id
}

export function dismissToast(id) {
  const i = toasts.findIndex((t) => t.id === id)
  if (i >= 0) toasts.splice(i, 1)
}

export function useToasts() {
  return { toasts, pushToast, dismissToast }
}
