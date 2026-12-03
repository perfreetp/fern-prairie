/**
 * @portal/shared —— 跨子系统共享的单例 store。
 *
 * 单例由文件内的 globalThis 守卫保证：门户壳与每个远程子系统即使各自打包了一份
 * 本模块，运行时也共享 globalThis.__PORTAL_SHARE_GLOBAL__ 上的同一套 reactive 状态，
 * 这是“共享登录态 / 当前赛季 / 当前公会”的唯一数据源。
 */
import { reactive, computed, readonly } from 'vue'

const STORAGE_KEY = 'portal.session.v1'

/**
 * 跨联邦应用单例守卫。
 * Module Federation 在 dev 下对共享模块的异步桥接存在 ESM/CJS 互操作问题，
 * 因此这里用 globalThis 保证：无论门户壳还是任一远程子系统、无论被打包成几份，
 * 运行时只存在【一个】store 模块实例与一套 reactive 状态。
 * （各应用自身的 Vue 运行时仍通过 MF singleton 共享，reactive 代理可跨实例读写。）
 */
const GLOBAL_KEY = '__PORTAL_SHARE_GLOBAL__'
const g = globalThis
if (!g[GLOBAL_KEY]) g[GLOBAL_KEY] = {}
const singleton = g[GLOBAL_KEY]

function restore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw)
    if (data && data.user && data.token) return data
  } catch {
    /* 损坏的本地缓存直接忽略 */
  }
  return null
}

function createState() {
  const persisted = restore()
  return reactive({
    user: persisted ? persisted.user : null,
    token: persisted ? persisted.token : null,
    /** 当前选中的赛季 id（战榜里选了什么，组队大厅就看到什么） */
    currentSeasonId: persisted ? persisted.currentSeasonId ?? null : null,
    /** 当前选中的公会 id */
    currentGuildId: persisted ? persisted.currentGuildId ?? null : null,
    /** 真实浏览器网络状态 */
    browserOnline: typeof navigator === 'undefined' ? true : navigator.onLine,
    /** 门户壳提供的“模拟离线”开关，可在真实联网时演练离线排队 */
    offlineOverride: false,
  })
}

const state = singleton.state || (singleton.state = createState())

function persist() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      user: state.user,
      token: state.token,
      currentSeasonId: state.currentSeasonId,
      currentGuildId: state.currentGuildId,
    }),
  )
}

if (typeof window !== 'undefined' && !singleton.listenersBound) {
  window.addEventListener('online', () => {
    state.browserOnline = true
  })
  window.addEventListener('offline', () => {
    state.browserOnline = false
  })
  singleton.listenersBound = true
}

export const store =
  singleton.store ||
  (singleton.store = {
    state,
    isLoggedIn: computed(() => !!state.user),
    /** 实际生效的在线状态：浏览器断网或壳层手动模拟离线，都视为离线 */
    online: computed(() => state.browserOnline && !state.offlineOverride),

    setSession(user, token) {
      state.user = user
      state.token = token
      persist()
    },

    /**
     * 切换身份（壳层顶栏操作）。
     * 只替换 store 里的用户信息，不刷新页面、不卸载远程组件 ——
     * 已加载的子系统通过 reactive 依赖自动刷新视图。
     */
    switchIdentity(user, token) {
      state.user = user
      state.token = token
      persist()
    },

    logout() {
      state.user = null
      state.token = null
      persist()
    },

    selectSeason(seasonId) {
      state.currentSeasonId = seasonId
      persist()
    },

    selectGuild(guildId) {
      state.currentGuildId = guildId
      persist()
    },

    setOfflineOverride(value) {
      state.offlineOverride = !!value
    },
  })

export const sharedStore = singleton.readonly || (singleton.readonly = readonly(state))
export default store
