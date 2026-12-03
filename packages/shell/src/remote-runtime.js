/**
 * 远程子系统的【运行时按需】加载器。
 *
 * 关键：这里不在 vite federation 插件里声明静态 remotes —— 那会让宿主在启动时
 * 预取所有远程的 manifest/remoteEntry。改为持有一个独立的 MF runtime 实例，
 * 仅当用户首次进入某个子系统路由时，才 registerRemotes() + loadRemote()：
 *   - 未进入的子系统：零网络请求，不会被提前拉进来
 *   - 已进入的子系统：loadRemote 结果被缓存，之后切换路由不再重复拉取
 */
import { createInstance } from '@module-federation/runtime'

const REMOTES = {
  leaderboard: {
    id: 'remote_leaderboard',
    name: 'remote_leaderboard',
    alias: 'leaderboard',
    entry: 'http://localhost:5001/mf-manifest.json',
    type: 'manifest',
  },
  team: {
    id: 'remote_team',
    name: 'remote_team',
    alias: 'team',
    entry: 'http://localhost:5002/mf-manifest.json',
    type: 'manifest',
  },
  activities: {
    id: 'remote_activities',
    name: 'remote_activities',
    alias: 'activities',
    entry: 'http://localhost:5003/mf-manifest.json',
    type: 'manifest',
  },
}

const EXPOSED = {
  leaderboard: 'remote_leaderboard/LeaderboardApp',
  team: 'remote_team/TeamApp',
  activities: 'remote_activities/ActivitiesApp',
}

// 独立 runtime 实例，不与各 vite 应用自动创建的实例混淆
const runtime = createInstance({ name: 'portal_shell_runtime' })

/** 已实际注册并加载过的远程名（壳首页探针 / 调试用） */
export const loadedRemotes = new Set()
const registry = new Map()
const moduleCache = new Map()

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * 按需加载远程暴露的 Vue 组件。
 * 首次加载会经历 manifest → remoteEntry → 组件 chunk 多次网络往返，
 * 这里对瞬时失败做有限重试，避免冷启动竞态导致白屏。
 * @param {'leaderboard'|'team'|'activities'} key
 */
export async function loadRemoteComponent(key) {
  if (moduleCache.has(key)) return moduleCache.get(key)

  if (!registry.has(key)) {
    // 第一次访问：此刻才产生对该远程 manifest / remoteEntry 的网络请求
    await runtime.registerRemotes([REMOTES[key]])
    registry.set(key, true)
  }

  let lastErr
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const mod = await runtime.loadRemote(EXPOSED[key])
      if (!mod || !mod.default) throw new Error(`远程子系统 ${key} 未正确暴露默认组件`)
      loadedRemotes.add(key)
      moduleCache.set(key, mod)
      return mod
    } catch (err) {
      lastErr = err
      await sleep(400 * (attempt + 1))
    }
  }
  throw lastErr
}
