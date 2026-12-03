import type { Vec3 } from './types';

/**
 * 阿基米德螺线 r(θ)=r0+aθ 在第 k 整圈(θ=2πk)处的累计弧长,
 * 解析公式:∫√(r²+a²)dθ 的标准原函数。
 * 齿距按"每整圈路径长度"定义,3D 扫掠的自转角也按弧长驱动,两者共用同一把尺。
 */
export function lengthAtRevolution(
  innerRadius: number,
  coilSpacing: number,
  k: number,
): number {
  const a = coilSpacing / (2 * Math.PI);
  const theta = 2 * Math.PI * k;
  const r = innerRadius + a * theta;
  const f = (x: number): number =>
    0.5 * (x * Math.sqrt(x * x + 1) + Math.asinh(x));
  return a * (f(r / a) - f(innerRadius / a));
}

export interface SpiralPath {
  points: Vec3[];
  /** 每个采样点对应的螺旋极角 (rad) */
  theta: number[];
  /** 累计弧长 (mm) */
  s: number[];
  totalLength: number;
  turns: number;
}

/**
 * 阿基米德螺线采样:r(θ) = r0 + aθ,a = coilSpacing / 2π。
 * 按"每整圈目标站点数"布点,保证无论半径大小圆周方向都顺滑(消除多边形棱角)。
 */
export function sampleSpiral(
  innerRadius: number,
  outerRadius: number,
  coilSpacing: number,
  y: number,
  stationsPerTurn = 120,
): SpiralPath {
  const a = coilSpacing / (2 * Math.PI);
  const totalTheta = (2 * Math.PI * (outerRadius - innerRadius)) / coilSpacing;
  const turns = totalTheta / (2 * Math.PI);

  // 总站点 = 圈数 × 每圈站点,封顶防止极端参数下顶点爆炸
  const stations = Math.min(1400, Math.max(48, Math.round(turns * stationsPerTurn)));
  const dTheta = totalTheta / stations;

  const points: Vec3[] = [];
  const theta: number[] = [];
  const s: number[] = [0];
  let total = 0;

  for (let i = 0; i <= stations; i++) {
    const th = dTheta * i;
    const r = innerRadius + a * th;
    points.push({ x: r * Math.cos(th), y, z: r * Math.sin(th) });
    theta.push(th);
    if (i > 0) {
      const prev = points[i - 1];
      total += Math.hypot(points[i].x - prev.x, points[i].z - prev.z);
      s.push(total);
    }
  }

  return { points, theta, s, totalLength: total, turns: totalTheta / (2 * Math.PI) };
}
