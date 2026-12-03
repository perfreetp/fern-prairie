import { FROSTING_COLORS, getTip } from './catalog';
import type { StudioParams } from './types';

/** 出厂默认参数 */
export function defaultParams(): StudioParams {
  const tip = getTip('1M');
  return {
    tipId: tip.id,
    toothDepth: tip.depth,
    teeth: tip.teeth,
    borderRadius: tip.baseRadius,

    innerRadius: 72,
    outerRadius: 94,
    coilSpacing: 11,
    rotationSpeed: 4,
    seamHalfOffset: true,

    drizzleInnerRadius: 6,
    drizzleOuterRadius: 64,
    drizzleCoilSpacing: 9,
    drizzleRadiusInner: 2.2,
    drizzleRadiusOuter: 4.6,
    drizzleVisible: true,

    borderColor: FROSTING_COLORS[1].hex,
    drizzleColor: FROSTING_COLORS[3].hex,
  };
}
