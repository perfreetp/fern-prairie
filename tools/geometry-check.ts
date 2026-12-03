/**
 * 程序化几何核心的 Node 端不变量测试(不依赖浏览器/Babylon)。
 * 运行:npm run test:geom
 */
import assert from 'node:assert/strict';
import { sampleSpiral } from '../src/core/spiral';
import { parallelTransportFrames, len, dot, normalize } from '../src/core/math3d';
import { sampleSection, sectionRadius } from '../src/core/section';
import { buildBorderMesh, borderPitch } from '../src/core/border';
import { buildDrizzleMesh } from '../src/core/drizzle';
import { getTip } from '../src/core/catalog';
import { defaultParams } from '../src/core/defaults';
import type { MeshData } from '../src/core/types';

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

function assertFiniteMesh(m: MeshData): void {
  for (const v of [...m.positions, ...m.normals, ...m.uvs]) assert.ok(Number.isFinite(v));
  const vertCount = m.positions.length / 3;
  for (const idx of m.indices) assert.ok(idx >= 0 && idx < vertCount, '索引越界');
}

const base = defaultParams();

/* ---------------- 螺线路径 ---------------- */

test('螺线半径从内圈线性增长到外圈,圈数 = (外-内)/圈间距', () => {
  const path = sampleSpiral(72, 94, 11, 70);
  const r0 = Math.hypot(path.points[0].x, path.points[0].z);
  const rN = Math.hypot(path.points.at(-1)!.x, path.points.at(-1)!.z);
  assert.ok(Math.abs(r0 - 72) < 1e-9);
  assert.ok(Math.abs(rN - 94) < 1e-9);
  assert.ok(Math.abs(path.turns - 22 / 11) < 0.02);
  assert.ok(path.totalLength > 0);
  // 弧长单调递增
  for (let i = 1; i < path.s.length; i++) assert.ok(path.s[i] > path.s[i - 1]);
});

/* ---------------- 平行移动标架 ---------------- */

test('标架正交归一,且平面螺线的副法向 b 始终竖直向上', () => {
  const path = sampleSpiral(40, 80, 10, 70);
  const frames = parallelTransportFrames(path.points);
  for (const f of frames) {
    assert.ok(Math.abs(len(f.t) - 1) < 1e-9);
    assert.ok(Math.abs(len(f.n) - 1) < 1e-9);
    assert.ok(Math.abs(len(f.b) - 1) < 1e-9);
    assert.ok(Math.abs(dot(f.t, f.n)) < 1e-9);
    assert.ok(Math.abs(dot(f.n, f.b)) < 1e-9);
    assert.ok(Math.abs(f.b.x) < 1e-9 && Math.abs(f.b.z) < 1e-9 && Math.abs(f.b.y - 1) < 1e-9);
  }
});

/* ---------------- 齿形截面:齿深反映在轮廓上 ---------------- */

test('齿深 = 齿尖与齿谷的径向落差,调齿深轮廓振幅立即变化', () => {
  const tip = getTip('1M'); // 8 齿 open-star,三角波取满 ±1
  for (const depth of [0.5, 1.6, 3.2]) {
    const pts = sampleSection(tip.style, tip.baseRadius, depth, tip.teeth, 320);
    const rs = pts.map((q) => q.r);
    assert.ok(Math.abs(Math.max(...rs) - (tip.baseRadius + depth)) < 0.05);
    assert.ok(Math.abs(Math.min(...rs) - (tip.baseRadius - depth)) < 0.05);
  }
});

test('截面极值数量 = 齿数 ×2(齿尖与齿谷各 N 个)', () => {
  const tip = getTip('32'); // 12 齿 shell
  const samples = 480;
  let maxima = 0;
  const rAt = (k: number) => {
    const j = (k + samples) % samples;
    return sectionRadius(tip.style, tip.baseRadius, tip.depth, tip.teeth, (2 * Math.PI * j) / samples);
  };
  for (let j = 0; j < samples; j++) {
    if (rAt(j) > rAt(j - 1) && rAt(j) > rAt(j + 1)) maxima++;
  }
  assert.equal(maxima, tip.teeth);
});

test('样册切换带出对应齿数与默认齿深', () => {
  assert.deepEqual(
    PIPING_TIP_IDS().map((id) => {
      const t = getTip(id);
      return [t.teeth, t.depth];
    }),
    [
      [8, 1.6],
      [10, 2.2],
      [12, 1.2],
      [14, 2.8],
      [16, 0.9],
    ],
  );
});
function PIPING_TIP_IDS(): string[] {
  return ['1M', '2D', '32', '4B', '18'];
}

/* ---------------- 程序化核心①:旋转速度 → 齿距 ---------------- */

test('齿距与旋转速度成反比,且随半径增大而变疏', () => {
  const p = { ...base };
  const fast = borderPitch(80, { ...p, rotationSpeed: 8 });
  const slow = borderPitch(80, { ...p, rotationSpeed: 2 });
  assert.ok(Math.abs(fast / slow - 0.25) < 1e-9);
  const inner = borderPitch(72, p);
  const outer = borderPitch(94, p);
  assert.ok(outer > inner); // 外圈周长更长 → 同转速下齿更疏
});

/* ---------------- 程序化核心②:齿形截面扫掠 ---------------- */

test('花边网格数据完整、索引合法、法线单位化且朝外', () => {
  const res = buildBorderMesh(base, getTip(base.tipId), 70.5);
  assertFiniteMesh(res.mesh);
  const m = res.mesh;
  for (let i = 0; i < m.normals.length; i += 3) {
    const nl = Math.hypot(m.normals[i], m.normals[i + 1], m.normals[i + 2]);
    assert.ok(Math.abs(nl - 1) < 1e-6);
  }
  // 法线朝外:取中段某顶点,法线与(顶点-中心线方向)点积为正
  const ringSeg = Math.max(96, base.teeth * 12);
  const station = 100;
  const center = res.path.points[station];
  const vi = (station * ringSeg + 3) * 3;
  const radial = normalize({
    x: m.positions[vi] - center.x,
    y: m.positions[vi + 1] - center.y,
    z: m.positions[vi + 2] - center.z,
  });
  const n = { x: m.normals[vi], y: m.normals[vi + 1], z: m.normals[vi + 2] };
  assert.ok(dot(n, radial) > 0.6, '法线应朝外');
});

test('转速加倍,单位弧长内的齿数加倍(花边从疏到密)', () => {
  const y = 70.5;
  const slow = buildBorderMesh({ ...base, rotationSpeed: 2 }, getTip(base.tipId), y);
  const fast = buildBorderMesh({ ...base, rotationSpeed: 8 }, getTip(base.tipId), y);
  assert.ok(Math.abs(fast.totalSpin / slow.totalSpin - 4) < 1e-9);
});

test('旋转速度改变时,同一采样环的顶点真实变化(弧长驱动自旋,非极角重排)', () => {
  const tip = getTip(base.tipId);
  const ringSeg = Math.max(96, tip.teeth * 12);
  const a = buildBorderMesh({ ...base, rotationSpeed: 3 }, tip, 70.5);
  const b = buildBorderMesh({ ...base, rotationSpeed: 9 }, tip, 70.5);
  // 路径完全相同,仅转速不同
  assert.equal(a.path.points.length, b.path.points.length);
  // 中段环(避开首环)必须出现明显位移
  const station = 60;
  let moved = 0;
  for (let j = 0; j < ringSeg; j++) {
    const i = (station * ringSeg + j) * 3;
    if (Math.hypot(
      b.mesh.positions[i] - a.mesh.positions[i],
      b.mesh.positions[i + 1] - a.mesh.positions[i + 1],
      b.mesh.positions[i + 2] - a.mesh.positions[i + 2],
    ) > 0.05) moved++;
  }
  assert.ok(moved > ringSeg * 0.5, `中段环应有过半顶点位移,实际 ${moved}/${ringSeg}`);
});

/* ---------------- 接缝错开半个齿距 ---------------- */

test('接缝错位开启后,第二圈起截面相位整体偏移半齿距', () => {
  const tip = getTip(base.tipId);
  const off = buildBorderMesh({ ...base, seamHalfOffset: false }, tip, 70.5);
  const on = buildBorderMesh({ ...base, seamHalfOffset: true }, tip, 70.5);
  // 找一个位于第二圈(theta > 2π)的采样站
  const station = off.path.theta.findIndex((t) => t > 2.4 * Math.PI);
  assert.ok(station > 0);
  const ringSeg = Math.max(96, tip.teeth * 12);
  let diffCount = 0;
  for (let j = 0; j < ringSeg; j++) {
    const i = (station * ringSeg + j) * 3;
    if (Math.hypot(on.mesh.positions[i] - off.mesh.positions[i],
      on.mesh.positions[i + 1] - off.mesh.positions[i + 1],
      on.mesh.positions[i + 2] - off.mesh.positions[i + 2]) > 1e-6) {
      diffCount++;
    }
  }
  assert.ok(diffCount > ringSeg * 0.9, '第二圈截面应几乎全部因相位偏移而不同');
  // 第一圈两者必须完全一致(错位从接缝后才开始)
  const i0 = 5 * ringSeg * 3;
  assert.ok(Math.abs(on.mesh.positions[i0] - off.mesh.positions[i0]) < 1e-9);
});

/* ---------------- 程序化核心③:淋面粗细随半径渐变 ---------------- */

test('淋面首环半径 = 中心端粗细,末环半径 = 外端粗细(随半径渐变)', () => {
  const p = { ...base };
  const res = buildDrizzleMesh(p, 73);
  assertFiniteMesh(res.mesh);
  const ringSeg = 24;
  const center0 = res.path.points[0];
  const lastStation = res.path.points.length - 1;
  const centerN = res.path.points[lastStation];

  const ringRadius = (station: number, center: { x: number; y: number; z: number }): number => {
    let max = 0;
    for (let j = 0; j < ringSeg; j++) {
      const i = (station * ringSeg + j) * 3;
      max = Math.max(
        max,
        Math.hypot(
          res.mesh.positions[i] - center.x,
          res.mesh.positions[i + 1] - center.y,
          res.mesh.positions[i + 2] - center.z,
        ),
      );
    }
    return max;
  };
  assert.ok(Math.abs(ringRadius(0, center0) - p.drizzleRadiusInner) < 0.02);
  assert.ok(Math.abs(ringRadius(lastStation, centerN) - p.drizzleRadiusOuter) < 0.02);
});

test('淋面从中心往外绕:首站在内圈、末站在外圈', () => {
  const res = buildDrizzleMesh(base, 73);
  const r0 = Math.hypot(res.path.points[0].x, res.path.points[0].z);
  const rN = Math.hypot(res.path.points.at(-1)!.x, res.path.points.at(-1)!.z);
  assert.ok(Math.abs(r0 - base.drizzleInnerRadius) < 1e-9);
  assert.ok(Math.abs(rN - base.drizzleOuterRadius) < 1e-9);
});

/* ---------------- 端盖封闭性 ---------------- */

test('扫掠网格端盖封闭:唯一顶点包含两个中心点(顶点数 = 环数×段数+2)', () => {
  const res = buildDrizzleMesh(base, 73);
  const expected = res.path.points.length * 24 + 2;
  assert.equal(res.mesh.positions.length / 3, expected);
});

console.log(`\n${passed} 项几何核心测试全部通过 ✅`);
