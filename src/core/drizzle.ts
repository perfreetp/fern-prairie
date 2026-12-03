import { clamp, lerp, parallelTransportFrames } from './math3d';
import { sampleSpiral, type SpiralPath } from './spiral';
import { sweepTube } from './sweep';
import type { MeshData, StudioParams } from './types';

export interface DrizzleResult {
  mesh: MeshData;
  path: SpiralPath;
}

/**
 * 程序化核心③:螺旋淋面从中心往外绕,管身粗细随半径线性渐变。
 * 与花边共用同一套螺旋采样 + 平行移动标架 + 扫掠器,只是截面为光面圆管。
 */
export function buildDrizzleMesh(p: StudioParams, y: number): DrizzleResult {
  const path: SpiralPath = sampleSpiral(
    p.drizzleInnerRadius,
    p.drizzleOuterRadius,
    p.drizzleCoilSpacing,
    y,
  );
  const frames = parallelTransportFrames(path.points);
  const span = Math.max(1e-6, p.drizzleOuterRadius - p.drizzleInnerRadius);
  const m = 24;

  const mesh = sweepTube(frames, {
    ringSegments: m,
    capped: true,
    ringAt: (frame, _station, j) => {
      const t = clamp(
        (Math.hypot(frame.p.x, frame.p.z) - p.drizzleInnerRadius) / span,
        0,
        1,
      );
      const radius = lerp(p.drizzleRadiusInner, p.drizzleRadiusOuter, t);
      const alpha = (2 * Math.PI * j) / m;
      return { dn: radius * Math.cos(alpha), db: radius * Math.sin(alpha) };
    },
  });

  return { mesh, path };
}
