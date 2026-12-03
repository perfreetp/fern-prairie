<template>
  <section class="rac-root">
    <header class="rac-header">
      <div>
        <h1 class="rac-title">📒 活动台账</h1>
        <p class="rac-sub">独立构建 · 远程模块 remote_activities · 乐观锁版本控制，冲突一律以服务端版本为准并高亮</p>
      </div>
      <div class="rac-head-tools">
        <span :class="['rac-pill', store.online.value ? 'rac-pill--ok' : 'rac-pill--off']">
          {{ store.online.value ? '● 在线' : '○ 离线：保存将排队，恢复后按 FIFO 补发' }}
        </span>
        <button class="rac-btn" @click="load">重新拉取</button>
      </div>
    </header>

    <div class="rac-mountline">
      <span class="rac-pill">组件挂载次数：{{ mountCount }}</span>
      <span class="rac-pill">当前身份：{{ store.state.user?.name }}（切换身份不重载本组件）</span>
      <span class="rac-pill">所属公会：{{ store.state.user?.guild?.name }}</span>
    </div>

    <section class="rac-legend">
      <p>
        <b>冲突演练：</b>先在本地改一条活动（先别保存），点「模拟他人抢先修改」让服务端版本号 +1，
        再点保存 —— 将收到 409，界面自动采用服务端版本并黄色高亮标出；
        也可打开顶栏「模拟离线」，保存两条后恢复网络，观察队列按顺序补发。
      </p>
    </section>

    <p v-if="error" class="rac-error">❌ {{ error }} <button class="rac-btn" @click="load">重试</button></p>

    <div v-if="loading && !items.length" class="rac-list">
      <div v-for="n in 4" :key="n" class="rac-card rac-skeleton-card">
        <span class="rac-skeleton rac-sk-title" />
        <span class="rac-skeleton rac-sk-line" />
        <span class="rac-skeleton rac-sk-line rac-sk-short" />
      </div>
    </div>

    <div v-else class="rac-list">
      <article
        v-for="item in items"
        :key="item.id"
        class="rac-card"
        :class="{
          'rac-card--conflict': conflictIds.has(item.id),
          'rac-card--queued': queuedIds.has(item.id),
        }"
      >
        <div class="rac-card-head">
          <input class="rac-input rac-input--title" v-model="drafts[item.id].title" />
          <span class="rac-pill">v{{ drafts[item.id].version }}</span>
          <span v-if="conflictIds.has(item.id)" class="rac-pill rac-pill--warn">⚠ 冲突·已采用服务端版本</span>
          <span v-if="queuedIds.has(item.id)" class="rac-pill rac-pill--warn">⏳ 离线排队中</span>
        </div>

        <div v-if="conflictIds.has(item.id)" class="rac-conflict-box">
          <strong>版本冲突详情：</strong>
          <p>你基于旧版本 v{{ conflictInfo[item.id]?.expected }} 的修改被拒绝，
            服务端当前为 v{{ conflictInfo[item.id]?.server?.version }}
            （{{ conflictInfo[item.id]?.server?.title }} / 进度 {{ conflictInfo[item.id]?.server?.progress }}% /
            更新于 {{ formatTime(conflictInfo[item.id]?.server?.updated_at) }}），已自动加载服务端版本。</p>
        </div>

        <div class="rac-grid">
          <label class="rac-field">
            类型
            <select v-model="drafts[item.id].kind">
              <option v-for="k in kinds" :key="k" :value="k">{{ k }}</option>
            </select>
          </label>
          <label class="rac-field">
            状态
            <select v-model="drafts[item.id].status">
              <option v-for="s in statuses" :key="s" :value="s">{{ s }}</option>
            </select>
          </label>
          <label class="rac-field">
            负责人
            <input class="rac-input" v-model="drafts[item.id].owner" />
          </label>
          <label class="rac-field">
            进度（%）
            <input class="rac-input" type="number" min="0" max="100" v-model.number="drafts[item.id].progress" />
          </label>
        </div>
        <label class="rac-field">
          备注
          <textarea class="rac-input rac-textarea" rows="2" v-model="drafts[item.id].note" />
        </label>

        <div class="rac-card-actions">
          <small class="rac-dim">最近更新：{{ formatTime(item.updated_at) }}</small>
          <div class="rac-btn-row">
            <button class="rac-btn" @click="simulateRace(item)" title="用当前版本号在服务端抢先改一次，制造版本差">
              模拟他人抢先修改
            </button>
            <button
              class="rac-btn rac-btn--primary"
              :disabled="savingIds.has(item.id)"
              @click="save(item)"
            >
              {{ savingIds.has(item.id) ? '保存中…' : store.online.value ? '保存（带版本号）' : '离线保存（排队）' }}
            </button>
          </div>
        </div>
      </article>
    </div>
  </section>
</template>

<script setup>
import { onMounted, onUnmounted, reactive, ref } from 'vue'
import { api, store, ApiError, onQueueChange } from '@portal/shared'

// 模块级计数：组件若被整体重载会增加；KeepAlive + 身份切换下应始终为 1
let moduleMounts = 0
const mountCount = ref(++moduleMounts)
const items = ref([])
const drafts = reactive({})
const loading = ref(false)
const savingIds = reactive(new Set())
const conflictIds = reactive(new Set())
const conflictInfo = reactive({})
const queuedIds = reactive(new Set())
const error = ref('')
const kinds = ['公会战', '副本', '运营', '福利', '活动', '教学']
const statuses = ['未开始', '筹备中', '进行中', '已完成']

function makeDraft(item) {
  return {
    title: item.title,
    kind: item.kind,
    status: item.status,
    owner: item.owner,
    progress: item.progress,
    note: item.note,
    version: item.version,
  }
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const guildId = store.state.currentGuildId || store.state.user?.guild_id || 1
    const data = await api.get(`/api/activities?guildId=${guildId}`)
    items.value = data.items
    for (const it of data.items) drafts[it.id] = makeDraft(it)
    syncQueuedFlags()
  } catch (e) {
    error.value = e instanceof ApiError ? `${e.message}（重试 ${e.attempts || 1} 次）` : String(e)
  } finally {
    loading.value = false
  }
}

async function save(item) {
  const draft = drafts[item.id]
  savingIds.add(item.id)
  error.value = ''
  try {
    const res = await api.patch(`/api/activities/${item.id}`, { ...draft }, {
      idempotencyKey: `activity:${item.id}:v${draft.version}`,
    })
    if (res?.queued) {
      // 离线：操作已入队，页面标记，等恢复后补发
      queuedIds.add(item.id)
      return
    }
    Object.assign(item, res.item)
    drafts[item.id] = makeDraft(res.item)
    conflictIds.delete(item.id)
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) {
      // 冲突处理原则：服务端版本为权威版本，直接覆盖本地草稿并高亮
      const server = e.serverVersion
      conflictInfo[item.id] = { expected: draft.version, server }
      conflictIds.add(item.id)
      const idx = items.value.findIndex((x) => x.id === item.id)
      if (idx >= 0) items.value[idx] = server
      drafts[item.id] = makeDraft(server)
      setTimeout(() => conflictIds.delete(item.id), 9000)
    } else {
      error.value = `保存失败：${e.message}`
    }
  } finally {
    savingIds.delete(item.id)
  }
}

/** 制造乐观锁冲突：用服务端当前版本号抢先 PATCH 一次，使本地草稿版本过期 */
async function simulateRace(item) {
  try {
    const fresh = await api.get(`/api/activities?guildId=${store.state.currentGuildId || item.guild_id}`)
    const serverItem = fresh.items.find((x) => x.id === item.id)
    const res = await api.patch(`/api/activities/${item.id}`, {
      version: serverItem.version,
      note: `${serverItem.note}（他人于 ${new Date().toLocaleTimeString()} 抢先更新）`,
    })
    Object.assign(item, res.item)
    // 注意：刻意不更新 drafts[item.id].version —— 本地仍持有旧版本号，保存时触发 409
    error.value = ''
  } catch (e) {
    error.value = `模拟冲突失败：${e.message}`
  }
}

function syncQueuedFlags() {
  onQueueChange((q) => {
    const ids = new Set(
      q
        .filter((op) => String(op.path).includes('/api/activities/'))
        .map((op) => Number(op.path.split('/').pop())),
    )
    queuedIds.clear()
    ids.forEach((id) => queuedIds.add(id))
  })
}

function onFlushed(e) {
  if (!String(e.detail?.path || '').includes('/api/activities/')) return
  const id = Number(e.detail.path.split('/').pop())
  queuedIds.delete(id)
  if (e.detail.conflict) {
    // 离线补发遇到冲突：服务端版本为准，标出冲突
    conflictIds.add(id)
    conflictInfo[id] = { expected: '离线期间', server: e.detail.serverVersion }
    setTimeout(() => conflictIds.delete(id), 9000)
  }
  load()
}

function formatTime(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

let offQueue = null
onMounted(() => {
  offQueue = onQueueChange(() => {})
  window.addEventListener('portal:op-flushed', onFlushed)
  load()
})
onUnmounted(() => {
  offQueue?.()
  window.removeEventListener('portal:op-flushed', onFlushed)
})
</script>

<style scoped>
/* ============ 本远程私有 CSS 变量命名空间：--rac-* ============ */
.rac-root {
  --rac-bg: #14231c;
  --rac-panel: #1b3026;
  --rac-panel-2: #234033;
  --rac-border: #35604a;
  --rac-text: #e3f1e8;
  --rac-dim: #8fb59f;
  --rac-primary: #4bbf7e;
  --rac-warn: #f0c14b;
  --rac-off: #f06a6a;

  background: var(--rac-bg);
  color: var(--rac-text);
  border: 1px solid var(--rac-border);
  border-radius: 18px;
  padding: 26px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.rac-title { margin: 0; font-size: 24px; }
.rac-sub { margin: 6px 0 0; color: var(--rac-dim); font-size: 12px; }
.rac-header { display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; align-items: flex-end; }
.rac-head-tools { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.rac-mountline { display: flex; gap: 10px; flex-wrap: wrap; }
.rac-pill {
  font-size: 12px;
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid var(--rac-border);
  color: var(--rac-dim);
  background: var(--rac-panel);
  white-space: nowrap;
}
.rac-pill--ok { color: var(--rac-primary); border-color: var(--rac-primary); }
.rac-pill--off { color: var(--rac-off); border-color: var(--rac-off); }
.rac-pill--warn { color: var(--rac-warn); border-color: var(--rac-warn); }
.rac-legend {
  font-size: 13px;
  color: var(--rac-dim);
  line-height: 1.7;
  border: 1px dashed var(--rac-border);
  border-radius: 14px;
  padding: 12px 16px;
  margin: 0;
}
.rac-error {
  margin: 0;
  padding: 12px 14px;
  border: 1px solid var(--rac-off);
  border-radius: 12px;
  color: var(--rac-off);
  background: rgba(240, 106, 106, 0.08);
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.rac-list { display: flex; flex-direction: column; gap: 14px; }
.rac-card {
  background: var(--rac-panel);
  border: 1px solid var(--rac-border);
  border-radius: 16px;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.rac-card--conflict {
  border-color: var(--rac-warn);
  box-shadow: 0 0 0 2px rgba(240, 193, 75, 0.25);
  animation: rac-flash 1.2s ease 2;
}
.rac-card--queued { border-style: dashed; opacity: 0.92; }
@keyframes rac-flash {
  50% { background: rgba(240, 193, 75, 0.14); }
}
.rac-card-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.rac-input {
  background: var(--rac-panel-2);
  border: 1px solid var(--rac-border);
  border-radius: 10px;
  color: var(--rac-text);
  padding: 9px 11px;
  font-size: 13px;
}
.rac-input--title { flex: 1; min-width: 200px; font-weight: 700; font-size: 15px; }
.rac-textarea { width: 100%; box-sizing: border-box; resize: vertical; }
.rac-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
.rac-field { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--rac-dim); }
.rac-field select {
  background: var(--rac-panel-2);
  color: var(--rac-text);
  border: 1px solid var(--rac-border);
  border-radius: 10px;
  padding: 9px 10px;
}
.rac-card-actions { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.rac-btn-row { display: flex; gap: 10px; }
.rac-btn {
  background: var(--rac-panel-2);
  color: var(--rac-text);
  border: 1px solid var(--rac-border);
  border-radius: 10px;
  padding: 9px 14px;
  cursor: pointer;
  font-size: 13px;
}
.rac-btn--primary { background: var(--rac-primary); border-color: transparent; color: #0c2417; font-weight: 700; }
.rac-btn[disabled] { opacity: 0.55; cursor: not-allowed; }
.rac-dim { color: var(--rac-dim); }
.rac-conflict-box {
  border: 1px solid var(--rac-warn);
  background: rgba(240, 193, 75, 0.1);
  border-radius: 12px;
  padding: 10px 14px;
  font-size: 13px;
  line-height: 1.7;
}
.rac-skeleton-card { gap: 14px; }
.rac-skeleton {
  display: inline-block;
  border-radius: 8px;
  height: 16px;
  background: linear-gradient(90deg, rgba(255,255,255,0.05) 25%, rgba(255,255,255,0.13) 37%, rgba(255,255,255,0.05) 63%);
  background-size: 400% 100%;
  animation: rac-shimmer 1.3s ease infinite;
}
.rac-sk-title { width: 50%; height: 20px; }
.rac-sk-line { width: 90%; }
.rac-sk-short { width: 60%; }
@keyframes rac-shimmer {
  0% { background-position: 100% 0; }
  100% { background-position: -100% 0; }
}
</style>
