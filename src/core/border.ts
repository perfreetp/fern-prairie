import { parallelTransportFrames } from './math3d';
import { sampleSpiral, lengthAtRevolution, type SpiralPath } from './spiral';
import { sectionRadius } from './section';
import { sweepTube } from './sweep';
import type { MeshData, PipingTip, StudioParams } from './types';

export interface BorderResult {
  mesh: MeshData;
  path: SpiralPath;
  /** 内圈齿距 (mm/齿) */
  pitchInner: number;
  /** 外圈齿距 (mm/齿) */
  pitchOuter: number;
  /** 嘴自身总转角 (rad) */
  totalSpin: number;
  /** 路径总圈数 */
  turns: number;
}

/**
 * 程序化核心①:齿距随旋转速度重算。
 * rotationSpeed = 嘴沿路径每走一圈自身的转数(转/圈路径)。
 * 局部齿距 = 该半径处一整圈路径长度 / (rotationSpeed × 齿数)。
 * 旋转越快 → 齿距越小(花边越密);同时圈间距变化改变路径周长,齿距也跟着变。
 */
export function borderPitch(radius: number, p: StudioParams): number {
  const circumference = 2 * Math.PI * radius;
  return circumference / Math.max(0.0001, p.rotationSpeed * p.teeth);
}

/**
 * 程序化核心②:齿形截面沿螺旋路径扫掠成一条连续花边。
 * 截面 = 花嘴齿形(齿深实时影响轮廓),沿平行移动标架摆放。
 *
 * 自转角由**路径弧长 s** 驱动而非螺旋极角:
 * 花嘴沿路径每走一整圈(弧长 L(k))、自身转 rotationSpeed 圈,
 * 因此相位 φ(s) = 2π·rotationSpeed·Σ(每圈弧长占比),
 * 转速变大 → 单位弧长内齿数变多 → 齿距变小,几何真实变化(核心①的落点)。
 * 接缝处每越过一圈再叠加半个齿距(π/N)的相位错开。
 */
export function buildBorderMesh(p: StudioParams, tip: PipingTip, y: number): BorderResult {
  const path = sampleSpiral(p.innerRadius, p.outerRadius, p.coilSpacing, y);
  const frames = parallelTransportFrames(path.points);
  const m = Math.max(96, Math.round(tip.teeth * 12));
  const dAlpha = (2 * Math.PI) / m;

  // 各整圈边界的累计弧长,用来把当前弧长换算成"已走过的整圈数(带小数)"
  const revLengths: number[] = [];
  for (let k = 0; k <= Math.ceil(path.turns) + 1; k++) {
    revLengths.push(lengthAtRevolution(p.innerRadius, p.coilSpacing, k));
  }
  const revCountAt = (s: number): number => {
    let k = 0;
    while (k < revLengths.length - 1 && s >= revLengths[k + 1]) k++;
    const span = revLengths[k + 1] - revLengths[k];
    return k + (span > 1e-9 ? (s - revLengths[k]) / span : 0);
  };

  // 接缝错开半个齿距:每越过一圈路径,截面相位额外平移 π/N
  const seamShift = p.seamHalfOffset ? Math.PI / tip.teeth : 0;

  const mesh = sweepTube(frames, {
    ringSegments: m,
    capped: true,
    ringAt: (_frame, station, j) => {
      const s = path.s[station];
      const revolution = revCountAt(s);
      // 嘴自身旋转:按弧长计的圈数 × 每圈自转数
      let spin = 2 * Math.PI * p.rotationSpeed * revolution;
      // 接缝错位:第 k 圈整体偏移 k × 半齿距
      spin += Math.floor(revolution + 1e-9) * seamShift;
      const alpha = j * dAlpha - spin;
      const r = sectionRadius(tip.style, p.borderRadius, p.toothDepth, tip.teeth, alpha);
      return { dn: r * Math.cos(alpha), db: r * Math.sin(alpha) };
    },
  });

  return {
    mesh,
    path,
    pitchInner: borderPitch(p.innerRadius, p),
    pitchOuter: borderPitch(p.outerRadius, p),
    totalSpin: 2 * Math.PI * p.rotationSpeed * path.turns,
    turns: path.turns,
  };
}
