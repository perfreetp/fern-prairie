import { createStore } from "solid-js/store";

/** 工具模式：对应需求 1-9 的操作分组 */
export type ToolMode =
  | "select" // 选择/浏览
  | "place" // 2. 铺设角度与位置
  | "bend" // 3. 边界控制点弯折
  | "brush" // 4. 刷褶皱起伏
  | "inspect" // 8. 局部放大质检
  | "boundary"; // 1. 墙角/铺装边界标注

export type BrushMode = "raise" | "lower" | "ridge" | "smooth" | "erase";

export interface ClothParams {
  width: number; // 挂毯宽 (m, 本地 X)
  length: number; // 挂毯长 (m, 本地 Z)
  resX: number; // 网格分段 X
  resZ: number; // 网格分段 Z
  posX: number; // 世界坐标 X
  posZ: number; // 世界坐标 Z
  rotationY: number; // 铺设角度（度）
  pileHeight: number; // 绒高 0..1
  pileDirection: number; // 绒面走向（度）
  shadowSoftness: number; // 阴影柔度 0..1
  shadowFollowPile: boolean; // 阴影柔度随绒高联动
  patternScale: number; // 图案密度
  showPatternFrame: boolean; // 图案对位框
}

export interface BrushParams {
  mode: BrushMode;
  radius: number; // 世界半径 m
  strength: number; // 0..1
  ridgeAngle: number; // 褶皱脊线走向（度，本地坐标）
}

export interface LightParams {
  azimuth: number; // 水平方位角（度）
  elevation: number; // 仰角（度）
  intensity: number; // 照度
  softness: number; // 阴影柔度
}

export interface QualityReport {
  colliderHits: number; // 仍与家具穿插的顶点数
  boundaryHits: number; // 越出铺装边界的顶点数
  floorHits: number; // 陷入地面的顶点数
  worstPoint: [number, number, number] | null;
  checkedAt: number;
}

export interface AppState {
  tool: ToolMode;
  cloth: ClothParams;
  brush: BrushParams;
  light: LightParams;
  boundaryClosed: boolean;
  boundaryPointCount: number;
  colliderCount: number;
  modelName: string;
  report: QualityReport | null;
  fps: number;
  hint: string;
  busy: boolean;
}

export const defaultCloth: ClothParams = {
  width: 2.4,
  length: 3.6,
  resX: 40,
  resZ: 60,
  posX: 0,
  posZ: 0,
  rotationY: 0,
  pileHeight: 0.45,
  pileDirection: 90,
  shadowSoftness: 0.4,
  shadowFollowPile: true,
  patternScale: 1,
  showPatternFrame: true
};

export const [state, setState] = createStore<AppState>({
  tool: "place",
  cloth: defaultCloth,
  brush: { mode: "raise", radius: 0.22, strength: 0.55, ridgeAngle: 0 },
  light: { azimuth: 35, elevation: 42, intensity: 1.15, softness: 0.45 },
  boundaryClosed: true,
  boundaryPointCount: 4,
  colliderCount: 0,
  modelName: "内置示例房间",
  report: null,
  fps: 0,
  hint: "拖动中心手柄移动挂毯，拖动外圈手柄调整铺设角度",
  busy: false
});

export const BRUSH_LABELS: Record<BrushMode, string> = {
  raise: "隆起",
  lower: "压低",
  ridge: "脊状褶皱",
  smooth: "平滑",
  erase: "擦除"
};

export const TOOL_LABELS: Record<ToolMode, string> = {
  select: "浏览",
  place: "铺设",
  bend: "弯折",
  brush: "褶皱",
  inspect: "质检",
  boundary: "边界"
};
