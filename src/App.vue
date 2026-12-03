<template>
  <div class="app-shell">
    <AppTopBar />
    <main class="app-main">
      <router-view v-slot="{ Component }">
        <component :is="Component" />
      </router-view>
    </main>

    <ToastHost />
    <ConfirmDialog />
    <EventDetailModal />
    <EventFormModal />
  </div>
</template>

<script setup>
import { onMounted } from 'vue'
import { useCalendarStore } from './stores/calendar.js'
import AppTopBar from './components/AppTopBar.vue'
import ToastHost from './components/ToastHost.vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import EventDetailModal from './components/EventDetailModal.vue'
import EventFormModal from './components/EventFormModal.vue'

const cal = useCalendarStore()
onMounted(async () => {
  try {
    await cal.bootstrap()
  } catch (e) {
    console.error('基础数据加载失败', e)
  }
})
</script>

<style scoped>
.app-shell { min-height: 100%; display: flex; flex-direction: column; }
.app-main { flex: 1; min-width: 0; }
</style>
