<template>
  <div class="page admin-page">
    <div class="page-head">
      <div>
        <h1 class="page-title">
          <span class="title-mark">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7l8-4z"/><path d="M9 12l2 2 4-4"/></svg>
          </span>
          公会管理员台
        </h1>
        <p class="page-desc">
          调整带练员的周可用时段后，系统立即对已排活动重新判定：资源重叠与「活动时间落在可用时段外」的场次会列入待改清单，可一键跳到周历定位处理。
        </p>
      </div>
      <div class="head-actions">
        <button class="btn" :disabled="cal.auditLoading" @click="refreshAudit">
          <span v-if="cal.auditLoading" class="spin"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.2-8.56" /></svg></span>
          重新判定冲突
        </button>
        <button class="btn btn-danger" @click="resetAll">重置演示数据</button>
      </div>
    </div>

    <!-- 角色提示 -->
    <div v-if="!auth.isAdmin" class="role-banner card">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.5"/></svg>
      <div class="rb-text">
        当前身份是 <strong>{{ auth.currentUser?.name }}（{{ roleLabel(auth.role) }}）</strong>，可用时段调整属于管理员操作。
        你仍可查看下方复审报告；点击右侧按钮切换到管理员「苏管事」后即可保存修改。
      </div>
      <button class="btn btn-primary btn-sm" @click="switchAdmin">切换为管理员</button>
    </div>

    <div class="admin-grid">
      <!-- 左：可用时段编辑 -->
      <section class="card avail-card">
        <div class="ac-head">
          <div>
            <h3>带练员可用时段</h3>
            <p class="muted small">按公会时区（Asia/Shanghai）的每周墙钟；保存后自动重判</p>
          </div>
        </div>

        <div class="booster-tabs">
          <button
            v-for="b in boosters"
            :key="b.id"
            class="booster-tab"
            :class="{ active: selectedBoosterId === b.id }"
            :style="{ '--bc': b.color }"
            @click="selectedBoosterId = b.id"
          >
            <span class="bt-avatar" :style="{ background: b.color }">{{ b.name.slice(0, 1) }}</span>
            <span>{{ b.name }}</span>
            <span v-if="issueCountFor(b.id) > 0" class="bt-warn">{{ issueCountFor(b.id) }}</span>
          </button>
        </div>

        <div class="week-editor">
          <div v-for="wd in WEEKDAYS" :key="wd" class="we-day">
            <div class="we-day-name" :class="{ weekend: wd >= 6 }">{{ WEEKDAY_NAMES[wd] }}</div>
            <div class="we-segs">
              <div v-for="(w, wi) in windowsOfDay(wd)" :key="w._key" class="we-seg">
                <select v-model.number="w.startMin" class="select we-time">
                  <option v-for="m in START_OPTIONS" :key="'s' + m" :value="m">{{ minLabel(m) }}</option>
                </select>
                <span class="we-dash">–</span>
                <select v-model.number="w.endMin" class="select we-time">
                  <option v-for="m in END_OPTIONS" :key="'e' + m" :value="m">{{ minLabel(m) }}</option>
                </select>
                <button class="we-del" title="删除该时段" @click="removeWindow(w)">×</button>
              </div>
              <button class="we-add" @click="addWindow(wd)">＋ 添加时段</button>
            </div>
          </div>
        </div>

        <div class="ac-foot">
          <button class="btn btn-primary btn-block" :disabled="saving" @click="save">
            {{ saving ? '保存并重新判定…' : '保存可用时段并重新判定' }}
          </button>
        </div>
      </section>

      <!-- 右：复审报告 -->
      <section class="audit-col">
        <div class="audit-summary">
          <div class="sum-card card" :class="{ bad: overlapPairs.length }">
            <div class="sum-num">{{ overlapPairs.length }}</div>
            <div class="sum-label">资源重叠对</div>
          </div>
          <div class="sum-card card" :class="{ bad: availabilityIssues.length }">
            <div class="sum-num">{{ availabilityIssues.length }}</div>
            <div class="sum-label">超出可用时段的活动</div>
          </div>
          <div class="sum-card card ok">
            <div class="sum-num">{{ audit ? '8周' : '–' }}</div>
            <div class="sum-label">复审范围</div>
          </div>
        </div>

        <div class="card audit-card">
          <div class="ac-head">
            <h3>需要改的活动清单</h3>
            <p class="muted small">
              {{ cal.audit ? `生成于 ${new Date(cal.audit.generatedAt).toLocaleTimeString('zh-CN')} · 范围 ${cal.audit.range.from} ~ ${cal.audit.range.to}` : '加载中…' }}
            </p>
          </div>
          <div class="audit-body">
            <template v-if="!cal.audit">
              <div class="empty-state"><div class="empty-icon spin"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.2-8.56" /></svg></div><div>正在从 SQLite 重算冲突…</div></div>
            </template>
            <template v-else-if="overlapPairs.length === 0 && availabilityIssues.length === 0">
              <div class="empty-state">
                <div class="empty-icon ok-icon">✓</div>
                <div>未来 8 周没有资源重叠，也没有活动超出带练员可用时段。</div>
              </div>
            </template>

            <div v-if="overlapPairs.length" class="audit-group">
              <h4 class="ag-title conflict">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 3l10 18H2L12 3z"/><path d="M12 10v4M12 17.5v.5"/></svg>
                同一资源时间重叠（{{ overlapPairs.length }} 对）
              </h4>
              <div v-for="(p, i) in overlapPairs" :key="'o' + i" class="issue-card">
                <div class="issue-res"><TypeIcon :type="p.a.resourceType" /> {{ p.a.resourceName }}</div>
                <div v-for="ins in [p.a, p.b]" :key="ins.id" class="issue-row">
                  <span class="cp-dot" :style="{ background: ins.color }"></span>
                  <div class="issue-main">
                    <div class="issue-name">{{ ins.title }} <span class="muted tiny">（负责人 {{ ins.ownerName }}）</span></div>
                    <div class="issue-meta">{{ fmtRangeCN(ins.startEpoch, ins.endEpoch, cal.viewTz) }}</div>
                  </div>
                  <button class="btn btn-sm" @click="goFix(ins)">去周历改</button>
                </div>
              </div>
            </div>

            <div v-if="availabilityIssues.length" class="audit-group">
              <h4 class="ag-title avail">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5l3 2"/></svg>
                活动时间超出带练员可用时段（{{ availabilityIssues.length }} 场）
              </h4>
              <div v-for="(it, i) in availabilityIssues" :key="'a' + i" class="issue-card avail-card">
                <div class="issue-res">
                  <TypeIcon type="booster" color="#34d399" />
                  {{ it.boosterName }} · 当前可用：<span class="muted">{{ it.windowsText }}</span>
                </div>
                <div class="issue-row">
                  <span class="cp-dot" :style="{ background: it.instance.color }"></span>
                  <div class="issue-main">
                    <div class="issue-name">{{ it.instance.title }} <span class="muted tiny">（负责人 {{ it.instance.ownerName }}）</span></div>
                    <div class="issue-meta">{{ fmtRangeCN(it.instance.startEpoch, it.instance.endEpoch, cal.viewTz) }}</div>
                    <div class="viol-segs">
                      <span v-for="(seg, j) in it.violations" :key="j" class="viol-seg">
                        {{ WEEKDAY_NAMES[seg.weekday] }} {{ minLabel(seg.startMin) }}–{{ minLabel(seg.endMin) }}
                      </span>
                    </div>
                  </div>
                  <button class="btn btn-sm btn-primary" @click="goFix(it.instance)">去周历改</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>

    <!-- 数据与日志 -->
    <div class="bottom-grid">
      <section class="card info-card">
        <h3>数据存储</h3>
        <div class="kv"><span>模拟接口</span><code>http://127.0.0.1:8791/api</code></div>
        <div class="kv"><span>数据库</span><code>server/data/raid.db（SQLite · WAL）</code></div>
        <div class="kv"><span>同步状态</span><span class="badge badge-green">所有改动已落库</span></div>
        <p class="muted small" style="margin-top:10px; line-height:1.7">
          前端为 Vue 3 + Pinia + Vue Router；开发期 <code>npm run dev</code>（5173）通过 Vite 代理 /api 到本服务；
          生产运行 <code>npm run build</code> 后 <code>npm start</code> 由同一 Node 服务托管 dist 与 API。
        </p>
      </section>

      <section class="card log-card">
        <div class="ac-head">
          <h3>最近操作日志</h3>
          <button class="btn btn-sm btn-ghost" @click="loadLogs">刷新</button>
        </div>
        <div class="log-list">
          <div v-for="l in logs" :key="l.id" class="log-row">
            <span class="log-time mono">{{ new Date(l.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) }}</span>
            <span class="badge badge-gray">{{ l.action }}</span>
            <span class="log-detail">{{ l.detail }}</span>
          </div>
          <div v-if="logs.length === 0" class="muted small" style="padding:10px">暂无日志</div>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useCalendarStore } from '../stores/calendar.js'
import { useAuthStore } from '../stores/auth.js'
import { useUiStore } from '../stores/ui.js'
import { useToastStore } from '../stores/toast.js'
import { api } from '../api.js'
import TypeIcon from '../components/TypeIcon.vue'
import {
  WEEKDAY_NAMES,
  WEEKDAY_SHORT,
  zonedParts,
  dateKey,
  mondayOfKey,
  fmtRangeCN,
  pad2,
  DEFAULT_TZ
} from '../../shared/schedule-core.js'

const cal = useCalendarStore()
const auth = useAuthStore()
const ui = useUiStore()
const toast = useToastStore()
const router = useRouter()

const boosters = computed(() => cal.users.filter((u) => u.role === 'booster'))
const selectedBoosterId = ref('u-booster-2')
const saving = ref(false)
const draft = ref([])
const logs = ref([])

const START_OPTIONS = Array.from({ length: 48 }, (_, i) => i * 30).filter((m) => m < 1440)
const END_OPTIONS = Array.from({ length: 48 }, (_, i) => (i + 1) * 30)
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7]

function minLabel(m) {
  return m >= 1440 ? '24:00' : `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`
}
function roleLabel(r) {
  return { leader: '团长', booster: '带练员', admin: '管理员' }[r] || r
}

function rebuildDraft() {
  const wins = cal.availabilityByBooster.get(selectedBoosterId.value) || []
  draft.value = wins.map((w, i) => ({
    _key: `${w.id || 'w'}-${i}`,
    weekday: w.weekday,
    startMin: w.start_min,
    endMin: w.end_min
  }))
}
function windowsOfDay(wd) {
  return draft.value.filter((w) => w.weekday === wd)
}
function addWindow(wd) {
  draft.value.push({ _key: `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, weekday: wd, startMin: 19 * 60, endMin: 22 * 60 })
}
function removeWindow(w) {
  draft.value = draft.value.filter((x) => x._key !== w._key)
}

const overlapPairs = computed(() => cal.audit?.overlapPairs || [])
const availabilityIssues = computed(() => cal.audit?.availabilityIssues || [])

function issueCountFor(boosterId) {
  const b = boosters.value.find((x) => x.id === boosterId)
  const name = b?.name
  return availabilityIssues.value.filter((it) => it.boosterName === name).length
}

async function refreshAudit() {
  await cal.runAudit()
}

async function save() {
  for (const w of draft.value) {
    if (!(w.endMin > w.startMin)) {
      toast.error(`${WEEKDAY_NAMES[w.weekday]} 存在结束不晚于开始的时段，请检查`)
      return
    }
  }
  if (!auth.isAdmin) {
    auth.switchUser('u-admin')
    toast.info('已切换到管理员「苏管事」身份')
  }
  saving.value = true
  try {
    const windows = draft.value.map(({ weekday, startMin, endMin }) => ({ weekday, startMin, endMin }))
    const auditResult = await cal.saveAvailability(selectedBoosterId.value, windows)
    toast.success(`已保存 ${windows.length} 段可用时段；重判发现 ${auditResult.overlapPairs.length} 对重叠、${auditResult.availabilityIssues.length} 场时段违规`)
    rebuildDraft()
    loadLogs()
  } catch (e) {
    toast.error(e.message)
  } finally {
    saving.value = false
  }
}

async function resetAll() {
  const ok = await ui.askConfirm({
    title: '重置演示数据？',
    danger: true,
    confirmText: '重置并重新播种',
    cancelText: '取消',
    message: '将清空 SQLite 中的全部改动，恢复为初始演示数据（活动、报名、可用时段、取消记录）。'
  })
  if (!ok) return
  await cal.resetDemo()
  selectedBoosterId.value = 'u-booster-2'
  rebuildDraft()
  await cal.runAudit()
  loadLogs()
}

function switchAdmin() {
  auth.switchUser('u-admin')
  toast.success('已切换为管理员「苏管事」，现在可以调整可用时段')
}

function goFix(ins) {
  const p = zonedParts(ins.startEpoch, DEFAULT_TZ)
  const week = mondayOfKey(dateKey(p.year, p.month, p.day))
  router.push({ path: '/calendar', query: { week, focus: ins.id } })
}

async function loadLogs() {
  try {
    const r = await api.auditLog()
    logs.value = r.logs.slice(0, 12)
  } catch {
    /* 忽略日志加载失败 */
  }
}

onMounted(async () => {
  await cal.bootstrap()
  if (!boosters.value.some((b) => b.id === selectedBoosterId.value)) {
    selectedBoosterId.value = boosters.value[0]?.id || ''
  }
  rebuildDraft()
  await cal.runAudit()
  loadLogs()
})

void WEEKDAY_SHORT
</script>

<style scoped>
.admin-page { max-width: 1500px; }
.title-mark { display: inline-grid; place-items: center; }
.head-actions { display: flex; gap: 10px; flex-wrap: wrap; }

.role-banner {
  display: flex; align-items: center; gap: 12px;
  padding: 12px 16px; margin-bottom: 16px;
  border-color: rgba(251, 191, 36, 0.35);
  background: rgba(251, 191, 36, 0.07);
}
.role-banner svg { color: #fbbf24; flex: none; }
.rb-text { flex: 1; font-size: 13px; color: var(--muted); line-height: 1.6; }
.rb-text strong { color: #fde68a; }

.admin-grid { display: grid; grid-template-columns: 440px 1fr; gap: 16px; align-items: start; }
.avail-card { position: sticky; top: calc(var(--topbar-h) + 14px); }
.ac-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 16px 18px 12px; border-bottom: 1px solid var(--border-soft); }
.ac-head h3 { font-size: 15.5px; }
.ac-head p { margin-top: 3px; }

.booster-tabs { display: flex; gap: 8px; padding: 14px 16px 6px; flex-wrap: wrap; }
.booster-tab {
  display: inline-flex; align-items: center; gap: 7px;
  padding: 6px 12px 6px 6px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: #0c1326;
  color: var(--muted);
  font-size: 12.5px; font-weight: 700; cursor: pointer;
  transition: all 0.15s;
}
.booster-tab.active { border-color: var(--bc); color: var(--fg); box-shadow: 0 0 0 1px var(--bc) inset; }
.bt-avatar { width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center; color: #0b0f1a; font-size: 12px; font-weight: 800; }
.bt-warn { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; background: var(--red-deep); color: #fff; font-size: 11px; display: grid; place-items: center; }

.week-editor { padding: 8px 16px; display: flex; flex-direction: column; gap: 4px; }
.we-day { display: flex; align-items: flex-start; gap: 10px; padding: 8px 0; border-bottom: 1px dashed var(--border-soft); }
.we-day:last-child { border-bottom: none; }
.we-day-name { width: 44px; flex: none; font-size: 12.5px; font-weight: 800; color: var(--fg); padding-top: 7px; }
.we-day-name.weekend { color: var(--gold); }
.we-segs { flex: 1; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.we-seg { display: flex; align-items: center; gap: 6px; }
.we-time { width: 92px; padding: 6px 8px; font-size: 12px; }
.we-dash { color: var(--muted-2); }
.we-del {
  width: 26px; height: 26px; border-radius: 7px; border: 1px solid var(--border);
  background: transparent; color: var(--muted); cursor: pointer; font-size: 15px; line-height: 1; flex: none;
}
.we-del:hover { color: var(--red); border-color: rgba(248,113,113,0.5); background: rgba(248,113,113,0.1); }
.we-add {
  align-self: flex-start;
  border: 1px dashed var(--border); background: transparent; color: var(--muted);
  border-radius: 7px; padding: 5px 10px; font-size: 12px; font-weight: 600; cursor: pointer;
}
.we-add:hover { border-color: var(--emerald); color: var(--emerald); }
.ac-foot { padding: 14px 16px 16px; }

.audit-col { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.audit-summary { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
.sum-card { padding: 16px 18px; }
.sum-card.bad { border-color: rgba(239, 68, 68, 0.45); background: rgba(220, 38, 38, 0.08); }
.sum-card.ok { border-color: rgba(52, 211, 153, 0.35); }
.sum-num { font-size: 30px; font-weight: 900; line-height: 1.1; color: var(--fg-strong); font-variant-numeric: tabular-nums; }
.sum-card.bad .sum-num { color: #fca5a5; }
.sum-card.ok .sum-num { color: #6ee7b7; font-size: 24px; padding-top: 5px; }
.sum-label { font-size: 12px; color: var(--muted); margin-top: 4px; font-weight: 600; }

.audit-card { overflow: hidden; }
.audit-body { padding: 14px 16px 18px; display: flex; flex-direction: column; gap: 16px; max-height: 640px; overflow-y: auto; }
.ag-title { display: flex; align-items: center; gap: 7px; font-size: 13.5px; margin-bottom: 10px; }
.ag-title.conflict { color: #fca5a5; }
.ag-title.avail { color: #fcd34d; }
.audit-group { display: flex; flex-direction: column; gap: 8px; }
.issue-card { border: 1px solid var(--border-soft); border-radius: 10px; padding: 10px 12px; background: rgba(255,255,255,0.02); }
.issue-res { display: flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 800; color: var(--fg); margin-bottom: 8px; flex-wrap: wrap; }
.issue-row { display: flex; align-items: center; gap: 10px; }
.cp-dot { width: 9px; height: 9px; border-radius: 50%; flex: none; }
.issue-main { flex: 1; min-width: 0; }
.issue-name { font-size: 13px; font-weight: 700; }
.issue-meta { font-size: 11.5px; color: var(--muted); margin-top: 2px; }
.viol-segs { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
.viol-seg {
  font-size: 11px; font-weight: 700; color: #fcd34d;
  background: rgba(251, 191, 36, 0.12); border: 1px solid rgba(251, 191, 36, 0.3);
  border-radius: 5px; padding: 1px 7px;
}
.avail-card { border-color: rgba(251, 191, 36, 0.3); background: rgba(251, 191, 36, 0.05); }

.bottom-grid { display: grid; grid-template-columns: 1fr 1.4fr; gap: 16px; margin-top: 16px; }
.info-card, .log-card { padding: 16px 18px; }
.info-card h3, .log-card h3 { font-size: 15px; margin-bottom: 12px; }
.kv { display: flex; justify-content: space-between; gap: 12px; padding: 7px 0; border-bottom: 1px dashed var(--border-soft); font-size: 12.5px; }
.kv span { color: var(--muted); flex: none; }
.kv code { color: #bae6fd; font-size: 12px; word-break: break-all; text-align: right; }
.info-card code, .log-card code { color: #bae6fd; }
.log-list { display: flex; flex-direction: column; gap: 8px; max-height: 260px; overflow-y: auto; }
.log-row { display: flex; align-items: center; gap: 10px; font-size: 12px; flex-wrap: wrap; }
.log-time { color: var(--muted-2); flex: none; min-width: 86px; }
.log-detail { color: var(--muted); flex: 1; min-width: 200px; line-height: 1.5; }

@media (max-width: 1180px) {
  .admin-grid { grid-template-columns: 1fr; }
  .avail-card { position: static; }
  .bottom-grid { grid-template-columns: 1fr; }
}
</style>
