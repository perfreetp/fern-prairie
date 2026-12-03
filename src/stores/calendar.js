import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { api } from '../api.js'
import { useAuthStore } from './auth.js'
import { useToastStore } from './toast.js'
import {
  DEFAULT_TZ,
  buildOverlapConflicts
} from '../../shared/schedule-core.js'

const TZ_KEY = 'raid.viewTz'

/**
 * 排期数据中枢：
 *  - 基础数据（用户/资源/可用时段/系列规则）来自 /api/state（SQLite）
 *  - 日历实例按当前查看范围 + 查看时区从 /api/instances 展开
 *  - 所有写操作先落接口服务，再重新拉取，保证切换页面后日历与数据一致
 */
export const useCalendarStore = defineStore('calendar', () => {
  const auth = useAuthStore()
  const toast = useToastStore()

  const users = ref([])
  const resources = ref([])
  const availability = ref([])
  const events = ref([])

  const instances = ref([])
  const loadedRange = ref(null) // { from, to, tz }
  const loadingRange = ref(false)
  const bootstrapped = ref(false)
  const lastSyncAt = ref(null)

  const viewTz = ref(localStorage.getItem(TZ_KEY) || DEFAULT_TZ)
  const audit = ref(null)
  const auditLoading = ref(false)

  /** 需要日历滚动定位/高亮的实例 id（来自管理员复审等跨页跳转） */
  const focusInstanceId = ref(null)
  const focusNonce = ref(0)

  const resourceMap = computed(() => new Map(resources.value.map((r) => [r.id, r])))
  const userMap = computed(() => new Map(users.value.map((u) => [u.id, u])))
  const availabilityByBooster = computed(() => {
    const m = new Map()
    for (const w of availability.value) {
      if (!m.has(w.booster_user_id)) m.set(w.booster_user_id, [])
      m.get(w.booster_user_id).push(w)
    }
    return m
  })

  /** 同资源重叠冲突图：instanceId -> 冲突实例数组 */
  const conflictMap = computed(() => buildOverlapConflicts(instances.value))

  /** 去重后的冲突对（供侧栏/复审展示） */
  const conflictPairs = computed(() => {
    const pairs = []
    const seen = new Set()
    for (const [id, others] of conflictMap.value) {
      for (const o of others) {
        const key = [id, o.id].sort().join('|')
        if (seen.has(key)) continue
        seen.add(key)
        const a = instances.value.find((x) => x.id === id)
        if (a) pairs.push({ a, b: o })
      }
    }
    return pairs
  })

  const conflictCount = computed(() => conflictPairs.value.length)

  function resourceName(id) {
    return resourceMap.value.get(id)?.name || '未知资源'
  }
  function userName(id) {
    return userMap.value.get(id)?.name || '未知'
  }

  async function bootstrap(force = false) {
    if (bootstrapped.value && !force) {
      auth.setUsers(users.value)
      return
    }
    const s = await api.state()
    users.value = s.users
    resources.value = s.resources
    availability.value = s.availability
    events.value = s.events
    auth.setUsers(s.users)
    bootstrapped.value = true
    lastSyncAt.value = new Date()
  }

  async function loadRange(from, to, tz = viewTz.value) {
    loadingRange.value = true
    try {
      const r = await api.instances(from, to, tz)
      instances.value = r.instances
      loadedRange.value = { from: r.from, to: r.to, tz: r.tz }
      lastSyncAt.value = new Date()
    } catch (e) {
      toast.error(`加载日历失败：${e.message}`)
      throw e
    } finally {
      loadingRange.value = false
    }
  }

  /** 写操作后按当前范围刷新；若范围缺失则只刷新基础数据 */
  async function reloadCurrent() {
    await bootstrap(true)
    if (loadedRange.value) {
      await loadRange(loadedRange.value.from, loadedRange.value.to, loadedRange.value.tz)
    }
  }

  function setViewTz(tz) {
    viewTz.value = tz
    localStorage.setItem(TZ_KEY, tz)
  }

  function requestFocus(instanceId) {
    focusInstanceId.value = instanceId
    focusNonce.value += 1
  }
  function clearFocus() {
    focusInstanceId.value = null
  }

  /* ---------------- 写操作 ---------------- */

  async function createEvent(payload) {
    const r = await api.createEvent(payload)
    toast.success(`活动「${payload.title}」已排期并写入 SQLite`)
    await reloadCurrent()
    return r
  }

  async function updateEvent(id, payload) {
    await api.updateEvent(id, payload)
    toast.success('活动规则已更新')
    await reloadCurrent()
  }

  async function deleteEvent(id) {
    await api.deleteEvent(id)
    toast.success('活动系列已删除')
    await reloadCurrent()
  }

  async function setInstanceCancelled(eventId, key, cancelled, note) {
    await api.cancelInstance(eventId, key, cancelled, auth.currentUser?.id)
    toast.success(cancelled ? '该场次已单独取消，重复规则不受影响' : '该场次已恢复')
    await reloadCurrent()
  }

  async function moveInstance(eventId, key, payload) {
    await api.moveInstance(eventId, key, { ...payload, actor: auth.currentUser?.id })
    toast.success('单场时间/资源已调整（仅影响这一场）')
    await reloadCurrent()
  }

  async function addSignup(payload) {
    try {
      const r = await api.signup({ ...payload, actor: auth.currentUser?.id })
      toast.success(r.status === 'waitlist' ? '名额已满，已加入候补名单' : '报名成功')
      await reloadCurrent()
      return r
    } catch (e) {
      if (e.status === 409 && e.data?.full) {
        return { full: true, ...e.data }
      }
      toast.error(e.message)
      throw e
    }
  }

  async function removeSignup(id) {
    await api.removeSignup(id)
    toast.success('已移除报名')
    await reloadCurrent()
  }

  async function saveAvailability(boosterId, windows) {
    const r = await api.saveAvailability(boosterId, windows, auth.currentUser?.id)
    availability.value = r.availability ? mergeAvailability(boosterId, r.availability) : availability.value
    audit.value = r.audit
    toast.success('可用时段已保存，正在重新判定冲突…')
    await reloadCurrent()
    return r.audit
  }

  function mergeAvailability(boosterId, rows) {
    return [
      ...availability.value.filter((w) => w.booster_user_id !== boosterId),
      ...rows
    ]
  }

  async function runAudit() {
    auditLoading.value = true
    try {
      audit.value = await api.audit(8)
      return audit.value
    } catch (e) {
      toast.error(`冲突复审失败：${e.message}`)
      throw e
    } finally {
      auditLoading.value = false
    }
  }

  async function resetDemo() {
    await api.resetDemo()
    audit.value = null
    await bootstrap(true)
    if (loadedRange.value) await loadRange(loadedRange.value.from, loadedRange.value.to, loadedRange.value.tz)
    toast.success('演示数据已重置（SQLite 重新播种）')
  }

  return {
    users, resources, availability, events,
    instances, loadedRange, loadingRange, bootstrapped, lastSyncAt,
    viewTz, audit, auditLoading,
    focusInstanceId, focusNonce,
    resourceMap, userMap, availabilityByBooster,
    conflictMap, conflictPairs, conflictCount,
    resourceName, userName,
    bootstrap, loadRange, reloadCurrent, setViewTz,
    requestFocus, clearFocus,
    createEvent, updateEvent, deleteEvent,
    setInstanceCancelled, moveInstance,
    addSignup, removeSignup,
    saveAvailability, runAudit, resetDemo
  }
})
