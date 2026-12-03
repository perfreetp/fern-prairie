<template>
  <div class="sh-login">
    <div class="sh-card sh-login__card">
      <div class="sh-login__brand">
        <span class="sh-login__logo">🛡️</span>
        <div>
          <h1>游戏公会运营门户</h1>
          <p>赛季战榜 · 组队大厅 · 活动台账 —— 一个入口，三套独立子系统</p>
        </div>
      </div>

      <div v-if="loading" class="sh-login__loading">正在连接接口服务…</div>

      <template v-else>
        <p class="sh-login__tip">选择演示身份登录（模拟接口，无需密码）：</p>
        <div class="sh-login__users">
          <button
            v-for="u in users"
            :key="u.id"
            class="sh-card sh-login__user"
            :class="{ 'sh-login__user--active': selected === u.id }"
            @click="selected = u.id"
          >
            <span class="sh-login__avatar">{{ u.avatar }}</span>
            <span class="sh-login__meta">
              <strong>{{ u.name }}</strong>
              <small>{{ u.role }} · {{ guildMap[u.guild_id]?.name || '无公会' }}</small>
            </span>
          </button>
        </div>

        <button class="sh-btn sh-btn--primary sh-login__submit" :disabled="!selected || submitting" @click="login">
          {{ submitting ? '登录中…' : '登录进入门户' }}
        </button>
        <p v-if="error" class="sh-login__error">{{ error }}</p>
      </template>
    </div>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { api, store } from '@portal/shared'

const router = useRouter()
const route = useRoute()
const users = ref([])
const guildMap = ref({})
const selected = ref(1)
const loading = ref(true)
const submitting = ref(false)
const error = ref('')

onMounted(async () => {
  try {
    const meta = await api.get('/api/meta')
    users.value = meta.users
    guildMap.value = Object.fromEntries(meta.guilds.map((g) => [g.id, g]))
  } catch (e) {
    error.value = `无法加载基础数据：${e.message}（请确认接口服务已在 5005 启动）`
  } finally {
    loading.value = false
  }
})

async function login() {
  submitting.value = true
  error.value = ''
  try {
    const { token, user } = await api.post('/api/auth/login', { userId: selected.value })
    // 首次登录默认选中当前赛季与本人公会
    const meta = await api.get('/api/meta')
    const activeSeason = meta.seasons.find((s) => s.active) || meta.seasons[0]
    store.setSession(user, token)
    store.selectSeason(store.state.currentSeasonId || activeSeason.id)
    store.selectGuild(store.state.currentGuildId || user.guild_id)
    router.push(route.query.redirect || '/')
  } catch (e) {
    error.value = e.message
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.sh-login {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 24px;
}
.sh-login__card {
  width: min(640px, 100%);
  padding: 36px;
  box-shadow: var(--sh-shadow);
}
.sh-login__brand {
  display: flex;
  gap: 16px;
  align-items: center;
  margin-bottom: 28px;
}
.sh-login__logo {
  font-size: 44px;
}
.sh-login__brand h1 {
  margin: 0 0 6px;
  font-size: 24px;
}
.sh-login__brand p {
  margin: 0;
  color: var(--sh-text-dim);
  font-size: 13px;
}
.sh-login__tip {
  color: var(--sh-text-dim);
  font-size: 13px;
  margin: 0 0 12px;
}
.sh-login__users {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
}
.sh-login__user {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px;
  cursor: pointer;
  text-align: left;
}
.sh-login__user--active {
  border-color: var(--sh-primary);
  box-shadow: 0 0 0 2px rgba(91, 140, 255, 0.25);
}
.sh-login__avatar {
  font-size: 28px;
}
.sh-login__meta {
  display: flex;
  flex-direction: column;
}
.sh-login__meta small {
  color: var(--sh-text-dim);
}
.sh-login__submit {
  width: 100%;
  margin-top: 22px;
  padding: 12px;
}
.sh-login__error {
  color: var(--sh-danger);
  font-size: 13px;
  margin-top: 10px;
}
.sh-login__loading {
  padding: 30px;
  text-align: center;
  color: var(--sh-text-dim);
}
</style>
