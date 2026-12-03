// 种子数据：装备库 + 演示搭配单。重复执行安全（INSERT OR IGNORE）。
import { db, saveVersion, recordEvent } from './db.js';

const EQUIPMENT = [
  // 帐篷 tent
  ['TNT-201', '云脊 2 人三季帐', 'tent', '山舍', 2200, 129900, 2, 3, 6, '#4f7f5b'],
  ['TNT-202', '云脊 3 人三季帐', 'tent', '山舍', 2600, 159900, 3, 3, 4, '#4f7f5b'],
  ['TNT-310', '雪线 2 人四季帐', 'tent', '北岭', 3100, 219900, 2, 4, 3, '#5b7f9e'],
  ['TNT-410', '轻羽 1 人超轻帐', 'tent', '岚客', 980, 189900, 1, 3, 5, '#8a9a5b'],
  ['TNT-520', '家庭 6 人基地帐', 'tent', '山舍', 6800, 259900, 6, 3, 2, '#7a6f9b'],
  // 睡袋 sleeping_bag
  ['SLP-101', '木棉 0℃ 羽绒睡袋', 'sleeping_bag', '北岭', 1050, 109900, 1, 3, 12, '#b08850'],
  ['SLP-102', '木棉 -10℃ 羽绒睡袋', 'sleeping_bag', '北岭', 1380, 149900, 1, 4, 8, '#b08850'],
  ['SLP-210', '苔原 5℃ 棉睡袋', 'sleeping_bag', '岚客', 1500, 49900, 1, 2, 15, '#a0635f'],
  ['SLP-310', '星野 10℃ 信封睡袋', 'sleeping_bag', '岚客', 900, 32900, 1, 1, 20, '#c08a3e'],
  ['SLP-410', '极地 -25℃  expedition 睡袋', 'sleeping_bag', '北岭', 1950, 269900, 1, 4, 3, '#8f5f7a'],
  // 天幕 tarp
  ['TRP-101', '菱形 3×3 涂银天幕', 'tarp', '山舍', 680, 25900, 4, 3, 10, '#5f8f7a'],
  ['TRP-201', '蝶形 4×4 黑胶天幕', 'tarp', '岚客', 1100, 45900, 6, 3, 7, '#6f7f4f'],
  ['TRP-301', '超轻 15D 硅油天幕', 'tarp', '北岭', 420, 59900, 2, 3, 6, '#4f8f8f'],
  ['TRP-401', '隧道式车尾天幕', 'tarp', '山舍', 2300, 89900, 5, 3, 3, '#7a8f5f'],
  // 炉具 stove
  ['STV-101', '蜂鸟一体式气炉', 'stove', '岚客', 280, 19900, 2, 3, 14, '#9e6f5b'],
  ['STV-201', '分体式高山气炉', 'stove', '北岭', 460, 35900, 3, 4, 9, '#9e6f5b'],
  ['STV-301', '柴火炉（折叠钛）', 'stove', '山舍', 890, 65900, 2, 4, 5, '#8f7a5b'],
  ['STV-401', '卡式双头炉', 'stove', '岚客', 2100, 49900, 5, 2, 6, '#a07f4f'],
  ['STV-501', '酒精炉套装', 'stove', '北岭', 320, 15900, 1, 3, 11, '#7f8f6f'],
];

export function seed() {
  const count = db.prepare('SELECT COUNT(*) AS c FROM equipment').get().c;
  if (count > 0) return false;

  const ins = db.prepare(`INSERT INTO equipment
    (sku, name, category, brand, weight_g, price_cents, capacity, season_level, stock, color)
    VALUES (?,?,?,?,?,?,?,?,?,?)`);
  for (const e of EQUIPMENT) ins.run(...e);

  // 演示搭配单
  const mkPlan = db.prepare(`INSERT INTO plans
    (code, title, stylist, status, capacity, season_level, weight_limit_g, budget_limit_cents, version)
    VALUES (?,?,?,?,?,?,?,?,?)`);
  const mkItem = db.prepare('INSERT INTO plan_items (plan_id, equipment_id, qty, note) VALUES (?,?,?,?)');
  const eq = sku => db.prepare('SELECT id FROM equipment WHERE sku = ?').get(sku).id;

  // 单 1：待审核
  mkPlan.run('PL-2026-0001', '周末双人三季轻徒步', '林小满', 'pending', 2, 3, 8000, 400000, 1);
  mkItem.run(1, eq('TNT-201'), 1, '主帐');
  mkItem.run(1, eq('SLP-101'), 2, '情侣款');
  mkItem.run(1, eq('TRP-301'), 1, '');
  mkItem.run(1, eq('STV-101'), 1, '');
  saveVersion(1, '林小满', '首次提交');
  recordEvent(1, 1, 'create', '林小满', '创建搭配单');
  recordEvent(1, 1, 'submit', '林小满', '提交审核');

  // 单 2：已退回（含逐项退回原因）
  mkPlan.run('PL-2026-0002', '四人家庭露营·秋', '林小满', 'returned', 4, 3, 15000, 500000, 1);
  mkItem.run(2, eq('TNT-520'), 1, '');
  mkItem.run(2, eq('SLP-210'), 4, '');
  mkItem.run(2, eq('TRP-201'), 1, '');
  mkItem.run(2, eq('STV-401'), 1, '');
  db.prepare(`UPDATE plan_items SET item_status='returned', return_reason=? WHERE plan_id=2 AND equipment_id=?`)
    .run('家庭帐 6.8kg 超出本单重量占比预算，建议拆为两顶 3 人帐', eq('TNT-520'));
  db.prepare(`UPDATE plan_items SET item_status='returned', return_reason=? WHERE plan_id=2 AND equipment_id=?`)
    .run('卡式炉气罐门店库存不足，换分体气炉', eq('STV-401'));
  saveVersion(2, '林小满', '首次提交');
  recordEvent(2, 1, 'create', '林小满', '创建搭配单');
  recordEvent(2, 1, 'submit', '林小满', '提交审核');
  recordEvent(2, 1, 'return', '周砚', '逐项退回 2 件装备');

  // 单 3：草稿
  mkPlan.run('PL-2026-0003', '冬季雪山两日·重装', '阿澈', 'draft', 2, 4, 14000, 800000, 1);
  mkItem.run(3, eq('TNT-310'), 1, '');
  mkItem.run(3, eq('SLP-410'), 2, '');
  mkItem.run(3, eq('STV-201'), 1, '');
  saveVersion(3, '阿澈', '草稿');
  recordEvent(3, 1, 'create', '阿澈', '创建搭配单');

  return true;
}

// 直接执行：node src/seed.js
if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}`) {
  const done = seed();
  console.log(done ? '✔ 种子数据已写入' : '• 已有数据，跳过种子写入');
}
