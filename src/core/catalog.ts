import type { FrostingColor, PipingTip } from './types';

/**
 * 店里裱花嘴样册 —— 型号决定齿数与默认齿深。
 * 数值参考常见 Wilton / 国产花嘴的真实规格(出料口直径、齿深)。
 */
export const PIPING_TIPS: readonly PipingTip[] = [
  {
    id: '1M',
    name: '1M 开放星形(经典玫瑰)',
    style: 'open-star',
    teeth: 8,
    depth: 1.6,
    baseRadius: 6.0,
  },
  {
    id: '2D',
    name: '2D 闭合星形(滴落玫瑰)',
    style: 'closed-star',
    teeth: 10,
    depth: 2.2,
    baseRadius: 6.5,
  },
  {
    id: '32',
    name: '32 贝壳齿(裱花边)',
    style: 'shell',
    teeth: 12,
    depth: 1.2,
    baseRadius: 4.5,
  },
  {
    id: '4B',
    name: '4B 粗齿星形(大花边)',
    style: 'open-star',
    teeth: 14,
    depth: 2.8,
    baseRadius: 8.0,
  },
  {
    id: '18',
    name: '18 细齿星形(精密花边)',
    style: 'open-star',
    teeth: 16,
    depth: 0.9,
    baseRadius: 3.2,
  },
] as const;

export function getTip(id: string): PipingTip {
  return PIPING_TIPS.find((t) => t.id === id) ?? PIPING_TIPS[0];
}

/**
 * 糖霜色卡 —— 花边与淋面各自独立取色。
 */
export const FROSTING_COLORS: readonly FrostingColor[] = [
  { id: 'vanilla', name: '香草白', hex: '#fbf3e4' },
  { id: 'strawberry', name: '草莓粉', hex: '#f4a7c0' },
  { id: 'matcha', name: '抹茶绿', hex: '#9cb86b' },
  { id: 'chocolate', name: '巧克力棕', hex: '#6b4226' },
  { id: 'blueberry', name: '蓝莓紫', hex: '#8a74b8' },
  { id: 'lemon', name: '柠檬黄', hex: '#f7dc6f' },
  { id: 'caramel', name: '焦糖橘', hex: '#d98e4a' },
  { id: 'charcoal', name: '竹炭黑', hex: '#3a3a3f' },
] as const;
