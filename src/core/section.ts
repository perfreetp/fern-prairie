import { clamp } from './math3d';
import type { PipingTip } from './types';

export type ToothStyle = PipingTip['style'];

/**
 * 齿形波形:输入 c = cos(N·α) ∈ [-1,1],输出归一化齿高 ∈ [-1,1]。
 * - open-star  三角波(直齿壁、尖齿尖谷),asin(cos) 即三角波
 * - closed-star 窄尖齿、宽浅谷(闭合星形花嘴的收口形态)
 * - shell      纯余弦,圆润贝壳弧
 */
export function toothWave(style: ToothStyle, c: number): number {
  const x = clamp(c, -1, 1);
  switch (style) {
    case 'open-star':
      return (2 / Math.PI) * Math.asin(x);
    case 'closed-star':
      return x >= 0 ? Math.pow(x, 0.55) : -Math.pow(-x, 1.6);
    case 'shell':
      return x;
  }
}

/**
 * 花嘴齿形截面轮廓在角度 angle 处的半径。
 * 齿深 toothDepth 直接决定振幅 —— 调齿深,截面轮廓立即变深/变浅。
 */
export function sectionRadius(
  style: ToothStyle,
  baseRadius: number,
  toothDepth: number,
  teeth: number,
  angle: number,
): number {
  const wave = toothWave(style, Math.cos(teeth * angle));
  return Math.max(0.05, baseRadius + toothDepth * wave);
}

/** 截面轮廓采样(给 3D 扫掠与 2D 预览图共用) */
export function sampleSection(
  style: ToothStyle,
  baseRadius: number,
  toothDepth: number,
  teeth: number,
  segments = teeth * 10,
): Array<{ x: number; y: number; r: number }> {
  const out: Array<{ x: number; y: number; r: number }> = [];
  for (let j = 0; j < segments; j++) {
    const angle = (2 * Math.PI * j) / segments;
    const r = sectionRadius(style, baseRadius, toothDepth, teeth, angle);
    out.push({ x: r * Math.cos(angle), y: r * Math.sin(angle), r });
  }
  return out;
}
