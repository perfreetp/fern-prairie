/**
 * 端到端冒烟测试：对运行中的 8791 服务走完整业务链路。
 * 运行：node scripts/smoke-api.mjs
 * 结束时会重置演示数据，恢复干净种子。
 */
const BASE = 'http://127.0.0.1:8791/api'
let pass = 0
let fail = 0
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  PASS  ${name}`) }
  else { fail++; console.log(`  FAIL  ${name}  ${extra}`) }
}
async function call(path, opts = {}) {
  const res = await fetch(BASE + path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined
  })
  const data = await res.json().catch(() => ({}))
  return { status: res.status, data }
}

// 等待服务
for (let i = 0; i < 30; i++) {
  try {
    const h = await fetch(BASE + '/health')
    if (h.ok) break
  } catch {}
  await new Promise((r) => setTimeout(r, 400))
}

console.log('\n[1] 基础状态')
let r = await call('/state')
check('state 200', r.status === 200, JSON.stringify(r.data).slice(0, 200))
check('6 个用户', r.data.users?.length === 6, `got ${r.data.users?.length}`)
check('7 个资源行', r.data.resources?.length === 7, `got ${r.data.resources?.length}`)
check('10 个系列', r.data.events?.length === 10, `got ${r.data.events?.length}`)
check('可用时段已播种', r.data.availability?.length >= 10, `got ${r.data.availability?.length}`)

console.log('\n[2] 周实例展开 + 跨时区')
r = await call('/instances?from=2026-11-30&to=2026-12-06&tz=Asia/Shanghai')
check('上海周返回实例', r.status === 200 && r.data.instances.length >= 11, `n=${r.data.instances?.length}`)
const us = r.data.instances.find((i) => i.eventId === 'e-uslink')
check('美服团在上海视图落在 12-06 09:00 UTC+8', us && us.startEpoch === Date.parse('2026-12-06T01:00:00.000Z'),
  us ? us.startUtc : 'missing')

r = await call('/instances?from=2026-11-30&to=2026-12-06&tz=America/New_York')
const usNy = r.data.instances.find((i) => i.eventId === 'e-uslink')
check('纽约视图同一实例 epoch 不变', usNy && usNy.startEpoch === Date.parse('2026-12-06T01:00:00.000Z'))
// 用共享核心验证纽约墙钟坐标：周六(dayIndex=5) 20:00 => coord 5*1440+1200 = 8400
const core = await import('../shared/schedule-core.js')
const coordNy = core.epochToCoord(usNy.startEpoch, '2026-11-30', 'America/New_York')
check('纽约坐标 = 周六 20:00 (8400)', Math.abs(coordNy - 8400) < 1, `coord=${coordNy}`)
const coordSh = core.epochToCoord(us.startEpoch, '2026-11-30', 'Asia/Shanghai')
check('上海坐标 = 周日 09:00 (9*1440+540=13500)', Math.abs(coordSh - 13500) < 1, `coord=${coordSh}`)

console.log('\n[3] 冲突复审')
r = await call('/audit?weeks=8')
check('audit 200', r.status === 200)
check('至少 2 对资源重叠', r.data.overlapPairs?.length >= 2, `pairs=${r.data.overlapPairs?.length}`)
const room1Pair = r.data.overlapPairs.find((p) => [p.a.eventId, p.b.eventId].includes('e-mplus'))
check('周五训练室甲重叠对包含冲层车队', !!room1Pair)
const voicePair = r.data.overlapPairs.find((p) => [p.a.eventId, p.b.eventId].includes('e-satwild'))
check('周六语音一团重叠对包含野队团', !!voicePair)
const availIssue = r.data.availabilityIssues.find((i) => i.instance.eventId === 'e-tank')
check('阿盾周六晚时段违规被列出', !!availIssue, JSON.stringify(r.data.availabilityIssues?.map((i) => i.instance.eventId)))

console.log('\n[4] 新建冲突活动（单场）')
r = await call('/events', {
  method: 'POST',
  body: {
    title: '冒烟测试·冲突场', description: 'smoke', resourceId: 'r-room-1', ownerId: 'u-leader-1',
    capacity: 10, color: '#ffffff', ruleTz: 'Asia/Shanghai', weekdays: [5],
    startMin: 21 * 60 + 15, durationMin: 45, repeatMode: 'none',
    endType: 'count', endValue: '1', firstDate: '2026-12-04', actor: 'u-leader-1'
  }
})
check('创建返回 201', r.status === 201, JSON.stringify(r.data))
const smokeId = r.data.id
r = await call('/audit?weeks=8')
const smokePair = r.data.overlapPairs.find((p) => [p.a.id, p.b.id].some((id) => id.startsWith(smokeId + ':')))
check('新活动进入审计重叠对', !!smokePair)

console.log('\n[5] 单实例取消 / 恢复（不影响规则）')
r = await call('/instances/e-emerald/2026-12-23/cancel', { method: 'POST', body: { cancelled: true, actor: 'u-leader-1' } })
check('取消 12-23 实例', r.status === 200 && r.data.cancelled === true)
r = await call('/instances?from=2026-12-21&to=2026-12-27&tz=Asia/Shanghai')
const cancelled = r.data.instances.find((i) => i.eventId === 'e-emerald' && i.instanceKey === '2026-12-23')
check('展开结果中该实例 status=cancelled', cancelled?.status === 'cancelled', cancelled?.status)
const ruleStill = (await call('/state')).data.events.find((e) => e.id === 'e-emerald')
check('系列规则仍在且仍是 4 周', ruleStill?.end_value === '4' && ruleStill.weekdays === '[3,6]')
r = await call('/instances/e-emerald/2026-12-23/cancel', { method: 'POST', body: { cancelled: false } })
check('恢复实例', r.status === 200)
r = await call('/instances?from=2026-12-21&to=2026-12-27&tz=Asia/Shanghai')
const restored = r.data.instances.find((i) => i.eventId === 'e-emerald' && i.instanceKey === '2026-12-23')
check('恢复后 status=normal', restored?.status === 'normal', restored?.status)

console.log('\n[6] 单实例拖动改期/换资源')
r = await call('/instances/e-mplus/2026-12-04', {
  method: 'PUT',
  body: { startUtc: '2026-12-04T13:30:00.000Z', endUtc: '2026-12-04T15:00:00.000Z', resourceId: 'r-room-2', actor: 'u-leader-1' }
})
check('移动实例 200', r.status === 200, JSON.stringify(r.data))
r = await call('/instances?from=2026-11-30&to=2026-12-06&tz=Asia/Shanghai')
const moved = r.data.instances.find((i) => i.eventId === 'e-mplus' && i.instanceKey === '2026-12-04')
check('实例资源变为 r-room-2 且 status=rescheduled', moved?.resourceId === 'r-room-2' && moved?.status === 'rescheduled',
  `${moved?.resourceId}/${moved?.status}`)

console.log('\n[7] 报名与满员候补')
r = await call('/signups', {
  method: 'POST',
  body: { eventId: 'e-sun速通', instanceKey: '2026-12-06', memberName: '冒烟测试员', memberRole: 'dps' }
})
check('报名成功 201', r.status === 201 && r.data.status === 'signed', JSON.stringify(r.data))
r = await call('/instances?from=2026-12-06&to=2026-12-06&tz=Asia/Shanghai')
const sun = r.data.instances.find((i) => i.eventId === 'e-sun速通')
const su = sun?.signups.find((s) => s.memberName === '冒烟测试员')
check('名单中出现新成员', !!su)
if (su) {
  const d = await call('/signups/' + su.id, { method: 'DELETE' })
  check('移除报名 200', d.status === 200)
}
r = await call('/signups', {
  method: 'POST',
  body: { eventId: 'e-emerald', instanceKey: '2026-12-05', memberName: '候补冒烟', memberRole: 'tank' }
})
check('满员场报名自动转候补', r.status === 201 && r.data.status === 'waitlist' && r.data.signedCount === 20, JSON.stringify(r.data))

console.log('\n[8] 管理员调整可用时段 -> 复审变化')
const windows = [
  { weekday: 2, startMin: 1200, endMin: 1410 },
  { weekday: 4, startMin: 1200, endMin: 1410 },
  { weekday: 6, startMin: 600, endMin: 1440 } // 周六扩展到 24:00，覆盖阿盾 20:00-22:00
]
r = await call('/availability/u-booster-2', { method: 'PUT', body: { windows, actor: 'u-admin' } })
check('保存时段 200 且返回复审', r.status === 200 && !!r.data.audit, JSON.stringify(r.data).slice(0, 160))
const stillIssue = r.data.audit.availabilityIssues.find((i) => i.instance.eventId === 'e-tank')
check('扩展周六时段后 e-tank 违规消失', !stillIssue, JSON.stringify(r.data.audit.availabilityIssues?.map((i) => i.instance.eventId)))

console.log('\n[9] 删除测试系列 + 重置演示数据')
r = await call('/events/' + encodeURIComponent(smokeId), { method: 'DELETE' })
check('删除冒烟系列', r.status === 200)
r = await call('/seed/reset', { method: 'POST' })
check('重置 200', r.status === 200 && r.data.ok === true)
r = await call('/state')
check('重置后恢复 10 系列', r.data.events?.length === 10, `n=${r.data.events?.length}`)
check('重置后用户 6 个', r.data.users?.length === 6)
r = await call('/audit?weeks=8')
check('重置后阿盾违规重新出现', !!r.data.availabilityIssues.find((i) => i.instance.eventId === 'e-tank'))

console.log(`\n==== 结果：${pass} 通过 / ${fail} 失败 ====`)
process.exit(fail ? 1 : 0)
