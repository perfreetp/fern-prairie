<template>
  <div class="page activities-page">
    <div class="page-head">
      <div>
        <h1 class="page-title">
          <span class="title-mark">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#a78bfa" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h10"/><circle cx="19" cy="18" r="2.5"/></svg>
          </span>
          活动系列与实例
        </h1>
        <p class="page-desc">
          每个系列是一条重复规则（每周 / 隔周 / 多星期 / 结束条件），系统按月展开全部实例；可对单个日期单独取消或恢复，规则本身保持不变。
        </p>
      </div>
      <button v-if="auth.canSchedule" class="btn btn-primary" @click="ui.openCreate(null)">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg>
        新建系列
      </button>
    </div>

    <div v-if="loading" class="card loading-card">
      <span class="spin"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.2-8.56" /></svg></span>
      正在展开未来 90 天实例…
    </div>

    <div class="series-list">
      <article v-for="ev in cal.events" :key="ev.id" class="series-card card" :style="{ '--ev-color': ev.color }">
        <div class="sc-main">
          <span class="sc-stripe" :style="{ background: ev.color }"></span>
          <div class="sc-content">
            <div class="sc-head">
              <h3>{{ ev.title }}</h3>
              <div class="sc-badges">
                <span class="badge" :style="{ background: ev.color + '22', color: ev.color, border: `1px solid ${ev.color}55` }">
                  <TypeIcon :type="resourceOf(ev.resource_id)?.type || 'room'" :color="ev.color" />
                  {{ resourceOf(ev.resource_id)?.name }}
                </span>
                <span class="badge badge-gray">负责人 {{ userOf(ev.owner_id)?.name }}</span>
                <span class="badge badge-blue">上限 {{ ev.capacity }} 人</span>
              </div>
            </div>
            <p class="sc-rule">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4l3 2"/></svg>
              {{ describeRule(ev) }}
            </p>
            <p v-if="ev.description" class="sc-desc muted small">{{ ev.description }}</p>

            <!-- 展开的实例 -->
            <div class="inst-list">
              <div v-for="ins in instancesOf(ev.id)" :key="ins.id" class="inst-row" :class="{ cancelled: ins.status === 'cancelled' }">
                <button class="inst-main" @click="ui.openDetail(ins.id)">
                  <span class="inst-date">
                    <strong>{{ dateLabel(ins) }}</strong>
                    <em>{{ WEEKDAY_NAMES[zonedParts(ins.startEpoch, cal.viewTz).weekday] }}</em>
                  </span>
                  <span class="inst-time mono">{{ fmtRangeHM(ins) }}</span>
                  <span class="inst-status">
                    <span v-if="ins.status === 'cancelled'" class="badge badge-gray">已取消</span>
                    <span v-else-if="ins.status === 'rescheduled'" class="badge badge-blue">已改期</span>
                    <span v-else-if="cal.conflictMap.has(ins.id)" class="badge badge-red">冲突</span>
                    <span v-else class="badge badge-green">正常</span>
                  </span>
                  <span class="inst-sign" :class="{ full: ins.signupCount >= ins.capacity }">
                    {{ ins.signupCount }}/{{ ins.capacity }} 报名<template v-if="ins.waitlistCount"> · 候补{{ ins.waitlistCount }}</template>
                  </span>
                </button>
                <div v-if="auth.canSchedule" class="inst-ops">
                  <button v-if="ins.status !== 'cancelled'" class="btn btn-sm" @click="cancelOne(ins, true)">取消本场</button>
                  <button v-else class="btn btn-sm" @click="cancelOne(ins, false)">恢复本场</button>
                  <button class="btn btn-sm btn-primary" @click="ui.openDetail(ins.id)">名单/详情</button>
                </div>
              </div>
              <div v-if="instancesOf(ev.id).length === 0" class="muted small" style="padding:8px 4px">
                所选时间窗内暂无展开实例（规则可能已结束）。
              </div>
            </div>
          </div>
        </div>

        <div v-if="auth.canSchedule" class="sc-actions">
          <button class="btn btn-sm" @click="ui.openEdit(ev.id)">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
            编辑规则
          </button>
          <button class="btn btn-sm" @click="goCalendar(ev)">去周历</button>
          <button class="btn btn-sm btn-danger" @click="removeSeries(ev)">删除</button>
        </div>
      </article>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useCalendarStore } from '../stores/calendar.js'
import { useAuthStore } from '../stores/auth.js'
import { useUiStore } from '../stores/ui.js'
import { useToastStore } from '../stores/toast.js'
import TypeIcon from '../components/TypeIcon.vue'
import {
  WEEKDAY_NAMES,
  todayKeyInTz,
  addDaysKey,
  mondayOfKey,
  zonedParts,
  dateKey,
  fmtEpochHM,
  describeRule
} from '../../shared/schedule-core.js'

const cal = useCalendarStore()
const auth = useAuthStore()
const ui = useUiStore()
const toast = useToastStore()
const router = useRouter()
const loading = ref(false)

const rangeFrom = computed(() => addDaysKey(todayKeyInTz(cal.viewTz), -7))
const rangeTo = computed(() => addDaysKey(todayKeyInTz(cal.viewTz), 90))

function resourceOf(id) { return cal.resourceMap.get(id) }
function userOf(id) { return cal.userMap.get(id) }

function instancesOf(eventId) {
  return cal.instances
    .filter((i) => i.eventId === eventId)
    .sort((a, b) => a.startEpoch - b.startEpoch)
}

function dateLabel(ins) {
  const p = zonedParts(ins.startEpoch, cal.viewTz)
  return `${p.year}/${p.month}/${p.day}`
}
function fmtRangeHM(ins) {
  return `${fmtEpochHM(ins.startEpoch, cal.viewTz)}–${fmtEpochHM(ins.endEpoch, cal.viewTz)}`
}

async function cancelOne(ins, cancelled) {
  const ok = await ui.askConfirm({
    title: cancelled ? '取消这一场实例？' : '恢复这一场实例？',
    danger: cancelled,
    confirmText: cancelled ? '取消本场' : '恢复',
    cancelText: '再想想',
    message: cancelled
      ? `仅取消「${ins.title}」${dateLabel(ins)} 这一场，重复规则与其他场次不受影响。`
      : `恢复「${ins.title}」${dateLabel(ins)} 这一场。`
  })
  if (!ok) return
  await cal.setInstanceCancelled(ins.eventId, ins.instanceKey, cancelled)
}

async function removeSeries(ev) {
  const ok = await ui.askConfirm({
    title: '删除整个活动系列？',
    danger: true,
    confirmText: '删除系列',
    cancelText: '取消',
    message: `将删除「${ev.title}」的规则、全部实例与报名记录。若只想取消个别日期，请用「取消本场」。`
  })
  if (!ok) return
  await cal.deleteEvent(ev.id)
  toast.success('系列已删除')
}

function goCalendar(ev) {
  const first = cal.instances.find((i) => i.eventId === ev.id && i.status !== 'cancelled')
  const p = first ? zonedParts(first.startEpoch, cal.viewTz) : null
  const week = p ? mondayOfKey(dateKey(p.year, p.month, p.day)) : mondayOfKey(todayKeyInTz(cal.viewTz))
  router.push({ path: '/calendar', query: { week } })
}

onMounted(async () => {
  await cal.bootstrap()
  loading.value = true
  try {
    await cal.loadRange(rangeFrom.value, rangeTo.value, cal.viewTz)
  } finally {
    loading.value = false
  }
})
</script>

<style scoped>
.activities-page { max-width: 1280px; }
.title-mark { display: inline-grid; place-items: center; }
.loading-card { display: flex; align-items: center; gap: 10px; padding: 22px; color: var(--muted); }

.series-list { display: flex; flex-direction: column; gap: 14px; }
.series-card { padding: 0; overflow: hidden; }
.sc-main { display: flex; }
.sc-stripe { width: 4px; flex: none; }
.sc-content { flex: 1; min-width: 0; padding: 16px 18px; }
.sc-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sc-head h3 { font-size: 16.5px; }
.sc-badges { display: flex; gap: 6px; flex-wrap: wrap; }
.sc-rule {
  display: flex; align-items: center; gap: 7px;
  margin-top: 9px; font-size: 12.5px; font-weight: 600; color: #bae6fd;
}
.sc-rule svg { flex: none; color: var(--sky); }
.sc-desc { margin-top: 6px; line-height: 1.6; }

.inst-list { margin-top: 12px; display: flex; flex-direction: column; gap: 6px; }
.inst-row {
  display: flex; align-items: center; gap: 10px;
  border: 1px solid var(--border-soft);
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.02);
  padding: 6px 10px;
  flex-wrap: wrap;
}
.inst-row.cancelled { opacity: 0.6; }
.inst-main {
  display: flex; align-items: center; gap: 14px;
  flex: 1; min-width: 0;
  background: none; border: none; color: inherit; cursor: pointer;
  padding: 4px 2px; text-align: left; flex-wrap: wrap;
}
.inst-date { display: flex; flex-direction: column; line-height: 1.25; flex: none; min-width: 96px; }
.inst-date strong { font-size: 13px; font-variant-numeric: tabular-nums; }
.inst-date em { font-style: normal; font-size: 11px; color: var(--muted); }
.inst-time { font-size: 12.5px; color: var(--fg); font-weight: 700; flex: none; }
.inst-status { flex: none; }
.inst-sign { font-size: 12px; color: var(--muted); margin-left: auto; flex: none; }
.inst-sign.full { color: #fca5a5; font-weight: 700; }
.inst-ops { display: flex; gap: 6px; flex: none; }

.sc-actions {
  display: flex; gap: 8px; align-items: center;
  padding: 12px 18px;
  border-top: 1px solid var(--border-soft);
  background: rgba(10, 14, 26, 0.35);
  flex-wrap: wrap;
}

@media (max-width: 720px) {
  .inst-sign { margin-left: 0; width: 100%; }
  .inst-ops { width: 100%; }
}
</style>
