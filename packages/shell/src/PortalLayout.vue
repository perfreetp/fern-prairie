<template>
  <div class="sh-layout">
    <header class="sh-layout__header">
      <div class="sh-layout__brand" @click="$router.push('/')">
        <span>🛡️</span>
        <strong>公会运营门户</strong>
      </div>

      <nav class="sh-layout__nav">
        <router-link to="/" exact-active-class="sh-layout__link--on">门户首页</router-link>
        <router-link to="/leaderboard" active-class="sh-layout__link--on">赛季战榜</router-link>
        <router-link to="/team" active-class="sh-layout__link--on">组队大厅</router-link>
        <router-link to="/activities" active-class="sh-layout__link--on">活动台账</router-link>
      </nav>

      <div class="sh-layout__tools">
        <!-- 共享上下文：当前赛季 / 公会，所有子系统读同一份 store -->
        <span class="sh-badge">赛季 {{ store.state.currentSeasonId || '—' }}</span>
        <span class="sh-badge">公会 {{ currentGuildName }}</span>

        <span :class="['sh-badge', store.online.value ? 'sh-badge--on' : 'sh-badge--off']">
          {{ store.online.value ? '● 在线' : '○ 离线' }}
        </span>

        <label class="sh-layout__offline" title="模拟断网：开启后写操作进入队列，恢复后按顺序补发">
          <input type="checkbox" :checked="store.state.offlineOverride" @change="toggleOffline" />
          模拟离线
        </label>

        <button class="sh-btn sh-layout__queue-btn" @click="queueOpen = !queueOpen">
          离线队列 <span class="sh-layout__queue-count">{{ queue.length }}</span>
        </button>

        <div class="sh-layout__identity">
          <span class="sh-layout__avatar">{{ store.state.user?.avatar }}</span>
          <select
            class="sh-layout__select"
            :value="store.state.user?.id"
            @change="switchIdentity(Number($event.target.value))"
            title="切换身份：只更新共享 store，已加载的子系统不会整体重载"
          >
            <option v-for="u in identities" :key="u.id" :value="u.id">
              {{ u.name }}（{{ u.role }}）
            </option>
          </select>
        </div>

        <button class="sh-btn sh-btn--danger" @click="logout">退出</button>
      </div>
    </header>

    <!-- 排队面板 -->
    <aside v-if="queueOpen" class="sh-card sh-layout__queue">
      <div class="sh-layout__queue-head">
        <strong>离线操作队列（FIFO，持久化在 localStorage）</strong>
        <button class="sh-btn" :disabled="!store.online.value" @click="flushQueue()">立即补发</button>
      </div>
      <p v-if="!queue.length" class="sh-layout__queue-empty">暂无排队操作</p>
      <ul v-else>
        <li v-for="op in queue" :key="op.id" :class="{ 'sh-layout__op--conflict': op.status === 'conflict' }">
          <code>{{ op.request.method }} {{ op.path }}</code>
          <span class="sh-badge">{{ op.status === 'conflict' ? '冲突·服务端为准' : op.status || 'waiting' }}</span>
          <small v-if="op.error">{{ op.error }}</small>
          <button class="sh-btn sh-btn--mini" @click="removeQueuedOp(op.id)">移除</button>
        </li>
      </ul>
    </aside>

    <main class="sh-layout__main">
      <!--
        KeepAlive + 按路由名做 key：
        每个远程宿主保留独立实例，切走再回来不重新拉取、不重置内部状态；
        顶栏切换身份时路由与组件树完全不动，仅共享 store 变化 → 子系统响应式刷新。
      -->
      <router-view v-slot="{ Component, route: r }">
        <keep-alive>
          <component :is="Component" :key="r.name" />
        </keep-alive>
      </router-view>
    </main>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api, store, onQueueChange, flushQueue, removeQueuedOp } from '@portal/shared'
import { pushToast } from './toast.js'

const router = useRouter()
const identities = ref([])
const queue = ref([])
const queueOpen = ref(false)

const currentGuildName = computed(() => store.state.user?.guild?.name || `#${store.state.currentGuildId || '-'}`)

onMounted(async () => {
  onQueueChange((q) => (queue.value = q))
  try {
    const meta = await api.get('/api/meta')
    identities.value = meta.users
  } catch {
    /* 顶部身份区降级为仅显示当前用户 */
  }
})

function toggleOffline(e) {
  store.setOfflineOverride(e.target.checked)
  pushToast(e.target.checked ? '已模拟断网：写操作将进入离线队列' : '网络恢复：开始按顺序补发队列', 'info')
}

async function switchIdentity(userId) {
  if (userId === store.state.user?.id) return
  // 关键：只换 store 中的身份，不 location.reload、不重建远程容器
  const { token, user } = await api.post('/api/auth/login', { userId })
  store.switchIdentity(user, token)
  pushToast(`身份已切换为「${user.name}」，已加载的子系统保持挂载、未整体重载`, 'success')
}

function logout() {
  store.logout()
  router.push('/login')
}
</script>

<style scoped>
.sh-layout {
  min-height: 100vh;
}
.sh-layout__header {
  position: sticky;
  top: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 10px 22px;
  background: rgba(15, 20, 32, 0.92);
  backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--sh-border);
  flex-wrap: wrap;
}
.sh-layout__brand {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  font-size: 17px;
}
.sh-layout__nav {
  display: flex;
  gap: 6px;
}
.sh-layout__nav a {
  padding: 7px 14px;
  border-radius: 10px;
  color: var(--sh-text-dim);
  text-decoration: none;
  font-size: 14px;
}
.sh-layout__nav a:hover {
  color: var(--sh-text);
  background: var(--sh-panel-2);
}
.sh-layout__nav a.sh-layout__link--on {
  color: #fff;
  background: linear-gradient(135deg, var(--sh-primary), #3f6fe0);
}
.sh-layout__tools {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.sh-layout__offline {
  font-size: 12px;
  color: var(--sh-text-dim);
  display: flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}
.sh-layout__queue-btn {
  position: relative;
  padding: 7px 12px;
}
.sh-layout__queue-count {
  display: inline-grid;
  place-items: center;
  min-width: 18px;
  height: 18px;
  border-radius: 999px;
  background: var(--sh-warning);
  color: #1a1a1a;
  font-size: 11px;
  font-weight: 700;
  margin-left: 4px;
}
.sh-layout__identity {
  display: flex;
  align-items: center;
  gap: 6px;
  background: var(--sh-panel-2);
  border: 1px solid var(--sh-border);
  border-radius: 10px;
  padding: 4px 8px;
}
.sh-layout__avatar {
  font-size: 20px;
}
.sh-layout__select {
  background: transparent;
  color: var(--sh-text);
  border: none;
  outline: none;
  font-size: 13px;
}
.sh-layout__select option {
  color: #111;
}
.sh-layout__queue {
  position: fixed;
  top: 62px;
  right: 20px;
  z-index: 200;
  width: min(440px, calc(100vw - 40px));
  padding: 16px;
  box-shadow: var(--sh-shadow);
}
.sh-layout__queue-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}
.sh-layout__queue ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 320px;
  overflow: auto;
}
.sh-layout__queue li {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--sh-border);
  border-radius: 10px;
  font-size: 12px;
}
.sh-layout__op--conflict {
  border-color: var(--sh-warning) !important;
  background: rgba(240, 169, 75, 0.12);
}
.sh-layout__queue code {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sh-btn--mini {
  padding: 3px 10px;
  font-size: 12px;
}
.sh-layout__queue-empty {
  color: var(--sh-text-dim);
  font-size: 13px;
}
.sh-layout__main {
  padding: 24px clamp(16px, 4vw, 44px) 48px;
  max-width: 1280px;
  margin: 0 auto;
}
</style>
