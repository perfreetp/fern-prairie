<template>
  <!-- 根类名 rlb- 是本远程的样式命名空间；所有 CSS 变量均为 --rlb-* 前缀 -->
  <section class="rlb-root">
    <header class="rlb-header">
      <div>
        <h1 class="rlb-title">🏆 赛季战榜</h1>
        <p class="rlb-sub">独立构建 · 远程模块 remote_leaderboard · 数据来自模拟接口（游标分页）</p>
      </div>
      <div class="rlb-controls">
        <label class="rlb-field">
          赛季
          <select
            :value="store.state.currentSeasonId"
            @change="onSeasonChange($event.target.value)"
          >
            <option v-for="s in seasons" :key="s.id" :value="s.id">{{ s.name }}</option>
          </select>
        </label>
        <label class="rlb-field">
          排序
          <select v-model="sortBy" @change="reload">
            <option value="total">公会总积分</option>
            <option value="weekly">本周增量</option>
          </select>
        </label>
        <button class="rlb-btn" @click="reload">刷新榜单</button>
      </div>
    </header>

    <!-- 挂载计数：切换身份时该数字不变 = 组件没有被整体重载 -->
    <div class="rlb-mountline">
      <span class="rlb-pill">组件挂载次数：{{ mountCount }}</span>
      <span class="rlb-pill">当前身份：{{ store.state.user?.name }}（响应式来自共享 store）</span>
      <span v-if="delayedNotice" class="rlb-pill rlb-pill--warn">⏳ 第 5 页接口故意延迟 2.5s，骨架屏兜底中</span>
    </div>

    <div class="rlb-table-wrap">
      <table class="rlb-table">
        <thead>
          <tr>
            <th style="width: 70px">名次</th>
            <th>公会</th>
            <th style="width: 130px">总积分</th>
            <th style="width: 130px">本周增量</th>
            <th style="width: 120px">胜/总场次</th>
          </tr>
        </thead>
        <tbody>
          <!-- 首屏骨架：不白屏，直接给结构化占位 -->
          <template v-if="loading && !items.length">
            <tr v-for="n in 8" :key="'sk-' + n" class="rlb-skeleton-row">
              <td><span class="rlb-skeleton rlb-sk-rank" /></td>
              <td>
                <div class="rlb-sk-guild">
                  <span class="rlb-skeleton rlb-sk-badge" />
                  <span class="rlb-skeleton rlb-sk-name" />
                </div>
              </td>
              <td><span class="rlb-skeleton rlb-sk-num" /></td>
              <td><span class="rlb-skeleton rlb-sk-num" /></td>
              <td><span class="rlb-skeleton rlb-sk-num" /></td>
            </tr>
          </template>

          <template v-else>
            <tr v-for="(row, i) in items" :key="row.id" :class="{ 'rlb-row--mine': row.guild_id === store.state.currentGuildId }">
              <td>
                <span :class="['rlb-rank', rankClass((page - 1) * pageSize + i + 1)]">
                  {{ (page - 1) * pageSize + i + 1 }}
                </span>
              </td>
              <td>
                <span class="rlb-guild-badge">{{ row.guild_badge }}</span>
                {{ row.guild_name }}
                <em class="rlb-lv">Lv.{{ row.guild_level }}</em>
                <span v-if="row.guild_id === store.state.currentGuildId" class="rlb-pill rlb-pill--mine">我的公会</span>
              </td>
              <td class="rlb-num">{{ row.total_points.toLocaleString() }}</td>
              <td class="rlb-num">
                <span :class="row.weekly_delta >= 0 ? 'rlb-delta-up' : 'rlb-delta-down'">
                  {{ row.weekly_delta >= 0 ? '▲' : '▼' }} {{ Math.abs(row.weekly_delta) }}
                </span>
              </td>
              <td class="rlb-num">{{ row.wins }} / {{ row.battles }}</td>
            </tr>

            <!-- 翻页加载更多时的追加骨架 -->
            <tr v-if="loadingMore" v-for="n in 4" :key="'skm-' + n" class="rlb-skeleton-row">
              <td><span class="rlb-skeleton rlb-sk-rank" /></td>
              <td><span class="rlb-skeleton rlb-sk-long" /></td>
              <td><span class="rlb-skeleton rlb-sk-num" /></td>
              <td><span class="rlb-skeleton rlb-sk-num" /></td>
              <td><span class="rlb-skeleton rlb-sk-num" /></td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>

    <div v-if="error" class="rlb-error">
      <span>❌ {{ error }}</span>
      <button class="rlb-btn rlb-btn--primary" @click="reload">重试</button>
    </div>

    <footer class="rlb-pager">
      <span class="rlb-pill">第 {{ page }} / {{ totalPages }} 页 · 共 {{ total }} 条 · 游标 {{ nextCursor || '无（末页）' }}</span>
      <div class="rlb-pager-btns">
        <button class="rlb-btn" :disabled="page <= 1 || loading" @click="goPage(page - 1)">上一页</button>
        <button class="rlb-btn rlb-btn--primary" :disabled="!nextCursor || loading" @click="loadNext">
          {{ loadingMore ? '加载中…' : '游标加载下一页' }}
        </button>
      </div>
      <!-- 无限滚动哨兵：进入视口自动按游标拉下一页 -->
      <div ref="sentinel" class="rlb-sentinel" />
    </footer>
  </section>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { api, store, ApiError } from '@portal/shared'

// 模块级计数：若组件被整体重载（setup 重新执行），数字会增加；
// KeepAlive 缓存 + 切换身份时它应始终保持 1。
let moduleMounts = 0
// 挂载次数演示：KeepAlive 缓存下切走再回来、切换身份，都不会重新挂载
const mountCount = ref(++moduleMounts)
const seasons = ref([])
const items = ref([])
const loading = ref(false)
const loadingMore = ref(false)
const error = ref('')
const page = ref(1)
const pageSize = ref(8)
const total = ref(0)
const totalPages = ref(1)
const nextCursor = ref(null)
const sortBy = ref('total')
const delayedNotice = ref(false)
const sentinel = ref(null)
let io = null

const isPageFive = computed(() => page.value === 5 || (loadingMore.value && page.value + 1 === 5))
watch(isPageFive, (v) => {
  if (v) {
    delayedNotice.value = true
    setTimeout(() => (delayedNotice.value = false), 3000)
  }
})

async function fetchSeasons() {
  const meta = await api.get('/api/meta')
  seasons.value = meta.seasons
  if (!store.state.currentSeasonId) {
    store.selectSeason(meta.seasons.find((s) => s.active)?.id || meta.seasons[0].id)
  }
}

async function loadPage(targetPage, append = false) {
  if (append) loadingMore.value = true
  else loading.value = true
  error.value = ''
  try {
    const data = await api.get(
      `/api/leaderboard?seasonId=${encodeURIComponent(store.state.currentSeasonId)}&sortBy=${sortBy.value}&page=${targetPage}`,
    )
    items.value = append ? [...items.value, ...data.items] : data.items
    page.value = data.page
    pageSize.value = data.pageSize
    total.value = data.total
    totalPages.value = data.totalPages
    nextCursor.value = data.nextCursor
  } catch (e) {
    error.value = e instanceof ApiError ? `${e.message}（重试 ${e.attempts || 1} 次后仍失败）` : String(e)
  } finally {
    loading.value = false
    loadingMore.value = false
  }
}

function reload() {
  items.value = []
  return loadPage(1)
}

function loadNext() {
  if (!nextCursor.value || loading.value || loadingMore.value) return
  // 游标解码出目标页码，发给接口；接口同样以游标语义分页（base64url）
  const target = Number(decodeURIComponent(escape(atob(nextCursor.value.replace(/-/g, '+').replace(/_/g, '/')))))
  return loadPage(target, true)
}

function goPage(target) {
  if (target < 1) return
  items.value = []
  return loadPage(target)
}

function onSeasonChange(seasonId) {
  // 关键：写共享 store —— 切到组队大厅会自动带出这个赛季
  store.selectSeason(seasonId)
  reload()
}

// 其他子系统/壳层改了赛季（例如身份切换附带的上下文变化），本页跟随
watch(
  () => store.state.currentSeasonId,
  (val, old) => {
    if (val && val !== old && seasons.value.length) reload()
  },
)

onMounted(async () => {
  await fetchSeasons()
  await loadPage(1)
  // 无限滚动
  io = new IntersectionObserver(
    (entries) => {
      if (entries[0].isIntersecting && nextCursor.value && !loading.value && !loadingMore.value) {
        loadNext()
      }
    },
    { rootMargin: '120px' },
  )
  if (sentinel.value) io.observe(sentinel.value)
})
onUnmounted(() => io?.disconnect())

function rankClass(n) {
  if (n === 1) return 'rlb-rank--gold'
  if (n === 2) return 'rlb-rank--silver'
  if (n === 3) return 'rlb-rank--bronze'
  return ''
}
</script>

<style scoped>
/* ============ 本远程私有 CSS 变量命名空间：--rlb-*，不会写入其他子系统 ============ */
.rlb-root {
  --rlb-bg: #101c2e;
  --rlb-panel: #16263d;
  --rlb-border: #25405f;
  --rlb-text: #dce7f5;
  --rlb-dim: #8aa3bf;
  --rlb-primary: #2f9e8f;
  --rlb-primary-soft: rgba(47, 158, 143, 0.16);
  --rlb-gold: #f2c14e;
  --rlb-silver: #c8d2e0;
  --rlb-bronze: #d08b5b;
  --rlb-warn: #f0a94b;
  --rlb-danger: #f06a6a;

  background: var(--rlb-bg);
  color: var(--rlb-text);
  border: 1px solid var(--rlb-border);
  border-radius: 18px;
  padding: 26px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.rlb-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  flex-wrap: wrap;
}
.rlb-title {
  margin: 0;
  font-size: 24px;
}
.rlb-sub {
  margin: 6px 0 0;
  color: var(--rlb-dim);
  font-size: 12px;
}
.rlb-controls {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  align-items: flex-end;
}
.rlb-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--rlb-dim);
}
.rlb-field select {
  background: var(--rlb-panel);
  color: var(--rlb-text);
  border: 1px solid var(--rlb-border);
  border-radius: 10px;
  padding: 8px 10px;
  font-size: 13px;
}
.rlb-btn {
  background: var(--rlb-panel);
  color: var(--rlb-text);
  border: 1px solid var(--rlb-border);
  border-radius: 10px;
  padding: 9px 16px;
  cursor: pointer;
  font-size: 13px;
}
.rlb-btn--primary {
  background: var(--rlb-primary);
  border-color: transparent;
  color: #06231f;
  font-weight: 700;
}
.rlb-btn[disabled] {
  opacity: 0.5;
  cursor: not-allowed;
}
.rlb-mountline {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.rlb-pill {
  font-size: 12px;
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid var(--rlb-border);
  color: var(--rlb-dim);
  background: var(--rlb-panel);
}
.rlb-pill--warn {
  color: var(--rlb-warn);
  border-color: var(--rlb-warn);
}
.rlb-pill--mine {
  color: var(--rlb-primary);
  border-color: var(--rlb-primary);
}
.rlb-table-wrap {
  overflow-x: auto;
  border: 1px solid var(--rlb-border);
  border-radius: 14px;
}
.rlb-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
  min-width: 640px;
}
.rlb-table th {
  text-align: left;
  padding: 12px 14px;
  background: var(--rlb-panel);
  color: var(--rlb-dim);
  font-weight: 600;
  font-size: 12px;
  letter-spacing: 0.04em;
}
.rlb-table td {
  padding: 13px 14px;
  border-top: 1px solid var(--rlb-border);
}
.rlb-row--mine {
  background: var(--rlb-primary-soft);
}
.rlb-num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.rlb-rank {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 9px;
  background: var(--rlb-panel);
  border: 1px solid var(--rlb-border);
  font-weight: 700;
}
.rlb-rank--gold { background: var(--rlb-gold); color: #3d2c05; border-color: transparent; }
.rlb-rank--silver { background: var(--rlb-silver); color: #2b3240; border-color: transparent; }
.rlb-rank--bronze { background: var(--rlb-bronze); color: #3a1f0c; border-color: transparent; }
.rlb-guild-badge { margin-right: 6px; }
.rlb-lv {
  font-style: normal;
  font-size: 11px;
  color: var(--rlb-dim);
  margin-left: 6px;
}
.rlb-delta-up { color: #58d39b; font-weight: 600; }
.rlb-delta-down { color: var(--rlb-danger); font-weight: 600; }

/* 骨架屏：shimmer 动画全部限定在 .rlb-root 内 */
.rlb-skeleton {
  display: inline-block;
  border-radius: 8px;
  background: linear-gradient(90deg, rgba(255, 255, 255, 0.05) 25%, rgba(255, 255, 255, 0.14) 37%, rgba(255, 255, 255, 0.05) 63%);
  background-size: 400% 100%;
  animation: rlb-shimmer 1.3s ease infinite;
  height: 16px;
}
.rlb-sk-rank { width: 28px; height: 28px; }
.rlb-sk-badge { width: 30px; height: 30px; border-radius: 50%; }
.rlb-sk-name { width: 120px; }
.rlb-sk-long { width: 70%; }
.rlb-sk-num { width: 70px; }
.rlb-sk-guild { display: flex; align-items: center; gap: 10px; }
@keyframes rlb-shimmer {
  0% { background-position: 100% 0; }
  100% { background-position: -100% 0; }
}

.rlb-error {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 16px;
  border: 1px solid var(--rlb-danger);
  border-radius: 12px;
  color: var(--rlb-danger);
  background: rgba(240, 106, 106, 0.08);
}
.rlb-pager {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.rlb-pager-btns {
  display: flex;
  gap: 10px;
}
.rlb-sentinel {
  height: 1px;
  width: 100%;
}
</style>
