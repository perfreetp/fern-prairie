import { defineStore } from 'pinia'
import { ref } from 'vue'

let seq = 0

export const useToastStore = defineStore('toast', () => {
  const toasts = ref([])

  function push(type, message, { timeout = 3600 } = {}) {
    const id = ++seq
    toasts.value.push({ id, type, message })
    if (timeout > 0) {
      setTimeout(() => dismiss(id), timeout)
    }
    return id
  }
  const success = (m) => push('success', m)
  const error = (m) => push('error', m, { timeout: 6000 })
  const warn = (m) => push('warn', m, { timeout: 5200 })
  const info = (m) => push('info', m)
  function dismiss(id) {
    toasts.value = toasts.value.filter((t) => t.id !== id)
  }

  return { toasts, push, success, error, warn, info, dismiss }
})
