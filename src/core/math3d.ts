import type { Frame, Vec3 } from './types';

/* ---------------- 基础向量运算 ---------------- */

export const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scale = (a: Vec3, k: number): Vec3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const len = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
export const normalize = (a: Vec3): Vec3 => {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Rodrigues 公式:绕单位轴 axis 旋转 angle */
export function rotateAround(v: Vec3, axis: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return add(
    add(scale(v, c), scale(cross(axis, v), s)),
    scale(axis, dot(axis, v) * (1 - c)),
  );
}

/** 中心差分求切线 */
export function tangents(points: Vec3[]): Vec3[] {
  const n = points.length;
  return points.map((_, i) => {
    const a = points[Math.max(0, i - 1)];
    const c = points[Math.min(n - 1, i + 1)];
    return normalize(sub(c, a));
  });
}

/**
 * 平行移动标架 (Rotation-Minimizing Frame):
 * 沿中心线传播一组正交基 (t, n, b),截面放在 (n, b) 平面上扫掠,
 * 避免 Frenet 标架在平缓螺旋上的翻转问题。
 * 平面螺旋的切线始终水平,传播后 b 轴保持竖直向上。
 */
export function parallelTransportFrames(points: Vec3[]): Frame[] {
  const ts = tangents(points);
  const up: Vec3 = { x: 0, y: 1, z: 0 };
  const t0 = ts[0];
  let n =
    Math.abs(dot(t0, up)) > 0.95
      ? normalize(cross({ x: 1, y: 0, z: 0 }, t0))
      : normalize(cross(up, t0));

  const frames: Frame[] = [];
  for (let i = 0; i < points.length; i++) {
    const t = ts[i];
    if (i > 0) {
      const prevT = ts[i - 1];
      const axis = cross(prevT, t);
      const l = len(axis);
      if (l > 1e-9) {
        const angle = Math.acos(clamp(dot(prevT, t), -1, 1));
        n = rotateAround(n, scale(axis, 1 / l), angle);
      }
    }
    const b = normalize(cross(t, n));
    n = normalize(cross(b, t)); // 重新正交化,抑制数值漂移
    frames.push({ p: points[i], t, n, b });
  }
  return frames;
}
