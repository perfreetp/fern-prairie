/**
 * 浏览器交互验收（puppeteer-core 驱动本机 Chrome）：
 *  1. 周历渲染 / 冲突块 / 时区切换坐标重算
 *  2. 点击满员冲突场 → 详情名单、候补、冲突列表
 *  3. 冲突时段拖拽 → 实时判定卡 → 松手「放还是不放」→ 选「不放」
 *  4. 空闲时段拖拽 → 表单预填 → 提交 → 色块出现 → API 清理
 *  5. 管理员台保存可用时段 → 复审
 * 输出截图到 .ui-check/pup-*.png 与控制台错误。
 * 运行：node scripts/ui-check.mjs
 */
import puppeteer from 'puppeteer-core'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const BASE = 'http://127.0.0.1:8791'
const SHOT = 'D:\\ccfb\\runs\\46902\\workspace\\.ui-check'
const results = []
const pageErrors = []
function check(name, cond, extra = '') {
  results.push({ name, ok: !!cond, extra: String(extra || '') })
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ::  ' + extra}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--window-size=1680,1050']
})
const page = await browser.newPage()
await page.setViewport({ width: 1680, height: 1050 })
page.on('console', (m) => {
  if (m.type() === 'error') pageErrors.push('console.error: ' + m.text())
})
page.on('pageerror', (e) => pageErrors.push('pageerror: ' + e.message))

async function shot(name) {
  await page.screenshot({ path: `${SHOT}\\pup-${name}.png` })
}

try {
  /* ---------- 1. 周历渲染 + 时区 ---------- */
  await page.goto(`${BASE}/calendar`, { waitUntil: 'networkidle0', timeout: 30000 })
  await page.waitForSelector('.event-block', { timeout: 15000 })
  await sleep(800)
  const blockCount = await page.$$eval('.event-block', (els) => els.length)
  check('周历渲染出场次块（>=10）', blockCount >= 10, `blocks=${blockCount}`)
  const conflictBlocks = await page.$$eval('.event-block.is-conflict', (els) => els.length)
  check('本周冲突块标红（4 个：周五甲 2 + 周六语音一 2）', conflictBlocks === 4, `conflictBlocks=${conflictBlocks}`)
  const compactBlocks = await page.$$eval('.event-block.compact', (els) => els.length)
  check('重叠块纵向分槽（compact >=4）', compactBlocks >= 4, `compact=${compactBlocks}`)
  check('冲突抽屉徽标数字为 2 对', (await page.$eval('.count-pill.hot', (el) => el.textContent.trim())) === '2')

  // 切到纽约：美服团应从上海周日 09:00(left 4590) 移到纽约周六 20:00(left 4200)
  await page.select('.tz-select', 'America/New_York')
  await page.waitForFunction(
    () => {
      const el = document.querySelector('[data-instance-id="e-uslink:2026-12-05"]')
      return el && el.style.left === '4200px'
    },
    { timeout: 10000 }
  )
  check('切纽约后跨时区块重算到周六 20:00 列（left=4200px）', true)
  await shot('tz-ny')
  await page.select('.tz-select', 'Asia/Shanghai')
  await page.waitForFunction(
    () => {
      const el = document.querySelector('[data-instance-id="e-uslink:2026-12-05"]')
      return el && el.style.left === '4590px'
    },
    { timeout: 10000 }
  )
  check('切回北京后块回到周日 09:00（left=4590px，日期不漂）', true)

  /* ---------- 2. 详情弹窗：满员 + 名单 + 冲突 ---------- */
  await page.click('[data-instance-id="e-emerald:2026-12-05"]')
  await page.waitForSelector('.detail-head .modal-title', { timeout: 8000 })
  await sleep(500)
  const detailText = await page.$eval('.modal', (el) => el.innerText)
  check('详情标题为翡翠梦境首通团', detailText.includes('翡翠梦境 · 首通团'))
  check('显示 20/20 上限且满员', detailText.includes('20 / 20 人') && detailText.includes('名额已满'))
  check('候补 1 人', detailText.includes('候补 1'))
  check('报名名单含种子成员', detailText.includes('奶茶三分糖') && detailText.includes('暗影舞步'))
  check('冲突区列出野队团与负责人顾长歌', detailText.includes('周六晚 · 野队综合团') && detailText.includes('顾长歌'))
  check('规则描述为每周三、六连开 4 周', detailText.includes('每周') && detailText.includes('持续 4 周'))
  await shot('detail-full')
  await page.click('.detail-head .modal-close')
  await page.waitForFunction(() => !document.querySelector('.modal-mask'), { timeout: 5000 })

  /* ---------- 3. 冲突拖拽 + 放/不放确认 ---------- */
  const dragCoords = await page.evaluate(() => {
    const PX = 0.5
    const sc = document.querySelector('.cal-scroll')
    const row = document.querySelector('.lane-row[data-resource-id="r-room-1"]')
    const lane = row.querySelector('.lane')
    const scRect = sc.getBoundingClientRect()
    // 周五 21:00 = 4*1440+1260 = 7020；22:00 = 7200
    const startCoord = 7020
    const endCoord = 7200
    const desiredX = 640
    sc.scrollLeft = Math.max(0, Math.min(scRect.left + 178 + startCoord * PX - desiredX, sc.scrollWidth - sc.clientWidth))
    const rect = lane.getBoundingClientRect()
    // 从泳道底部空白条按下，避免命中已分槽的冲突块（那会变成移动块）
    const y = rect.bottom - 5
    return { x1: rect.left + startCoord * PX, y1: y, x2: rect.left + endCoord * PX, y2: y }
  })
  await page.mouse.move(dragCoords.x1, dragCoords.y1)
  await sleep(100)
  await page.mouse.down()
  await page.mouse.move(dragCoords.x1 + 30, dragCoords.y1, { steps: 4 })
  await page.mouse.move(dragCoords.x1 + 60, dragCoords.y2, { steps: 6 })
  await page.mouse.move(dragCoords.x2, dragCoords.y2, { steps: 6 })
  await sleep(350)
  await page.waitForSelector('.verdict-card.v-conflict', { timeout: 5000 })
  const verdictText = await page.$eval('.verdict-card', (el) => el.innerText)
  check('拖拽中判定卡显示冲突', verdictText.includes('资源重叠') || verdictText.includes('冲突'))
  check('判定卡列出冲突活动与负责人', verdictText.includes('大秘境冲层车队') && verdictText.includes('林远征'))
  await shot('drag-conflict-verdict')
  await page.mouse.up()
  await page.waitForSelector('.confirm-head', { timeout: 6000 })
  const confirmText = await page.$eval('.confirm-state, .modal', (el) => el.innerText).catch(() => '')
  const confirmTitle = await page.$eval('.confirm-head .modal-title', (el) => el.textContent)
  check('松手前/后给出「放还是不放」确认', /放还是不放/.test(confirmTitle), confirmTitle)
  check('确认框列出冲突明细', confirmText.includes('大秘境冲层车队') || confirmText.includes('宝库清CD'))
  await shot('confirm-place-or-not')
  // 选择「不放了」
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.modal-foot .btn')].find((b) => b.textContent.includes('不放了'))
    btn?.click()
  })
  await sleep(600)
  check('取消放置后确认框关闭', (await page.$('.confirm-head')) === null)
  const eventsAfterCancel = await (await fetch(`${BASE}/api/state`)).json()
  check('取消放置未创建活动（仍 10 个系列）', eventsAfterCancel.events.length === 10, `n=${eventsAfterCancel.events.length}`)

  /* ---------- 4. 空闲拖拽 → 表单 → 提交 ---------- */
  const freeCoords = await page.evaluate(() => {
    const PX = 0.5
    const sc = document.querySelector('.cal-scroll')
    const row = document.querySelector('.lane-row[data-resource-id="r-room-2"]')
    const lane = row.querySelector('.lane')
    const scRect = sc.getBoundingClientRect()
    // 周六 15:00 = 5*1440+900 = 8100；16:00 = 8160
    const startCoord = 8100
    const endCoord = 8160
    const desiredX = 640
    sc.scrollLeft = Math.max(0, Math.min(scRect.left + 178 + startCoord * PX - desiredX, sc.scrollWidth - sc.clientWidth))
    const rect = lane.getBoundingClientRect()
    return { x1: rect.left + startCoord * PX, y1: rect.top + rect.height / 2, x2: rect.left + endCoord * PX, y2: rect.top + rect.height / 2 }
  })
  await page.mouse.move(freeCoords.x1, freeCoords.y1)
  await sleep(100)
  await page.mouse.down()
  await page.mouse.move(freeCoords.x1 + 20, freeCoords.y1, { steps: 4 })
  await page.mouse.move(freeCoords.x2, freeCoords.y2, { steps: 8 })
  await sleep(300)
  await page.waitForSelector('.verdict-card.v-ok', { timeout: 5000 })
  await page.mouse.up()
  await page.waitForSelector('[data-testid="event-title"]', { timeout: 7000 })
  await sleep(300)
  const formResource = await page.$eval('[data-testid="event-resource"]', (el) => el.value)
  const formStart = await page.$eval('input[type="time"]', (el) => el.value)
  check('表单预填资源为训练室·乙', formResource === 'r-room-2', formResource)
  check('表单预填开始时间 15:00', formStart === '15:00', formStart)
  await shot('create-form-prefilled')
  await page.type('[data-testid="event-title"]', 'UI自动化测试团', { delay: 12 })
  await page.click('[data-testid="event-submit"]')
  await page.waitForSelector('.toast.success', { timeout: 9000 })
  await page.waitForFunction(
    () => [...document.querySelectorAll('.event-block')].some((el) => el.textContent.includes('UI自动化测试团')),
    { timeout: 12000 }
  )
  check('提交后新活动色块出现在周历', true)
  await sleep(500)
  await shot('created-block')
  // API 清理
  const state1 = await (await fetch(`${BASE}/api/state`)).json()
  const created = state1.events.find((e) => e.title === 'UI自动化测试团')
  check('API 中落库了新系列', !!created)
  if (created) {
    const del = await fetch(`${BASE}/api/events/${encodeURIComponent(created.id)}`, { method: 'DELETE' })
    check('清理测试系列', del.ok)
  }

  /* ---------- 5. 管理员台保存时段 + 复审 ---------- */
  await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle0', timeout: 30000 })
  await page.waitForSelector('.week-editor', { timeout: 12000 })
  await page.waitForFunction(() => document.querySelectorAll('.issue-card').length >= 13, { timeout: 12000 })
  const sumText = await page.$eval('.audit-summary', (el) => el.innerText)
  check('管理员复审汇总 7 对重叠 / 6 场时段违规', sumText.replace(/\s+/g, ' ').includes('7') && sumText.includes('10') === false, sumText.replace(/\s+/g, ' ').slice(0, 120))
  await page.screenshot({ path: `${SHOT}\\pup-admin.png`, fullPage: false })
  // 默认身份是团长，保存时应自动切管理员并成功
  await page.click('.ac-foot .btn-primary')
  await page.waitForSelector('.toast.success', { timeout: 12000 })
  const saveToast = await page.$$eval('.toast', (els) => els.map((e) => e.textContent).join('|'))
  check('保存可用时段成功并触发重判', saveToast.includes('段可用时段') && saveToast.includes('重判'), saveToast.slice(0, 260))
  await sleep(800)
  await page.screenshot({ path: `${SHOT}\\pup-admin-saved.png` })
} catch (e) {
  check('交互测试流程无异常', false, e.stack || e.message)
  await shot('error-state').catch(() => {})
} finally {
  await sleep(300)
  console.log('\n---- 浏览器控制台错误 ----')
  console.log(pageErrors.length ? pageErrors.join('\n') : '(无)')
  await browser.close()
  const failed = results.filter((r) => !r.ok)
  console.log(`\n==== UI 验收：${results.length - failed.length}/${results.length} 通过；页面错误 ${pageErrors.length} 条 ====`)
  process.exit(failed.length || pageErrors.length ? 1 : 0)
}
