/** Babylon 引擎层与 Solid 状态层之间的桥接，避免引擎直接依赖 UI 目录结构 */
export { state, setState } from "../app/store";
export type { ClothParams } from "../app/store";
export type { BendAnchor } from "./clothGeometry";

/** 占位类型（兼容 studio 内部引用） */
export type BendAnchorUnused = never;
export type ClothParamsLike = import("../app/store").ClothParams;
