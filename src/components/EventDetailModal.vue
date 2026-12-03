<template>
  <div v-if="ui.detailId" class="modal-mask" @click.self="close">
    <div class="modal modal-lg" role="dialog" aria-modal="true">
      <div v-if="ins" class="detail-root" :style="{ '--ev-color': ins.color }">
        <!-- 头部 -->
        <div class="detail-head">
          <span class="head-stripe" :style="{ background: ins.color }"></span>
          <div class="head-main">
            <div class="head-tags">
              <span class="badge" :style="{ background: colorBg, color: ins.color, borderColor: colorBorder }">
                <TypeIcon :type="ins.resourceType" :color="ins.color" />
                {{ ins.resourceName }}
              </span>
              <span v-if="ins.status === 'cancelled'" class="badge badge-gray">本场已取消</span>
              <span v-else-if="ins.status === 'rescheduled'" class="badge badge-blue">单场已改期</span>
              <span v-if="conflictOthers.length" class="badge badge-red">{{ conflictOthers.length }} 处资源冲突</span>
              <span v-if="isFull" class="badge badge-gold">名额已满</span>
            </div>
            <h2 class="modal-title" style="margin-top:8px">{{ ins.title }}</h2>
            <p v-if="ins.description" class="modal-sub" style="margin-top:6px; max-width: 640px">{{ ins.description }}</p>
          </div>
          <button class="modal-close" @click="close">×</button>
        </div>

        <div class="modal-body detail-body">
          <div class="info-grid">
            <div class="info-cell">
              <div class="info-label">开场时间（{{ cal.viewTz }}）</div>
              <div class="info-value mono strong">{{ fmtRangeCN(ins.startEpoch, ins.endEpoch, cal.viewTz, { withYear: true }) }}</div>
              <div class="info-sub muted tiny">UTC：{{ ins.startUtc.replace('T', ' ').slice(0, 16) }}Z – {{ ins.endUtc.replace('T', ' ').slice(0, 16) }}Z</div>
            </div>
            <div class="info-cell">
              <div class="info-label">重复规则（规则时区 {{ ins.ruleTz }}）</div>
              <div class="info-value strong small">{{ describeRule(ruleAsSeries) }}</div>
              <div class="info-sub muted tiny">实例键：{{ ins.instanceKey }}（按规则时区日期）</div>
            </div>
            <div class="info-cell">
              <div class="info-label">负责人 / 团长</div>
              <div class="owner-line">
                <span class="owner-avatar" :style="{ background: ins.ownerColor }">{{ ins.ownerName.slice(0, 1) }}</span>
                <strong>{{ ins.ownerName }}</strong>
              </div>
            </div>
            <div class="info-cell">
              <div class="info-label">参与人数上限</div>
              <div class="cap-line">
                <div class="cap-num"><strong :class="{ full: isFull }">{{ ins.signupCount }}</strong> / {{ ins.capacity }} 人</div>
                <span v-if="ins.waitlistCount" class="badge badge-gold">候补 {{ ins.waitlistCount }}</span>
              </div>
              <div class="progress-track" style="margin-top:8px">
                <div class="progress-fill" :class="{ full: isFull }" :style="{ width: Math.min(100, (ins.signupCount / ins.capacity) * 100) + '%' }"></div>
              </div>
            </div>
          </div>

          <p v-if="ins.note" class="note-box">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 8v5M12 16.5v.5"/><circle cx="12" cy="12" r="9"/></svg>
            {{ ins.note }}
          </p>

          <!-- 冲突列表 -->
          <section v-if="conflictOthers.length" class="section">
            <h4 class="section-title conflict-title">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#f87171" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l10 18H2L12 3z"/><path d="M12 10v4M12 17.5v.5"/></svg>
              同资源冲突活动（{{ conflictOthers.length }}）
            </h4>
            <div class="conflict-list">
              <div v-for="o in conflictOthers" :key="o.id" class="conflict-row">
                <span class="cp-dot" :style="{ background: o.color }"></span>
                <div class="cr-main">
                  <div class="cr-name">{{ o.title }}</div>
                  <div class="cr-meta">负责人：{{ o.ownerName }} · {{ fmtRangeCN(o.startEpoch, o.endEpoch, cal.viewTz) }} · {{ o.resourceName }}</div>
                </div>
                <button class="btn btn-sm" @click="locate(o.id)">去定位</button>
              </div>
            </div>
          </section>

          <!-- 报名名单 -->
          <section class="section">
            <h4 class="section-title">
              报名名单
              <span class="muted small" style="font-weight:600">正式 {{ ins.signupCount }} / 上限 {{ ins.capacity }}<template v-if="ins.waitlistCount"> · 候补 {{ ins.waitlistCount }}</template></span>
            </h4>

            <div v-if="!ins.signups.length" class="muted small" style="padding:6px 0 10px">还没有人报名，来抢第一个位置。</div>

            <div class="roster">
              <div v-for="s in ins.signups.filter(x => x.status === 'signed')" :key="s.id" class="roster-row">
                <span class="role-tag" :class="`role-${s.memberRole || 'dps'}`">{{ roleLabel(s.memberRole) }}</span>
                <span class="roster-name">{{ s.memberName }}</span>
                <span class="roster-time muted-2 tiny">{{ new Date(s.createdAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) }}</span>
                <button v-if="auth.canSchedule" class="roster-del" title="移除报名" @click="removeSignup(s.id)">×</button>
              </div>
            </div>

            <div v-if="waitlist.length" class="waitlist-box">
              <div class="wl-title">候补名单（{{ waitlist.length }}）</div>
              <div v-for="s in waitlist" :key="s.id" class="roster-row">
                <span class="role-tag role-wait">候补</span>
                <span class="roster-name">{{ s.memberName }}</span>
                <button v-if="auth.canSchedule" class="roster-del" @click="removeSignup(s.id)">×</button>
              </div>
            </div>

            <div class="signup-form">
              <input v-model="memberName" class="input" placeholder="输入公会成员名称（模拟报名）" maxlength="20" @keyup.enter="doSignup" />
              <select v-model="memberRole" class="select role-select-input">
                <option value="tank">坦克</option>
                <option value="healer">治疗</option>
                <option value="dps">输出</option>
              </select>
              <button class="btn btn-primary" :disabled="signing" @click="doSignup">
                {{ isFull ? '加入候补' : '报名' }}
              </button>
            </div>
            <p v-if="isFull" class="full-hint">本场名额已满（{{ ins.capacity }}/{{ ins.capacity }}），报名将自动进入候补；有空位时团长可在名单中调整。</p>
          </section>
        </div>

        <div class="modal-foot detail-foot">
          <div class="foot-left">
            <button v-if="auth.canSchedule && ins.status !== 'cancelled'" class="btn btn-danger" @click="toggleCancel(true)">取消本场</button>
            <button v-if="auth.canSchedule && ins.status === 'cancelled'" class="btn" @click="toggleCancel(false)">恢复本场</button>
            <button v-if="auth.canSchedule" class="btn" @click="editSeries">编辑系列规则</button>
            <button v-if="auth.canSchedule" class="btn btn-ghost danger-text" @click="removeSeries">删除整个系列</button>
            <span v-else class="muted tiny">当前身份「{{ auth.currentUser?.title }}」为查看/报名视角，排期操作请切换团长或管理员</span>
          </div>
          <button class="btn" @click="close">关闭</button>
        </div>
      </div>

      <div v-else class="modal-body">
        <div class="empty-state">
          <div class="empty-icon">⏳</div>
          <div>正在加载场次数据…</div>
          <button class="btn" style="margin-top:14px" @click="close">关闭</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useCalendarStore } from '../stores/calendar.js'
import { useAuthStore } from '../stores/auth.js'
import { useUiStore } from '../stores/ui.js'
import { useToastStore } from '../stores/toast.js'
import TypeIcon from './TypeIcon.vue'
import { fmtRangeCN, describeRule, zonedParts, dateKey, mondayOfKey } from '../../shared/schedule-core.js'

const cal = useCalendarStore()
const auth = useAuthStore()
const ui = useUiStore()
const toast = useToastStore()
const router = useRouter()
const route = useRoute()

const memberName = ref('')
const memberRole = ref('dps')
const signing = ref(false)

const ins = computed(() => cal.instances.find((x) => x.id === ui.detailId) || null)
const conflictOthers = computed(() => (ins.value ? cal.conflictMap.get(ins.value.id) || [] : []))
const isFull = computed(() => ins.value ? ins.value.signupCount >= ins.value.capacity : false)
const waitlist = computed(() => (ins.value ? ins.value.signups.filter((s) => s.status === 'waitlist') : []))

const colorBg = computed(() => (ins.value ? ins.value.color + '26' : 'transparent'))
const colorBorder = computed(() => (ins.value ? ins.value.color + '66' : 'transparent'))

const ruleAsSeries = computed(() => {
  if (!ins.value) return {}
  const r = ins.value.rule
  return {
    weekdays: r.weekdays,
    start_min: r.startMin,
    duration_min: r.durationMin,
    interval_weeks: r.intervalWeeks,
    end_type: r.endType,
    end_value: r.endValue,
    rule_tz: ins.value.ruleTz
  }
})

watch(ui.detailId, () => {
  memberName.value = ''
  memberRole.value = 'dps'
})

function roleLabel(r) {
  return { tank: '坦克', healer: '治疗', dps: '输出', waitlist: '候补' }[r] || '输出'
}
function close() {
  ui.closeDetail()
}

async function doSignup() {
  if (!ins.value) return
  const name = memberName.value.trim()
  if (!name) {
    toast.warn('请填写成员名称')
    return
  }
  signing.value = true
  try {
    const payload = {
      eventId: ins.value.eventId,
      instanceKey: ins.value.instanceKey,
      memberName: name,
      memberRole: memberRole.value
    }
    if (isFull.value) payload.status = 'waitlist'
    const r = await cal.addSignup(payload)
    if (r && r.full) {
      const ok = await ui.askConfirm({
        title: '名额已满',
        message: `本场 ${ins.value.signupCount}/${ins.value.capacity} 已满。\n是否将「${name}」加入候补名单？`,
        confirmText: '加入候补',
        cancelText: '取消'
      })
      if (ok) {
        await cal.addSignup({ ...payload, status: 'waitlist' })
      }
    } else if (!r?.full) {
      memberName.value = ''
    }
  } catch {
    /* store 已提示 */
  } finally {
    signing.value = false
  }
}

async function removeSignup(id) {
  await cal.removeSignup(id)
}

async function toggleCancel(cancelled) {
  if (!ins.value) return
  const ok = await ui.askConfirm({
    title: cancelled ? '取消这一场实例？' : '恢复这一场实例？',
    danger: cancelled,
    confirmText: cancelled ? '取消本场' : '恢复本场',
    cancelText: '再想想',
    message: cancelled
      ? `将取消「${ins.value.title}」在 ${ins.value.instanceKey} 的这一场。\n重复规则本身和其他场次不受影响，之后可随时恢复。`
      : `将恢复「${ins.value.title}」${ins.value.instanceKey} 这一场的正常排期。`
  })
  if (!ok) return
  await cal.setInstanceCancelled(ins.value.eventId, ins.value.instanceKey, cancelled)
}

function editSeries() {
  if (!ins.value) return
  const eventId = ins.value.eventId
  ui.closeDetail()
  ui.openEdit(eventId)
}

async function removeSeries() {
  if (!ins.value) return
  const ok = await ui.askConfirm({
    title: '删除整个活动系列？',
    danger: true,
    confirmText: '删除系列',
    cancelText: '取消',
    message: `将删除「${ins.value.title}」的重复规则、全部展开场次、取消记录与报名名单，且不可恢复。\n如果只想取消个别日期，请使用「取消本场」。`
  })
  if (!ok) return
  const id = ins.value.eventId
  ui.closeDetail()
  await cal.deleteEvent(id)
}

function locate(id) {
  const target = cal.instances.find((x) => x.id === id) || ins.value
  ui.closeDetail()
  if (route.path === '/calendar') {
    cal.requestFocus(id)
  } else if (target) {
    const p = zonedParts(target.startEpoch, cal.viewTz)
    const week = mondayOfKey(dateKey(p.year, p.month, p.day))
    router.push({ path: '/calendar', query: { week, focus: id } })
  } else {
    router.push({ path: '/calendar', query: { focus: id } })
  }
}
</script>

<style scoped>
.detail-root { display: flex; flex-direction: column; min-height: 0; }
.detail-head {
  position: relative;
  display: flex;
  gap: 14px;
  padding: 20px 22px 16px;
  border-bottom: 1px solid var(--border-soft);
  background: linear-gradient(180deg, color-mix(in srgb, var(--ev-color) 10%, transparent), transparent);
}
.head-stripe { position: absolute; left: 0; top: 0; bottom: 0; width: 4px; border-radius: 4px 0 0 4px; }
.head-main { flex: 1; min-width: 0; }
.head-tags { display: flex; gap: 7px; flex-wrap: wrap; }
.detail-body { padding-top: 16px; }

.info-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 14px;
}
.info-cell {
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--border-soft);
  border-radius: 10px;
  padding: 12px 14px;
  min-width: 0;
}
.info-label { font-size: 11px; color: var(--muted-2); font-weight: 700; letter-spacing: 0.04em; margin-bottom: 6px; }
.info-value { color: var(--fg); font-size: 13.5px; }
.info-value.strong { font-weight: 700; }
.info-sub { margin-top: 4px; word-break: break-all; }
.owner-line { display: flex; align-items: center; gap: 9px; }
.owner-avatar {
  width: 30px; height: 30px; border-radius: 50%;
  display: grid; place-items: center;
  color: #0b0f1a; font-weight: 800; font-size: 14px;
}
.cap-line { display: flex; align-items: center; gap: 10px; }
.cap-num { font-size: 14px; color: var(--fg); }
.cap-num strong { font-size: 22px; color: var(--emerald); }
.cap-num strong.full { color: var(--red); }

.note-box {
  display: flex; gap: 8px; align-items: flex-start;
  margin-top: 14px;
  padding: 10px 13px;
  border-radius: 9px;
  background: rgba(251, 191, 36, 0.08);
  border: 1px solid rgba(251, 191, 36, 0.28);
  color: #fde68a;
  font-size: 12.5px;
  line-height: 1.6;
}
.note-box svg { flex: none; margin-top: 2px; }

.section { margin-top: 20px; }
.section-title {
  display: flex; align-items: center; gap: 8px;
  font-size: 14px; margin-bottom: 10px;
}
.conflict-title { color: #fca5a5; }
.conflict-list { display: flex; flex-direction: column; gap: 8px; }
.conflict-row {
  display: flex; align-items: center; gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(220, 38, 38, 0.08);
  border: 1px solid rgba(239, 68, 68, 0.3);
}
.cp-dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
.cr-main { flex: 1; min-width: 0; }
.cr-name { font-size: 13px; font-weight: 700; color: #fecaca; }
.cr-meta { font-size: 11.5px; color: var(--muted); margin-top: 2px; }

.roster { display: flex; flex-direction: column; gap: 6px; }
.roster-row {
  display: flex; align-items: center; gap: 10px;
  padding: 7px 10px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--border-soft);
}
.role-tag {
  flex: none;
  font-size: 10.5px; font-weight: 800;
  padding: 2px 8px; border-radius: 5px;
}
.role-tank { background: rgba(96, 165, 250, 0.18); color: #93c5fd; }
.role-healer { background: rgba(52, 211, 153, 0.16); color: #6ee7b7; }
.role-dps { background: rgba(245, 181, 68, 0.16); color: #fcd34d; }
.role-wait { background: rgba(167, 139, 250, 0.18); color: #c4b5fd; }
.roster-name { font-size: 13px; font-weight: 600; flex: 1; min-width: 0; }
.roster-time { flex: none; }
.roster-del {
  border: none; background: transparent; color: var(--muted-2);
  font-size: 17px; line-height: 1; cursor: pointer; padding: 2px 6px; border-radius: 6px;
}
.roster-del:hover { color: var(--red); background: rgba(248, 113, 113, 0.12); }

.waitlist-box {
  margin-top: 10px;
  padding: 10px;
  border-radius: 10px;
  background: rgba(167, 139, 250, 0.07);
  border: 1px dashed rgba(167, 139, 250, 0.4);
  display: flex; flex-direction: column; gap: 6px;
}
.wl-title { font-size: 12px; font-weight: 800; color: #c4b5fd; margin-bottom: 2px; }

.signup-form { display: flex; gap: 8px; margin-top: 14px; }
.signup-form .input { flex: 1; }
.role-select-input { width: 104px; flex: none; }
.full-hint { margin-top: 8px; font-size: 12px; color: #fcd34d; }

.detail-foot { justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; }
.foot-left { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.danger-text { color: #fca5a5; }
.danger-text:hover { background: rgba(248, 113, 113, 0.12); color: #f87171; }

@media (max-width: 640px) {
  .info-grid { grid-template-columns: 1fr; }
  .signup-form { flex-wrap: wrap; }
  .role-select-input { width: 100%; }
}
</style>
