/**
 * 全局类型定义 —— 裱花工作室
 * 单位约定:全部为毫米 (mm),Babylon 场景 1 单位 = 1 mm。
 */

/** 裱花嘴样册条目(店里样册) */
export interface PipingTip {
  /** 样册型号,如 1M */
  id: string;
  /** 展示名称 */
  name: string;
  /** 齿形:开放星形 / 闭合星形 / 贝壳(圆弧齿) */
  style: 'open-star' | 'closed-star' | 'shell';
  /** 齿数 N */
  teeth: number;
  /** 样册默认齿深 (mm),齿谷到齿尖的径向落差 */
  depth: number;
  /** 出料口基准半径 (mm),即花边条带的公称半径 */
  baseRadius: number;
}

/** 糖霜色卡条目 */
export interface FrostingColor {
  id: string;
  name: string;
  /** 十六进制颜色,如 '#f6c1d0' */
  hex: string;
}

/** 一整套可调参数(也是季节新品样张的存储内容) */
export interface StudioParams {
  // —— 裱花嘴 ——
  tipId: string;
  /** 当前生效齿深,初始从样册带出,之后可单独调(截面轮廓随之变化) */
  toothDepth: number;
  /** 齿数,从样册带出(只读展示) */
  teeth: number;
  /** 花边条带公称半径 (mm) */
  borderRadius: number;

  // —— 螺旋路径 ——
  /** 螺旋起始半径 (mm) */
  innerRadius: number;
  /** 螺旋终止半径 (mm) */
  outerRadius: number;
  /** 相邻两圈的径向间距 (mm) */
  coilSpacing: number;

  // —— 旋转与齿距 ——
  /** 裱花嘴旋转速度,单位 转/圈路径(嘴沿螺旋每走一整圈自身转多少转) */
  rotationSpeed: number;

  // —— 接缝 ——
  /** 接缝处自动错开半个齿距 */
  seamHalfOffset: boolean;

  // —— 螺旋淋面 ——
  drizzleInnerRadius: number;
  drizzleOuterRadius: number;
  drizzleCoilSpacing: number;
  /** 中心端淋面粗细半径 (mm) */
  drizzleRadiusInner: number;
  /** 外端淋面粗细半径 (mm) */
  drizzleRadiusOuter: number;
  drizzleVisible: boolean;

  // —— 颜色(花边与淋面分开上色) ——
  borderColor: string;
  drizzleColor: string;
}

/** 季节新品样张 */
export interface Preset {
  id: string;
  name: string;
  createdAt: number;
  params: StudioParams;
}

/** 三维采样点 + 平行移动标架 */
export interface Frame {
  /** 中心线上的点 */
  p: Vec3;
  /** 单位切线 */
  t: Vec3;
  /** 标架法向(初始为水平径向,经平行移动传播) */
  n: Vec3;
  /** 标架副法向 */
  b: Vec3;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** 扫掠产出的原始网格数据,可直接喂给 Babylon VertexData */
export interface MeshData {
  positions: number[];
  indices: number[];
  normals: number[];
  uvs: number[];
}
