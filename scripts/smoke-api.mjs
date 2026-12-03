/**
 * CampFit 接口全流程冒烟测试（零依赖，Node 18+ 全局 fetch）。
 *
 * 覆盖：
 *  1. 健康检查 / 装备库与跨单占用
 *  2. 种子单据合计与超限数据（PL-2026-0002 双超限 + 逐项退回留档）
 *  3. 退回校验：逐项退回缺原因 → 400；整单退回缺原因 → 400
 *  4. 店长逐项退回 PL-2026-0001（天幕行）→ returned
 *  5. 搭配师改版 PL-2026-0002（减数量 / 换轻量炉具 / 移除大帐）→ 保存 → 重提 v2
 *  6. v1/v2 快照与 diff（新增/移除/数量变化）
 *  7. 店长整单通过 v2 → approved；已通过单编辑被锁 409
 *  8. 新建搭配单 + 加入装备 + 提交的最小闭环
 *
 * 用法：node scripts/smoke-api.mjs [baseUrl]
 *   默认 http://127.0.0.1:4180 ；脚本开头会调用 /api/reset-demo 重置种子。
 */
const BASE = process.argv[2] || process.env.BASE || 'http://127.0.0.1:4180';

let passed = 0;
const failures = [];
function ok(cond, msg) {
  if (!cond) { failures.push(msg); console.error('❌ FAIL:', msg); }
  else { passed += 1; console.log('✅', msg); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(path, opts = {}) {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}
const post = (p, body) => api(p, { method: 'POST', body: JSON.stringify(body || {}) });
const put = (p, body) => api(p, { method: 'PUT', body: JSON.stringify(body || {}) });

async function waitReady() {
  for (let i = 0; i < 40; i++) {
    try { const h = await fetch(`${BASE}/api/health`); if (h.ok) return; } catch { /* 等待 */ }
    await sleep(500);
  }
  throw new Error(`服务未就绪：${BASE}`);
}

async function main() {
  await waitReady();
  await post('/api/reset-demo');
  console.log('— 已重置为初始演示数据 —\n');

  // 1. 健康检查 + 装备库 + 占用
  const health = await api('/api/health');
  ok(health.status === 200 && health.json.ok, 'GET /api/health 正常');

  const eq = await api('/api/equipment');
  ok(eq.status === 200 && eq.json.length === 19, `装备库 19 件（实际 ${eq.json?.length}）`);
  const bySku = Object.fromEntries(eq.json.map((e) => [e.sku, e]));
  const occupied = eq.json.filter((e) => e.occupied_by.length > 0);
  ok(occupied.length >= 3, `存在跨单占用提示的装备（${occupied.length} 件）`);
  // 占用口径：被「待审核 / 已通过」单引用；PL-0001 待审核引用了木棉睡袋
  const bag101 = bySku['SLP-101'];
  ok(bag101.occupied_by.some((o) => o.code === 'PL-2026-0001'), '木棉 0℃ 睡袋被待审核 PL-2026-0001 占用');
  // PL-0002 为已退回态，其装备不计入当前占用（改版中）
  const tarp201 = bySku['TRP-201'];
  ok(!tarp201.occupied_by.some((o) => o.code === 'PL-2026-0002'), '已退回单 PL-2026-0002 的引用不计入占用');

  // 2. 种子单据合计
  const plans = await api('/api/plans');
  const p1 = plans.json.find((p) => p.code === 'PL-2026-0001');
  const p2 = plans.json.find((p) => p.code === 'PL-2026-0002');
  const p3 = plans.json.find((p) => p.code === 'PL-2026-0003');
  ok(!!p1 && p1.status === 'pending' && p1.version === 1, 'PL-2026-0001 待审核 v1');
  ok(!!p2 && p2.status === 'returned', 'PL-2026-0002 已退回（种子）');
  ok(!!p3 && p3.status === 'draft', 'PL-2026-0003 草稿（种子）');
  ok(p2.total_weight_g === 16000 && p2.weight_limit_g === 15000,
    `PL-0002 重量 16.00kg > 15.00kg（实际 ${p2.total_weight_g}）`);
  ok(p2.total_price_cents === 555300 && p2.budget_limit_cents === 500000,
    `PL-0002 预算 ¥5,553 > ¥5,000（实际 ${p2.total_price_cents}）`);

  const d2 = await api('/api/plans/' + p2.id);
  const returnedItems = d2.json.items.filter((i) => i.item_status === 'returned');
  ok(returnedItems.length === 2 && returnedItems.every((i) => i.return_reason),
    'PL-0002 有 2 个逐项退回项且原因留档');

  // 3. 校验：缺原因必须 400
  const badItem = await post(`/api/plans/${p1.id}/return`, { actor: '周砚', items: [{ equipment_id: bySku['TRP-301'].id, reason: '' }] });
  ok(badItem.status === 400, '逐项退回缺原因 → 400');
  const badAll = await post(`/api/plans/${p1.id}/return`, { actor: '周砚' });
  ok(badAll.status === 400, '整单退回缺原因 → 400');

  // 4. 店长逐项退回 PL-0001 的超预算天幕 + 炉具（累计越线行）
  const ret1 = await post(`/api/plans/${p1.id}/return`, {
    actor: '周砚',
    items: [
      { equipment_id: bySku['TRP-301'].id, reason: '硅油天幕金额推高预算，请移除或换更轻量方案。' },
      { equipment_id: bySku['STV-101'].id, reason: '与已有炉具定位重复，本单暂不需要。' },
    ],
  });
  ok(ret1.status === 200 && ret1.json.status === 'returned', 'PL-0001 逐项退回成功 → returned');
  ok(ret1.json.items.filter((i) => i.item_status === 'returned').length === 2, 'PL-0001 两个退回项落库');

  // 待审核队列此刻只剩 0 张（0001 退回、0002 退回、0003 草稿）
  const queueAfterReturn = await api('/api/plans?status=pending');
  ok(Array.isArray(queueAfterReturn.json) && queueAfterReturn.json.length === 0, '审核队列清空（演示空态）');

  // 5. 搭配师改版 PL-0002：大帐移除、睡袋 4→2、卡式炉换蜂鸟气炉、保留天幕
  const revisedItems = [
    { equipment_id: bySku['SLP-210'].id, qty: 2 },
    { equipment_id: bySku['TRP-201'].id, qty: 1 },
    { equipment_id: bySku['STV-101'].id, qty: 1 },
  ];
  const put2 = await put(`/api/plans/${p2.id}`, {
    actor: '林小满',
    title: '四人家庭露营·秋（改版）',
    capacity: 4, season_level: 3, weight_limit_g: 15000, budget_limit_cents: 500000,
    items: revisedItems,
  });
  ok(put2.status === 200 && put2.json.status === 'draft', '改版保存后 PL-0002 回到草稿态');
  ok(put2.json.total_weight_g === 4380 && put2.json.total_price_cents === 165600,
    `改版后合计 4.38kg / ¥1,656（实际 ${put2.json.total_weight_g}g / ${put2.json.total_price_cents}分）`);

  const sub2 = await post(`/api/plans/${p2.id}/submit`, { actor: '林小满' });
  ok(sub2.status === 200 && sub2.json.status === 'pending' && sub2.json.version === 2,
    `改版重提 → 待审核 v2（实际 v${sub2.json?.version}）`);

  // 6. 版本快照与 diff
  const versions = await api(`/api/plans/${p2.id}/versions`);
  ok(versions.json.length === 2, `PL-0002 留有 v1/v2 两个版本（${versions.json.length}）`);
  const v2 = await api(`/api/plans/${p2.id}/versions/2`);
  ok(v2.status === 200 && !!v2.json.diff, 'v2 快照返回与 v1 的 diff');
  const d = v2.json.diff;
  ok(d.added.some((i) => i.sku === 'STV-101'), 'diff 标记新增 STV-101');
  ok(d.removed.some((i) => i.sku === 'TNT-520') && d.removed.some((i) => i.sku === 'STV-401'), 'diff 标记移除 TNT-520 / STV-401');
  ok(d.qty_changed.some((i) => i.sku === 'SLP-210' && i.prev_qty === 4 && i.qty === 2), 'diff 标记 SLP-210 数量 4→2');
  ok(v2.json.changed_by === '林小满', 'v2 记录改动人为林小满');

  const events = await api(`/api/plans/${p2.id}/events`);
  const actions = events.json.map((e) => e.action);
  ok(actions.includes('submit') && actions.includes('return') && actions.includes('resubmit'),
    `时间线含 提交/退回/重提（${actions.join(',')}）`);

  // 7. 店长整单通过 v2；通过后锁定编辑
  const appr2 = await post(`/api/plans/${p2.id}/approve`, { actor: '周砚' });
  ok(appr2.status === 200 && appr2.json.status === 'approved' && appr2.json.version === 2, 'PL-0002 v2 整单通过 → approved');
  const locked = await put(`/api/plans/${p2.id}`, { actor: '林小满', items: [] });
  ok(locked.status === 409, '已通过单据编辑被锁（409）');
  const reApprove = await post(`/api/plans/${p2.id}/approve`, { actor: '周砚' });
  ok(reApprove.status === 409, '已通过单据不可重复通过（409）');

  // 8. 新建单最小闭环
  const created = await post('/api/plans', { title: '冒烟测试新单', stylist: '林小满', capacity: 2, season_level: 3, weight_limit_g: 8000, budget_limit_cents: 400000 });
  ok(created.status === 201 && created.json.version === 1, '新建搭配单返回 201 / v1');
  const np = created.json;
  const add = await put(`/api/plans/${np.id}`, {
    actor: '林小满',
    items: [
      { equipment_id: bySku['TNT-201'].id, qty: 1 },
      { equipment_id: bySku['SLP-101'].id, qty: 2 },
    ],
  });
  ok(add.status === 200 && add.json.item_count === undefined && add.json.items.length === 2, '新单加入 2 行装备');
  const subNew = await post(`/api/plans/${np.id}/submit`, { actor: '林小满' });
  ok(subNew.status === 200 && subNew.json.status === 'pending', '新单提交 → 待审核');

  // 重置回干净种子，便于 UI 验证 / 演示
  await post('/api/reset-demo');
  console.log('\n— 已重置回初始演示数据 —');

  console.log(`\n===== 冒烟结果：${passed} 项通过，${failures.length} 项失败 =====`);
  if (failures.length) { console.error('失败：\n - ' + failures.join('\n - ')); process.exit(1); }
  console.log('🎉 API 全流程冒烟测试全部通过');
}

main().catch((e) => { console.error('冒烟测试异常：', e); process.exit(1); });
