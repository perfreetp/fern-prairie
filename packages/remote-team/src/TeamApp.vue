<template>
  <section class="rtm-root">
    <header class="rtm-header">
      <div>
        <h1 class="rtm-title">⚔️ 组队大厅</h1>
        <p class="rtm-sub">独立构建 · 远程模块 remote_team · 申请走模拟接口，幂等键保证重复提交只产生一条</p>
      </div>
      <div class="rtm-season">
        <span class="rtm-pill" :class="{ 'rtm-pill--sync': seasonJustSynced }">
          当前赛季：<b>{{ store.state.currentSeasonId }}</b>
          <template v-if="seasonJustSynced">✓ 已自动带出战榜选中的赛季</template>
        </span>
        <select
          class="rtm-select"
          :value="store.state.currentSeasonId"
          @change="store.selectSeason($event.target.value)"
        >
          <option v-for="s in seasons" :key="s.id" :value="s.id">{{ s.name }}</option>
        </select>
      </div>
    </header>

    <div class="rtm-mountline">
      <span class="rtm-pill">组件挂载次数：{{ mountCount }}</span>
      <span class="rtm-pill">当前身份：{{ store.state.user?.name }}（切换身份不重载本组件）</span>
      <span class="rtm-pill" :class="store.online.value ? 'rtm-pill--ok' : 'rtm-pill--off'">
        {{ store.online.value ? '● 在线' : '○ 离线：申请将排队，恢复后补发' }}
      </span>
    </div>

    <!-- 重试 / 超时演示面板 -->
    <section class="rtm-demo">
      <strong>网络韧性演示</strong>
      <div class="rtm-demo-row">
        <button class="rtm-btn" @click="callFlaky">
          调用“前两次 503、第三次成功”接口（看自动重试）
        </button>
        <button class="rtm-btn" @click="callSlow">
          调用“10s 不返回”接口（8s 超时，重试 2 次后失败提示）
        </button>
      </div>
      <p v-if="demoMsg" class="rtm-demo-msg" :class="demoType">{{ demoMsg }}</p>
    </section>

    <p v-if="error" class="rtm-error">❌ {{ error }} <button class="rtm-btn" @click="loadPosts">重试</button></p>

    <div v-if="loading && !posts.length" class="rtm-cards">
      <div v-for="n in 4" :key="n" class="rtm-card rtm-skeleton-card">
        <span class="rtm-skeleton rtm-sk-title" />
        <span class="rtm-skeleton rtm-sk-line" />
        <span class="rtm-skeleton rtm-sk-line rtm-sk-short" />
      </div>
    </div>

    <div v-else class="rtm-cards">
      <article v-for="post in posts" :key="post.id" class="rtm-card">
        <div class="rtm-card-head">
          <h2>{{ post.title }}</h2>
          <span :class="['rtm-pill', post.status === 'full' ? 'rtm-pill--off' : 'rtm-pill--ok']">
            {{ post.status === 'full' ? '已满员' : '招募中' }}
          </span>
        </div>
        <ul class="rtm-meta">
          <li>🏰 副本：{{ post.dungeon }}</li>
          <li>💪 装等要求：{{ post.required_power.toLocaleString() }}</li>
          <li>👥 人数：{{ post.members_now }} / {{ post.members_max }}</li>
          <li>🧑‍🚀 队长：{{ post.author_avatar }} {{ post.author_name }}</li>
          <li v-if="post.pending_count">📨 待审批：{{ post.pending_count }} 条</li>
        </ul>

        <div class="rtm-apply">
          <input
            v-model="messages[post.id]"
            class="rtm-input"
            placeholder="留言（可选，默认：求组，稳定在线！）"
            :disabled="pendingIds.has(post.id)"
          />
          <button
            class="rtm-btn rtm-btn--primary"
            :disabled="pendingIds.has(post.id) || post.status === 'full'"
            @click="apply(post)"
          >
            {{ pendingIds.has(post.id) ? '提交中…' : '申请加入' }}
          </button>
        </div>

        <!-- 会长/副会长可展开审批 -->
        <details class="rtm-review" @toggle="onToggleApplications($event, post)">
          <summary>审批申请（{{ applications[post.id]?.length || 0 }}）</summary>
          <div v-if="!applications[post.id]" class="rtm-dim">点击后拉取申请列表…</div>
          <ul v-else class="rtm-app-list">
            <li v-for="a in applications[post.id]" :key="a.id">
              <span>{{ a.user_avatar }} {{ a.user_name }}（{{ a.user_role }}）</span>
              <small class="rtm-dim">{{ a.message }}</small>
              <span :class="['rtm-pill', statusPill(a.status)]">{{ statusText(a.status) }}</span>
              <template v-if="a.status === 'pending'">
                <button class="rtm-btn rtm-btn--mini rtm-btn--ok" @click="review(a, 'approved')">通过</button>
                <button class="rtm-btn rtm-btn--mini" @click="review(a, 'rejected')">拒绝</button>
              </template>
            </li>
          </ul>
        </details>
      </article>
    </div>
  </section>
</template>

<script setup>
import { onMounted, reactive, ref, watch } from 'vue'
import { api, store, ApiError, getQueuedOps } from '@portal/shared'

// 模块级计数：组件若被整体重载会增加；KeepAlive + 身份切换下应始终为 1
let moduleMounts = 0
const mountCount = ref(++moduleMounts)
const seasons = ref([])
const posts = ref([])
const loading = ref(false)
const error = ref('')
const messages = reactive({})
/** 正在提交的 postId 集合：按钮禁用，杜绝重复点击 */
const pendingIds = reactive(new Set())
const applications = reactive({})
const demoMsg = ref('')
const demoType = ref('')
const seasonJustSynced = ref(false)

async function loadSeasons() {
  const meta = await api.get('/api/meta')
  seasons.value = meta.seasons
  if (!store.state.currentSeasonId) store.selectSeason(meta.seasons.find((s) => s.active)?.id || 'S12')
}

async function loadPosts() {
  loading.value = true
  error.value = ''
  try {
    const data = await api.get(`/api/team-posts?seasonId=${encodeURIComponent(store.state.currentSeasonId)}`)
    posts.value = data.items
  } catch (e) {
    error.value = e instanceof ApiError ? `${e.message}（已重试 ${e.attempts || 1} 次）` : String(e)
  } finally {
    loading.value = false
  }
}

/**
 * 提交组队申请。
 * 幂等键 = apply:post:user —— 同一人对同一帖：
 *   1. 前端 pending 锁防止连点；
 *   2. 服务端 UNIQUE(post_id,user_id) + Idempotency-Key 双保险，
 *      离线队列补发 / 超时重试都只会落一条申请。
 */
async function apply(post) {
  if (pendingIds.has(post.id)) return
  const userId = store.state.user.id
  const idempotencyKey = `apply:post-${post.id}:user-${userId}`
  pendingIds.add(post.id)
  error.value = ''
  try {
    const res = await api.post(
      `/api/team-posts/${post.id}/apply`,
      { userId, message: messages[post.id] || '求组，稳定在线！' },
      { idempotencyKey },
    )
    if (res.queued) {
      demoMsg.value = `当前离线，申请已排队（幂等键 ${idempotencyKey}），恢复后自动补发`
      demoType.value = 'rtm-demo-msg--warn'
    } else if (res.duplicated) {
      demoMsg.value = `服务端判定为重复提交，已返回原有申请（未产生新记录）`
      demoType.value = 'rtm-demo-msg--warn'
    } else {
      demoMsg.value = '申请已提交，等待队长审批'
      demoType.value = 'rtm-demo-msg--ok'
      post.pending_count = (post.pending_count || 0) + 1
    }
  } catch (e) {
    error.value = `申请失败：${e.message}（重试 ${e.attempts || 1} 次后仍失败）`
  } finally {
    pendingIds.delete(post.id)
  }
}

function onToggleApplications(event, post) {
  if (event.target.open) toggleApplications(post)
}

async function toggleApplications(post) {
  if (applications[post.id]) return
  const data = await api.get(`/api/team-posts/${post.id}/applications`)
  applications[post.id] = data.items
}

async function review(application, decision) {
  try {
    const res = await api.post(`/api/applications/${application.id}/review`, { decision })
    const list = applications[application.post_id]
    const idx = list.findIndex((x) => x.id === application.id)
    if (idx >= 0) list[idx] = res.application
    const post = posts.value.find((p) => p.id === application.post_id)
    if (post && decision === 'approved') post.members_now += 1
  } catch (e) {
    error.value = `审批失败：${e.message}`
  }
}

async function callFlaky() {
  demoMsg.value = '请求中：前两次将收到 503，客户端自动退避重试…'
  demoType.value = ''
  try {
    const data = await api.get('/api/sim/flaky?key=demo', { retries: 3 })
    demoMsg.value = `✅ ${data.message}`
    demoType.value = 'rtm-demo-msg--ok'
  } catch (e) {
    demoMsg.value = `❌ 重试耗尽：${e.message}`
    demoType.value = 'rtm-demo-msg--err'
  }
}

async function callSlow() {
  demoMsg.value = '请求中：接口 10s 不返回，客户端 8s 超时后自动重试 2 次…'
  demoType.value = ''
  try {
    await api.get('/api/sim/slow', { timeout: 8000, retries: 2 })
  } catch (e) {
    demoMsg.value = `❌ 预期内的失败提示：${e.message}（共尝试 ${e.attempts} 次）`
    demoType.value = 'rtm-demo-msg--err'
  }
}

function statusText(s) {
  return { pending: '待审批', approved: '已通过', rejected: '已拒绝' }[s] || s
}
function statusPill(s) {
  return { pending: 'rtm-pill--warn', approved: 'rtm-pill--ok', rejected: 'rtm-pill--off' }[s] || ''
}

// 赛季跟随共享 store：从战榜选完赛季切过来，自动带出
watch(
  () => store.state.currentSeasonId,
  (val, old) => {
    if (val && val !== old) {
      seasonJustSynced.value = true
      setTimeout(() => (seasonJustSynced.value = false), 4000)
      if (seasons.value.length) loadPosts()
    }
  },
)

// 离线期间排队的申请补发后刷新列表
function onFlushed(e) {
  if (String(e.detail?.path || '').includes('/apply')) loadPosts()
}

onMounted(async () => {
  await loadSeasons()
  await loadPosts()
  // 若进入大厅时本身就带着在别处选中的赛季，给出一次同步提示
  seasonJustSynced.value = true
  setTimeout(() => (seasonJustSynced.value = false), 4000)
  window.addEventListener('portal:op-flushed', onFlushed)
  // 离线队列里若已有本页相关操作，提示用户
  const queued = getQueuedOps().filter((op) => String(op.path).includes('/apply'))
  if (queued.length) {
    demoMsg.value = `有 ${queued.length} 条离线申请等待补发`
    demoType.value = 'rtm-demo-msg--warn'
  }
})
</script>

<style scoped>
/* ============ 本远程私有 CSS 变量命名空间：--rtm-* ============ */
.rtm-root {
  --rtm-bg: #241629;
  --rtm-panel: #33203a;
  --rtm-panel-2: #3f2847;
  --rtm-border: #55355e;
  --rtm-text: #f1e4f4;
  --rtm-dim: #b697bf;
  --rtm-primary: #c167e0;
  --rtm-ok: #35c98f;
  --rtm-warn: #f0a94b;
  --rtm-off: #f06a6a;

  background: var(--rtm-bg);
  color: var(--rtm-text);
  border: 1px solid var(--rtm-border);
  border-radius: 18px;
  padding: 26px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.rtm-title { margin: 0; font-size: 24px; }
.rtm-sub { margin: 6px 0 0; color: var(--rtm-dim); font-size: 12px; }
.rtm-header { display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; align-items: flex-end; }
.rtm-season { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.rtm-select {
  background: var(--rtm-panel);
  color: var(--rtm-text);
  border: 1px solid var(--rtm-border);
  border-radius: 10px;
  padding: 8px 10px;
}
.rtm-mountline { display: flex; gap: 10px; flex-wrap: wrap; }
.rtm-pill {
  font-size: 12px;
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid var(--rtm-border);
  color: var(--rtm-dim);
  background: var(--rtm-panel);
}
.rtm-pill--ok { color: var(--rtm-ok); border-color: var(--rtm-ok); }
.rtm-pill--off { color: var(--rtm-off); border-color: var(--rtm-off); }
.rtm-pill--warn { color: var(--rtm-warn); border-color: var(--rtm-warn); }
.rtm-pill--sync { color: var(--rtm-primary); border-color: var(--rtm-primary); }

.rtm-demo {
  border: 1px dashed var(--rtm-border);
  border-radius: 14px;
  padding: 16px;
  background: rgba(193, 103, 224, 0.07);
}
.rtm-demo-row { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 10px; }
.rtm-demo-msg { margin: 10px 0 0; font-size: 13px; }
.rtm-demo-msg--ok { color: var(--rtm-ok); }
.rtm-demo-msg--warn { color: var(--rtm-warn); }
.rtm-demo-msg--err { color: var(--rtm-off); }

.rtm-error {
  margin: 0;
  padding: 12px 14px;
  border: 1px solid var(--rtm-off);
  border-radius: 12px;
  color: var(--rtm-off);
  background: rgba(240, 106, 106, 0.08);
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.rtm-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 16px;
}
.rtm-card {
  background: var(--rtm-panel);
  border: 1px solid var(--rtm-border);
  border-radius: 16px;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.rtm-card-head { display: flex; justify-content: space-between; gap: 10px; align-items: flex-start; }
.rtm-card-head h2 { margin: 0; font-size: 16px; line-height: 1.5; }
.rtm-meta { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: var(--rtm-dim); }
.rtm-apply { display: flex; gap: 8px; }
.rtm-input {
  flex: 1;
  min-width: 0;
  background: var(--rtm-panel-2);
  border: 1px solid var(--rtm-border);
  border-radius: 10px;
  color: var(--rtm-text);
  padding: 9px 11px;
  font-size: 13px;
}
.rtm-btn {
  background: var(--rtm-panel-2);
  color: var(--rtm-text);
  border: 1px solid var(--rtm-border);
  border-radius: 10px;
  padding: 9px 14px;
  cursor: pointer;
  font-size: 13px;
}
.rtm-btn--primary { background: var(--rtm-primary); border-color: transparent; color: #2a0f36; font-weight: 700; }
.rtm-btn--ok { color: var(--rtm-ok); border-color: var(--rtm-ok); }
.rtm-btn--mini { padding: 4px 10px; font-size: 12px; }
.rtm-btn[disabled] { opacity: 0.55; cursor: not-allowed; }
.rtm-review { font-size: 13px; }
.rtm-review summary { cursor: pointer; color: var(--rtm-dim); }
.rtm-app-list { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.rtm-app-list li { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rtm-dim { color: var(--rtm-dim); }

.rtm-skeleton-card { gap: 14px; }
.rtm-skeleton {
  display: inline-block;
  border-radius: 8px;
  height: 16px;
  background: linear-gradient(90deg, rgba(255,255,255,0.05) 25%, rgba(255,255,255,0.13) 37%, rgba(255,255,255,0.05) 63%);
  background-size: 400% 100%;
  animation: rtm-shimmer 1.3s ease infinite;
}
.rtm-sk-title { width: 60%; height: 20px; }
.rtm-sk-line { width: 90%; }
.rtm-sk-short { width: 50%; }
@keyframes rtm-shimmer {
  0% { background-position: 100% 0; }
  100% { background-position: -100% 0; }
}
</style>
