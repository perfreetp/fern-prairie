/**
 * 端到端验证（puppeteer-core 驱动系统 Chrome）。
 * 运行前提：npm run dev 已启动 5000-5003，接口服务在 5005。
 * 覆盖：按需加载、骨架屏/第5页延迟、赛季联动、幂等申请、重试/超时、
 *       身份切换不重载、离线排队补发、乐观锁冲突、CSS 变量隔离。
 */
import puppeteer from 'puppeteer-core'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const BASE = 'http://localhost:5000'

const results = []
function check(name, cond, detail = '') {
  results.push({ name, pass: !!cond, detail })
  console.log(`${cond ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1440,1050'],
  defaultViewport: { width: 1440, height: 1050 },
})
const page = await browser.newPage()

const requests = []
const consoleErrors = []
page.on('request', (r) => requests.push(r.url()))
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text())
})
page.on('pageerror', (e) => consoleErrors.push('PAGEERROR: ' + e.message))

const $text = (sel) => page.$eval(sel, (el) => el.textContent.trim()).catch(() => '')
const waitText = async (txt, timeout = 15000) => {
  const t0 = Date.now()
  while (Date.now() - t0 < timeout) {
    const found = await page.evaluate((t) => document.body.innerText.includes(t), txt)
    if (found) return true
    await sleep(150)
  }
  return false
}
const shot = (name) => page.screenshot({ path: `test-results/${name}.png`, fullPage: false })

// puppeteer v26 移除了 page.$x，用 evaluateHandle + XPath 找按钮
const xBtn = (text) =>
  page.evaluateHandle(
    (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.includes(t)),
    text,
  ).then((h) => h.asElement())

try {
  /* ---------------- 登录 ---------------- */
  await page.goto(BASE + '/#/login', { waitUntil: 'networkidle2' })
  await page.waitForSelector('.sh-login__user', { timeout: 10000 })
  await page.click('.sh-login__user')
  await page.click('.sh-login__submit')
  await page.waitForSelector('.sh-home__hero', { timeout: 10000 })
  check('登录后进入门户首页', await $text('.sh-home__hero h1').then((t) => t.includes('欢迎回来')))
  await shot('01-home')

  /* ---------------- 1. 未访问的远程不提前加载 ---------------- */
  const remotePorts = { 5001: 'leaderboard', 5002: 'team', 5003: 'activities' }
  const loadedPorts = () => Object.keys(remotePorts).filter((p) => requests.some((u) => u.includes(`localhost:${p}`)))
  check('首页阶段三个子系统均未被拉取', loadedPorts().length === 0, `实际已拉取端口: ${loadedPorts().join(',') || '无'}`)

  /* ---------------- 2. 进入战榜：按需加载 + 骨架屏 + 第5页延迟 ---------------- */
  // 缩短视口高度，让无限滚动哨兵落在视口外，分页只由手动按钮驱动（保证第5页可复现）
  await page.setViewport({ width: 1440, height: 620 })
  await page.click('a[href="#/leaderboard"]')
  await page.waitForSelector('.rlb-root', { timeout: 30000 })
  await page.waitForSelector('.rlb-table tbody tr:not(.rlb-skeleton-row)', { timeout: 10000 })
  await page.waitForFunction(() => document.querySelectorAll('.rlb-table tbody tr:not(.rlb-skeleton-row)').length === 8, { timeout: 10000 })
  await shot('02-leaderboard')
  const afterLB = loadedPorts()
  check('进入战榜只拉取 5001 一个远程', afterLB.length === 1 && afterLB[0] === '5001', `端口: ${afterLB.join(',')}`)
  check('战榜首屏渲染 8 条数据行', (await page.$$('.rlb-table tbody tr:not(.rlb-skeleton-row)')).length === 8)

  // 逐页点“游标加载下一页”直到第 5 页：过程中必须出现骨架屏，且表格容器始终在（不白屏）
  let skeletonSeen = false
  for (let p = 2; p <= 5; p++) {
    const nextBtn = await page.$('.rlb-pager-btns .rlb-btn--primary')
    await nextBtn.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await nextBtn.click().catch(async () => {
      await page.evaluate(() => document.querySelector('.rlb-pager-btns .rlb-btn--primary')?.scrollIntoView({ block: 'center' }))
    })
    const t0 = Date.now()
    while (Date.now() - t0 < 7000) {
      if (await page.$('.rlb-skeleton')) skeletonSeen = true
      if ((await $text('.rlb-pager')).includes(`第 ${p} /`)) break
      await sleep(120)
    }
    await waitText(`第 ${p} /`, 9000)
  }
  check('翻页加载期间展示骨架屏（不白屏）', skeletonSeen)
  check('第5页故意延迟有明确提示', await waitText('第 5 页接口故意延迟', 3000))
  check('延迟期间表格容器未消失（无白屏）', !!(await page.$('.rlb-table')))
  check('第5页后游标到达末页', (await $text('.rlb-pager')).includes('游标 无（末页）'))
  await page.setViewport({ width: 1440, height: 1050 })
  await shot('03-page5')

  /* ---------------- 3. 战榜选赛季 → 组队大厅自动带出 ---------------- */
  await page.select('.rlb-header select', 'S11')
  await sleep(800)
  await page.click('a[href="#/team"]')
  await page.waitForSelector('.rtm-root', { timeout: 30000 })
  await shot('04-team-synced')
  check('组队大厅自动带出战榜选中的 S11', await waitText('已自动带出战榜选中的赛季', 5000))
  const teamSeason = await page.$eval('.rtm-season select', (el) => el.value)
  check('组队大厅赛季下拉值为 S11', teamSeason === 'S11', `实际: ${teamSeason}`)
  check('组队帖请求携带 S11 参数', requests.some((u) => u.includes('/api/team-posts?seasonId=S11')))
  const afterTeam = loadedPorts()
  check('5003（活动台账）仍未被拉取', !afterTeam.includes('5003'), `已加载端口: ${afterTeam.join(',')}`)

  /* ---------------- 4. 幂等申请：连点三次只产生一条 ---------------- */
  // 固定操作第一张卡片，并记住它的标题用于后续定位
  const firstCard = await page.waitForSelector('.rtm-cards .rtm-card')
  const appliedTitle = await firstCard.$eval('h2', (el) => el.textContent.trim())
  const clickApply = async (card) => {
    const btn = await card.$('.rtm-btn--primary')
    const disabled = await btn.evaluate((el) => el.disabled)
    if (!disabled) await btn.click().catch(() => {})
  }
  // 快速连点三次（第二次起按钮可能已被 pending 锁禁用，这正是防重复提交的一部分）
  await clickApply(firstCard)
  await clickApply(firstCard)
  await clickApply(firstCard)
  await page.waitForFunction(
    () => !document.querySelector('.rtm-cards .rtm-card .rtm-btn--primary')?.disabled,
    { timeout: 8000 },
  )
  // 再点一次：服务端应返回 duplicated 提示
  await clickApply(firstCard)
  check('重复提交给出“重复/已有申请”反馈', await waitText('重复提交', 6000))

  // 按标题找回提交过的那张卡（puppeteer v26: waitForFunction(fn, options, ...args)）
  await page.waitForFunction(
    (title) => [...document.querySelectorAll('.rtm-cards .rtm-card h2')].some((h) => h.textContent.trim() === title),
    { timeout: 8000 },
    appliedTitle,
  )
  const appliedCardEl = await page
    .evaluateHandle(
      (title) =>
        [...document.querySelectorAll('.rtm-cards .rtm-card')].find(
          (c) => c.querySelector('h2')?.textContent.trim() === title,
        ),
      appliedTitle,
    )
    .then((h) => h.asElement())
  if (!appliedCardEl) throw new Error('未找到提交过的卡片: ' + appliedTitle)
  await (await appliedCardEl.$('details summary')).click()
  await appliedCardEl.waitForSelector('details[open]', { timeout: 5000 })
  try {
    await appliedCardEl.waitForSelector('.rtm-app-list li', { timeout: 10000 })
  } catch {
    console.log('审批区内容:', await (await appliedCardEl.$('details')).evaluate((el) => el.innerText).catch(() => 'N/A'))
    throw new Error('审批列表未加载')
  }
  const appRows = await appliedCardEl.$$eval('.rtm-app-list li', (els) => els.length)
  check('同一用户对同一帖只有一条申请', appRows === 1, `审批列表行数: ${appRows}`)
  await shot('05-idempotent')

  /* ---------------- 5. 自动重试 + 超时失败提示 ---------------- */
  const flakyBtn = await xBtn('前两次 503')
  await flakyBtn.click()
  check('503 故障自动重试后第 3 次成功', await waitText('第 3 次请求成功', 15000))
  const slowBtn = await xBtn('10s 不返回')
  await slowBtn.click()
  check('8s 超时 × 重试耗尽后出现失败提示', await waitText('预期内的失败提示', 45000))
  check('失败提示展示总尝试次数', await waitText('共尝试 3 次', 3000))
  await shot('06-timeout')

  /* ---------------- 6. 切换身份：已加载子系统不重载 ---------------- */
  await page.click('a[href="#/leaderboard"]')
  await page.waitForSelector('.rlb-root')
  const mountsBefore = await page.$eval('.rlb-mountline', (el) => el.textContent.match(/挂载次数：(\d+)/)[1])
  await page.select('.sh-layout__select', '2')
  await waitText('身份已切换', 8000)
  await sleep(500)
  const mountsAfter = await page.$eval('.rlb-mountline', (el) => el.textContent.match(/挂载次数：(\d+)/)[1])
  check('切换身份后战榜组件未重新挂载', mountsBefore === '1' && mountsAfter === '1', `before=${mountsBefore} after=${mountsAfter}`)
  const identityShown = await page.$eval('.rlb-mountline', (el) => el.textContent.includes('苏破晓'))
  check('子系统身份信息随共享 store 响应式刷新', identityShown)
  await page.select('.sh-layout__select', '1')
  await waitText('身份已切换', 8000)
  await shot('07-switch-identity')

  /* ---------------- 7. 断网排队 → 恢复按顺序补发 ---------------- */
  await page.click('a[href="#/team"]')
  await page.waitForSelector('.rtm-root')
  // 切回 S12 找一张还没申请过的帖子
  await page.select('.rtm-season select', 'S12')
  await sleep(800)
  const cdp = await page.createCDPSession()
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', {
    offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
  })
  await sleep(700) // 等 window offline 事件写入共享 store
  await page.click('.rtm-cards .rtm-card .rtm-btn--primary')
  check('离线申请进入排队提示', await waitText('申请已排队', 5000))
  check('壳层队列计数为 1', (await $text('.sh-layout__queue-count')) === '1')
  await shot('08-offline-queued')
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 40, downloadThroughput: 4 * 1024 * 1024, uploadThroughput: 4 * 1024 * 1024,
  })
  const flushed = await waitText('离线操作已按顺序补发成功', 15000)
  check('恢复网络后自动补发成功', flushed)
  await sleep(500)
  check('补发后队列清空', (await $text('.sh-layout__queue-count')) === '0')
  await shot('09-flushed')

  /* ---------------- 8. 活动台账：乐观锁冲突以服务端为准并标出 ---------------- */
  await page.click('a[href="#/activities"]')
  await page.waitForSelector('.rac-root', { timeout: 30000 })
  await page.waitForSelector('.rac-card .rac-card-head .rac-pill', { timeout: 10000 })
  const actCard = await page.waitForSelector('.rac-card')
  const verBefore = await actCard.$eval('.rac-card-head .rac-pill', (el) => el.textContent.trim())
  const raceBtn = await actCard.$('.rac-btn:not(.rac-btn--primary)')
  await raceBtn.click()
  await sleep(800)
  const saveBtn = await actCard.$('.rac-btn--primary')
  await saveBtn.click()
  check('保存过期版本触发 409 冲突高亮', await waitText('冲突·已采用服务端版本', 8000))
  check('冲突说明明确以服务端版本为准', await waitText('服务端当前为', 5000))
  const verAfter = await actCard.$eval('.rac-card-head .rac-pill', (el) => el.textContent.trim())
  check('本地草稿已替换为服务端新版本号', verAfter !== verBefore, `${verBefore} → ${verAfter}`)
  check('活动台账是最后一个被按需拉取的远程', loadedPorts().includes('5003'))
  await shot('10-conflict')

  /* ---------------- 9. CSS 变量隔离（在每个远程【挂载时】读取计算样式） ---------------- */
  // 变量只声明在各自根类上；KeepAlive 切走会卸载 DOM，所以必须在挂载现场断言
  const cssExpect = [
    { route: '#/leaderboard', root: '.rlb-root', ownVar: '--rlb-primary', foreignVars: ['--rtm-primary', '--rac-primary'] },
    { route: '#/team', root: '.rtm-root', ownVar: '--rtm-primary', foreignVars: ['--rlb-primary', '--rac-primary'] },
    { route: '#/activities', root: '.rac-root', ownVar: '--rac-primary', foreignVars: ['--rlb-primary', '--rtm-primary'] },
  ]
  let cssOk = true
  const cssDetails = []
  for (const c of cssExpect) {
    await page.click(`a[href="${c.route}"]`)
    await page.waitForSelector(c.root)
    await sleep(300)
    const r = await page.evaluate((cfg) => {
      const el = document.querySelector(cfg.root)
      const cs = getComputedStyle(el)
      const rootCs = getComputedStyle(document.documentElement)
      return {
        ownDefined: !!cs.getPropertyValue(cfg.ownVar).trim(),
        // 其他子系统的变量在本根节点必须为空
        foreignLeak: cfg.foreignVars.filter((v) => !!cs.getPropertyValue(v).trim()),
        // 远程私有变量不能泄漏到 :root
        leakedToRoot: !!rootCs.getPropertyValue(cfg.ownVar).trim(),
      }
    }, c)
    const ok = r.ownDefined && r.foreignLeak.length === 0 && !r.leakedToRoot
    if (!ok) cssOk = false
    cssDetails.push(`${c.root}: own=${r.ownDefined} leak=[${r.foreignLeak}] rootLeak=${r.leakedToRoot}`)
  }
  check('CSS 变量只在各自命名空间生效（不串子系统、不污染 :root）', cssOk, cssDetails.join(' '))

  // 回到首页确认探针面板存在（探针读取的是当前挂载的根节点，未挂载显示“未定义”属正常）
  await page.click('a[href="#/"]')
  await page.waitForSelector('.sh-home__probe')
  await shot('11-isolation')

  /* ---------------- 控制台错误检查（过滤预期内的 409 冲突与 favicon/类型服务噪音） ---------------- */
  const bad = consoleErrors.filter(
    (e) => !/favicon|mf-types|Download the React|409 \(Conflict\)|status of 409|503 \(Service Unavailable\)/i.test(e),
  )
  check('浏览器控制台无未捕获错误', bad.length === 0, bad.slice(0, 3).join(' | '))
} catch (e) {
  check('测试流程未抛出异常', false, e.message)
  await shot('error-state').catch(() => {})
} finally {
  await browser.close()
}

const failed = results.filter((r) => !r.pass)
console.log(`\n==== ${results.length - failed.length}/${results.length} 通过 ====`)
process.exit(failed.length ? 1 : 0)
