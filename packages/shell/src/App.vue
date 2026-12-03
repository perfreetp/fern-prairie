<template>
  <div class="sh-app">
    <router-view />
    <div class="sh-toast-wrap">
      <div v-for="t in toasts" :key="t.id" :class="['sh-toast', `sh-toast--${t.type}`]" @click="dismissToast(t.id)">
        {{ t.message }}
      </div>
    </div>
  </div>
</template>

<script setup>
import { onMounted, onUnmounted } from 'vue'
import { useToasts, pushToast } from './toast.js'
import { onQueueChange, flushQueue } from '@portal/shared/src/api-client.js'

const { toasts, dismissToast } = useToasts()

let offQueue = null
onMounted(() => {
  // 离线队列补发结果 → 系统级提示（冲突会明确标出“以服务端版本为准”）
  window.addEventListener('portal:op-flushed', onFlushed)
  offQueue = onQueueChange(() => {})
  // 启动时若仍有遗留队列且当前在线，先补一轮
  flushQueue()
})
onUnmounted(() => {
  window.removeEventListener('portal:op-flushed', onFlushed)
  offQueue?.()
})

function onFlushed(e) {
  const { conflict, error, path } = e.detail || {}
  if (conflict) {
    pushToast(`离线操作补发冲突（${path}）：已以服务端版本为准并标记`, 'warning', 6000)
  } else if (error) {
    pushToast(`离线操作补发失败：${error}`, 'error', 6000)
  } else {
    pushToast(`离线操作已按顺序补发成功（${path}）`, 'success')
  }
}
</script>
