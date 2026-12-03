import { add, cross, normalize, scale, sub } from './math3d';
import type { Frame, MeshData, Vec3 } from './types';

export interface SweepOptions {
  /** 每个截面环的顶点数 */
  ringSegments: number;
  /** 截面第 j 个顶点在标架 (n,b) 平面上的偏移与半径;返回 {dn, db} */
  ringAt: (frame: Frame, station: number, j: number) => { dn: number; db: number };
  /** 端盖是否封闭 */
  capped?: boolean;
  /** 沿路径方向的 UV 缩放(每 mm 映射的 uv 单位) */
  uvScale?: number;
}

/** 面积加权法线,末端自然封闭(端盖顶点法线取三角形法线均值) */
function computeNormals(positions: number[], indices: number[]): number[] {
  const normals = new Array<number>(positions.length).fill(0);
  for (let k = 0; k < indices.length; k += 3) {
    const ia = indices[k] * 3;
    const ib = indices[k + 1] * 3;
    const ic = indices[k + 2] * 3;
    const a: Vec3 = { x: positions[ia], y: positions[ia + 1], z: positions[ia + 2] };
    const b: Vec3 = { x: positions[ib], y: positions[ib + 1], z: positions[ib + 2] };
    const c: Vec3 = { x: positions[ic], y: positions[ic + 1], z: positions[ic + 2] };
    const fn = cross(sub(b, a), sub(c, a));
    for (const i of [ia, ib, ic]) {
      normals[i] += fn.x;
      normals[i + 1] += fn.y;
      normals[i + 2] += fn.z;
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const n = normalize({ x: normals[i], y: normals[i + 1], z: normals[i + 2] });
    normals[i] = n.x;
    normals[i + 1] = n.y;
    normals[i + 2] = n.z;
  }
  return normals;
}

/**
 * 通用截面扫掠:给定平行移动标架与每环顶点回调,产出连续管状网格。
 * 绕序约定保证面积加权法线朝外。
 */
export function sweepTube(frames: Frame[], opts: SweepOptions): MeshData {
  const m = opts.ringSegments;
  const stationCount = frames.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = []
  const capped = opts.capped ?? true;
  const uvScale = opts.uvScale ?? 0.02;

  let cumU = 0;
  let prevP: Vec3 | null = null;

  for (let i = 0; i < stationCount; i++) {
    const f = frames[i];
    if (prevP) cumU += Math.hypot(f.p.x - prevP.x, f.p.y - prevP.y, f.p.z - prevP.z) * uvScale;
    prevP = f.p;

    for (let j = 0; j < m; j++) {
      const { dn, db } = opts.ringAt(f, i, j);
      const v = add(add(f.p, scale(f.n, dn)), scale(f.b, db));
      positions.push(v.x, v.y, v.z);
      uvs.push((j / m) * 4, cumU);
    }
  }

  // 侧面
  for (let i = 0; i < stationCount - 1; i++) {
    for (let j = 0; j < m; j++) {
      const jn = (j + 1) % m;
      const A = i * m + j;
      const B = i * m + jn;
      const C = (i + 1) * m + j;
      const D = (i + 1) * m + jn;
      indices.push(A, B, C, B, D, C);
    }
  }

  if (capped) {
    const startCenter = positions.length / 3;
    positions.push(frames[0].p.x, frames[0].p.y, frames[0].p.z);
    uvs.push(0.5, 0.5);
    const endCenter = positions.length / 3;
    const last = frames[stationCount - 1].p;
    positions.push(last.x, last.y, last.z);
    uvs.push(0.5, 0.5);

    const endBase = (stationCount - 1) * m;
    for (let j = 0; j < m; j++) {
      const jn = (j + 1) % m;
      indices.push(startCenter, jn, j); // 起始盖(朝 -t)
      indices.push(endCenter, endBase + j, endBase + jn); // 末端盖(朝 +t)
    }
  }

  return { positions, indices, normals: computeNormals(positions, indices), uvs };
}
