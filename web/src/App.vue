<template>
  <div class="app-shell">
    <header class="app-header">
      <div class="app-logo">⛺ CampFit</div>
      <nav class="app-nav">
        <router-link to="/equipment">装备库</router-link>
        <router-link to="/plans">搭配单</router-link>
        <router-link to="/review">
          审核台
          <el-badge v-if="pendingCount" :value="pendingCount" type="warning" class="pending-badge" />
        </router-link>
      </nav>
      <div class="app-header-actions">
        <!-- 品牌主题 -->
        <el-tooltip content="门店品牌主题" placement="bottom">
          <el-radio-group :model-value="theme.brand" size="small" @change="theme.setBrand">
            <el-radio-button value="ridge">山脊绿</el-radio-button>
            <el-radio-button value="ember">岩橙</el-radio-button>
          </el-radio-group>
        </el-tooltip>
        <!-- 明暗切换 -->
        <el-tooltip :content="theme.mode === 'dark' ? '切换亮色' : '切换暗色'" placement="bottom">
          <el-switch
            :model-value="theme.mode === 'dark'"
            inline-prompt
            active-text="🌙"
            inactive-text="☀️"
            @change="v => theme.setMode(v ? 'dark' : 'light')"
          />
        </el-tooltip>
        <!-- 身份切换 -->
        <el-dropdown @command="user.setRole">
          <span class="flex gap-xs" style="cursor:pointer">
            <el-avatar :size="28" :style="{ background: 'var(--color-primary)' }">
              {{ user.name.slice(0, 1) }}
            </el-avatar>
            <span class="hide-mobile">{{ user.name }} · {{ user.isManager ? '店长' : '搭配师' }}</span>
          </span>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="stylist" :disabled="!user.isManager">搭配师 · 林小满</el-dropdown-item>
              <el-dropdown-item command="manager" :disabled="user.isManager">店长 · 周砚</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </header>
    <main class="app-main">
      <router-view />
    </main>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted } from 'vue';
import { useThemeStore } from './stores/theme.js';
import { useUserStore } from './stores/user.js';
import { api } from './api.js';

const theme = useThemeStore();
const user = useUserStore();
const pendingCount = ref(0);

let timer;
async function refreshPending() {
  try {
    const rows = await api.listPlans('pending');
    pendingCount.value = rows.length;
  } catch { /* 服务未启动时静默 */ }
}
function onPendingChanged() { refreshPending(); }
onMounted(() => {
  theme.apply();
  refreshPending();
  timer = setInterval(refreshPending, 15000);
  // 审核动作后由审核页派发事件，立即刷新头部角标，不必等轮询
  window.addEventListener('campfit:pending-changed', onPendingChanged);
});
onUnmounted(() => {
  clearInterval(timer);
  window.removeEventListener('campfit:pending-changed', onPendingChanged);
});
</script>

<style scoped>
.pending-badge { margin-left: 2px; vertical-align: 2px; }
</style>
