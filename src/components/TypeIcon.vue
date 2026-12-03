<template>
  <span class="type-icon" :class="`ti-${type}`" :style="{ color: color || typeColor }" :title="label">
    <svg v-if="type === 'room'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M3 21V8l9-5 9 5v13" /><path d="M3 21h18" /><path d="M9 21v-6h6v6" />
    </svg>
    <svg v-else-if="type === 'voice'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0" /><path d="M12 17v5M8 22h8" />
    </svg>
    <svg v-else width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5" />
    </svg>
  </span>
</template>

<script setup>
import { computed } from 'vue'
const props = defineProps({
  type: { type: String, required: true }, // room | voice | booster
  color: { type: String, default: '' }
})
const TYPE_COLORS = { room: '#38bdf8', voice: '#a78bfa', booster: '#34d399' }
const TYPE_LABELS = { room: '训练室', voice: '语音频道', booster: '带练员' }
const typeColor = computed(() => TYPE_COLORS[props.type] || '#94a3b8')
const label = computed(() => TYPE_LABELS[props.type] || props.type)
</script>

<style scoped>
.type-icon { display: inline-grid; place-items: center; flex: none; }
</style>
