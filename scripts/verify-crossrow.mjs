/** 验证「上下拖换资源」：r-room-2 起拖，垂直移到 r-booster-3，松手表单应预填 r-booster-3 */
import puppeteer from 'puppeteer-core'

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--window-size=1680,1050']
})
const page = await browser.newPage()
await page.setViewport({ width: 1680, height: 1050 })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

await page.goto('http://127.0.0.1:8791/calendar', { waitUntil: 'networkidle0' })
await page.waitForSelector('.event-block')
await new Promise((r) => setTimeout(r, 800))

const pts = await page.evaluate(() => {
  const PX = 0.5
  const sc = document.querySelector('.cal-scroll')
  const laneOf = (rid) => document.querySelector(`.lane-row[data-resource-id="${rid}"] .lane`)
  const coord = 8100 // 周六 15:00
  const scRect = sc.getBoundingClientRect()
  sc.scrollLeft = Math.max(0, Math.min(scRect.left + 178 + coord * PX - 640, sc.scrollWidth - sc.clientWidth))
  const r2 = laneOf('r-room-2').getBoundingClientRect()
  const r3 = laneOf('r-booster-3').getBoundingClientRect()
  const x = r2.left + coord * PX
  return { x, yStart: r2.top + r2.height / 2, yEnd: r3.top + r3.height / 2 }
})
console.log('points', JSON.stringify(pts))

await page.mouse.move(pts.x, pts.yStart)
await new Promise((r) => setTimeout(r, 150))
await page.mouse.down()
// 垂直向下跨 5 行，分步移动
const steps = 12
for (let i = 1; i <= steps; i++) {
  const y = pts.yStart + ((pts.yEnd - pts.yStart) * i) / steps
  await page.mouse.move(pts.x, y, { steps: 2 })
  await new Promise((r) => setTimeout(r, 40))
}
await new Promise((r) => setTimeout(r, 400))

const during = await page.evaluate(() => {
  const ghost = document.querySelector('.drag-ghost')
  const ghostRow = ghost?.closest('.lane-row')?.getAttribute('data-resource-id')
  const card = document.querySelector('.verdict-card')?.innerText || ''
  return {
    ghostRow,
    verdictClass: document.querySelector('.verdict-card')?.className || null,
    cardHasBooster: card.includes('风语者'),
    cardSnippet: card.slice(0, 80)
  }
})
console.log('during drag:', JSON.stringify(during, null, 1))
await page.screenshot({ path: 'D:\\ccfb\\runs\\46902\\workspace\\.ui-check\\crossrow.png' })

await page.mouse.up()
await page.waitForSelector('[data-testid="event-title"]', { timeout: 7000 })
const formResource = await page.$eval('[data-testid="event-resource"]', (el) => el.value)
const formTz = await page.$eval('.time-row .tz-field select', (el) => el.value).catch(() => 'n/a')
console.log('form resource =', formResource, '| tz =', formTz)
await page.screenshot({ path: 'D:\\ccfb\\runs\\46902\\workspace\\.ui-check\\crossrow-form.png' })

const ok = during.ghostRow === 'r-booster-3' && during.cardHasBooster && formResource === 'r-booster-3' && errors.length === 0
console.log(ok ? 'CROSS-ROW PASS' : 'CROSS-ROW FAIL')
// 关闭表单，不保存
await page.click('.modal-foot .btn')
await browser.close()
process.exit(ok ? 0 : 1)
