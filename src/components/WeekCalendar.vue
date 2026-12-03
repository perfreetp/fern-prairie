<template>
  <div ref="rootRef" class="week-cal" :class="{ dragging: !!drag }">
    <!-- 工具栏 -->
    <div class="cal-toolbar card">
      <div class="tb-left">
        <div class="week-nav">
          <button class="btn btn-icon" title="上一周" @click="shiftWeek(-1)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
          </button>
          <button class="btn" @click="goToday">本周</button>
          <button class="btn btn-icon" title="下一周" @click="shiftWeek(1)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6" /></svg>
          </button>
        </div>
        <div class="week-title">
          <strong>{{ weekLabel }}</strong>
          <span class="muted small mono">查看时区：{{ cal.viewTz }}（切换时区时间自动重算）</span>
        </div>
      </div>
      <div class="tb-right">
        <div class="legend">
          <span><i class="lg-dot" style="background:#38bdf8"></i>训练室</span>
          <span><i class="lg-dot" style="background:#a78bfa"></i>语音频道</span>
          <span><i class="lg-dot" style="background:#34d399"></i>带练员</span>
          <span><i class="lg-conflict"></i>重叠冲突</span>
        </div>
        <button class="btn" :class="{ 'btn-primary': panelOpen }" @click="panelOpen = !panelOpen">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l10 18H2L12 3z" /><path d="M12 10v4M12 17.5v.5" /></svg>
          冲突检测
          <span class="count-pill" :class="{ hot: cal.conflictCount > 0 }">{{ cal.conflictCount }}</span>
        </button>
        <button v-if="auth.canSchedule" class="btn btn-primary" @click="quickCreate">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg>
          新建活动
        </button>
        <span v-else class="readonly-tag badge badge-gray">带练员 · 只读视图</span>
      </div>
    </div>

    <div class="drag-hint">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20" /></svg>
      在空白时间格按住并拖动即可排期：<b>左右拖</b>调整起止、<b>上下拖</b>切换资源；拖动过程实时检测同资源重叠，松手前给出「放 / 不放」判定。拖动已有色块可调整单场（不影响重复规则）。
    </div>

    <!-- 日历滚动区 -->
    <div ref="scrollRef" class="cal-scroll" @scroll="onScroll">
      <div class="cal-canvas" :style="{ width: LABEL_W + WEEK_W + 'px' }">
        <!-- 表头：角格 + 7 天 -->
        <div class="cal-header" :style="{ height: HEADER_H + 'px' }">
          <div class="corner" :style="{ width: LABEL_W + 'px' }">
            <span>资源分行</span>
            <em>时间轴 / 周</em>
          </div>
          <div class="ruler" :style="{ width: WEEK_W + 'px' }">
            <div v-for="day in days" :key="day.key" class="day-col" :style="{ width: DAY_W + 'px' }">
              <div class="day-head" :class="{ today: day.key === todayKey }">
                <span class="dw">{{ WEEKDAY_NAMES[day.weekday] }}</span>
                <span class="dd">{{ day.m }}/{{ day.d }}</span>
                <span v-if="day.key === todayKey" class="today-tag">今天</span>
              </div>
              <div class="hour-strip">
                <span
                  v-for="h in HOURS"
                  :key="h"
                  class="hour-label"
                  :class="{ major: h % 2 === 0 }"
                  :style="{ left: h * HOUR_W + 'px' }"
                >{{ String(h).padStart(2, '0') }}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- 资源泳道 -->
        <div
          v-for="res in cal.resources"
          :key="res.id"
          class="lane-row"
          :data-resource-id="res.id"
        >
          <div class="lane-label" :style="{ width: LABEL_W + 'px' }">
            <TypeIcon :type="res.type" />
            <div class="ll-text">
              <div class="ll-name">{{ res.name }}</div>
              <div class="ll-sub">
                {{ TYPE_LABEL[res.type] }}
                <template v-if="res.type === 'booster'">
                  · {{ cal.availabilityByBooster.get(res.ref_user_id)?.length || 0 }} 段可用
                </template>
              </div>
            </div>
            <span v-if="laneConflictCount(res.id) > 0" class="ll-conflict" :title="`该资源本周有 ${laneConflictCount(res.id)} 处重叠`">
              {{ laneConflictCount(res.id) }}
            </span>
          </div>

          <div
            :ref="(el) => setLaneRef(res.id, el)"
            class="lane"
            :style="laneStyle"
            @pointerdown="onLanePointerDown($event, res)"
          >
            <!-- 当前时间线 -->
            <div v-if="isCurrentWeek" class="now-line" :style="{ left: nowCoord * PX + 'px' }">
              <span class="now-dot"></span>
            </div>

            <EventBlock
              v-for="ins in instancesByResource.get(res.id) || []"
              :key="ins.id"
              :ins="ins"
              :week-start="weekStart"
              :tz="cal.viewTz"
              :px-per-min="PX"
              :conflict="cal.conflictMap.has(ins.id)"
              :conflict-others="conflictOthers(ins)"
              :stack-index="stackOf(ins).stackIndex"
              :stack-count="stackOf(ins).stackCount"
              :class="{ 'flash-focus': flashId === ins.id }"
              @pointerdown="onBlockPointerDown"
            />

            <!-- 拖拽幽灵块 -->
            <div
              v-if="drag && drag.resourceId === res.id && drag.candidate"
              class="drag-ghost"
              :class="`verdict-${drag.verdict}`"
              :style="ghostStyle"
            >
              <span class="dg-title">{{ drag.mode === 'create' ? '新活动' : '移动本场' }}</span>
              <span class="dg-time mono">{{ ghostTime }}</span>
            </div>
          </div>
        </div>

        <div v-if="cal.loadingRange" class="range-loading">
          <span class="spin">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.2-8.56" /></svg>
          </span>
          正在按 {{ cal.viewTz }} 展开实例…
        </div>
      </div>
    </div>

    <!-- 拖拽实时判定卡（跟随指针，松手前给出放/不放依据） -->
    <div v-if="drag && drag.candidate" class="verdict-card" :class="`v-${drag.verdict}`" :style="verdictStyle">
      <div class="vc-head">
        <span class="vc-icon">
          <svg v-if="drag.verdict === 'ok'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#34d399" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
          <svg v-else-if="drag.verdict === 'warn'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l10 18H2L12 3z" /><path d="M12 10v4M12 17.5v.5" /></svg>
          <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f87171" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9" /><path d="M15 9l-6 6M9 9l6 6" /></svg>
        </span>
        <div>
          <div class="vc-title">
            {{ drag.verdict === 'conflict' ? `检测到 ${drag.conflicts.length} 处资源重叠` : drag.verdict === 'warn' ? '时间可用，但超出带练员时段' : '该资源此时段空闲' }}
          </div>
          <div class="vc-sub">{{ cal.resourceName(drag.resourceId) }} · {{ fmtRangeCN(drag.candidate.startEpoch, drag.candidate.endEpoch, cal.viewTz) }}</div>
        </div>
      </div>

      <div v-if="drag.conflicts.length" class="vc-conflicts">
        <div class="vc-section-label">冲突的另外一场活动与负责人：</div>
        <div v-for="c in drag.conflicts" :key="c.id" class="vc-conflict-item">
          <span class="ecp-dot" :style="{ background: c.color }"></span>
          <div class="vc-ci-main">
            <div class="vc-ci-name">{{ c.title }}</div>
            <div class="vc-ci-meta">负责人：{{ c.ownerName }} · {{ fmtRangeCN(c.startEpoch, c.endEpoch, cal.viewTz) }}</div>
          </div>
        </div>
      </div>

      <div v-if="drag.avail.length" class="vc-avail">
        <div class="vc-section-label">可用时段外的墙钟片段：</div>
        <div v-for="(seg, i) in drag.avail" :key="i" class="vc-avail-seg">
          {{ WEEKDAY_NAMES[seg.weekday] }} {{ fmtHM(seg.startMin) }}–{{ fmtHM(seg.endMin) }}
        </div>
      </div>

      <div class="vc-foot">
        {{ drag.moved ? '松开鼠标：' : '拖动以选择时段；' }}
        <template v-if="drag.verdict === 'conflict'">松开后可选择「仍然放置」或「不放」</template>
        <template v-else>松开后填写活动信息（标题 / 人数 / 重复规则）</template>
      </div>
    </div>

    <!-- 冲突抽屉 -->
    <transition name="drawer">
      <aside v-if="panelOpen" class="conflict-drawer card">
        <div class="cd-head">
          <div>
            <h3>本周冲突检测</h3>
            <p class="muted small">同一资源上时间重叠的活动对（按 {{ cal.viewTz }} 显示）</p>
          </div>
          <button class="modal-close" @click="panelOpen = false">×</button>
        </div>
        <div class="cd-body">
          <div v-if="cal.conflictPairs.length === 0" class="empty-state">
            <div class="empty-icon">✓</div>
            <div>本周没有资源重叠，排期一切正常</div>
          </div>
          <div v-for="(p, i) in cal.conflictPairs" :key="i" class="conflict-pair">
            <div class="cp-res">
              <TypeIcon :type="p.a.resourceType" />
              {{ p.a.resourceName }}
            </div>
            <div v-for="ins in pairItems(p)" :key="ins.id" class="cp-item" :class="{ 'flash-focus': flashId === ins.id }">
              <span class="cp-dot" :style="{ background: ins.color }"></span>
              <div class="cp-main">
                <div class="cp-title">{{ ins.title }}</div>
                <div class="cp-meta">{{ ins.ownerName }} · {{ fmtRangeCN(ins.startEpoch, ins.endEpoch, cal.viewTz) }}</div>
              </div>
              <div class="cp-actions">
                <button class="btn btn-sm" @click="locateInstance(ins.id)">定位</button>
                <button class="btn btn-sm btn-primary" @click="ui.openDetail(ins.id)">详情</button>
              </div>
            </div>
          </div>
        </div>
      </aside>
    </transition>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useCalendarStore } from '../stores/calendar.js'
import { useAuthStore } from '../stores/auth.js'
import { useUiStore } from '../stores/ui.js'
import { useToastStore } from '../stores/toast.js'
import EventBlock from './EventBlock.vue'
import TypeIcon from './TypeIcon.vue'
import {
  WEEKDAY_NAMES,
  buildWeekGrid,
  coordToEpoch,
  epochToCoord,
  snapCoord,
  addDaysKey,
  todayKeyInTz,
  mondayOfKey,
  zonedParts,
  dateKey,
  fmtRangeCN,
  fmtHM,
  findCandidateConflicts,
  findAvailabilityViolations,
  DEFAULT_TZ
} from '../../shared/schedule-core.js'

const PX = 0.5 // 每分钟像素（每小时 30px，每天 720px）
const HOUR_W = 60 * PX
const DAY_W = 24 * HOUR_W
const WEEK_W = 7 * DAY_W
const LABEL_W = 178
const ROW_H = 80
const HEADER_H = 60

const TYPE_LABEL = { room: '训练室', voice: '语音频道', booster: '带练员' }
const HOURS = Array.from({ length: 24 }, (_, i) => i)

const cal = useCalendarStore()
const auth = useAuthStore()
const ui = useUiStore()
const toast = useToastStore()
const route = useRoute()

const rootRef = ref(null)
const scrollRef = ref(null)
const laneRefs = new Map()
function setLaneRef(id, el) {
  if (el) laneRefs.set(id, el)
  else laneRefs.delete(id)
}

const weekStart = ref(mondayOfKey(todayKeyInTz(cal.viewTz)))
const todayKey = computed(() => todayKeyInTz(cal.viewTz))
const days = computed(() => buildWeekGrid(weekStart.value, cal.viewTz).days)
const isCurrentWeek = computed(() => weekStart.value === mondayOfKey(todayKey.value))
const weekLabel = computed(() => {
  const first = days.value[0]
  const last = days.value[6]
  return `${first.y}年${first.m}月${first.d}日 – ${last.m}月${last.d}日`
})

const nowCoord = ref(0)
let nowTimer = null
function updateNowLine() {
  nowCoord.value = epochToCoord(Date.now(), weekStart.value, cal.viewTz)
}

const panelOpen = ref(false)
const flashId = ref(null)
const drag = ref(null)

const instancesByResource = computed(() => {
  const m = new Map()
  for (const r of cal.resources) m.set(r.id, [])
  for (const ins of cal.instances) {
    if (!m.has(ins.resourceId)) m.set(ins.resourceId, [])
    m.get(ins.resourceId).push(ins)
  }
  return m
})

const laneStyle = {
  width: WEEK_W + 'px',
  height: ROW_H + 'px',
  backgroundImage:
    'linear-gradient(to right, rgba(148,163,184,0.10) 1px, transparent 1px), linear-gradient(to right, rgba(148,163,184,0.28) 1.5px, transparent 1.5px)',
  backgroundSize: `${HOUR_W}px 100%, ${DAY_W}px 100%`
}

function conflictOthers(ins) {
  return cal.conflictMap.get(ins.id) || []
}
function pairItems(p) {
  return [p.a, p.b]
}

/**
 * 同一资源泳道内的重叠分槽布局：
 * 时间左右位置保持真实比例，重叠的块在纵向上分到不同槽位，避免文字叠压。
 * 返回 resourceId -> instanceId -> { stackIndex, stackCount }
 */
const laneLayout = computed(() => {
  const out = new Map()
  for (const res of cal.resources) {
    const list = (instancesByResource.value.get(res.id) || [])
      .slice()
      .sort((a, b) => a.startEpoch - b.startEpoch || b.endEpoch - a.endEpoch)
    const layout = new Map()
    let cluster = []
    let clusterEnd = -Infinity
    const flush = (group) => {
      if (!group.length) return
      // 最大并发数 = 槽位数（扫描线）
      let maxDepth = 0
      const ends = []
      for (const ev of group) {
        while (ends.length && ends[0] <= ev.startEpoch) ends.shift()
        ends.push(ev.endEpoch)
        ends.sort((x, y) => x - y)
        maxDepth = Math.max(maxDepth, ends.length)
      }
      // 贪心分配槽列
      const colEnds = []
      for (const ev of group) {
        let col = colEnds.findIndex((end) => end <= ev.startEpoch)
        if (col === -1) {
          col = colEnds.length
          colEnds.push(ev.endEpoch)
        } else {
          colEnds[col] = ev.endEpoch
        }
        layout.set(ev.id, { stackIndex: col, stackCount: maxDepth })
      }
    }
    for (const ins of list) {
      if (cluster.length && ins.startEpoch >= clusterEnd) {
        flush(cluster)
        cluster = []
        clusterEnd = -Infinity
      }
      cluster.push(ins)
      clusterEnd = Math.max(clusterEnd, ins.endEpoch)
    }
    flush(cluster)
    out.set(res.id, layout)
  }
  return out
})
function stackOf(ins) {
  return laneLayout.value.get(ins.resourceId)?.get(ins.id) || { stackIndex: 0, stackCount: 1 }
}
function laneConflictCount(resourceId) {
  let n = 0
  for (const ins of instancesByResource.value.get(resourceId) || []) {
    if (cal.conflictMap.has(ins.id)) n += 1
  }
  return n
}

/* ---------------- 周导航 / 加载 / 定位 ---------------- */

/** 把某墙钟坐标滚动到紧贴左侧资源列右缘 */
function scrollToCoord(coordMin) {
  const sc = scrollRef.value
  if (!sc) return
  const target = coordMin * PX - 24
  sc.scrollLeft = Math.max(0, Math.min(target, sc.scrollWidth - sc.clientWidth))
}

/** 首屏/回到本周的锚点：当前时刻与「今天 18:00」取较晚者，保证晚间重头戏首屏可见 */
function smartAnchorCoord() {
  const nowMs = Date.now()
  const nowC = epochToCoord(nowMs, weekStart.value, cal.viewTz)
  const p = zonedParts(nowMs, cal.viewTz)
  const eveningC = (p.weekday - 1) * 1440 + 18 * 60
  return Math.max(nowC, eveningC)
}

/**
 * @param {string} scrollMode 'smart'（本周智能锚点）| 'start'（滚到周一）| 'none'（保持）
 */
async function loadWeek(scrollMode = 'smart') {
  await cal.loadRange(weekStart.value, addDaysKey(weekStart.value, 6), cal.viewTz)
  updateNowLine()
  await nextTick()
  if (cal.focusInstanceId) {
    locateFocus()
    return
  }
  const sc = scrollRef.value
  if (!sc) return
  if (scrollMode === 'start') sc.scrollLeft = 0
  else if (scrollMode === 'smart' && isCurrentWeek.value) scrollToCoord(smartAnchorCoord())
}

function shiftWeek(delta) {
  weekStart.value = addDaysKey(weekStart.value, delta * 7)
  loadWeek('start')
}
function goToday() {
  weekStart.value = mondayOfKey(todayKeyInTz(cal.viewTz))
  loadWeek('smart')
}

function applyRouteQuery() {
  const q = route.query
  if (typeof q.week === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(q.week)) {
    weekStart.value = mondayOfKey(q.week)
  }
  if (typeof q.focus === 'string') cal.requestFocus(q.focus)
}

function locateFocus() {
  const id = cal.focusInstanceId
  if (!id || !rootRef.value) return
  const el = rootRef.value.querySelector(`[data-instance-id="${id}"]`)
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' })
    flashId.value = id
    setTimeout(() => {
      if (flashId.value === id) flashId.value = null
    }, 3200)
  }
}
function locateInstance(id) {
  cal.requestFocus(id)
}

watch(() => cal.focusNonce, () => nextTick(locateFocus))
watch(() => cal.viewTz, () => loadWeek('none'))
watch(
  () => route.query,
  async () => {
    applyRouteQuery()
    await loadWeek('start')
  }
)

onMounted(async () => {
  await cal.bootstrap()
  applyRouteQuery()
  await loadWeek('smart')
  nowTimer = setInterval(updateNowLine, 60000)
})

onBeforeUnmount(() => {
  clearInterval(nowTimer)
  endDragListeners()
  drag.value = null
})

function onScroll() {
  // 表头/标签使用 sticky，无需额外处理
}

/* ---------------- 拖拽几何 ---------------- */

function clampCoord(c) {
  return Math.max(0, Math.min(WEEK_W / PX, c))
}
function coordFromEvent(e, resourceId) {
  const el = laneRefs.get(resourceId)
  if (!el) return 0
  const rect = el.getBoundingClientRect()
  return (e.clientX - rect.left) / PX
}
function resourceAtPoint(clientY) {
  for (const r of cal.resources) {
    const el = laneRefs.get(r.id)
    if (!el) continue
    const rect = el.getBoundingClientRect()
    if (clientY >= rect.top - 2 && clientY <= rect.bottom + 2) return r.id
  }
  return null
}

const verdictStyle = computed(() => {
  const d = drag.value
  if (!d) return {}
  const w = 320
  const x = Math.min(d.px + 18, window.innerWidth - w - 14)
  const y = Math.min(d.py + 18, window.innerHeight - 260)
  return { left: `${Math.max(10, x)}px`, top: `${Math.max(10, y)}px`, width: `${w}px` }
})

const ghostStyle = computed(() => {
  const c = drag.value?.candidate
  if (!c) return {}
  return {
    left: `${c.startCoord * PX + 1}px`,
    width: `${Math.max(24, (c.endCoord - c.startCoord) * PX - 3)}px`
  }
})
const ghostTime = computed(() => {
  const c = drag.value?.candidate
  if (!c) return ''
  return `${fmtHM(c.startCoord % 1440)}–${fmtHM(c.endCoord % 1440)}`
})

/* ---------------- 拖拽开始 ---------------- */

function beginDrag(d) {
  drag.value = d
  window.addEventListener('pointermove', onWinMove)
  window.addEventListener('pointerup', onWinUp)
  window.addEventListener('pointercancel', onWinCancel)
}
function endDragListeners() {
  window.removeEventListener('pointermove', onWinMove)
  window.removeEventListener('pointerup', onWinUp)
  window.removeEventListener('pointercancel', onWinCancel)
}

function onLanePointerDown(e, res) {
  if (e.button !== 0) return
  if (!auth.canSchedule) {
    toast.warn('当前是带练员只读身份；切换到团长或管理员后即可在日历上拖排期')
    return
  }
  e.preventDefault()
  const coord = snapCoord(clampCoord(coordFromEvent(e, res.id)))
  beginDrag({
    mode: 'create',
    pointerId: e.pointerId,
    startX: e.clientX, startY: e.clientY,
    moved: false,
    anchorCoord: coord,
    resourceId: res.id,
    candidate: null, conflicts: [], avail: [], verdict: 'ok',
    px: e.clientX, py: e.clientY
  })
}

function onBlockPointerDown(e, ins) {
  if (e.button !== 0) return
  if (ins.status === 'cancelled') {
    ui.openDetail(ins.id)
    return
  }
  if (!auth.canSchedule) {
    ui.openDetail(ins.id)
    return
  }
  const coord = coordFromEvent(e, ins.resourceId)
  const startCoord = epochToCoord(ins.startEpoch, weekStart.value, cal.viewTz)
  beginDrag({
    mode: 'move',
    pointerId: e.pointerId,
    startX: e.clientX, startY: e.clientY,
    moved: false,
    instanceId: ins.id, eventId: ins.eventId, key: ins.instanceKey,
    grabOffset: coord - startCoord,
    durationMin: Math.max(15, Math.round((ins.endEpoch - ins.startEpoch) / 60000)),
    resourceId: ins.resourceId,
    anchorCoord: startCoord,
    candidate: null, conflicts: [], avail: [], verdict: 'ok',
    px: e.clientX, py: e.clientY
  })
}

/* ---------------- 拖拽移动 / 结束 ---------------- */

function autoScroll(e) {
  const sc = scrollRef.value
  if (!sc) return
  const rect = sc.getBoundingClientRect()
  const edge = 48
  if (e.clientX - rect.left < edge) sc.scrollLeft -= 16
  else if (rect.right - e.clientX < edge) sc.scrollLeft += 16
  if (e.clientY - rect.top < edge) sc.scrollTop -= 12
  else if (rect.bottom - e.clientY < edge) sc.scrollTop += 12
}

function evaluate(d, rawCoord) {
  let coord = snapCoord(clampCoord(rawCoord))
  let s
  let en
  if (d.mode === 'create') {
    s = Math.min(d.anchorCoord, coord)
    en = Math.max(d.anchorCoord, coord)
    if (en - s < 30) {
      en = Math.min(WEEK_W / PX, s + 60)
      if (en >= WEEK_W / PX) s = en - 60
    }
  } else {
    s = coord - d.grabOffset
    en = s + d.durationMin
    if (s < 0) { s = 0; en = d.durationMin }
    if (en > WEEK_W / PX) { en = WEEK_W / PX; s = en - d.durationMin }
  }
  d.curCoord = coord
  const candidate = {
    resourceId: d.resourceId,
    startCoord: s,
    endCoord: en,
    startEpoch: coordToEpoch(weekStart.value, s, cal.viewTz),
    endEpoch: coordToEpoch(weekStart.value, en, cal.viewTz)
  }
  d.candidate = candidate
  d.conflicts = findCandidateConflicts(candidate, cal.instances, d.mode === 'move' ? d.instanceId : null)
  const res = cal.resourceMap.get(d.resourceId)
  d.avail =
    res?.type === 'booster' && res.ref_user_id
      ? findAvailabilityViolations(candidate, cal.availabilityByBooster.get(res.ref_user_id) || [], DEFAULT_TZ)
      : []
  d.verdict = d.conflicts.length > 0 ? 'conflict' : d.avail.length > 0 ? 'warn' : 'ok'
}

function onWinMove(e) {
  const d = drag.value
  if (!d || e.pointerId !== d.pointerId) return
  if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 6) d.moved = true
  d.px = e.clientX
  d.py = e.clientY
  autoScroll(e)
  const hit = resourceAtPoint(e.clientY)
  if (hit) d.resourceId = hit
  const raw = coordFromEvent(e, d.resourceId)
  evaluate(d, d.mode === 'move' ? raw : raw)
}

function buildConflictMessage(d) {
  const c = d.candidate
  let msg =
    `资源：${cal.resourceName(c.resourceId)}\n` +
    `时间：${fmtRangeCN(c.startEpoch, c.endEpoch, cal.viewTz)}\n\n` +
    `重叠活动（同一资源）：\n` +
    d.conflicts
      .map(
        (x) =>
          `• ${x.title}（负责人：${x.ownerName}）\n   ${fmtRangeCN(x.startEpoch, x.endEpoch, cal.viewTz)}`
      )
      .join('\n')
  if (d.avail.length) {
    msg += `\n\n⚠ 目标是带练员资源，所选时间不在其可用时段内，保存后管理员复审也会列出。`
  }
  msg += `\n\n放置后重叠活动将标红并在冲突面板持续列出。`
  return msg
}

function buildDraft(sCoord, eCoord, resourceId, extra = {}) {
  const startEpoch = coordToEpoch(weekStart.value, sCoord, cal.viewTz)
  const endEpoch = coordToEpoch(weekStart.value, eCoord, cal.viewTz)
  const p = zonedParts(startEpoch, cal.viewTz)
  const me = auth.currentUser
  const canBeOwner = me && (me.role === 'leader' || me.role === 'admin')
  return {
    resourceId,
    ownerId: canBeOwner ? me.id : 'u-leader-1',
    capacity: 20,
    color: '#f5b544',
    ruleTz: cal.viewTz,
    firstDate: dateKey(p.year, p.month, p.day),
    weekdays: [p.weekday],
    startMin: p.hour * 60 + p.minute,
    durationMin: Math.max(15, Math.round((endEpoch - startEpoch) / 60000)),
    repeatMode: 'weekly',
    intervalWeeks: 1,
    endType: 'weeks',
    endValue: '4',
    ...extra
  }
}

async function onWinUp(e) {
  const d = drag.value
  endDragListeners()
  drag.value = null
  if (!d || e.pointerId !== d.pointerId) return

  if (!d.moved) {
    if (d.mode === 'move') ui.openDetail(d.instanceId)
    else ui.openCreate(buildDraft(d.anchorCoord, Math.min(WEEK_W / PX, d.anchorCoord + 60), d.resourceId))
    return
  }
  const cand = d.candidate
  if (!cand) return

  if (d.mode === 'create') {
    if (d.conflicts.length > 0) {
      const ok = await ui.askConfirm({
        title: '该时段与现有活动冲突，放还是不放？',
        danger: true,
        confirmText: '仍然放置',
        cancelText: '不放了',
        message: buildConflictMessage(d)
      })
      if (!ok) {
        toast.info('已取消放置，时段未改动')
        return
      }
    }
    ui.openCreate(
      buildDraft(cand.startCoord, cand.endCoord, cand.resourceId, {
        conflictCount: d.conflicts.length,
        availabilityWarn: d.avail.length
      })
    )
  } else {
    if (d.conflicts.length > 0) {
      const ok = await ui.askConfirm({
        title: '移动后与其他活动重叠，是否保留新位置？',
        danger: true,
        confirmText: '仍要移动',
        cancelText: '还原位置',
        message: buildConflictMessage(d)
      })
      if (!ok) return
    }
    try {
      await cal.moveInstance(d.eventId, d.key, {
        startUtc: new Date(cand.startEpoch).toISOString(),
        endUtc: new Date(cand.endEpoch).toISOString(),
        resourceId: cand.resourceId
      })
      cal.requestFocus(d.instanceId)
    } catch {
      /* store 已提示 */
    }
  }
}

function onWinCancel() {
  endDragListeners()
  drag.value = null
}

function quickCreate() {
  if (!auth.canSchedule) {
    toast.warn('当前身份无排期权限')
    return
  }
  const nowCoordNow = snapCoord(epochToCoord(Date.now(), weekStart.value, cal.viewTz))
  const s = Math.max(0, Math.min(WEEK_W / PX - 60, nowCoordNow))
  ui.openCreate(buildDraft(s, s + 60, cal.resources[0]?.id || 'r-room-1'))
}
</script>

<style scoped>
.week-cal { position: relative; }

.cal-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 14px;
  flex-wrap: wrap;
}
.tb-left { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.week-nav { display: flex; align-items: center; gap: 4px; }
.week-title { display: flex; flex-direction: column; gap: 2px; }
.week-title strong { font-size: 15.5px; }
.tb-right { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.legend { display: flex; align-items: center; gap: 12px; color: var(--muted); font-size: 12px; }
.legend span { display: inline-flex; align-items: center; gap: 5px; }
.lg-dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; }
.lg-conflict { width: 11px; height: 11px; border-radius: 3px; background: rgba(220, 38, 38, 0.5); border: 1.5px solid #ef4444; display: inline-block; }
.count-pill {
  min-width: 19px; height: 19px; padding: 0 6px; margin-left: 2px;
  border-radius: 999px; background: rgba(148, 163, 184, 0.2); color: var(--muted);
  font-size: 11px; font-weight: 800; display: inline-grid; place-items: center;
}
.count-pill.hot { background: var(--red-deep); color: #fff; }
.readonly-tag { align-self: center; }

.drag-hint {
  display: flex; align-items: center; gap: 8px;
  margin: 10px 2px 12px;
  padding: 9px 13px;
  border-radius: 9px;
  background: rgba(56, 189, 248, 0.07);
  border: 1px solid rgba(56, 189, 248, 0.22);
  color: var(--muted);
  font-size: 12.5px;
  flex-wrap: wrap;
}
.drag-hint b { color: #bae6fd; font-weight: 700; }
.drag-hint svg { color: var(--sky); flex: none; }

/* 滚动区与画布 */
.cal-scroll {
  overflow: auto;
  border: 1px solid var(--border-soft);
  border-radius: var(--radius);
  background: var(--bg-soft);
  max-height: calc(100vh - 232px);
  min-height: 420px;
  position: relative;
}
.cal-canvas { position: relative; }

.cal-header {
  position: sticky;
  top: 0;
  z-index: 30;
  display: flex;
  background: linear-gradient(180deg, #1a2340, #151d36);
  border-bottom: 1px solid var(--border);
}
.corner {
  position: sticky;
  left: 0;
  z-index: 40;
  flex: none;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  padding: 0 14px;
  background: #18213a;
  border-right: 1px solid var(--border);
  font-size: 12.5px;
  font-weight: 800;
  color: var(--fg);
}
.corner em { font-style: normal; font-size: 10.5px; color: var(--muted-2); font-weight: 600; }
.ruler { display: flex; flex: none; }
.day-col { position: relative; border-left: 1px solid rgba(148, 163, 184, 0.22); flex: none; }
.day-col:first-child { border-left: none; }
.day-head {
  height: 34px;
  display: flex; align-items: center; gap: 7px;
  padding: 0 10px;
  border-bottom: 1px solid var(--border-soft);
}
.dw { font-size: 12.5px; font-weight: 800; color: var(--fg); }
.dd { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
.day-head.today { background: rgba(245, 181, 68, 0.1); }
.day-head.today .dw, .day-head.today .dd { color: var(--gold); }
.today-tag {
  margin-left: auto; font-size: 10px; font-weight: 800;
  background: var(--gold); color: #241a05; border-radius: 4px; padding: 1px 5px;
}
.hour-strip { position: relative; height: 26px; }
.hour-label {
  position: absolute;
  top: 6px;
  transform: translateX(-50%);
  font-size: 10px;
  color: var(--muted-2);
  font-variant-numeric: tabular-nums;
}
.hour-label.major { color: var(--muted); font-weight: 700; }

/* 泳道 */
.lane-row { display: flex; }
.lane-label {
  position: sticky;
  left: 0;
  z-index: 20;
  flex: none;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 0 12px;
  background: linear-gradient(90deg, #161e36, #141b31);
  border-right: 1px solid var(--border);
  border-bottom: 1px solid var(--border-soft);
}
.ll-text { min-width: 0; flex: 1; }
.ll-name {
  font-size: 13px; font-weight: 700; color: var(--fg);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.ll-sub { font-size: 10.5px; color: var(--muted-2); margin-top: 2px; white-space: nowrap; }
.ll-conflict {
  min-width: 20px; height: 20px; padding: 0 5px;
  border-radius: 999px; background: var(--red-deep); color: #fff;
  font-size: 11px; font-weight: 800; display: grid; place-items: center; flex: none;
  box-shadow: 0 0 10px rgba(220, 38, 38, 0.5);
}
.lane {
  position: relative;
  flex: none;
  border-bottom: 1px solid var(--border-soft);
  cursor: crosshair;
}
.week-cal.dragging .lane { cursor: grabbing; }

.now-line {
  position: absolute;
  top: 0; bottom: 0;
  width: 2px;
  background: linear-gradient(180deg, var(--rose), rgba(251, 113, 133, 0.15));
  z-index: 4;
  pointer-events: none;
}
.now-dot {
  position: absolute; top: -3px; left: -4px;
  width: 9px; height: 9px; border-radius: 50%;
  background: var(--rose); box-shadow: 0 0 8px var(--rose);
}

.range-loading {
  position: sticky;
  left: 50%;
  bottom: 14px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0 auto 14px;
  padding: 8px 16px;
  border-radius: 999px;
  background: rgba(19, 26, 46, 0.95);
  border: 1px solid var(--border);
  color: var(--muted);
  font-size: 12.5px;
  z-index: 25;
}

/* 拖拽幽灵 */
.drag-ghost {
  position: absolute;
  top: 7px;
  height: calc(100% - 14px);
  border-radius: 9px;
  z-index: 15;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  padding: 0 10px;
  pointer-events: none;
  border: 2px dashed;
  font-size: 12px;
  font-weight: 800;
  overflow: hidden;
}
.drag-ghost .dg-time { font-size: 11px; font-weight: 700; opacity: 0.9; }
.verdict-ok {
  background: rgba(52, 211, 153, 0.16);
  border-color: var(--emerald);
  color: #6ee7b7;
  box-shadow: 0 0 18px rgba(52, 211, 153, 0.25);
}
.verdict-warn {
  background: rgba(251, 191, 36, 0.15);
  border-color: var(--amber);
  color: #fcd34d;
  box-shadow: 0 0 18px rgba(251, 191, 36, 0.25);
}
.verdict-conflict {
  background: rgba(239, 68, 68, 0.2);
  border-color: #ef4444;
  color: #fca5a5;
  box-shadow: 0 0 22px rgba(239, 68, 68, 0.45);
  animation: ghost-blink 0.7s ease-in-out infinite;
}
@keyframes ghost-blink { 50% { opacity: 0.72; } }

/* 判定卡 */
.verdict-card {
  position: fixed;
  z-index: 90;
  background: #1a2340;
  border: 1px solid #33416b;
  border-radius: 12px;
  box-shadow: var(--shadow);
  padding: 12px 14px;
  pointer-events: none;
  animation: pop-in 0.12s ease;
}
.verdict-card.v-ok { border-color: rgba(52, 211, 153, 0.55); }
.verdict-card.v-warn { border-color: rgba(251, 191, 36, 0.6); }
.verdict-card.v-conflict { border-color: rgba(239, 68, 68, 0.7); }
.vc-head { display: flex; gap: 10px; align-items: flex-start; }
.vc-icon { flex: none; margin-top: 1px; }
.vc-title { font-size: 13.5px; font-weight: 800; color: var(--fg-strong); }
.vc-sub { font-size: 11.5px; color: var(--muted); margin-top: 2px; line-height: 1.5; }
.vc-conflicts { margin-top: 10px; padding-top: 9px; border-top: 1px solid var(--border-soft); }
.vc-section-label { font-size: 11px; color: var(--muted); margin-bottom: 6px; font-weight: 700; }
.vc-conflict-item { display: flex; gap: 8px; padding: 5px 0; }
.ecp-dot { width: 8px; height: 8px; border-radius: 50%; margin-top: 5px; flex: none; }
.vc-ci-main { min-width: 0; }
.vc-ci-name { font-size: 12.5px; font-weight: 700; color: #fecaca; }
.vc-ci-meta { font-size: 11px; color: var(--muted); margin-top: 1px; }
.vc-avail { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--border-soft); }
.vc-avail-seg { font-size: 11.5px; color: #fcd34d; padding: 1px 0; }
.vc-foot { margin-top: 10px; font-size: 11px; color: var(--muted-2); line-height: 1.5; }

/* 冲突抽屉 */
.conflict-drawer {
  position: fixed;
  right: 18px;
  top: calc(var(--topbar-h) + 14px);
  bottom: 18px;
  width: 372px;
  max-width: calc(100vw - 36px);
  z-index: 70;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: var(--shadow);
}
.cd-head { display: flex; justify-content: space-between; align-items: flex-start; padding: 16px 18px 12px; border-bottom: 1px solid var(--border-soft); }
.cd-head h3 { font-size: 15.5px; }
.cd-body { padding: 12px 14px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
.conflict-pair { border: 1px solid rgba(239, 68, 68, 0.3); border-radius: 10px; padding: 10px; background: rgba(220, 38, 38, 0.06); }
.cp-res { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 800; color: #fca5a5; margin-bottom: 8px; }
.cp-item { display: flex; align-items: center; gap: 8px; padding: 7px 6px; border-radius: 8px; }
.cp-item + .cp-item { border-top: 1px solid rgba(255,255,255,0.07); }
.cp-dot { width: 9px; height: 9px; border-radius: 50%; flex: none; }
.cp-main { flex: 1; min-width: 0; }
.cp-title { font-size: 12.5px; font-weight: 700; color: var(--fg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cp-meta { font-size: 11px; color: var(--muted); margin-top: 1px; }
.cp-actions { display: flex; gap: 5px; flex: none; }

.drawer-enter-active, .drawer-leave-active { transition: transform 0.22s ease, opacity 0.22s; }
.drawer-enter-from, .drawer-leave-to { transform: translateX(30px); opacity: 0; }

@media (max-width: 900px) {
  .legend { display: none; }
  .cal-scroll { max-height: calc(100vh - 300px); }
}
</style>
