import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Viewport } from '@babylonjs/core/Maths/math.viewport';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
// 副作用导入:向 Scene 注册阴影渲染组件(ES Module 按需引入不会自动带上)
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CylinderBuilder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import type { MeshData } from '../core/types';

export const CAKE_RADIUS = 100;
export const CAKE_HEIGHT = 70;
/** 花边中心线高度(贴在蛋糕顶面边缘) */
export const BORDER_Y = CAKE_HEIGHT + 0.5;
/** 淋面中心线高度 */
export const DRIZZLE_Y = CAKE_HEIGHT + 3;

/**
 * Babylon 渲染封装:单 Canvas、双 Viewport、双 ArcRotateCamera
 * (左:侧面视角 / 右:俯视视角),带柔和阴影辅助判断遮挡。
 * 几何数据全部来自纯 TS 核心模块,这里只负责上传与着色。
 */
export class StudioScene {
  readonly engine: Engine;
  private readonly scene: Scene;
  private readonly sideCam: ArcRotateCamera;
  private readonly topCam: ArcRotateCamera;
  private readonly shadow: ShadowGenerator;
  private readonly borderMat: StandardMaterial;
  private readonly drizzleMat: StandardMaterial;
  private borderMesh: Mesh | null = null;
  private drizzleMesh: Mesh | null = null;
  private readonly resizeHandler: () => void;

  constructor(canvas: HTMLCanvasElement) {
    this.engine = new Engine(canvas, true, { stencil: true, antialias: true });
    this.scene = new Scene(this.engine);
    this.scene.clearColor = Color4.FromHexString('#efe8deff');

    // —— 灯光 ——
    const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), this.scene);
    hemi.intensity = 0.8;
    // 半球光默认地面色为黑,竖直侧面会欠曝;补暖色地面反光照亮蛋糕侧壁
    hemi.groundColor = new Color3(0.42, 0.35, 0.28);
    const dir = new DirectionalLight('key', new Vector3(-0.45, -1, 0.35), this.scene);
    dir.position = new Vector3(-90, 170, -70);
    dir.intensity = 0.85;
    this.shadow = new ShadowGenerator(1024, dir);
    this.shadow.useBlurExponentialShadowMap = true;
    this.shadow.blurKernel = 16;
    this.shadow.darkness = 0.28;

    // —— 蛋糕体 ——
    const cake = CylinderBuilder.CreateCylinder(
      'cake',
      { height: CAKE_HEIGHT, diameter: CAKE_RADIUS * 2, tessellation: 96 },
      this.scene,
    );
    cake.position.y = CAKE_HEIGHT / 2;
    const cakeMat = new StandardMaterial('cake-mat', this.scene);
    cakeMat.diffuseColor = Color3.FromHexString('#f8edd9');
    cakeMat.specularColor = new Color3(0.08, 0.08, 0.08);
    cakeMat.roughness = 0.95;
    cake.material = cakeMat;
    cake.receiveShadows = true;

    // —— 桌面 ——
    const desk = CylinderBuilder.CreateCylinder(
      'desk',
      { height: 2, diameter: 560, tessellation: 64 },
      this.scene,
    );
    desk.position.y = -1;
    const deskMat = new StandardMaterial('desk-mat', this.scene);
    deskMat.diffuseColor = Color3.FromHexString('#e3d6c4');
    deskMat.specularColor = new Color3(0.05, 0.05, 0.05);
    desk.material = deskMat;
    desk.receiveShadows = true;

    // —— 双相机双视口 ——
    // 侧面:略高于顶面、拉远,保证蛋糕与花边装饰完整入画
    this.sideCam = new ArcRotateCamera(
      'side',
      Math.PI / 2,
      1.22,
      320,
      new Vector3(0, 40, 0),
      this.scene,
    );
    this.sideCam.viewport = new Viewport(0, 0, 0.5, 1);
    this.sideCam.lowerRadiusLimit = 160;
    this.sideCam.upperRadiusLimit = 520;
    this.sideCam.lowerBetaLimit = 0.2;
    this.sideCam.upperBetaLimit = 1.5;
    this.sideCam.wheelDeltaPercentage = 0.01;
    this.sideCam.attachControl(canvas, true);

    // 俯视:近乎垂直向下,看圈间排布与接缝错位
    this.topCam = new ArcRotateCamera(
      'top',
      Math.PI / 4,
      0.18,
      340,
      new Vector3(0, CAKE_HEIGHT, 0),
      this.scene,
    );
    this.topCam.viewport = new Viewport(0.5, 0, 0.5, 1);
    this.topCam.lowerRadiusLimit = 150;
    this.topCam.upperRadiusLimit = 520;
    this.topCam.lowerBetaLimit = 0.03;
    this.topCam.upperBetaLimit = 0.6;
    this.topCam.wheelDeltaPercentage = 0.01;
    this.topCam.attachControl(canvas, true);

    // 关键:多视口下非活动相机必须显式加入 activeCameras 才会每帧渲染
    this.scene.activeCamera = this.sideCam;
    this.scene.activeCameras = [this.sideCam, this.topCam];

    // —— 糖霜材质(低光泽,接近真实奶油) ——
    this.borderMat = this.makeFrostingMaterial('border-mat', '#f4a7c0');
    this.drizzleMat = this.makeFrostingMaterial('drizzle-mat', '#6b4226');

    this.resizeHandler = () => this.engine.resize();
    window.addEventListener('resize', this.resizeHandler);
    this.engine.runRenderLoop(() => this.scene.render());
  }

  private makeFrostingMaterial(name: string, hex: string): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = new Color3(0.12, 0.12, 0.12);
    mat.roughness = 0.85;
    return mat;
  }

  /** 复用同一 Mesh 实例替换顶点数据,避免同名旧网格残留与阴影投射体重挂 */
  private applyGeometry(mesh: Mesh, data: MeshData): void {
    const vd = new VertexData();
    vd.positions = data.positions;
    vd.indices = data.indices;
    vd.normals = data.normals;
    vd.uvs = data.uvs;
    vd.applyToMesh(mesh, false);
    mesh.refreshBoundingInfo();
    mesh.setEnabled(true);
  }

  setBorderGeometry(data: MeshData): void {
    if (!this.borderMesh) {
      this.borderMesh = new Mesh('frosting-border', this.scene);
      this.borderMesh.material = this.borderMat;
      this.borderMesh.receiveShadows = true;
      this.shadow.addShadowCaster(this.borderMesh);
    }
    this.applyGeometry(this.borderMesh, data);
  }

  setDrizzleGeometry(data: MeshData | null): void {
    if (data) {
      if (!this.drizzleMesh) {
        this.drizzleMesh = new Mesh('spiral-drizzle', this.scene);
        this.drizzleMesh.material = this.drizzleMat;
        this.drizzleMesh.receiveShadows = true;
        this.shadow.addShadowCaster(this.drizzleMesh);
      }
      this.applyGeometry(this.drizzleMesh, data);
      this.drizzleMesh.setEnabled(true);
    } else {
      this.drizzleMesh?.setEnabled(false);
    }
  }

  setBorderColor(hex: string): void {
    this.borderMat.diffuseColor = Color3.FromHexString(hex);
  }

  setDrizzleColor(hex: string): void {
    this.drizzleMat.diffuseColor = Color3.FromHexString(hex);
  }

  setDrizzleVisible(visible: boolean): void {
    this.drizzleMesh?.setEnabled(visible);
  }

  dispose(): void {
    window.removeEventListener('resize', this.resizeHandler);
    this.engine.stopRenderLoop();
    this.scene.dispose();
    this.engine.dispose();
  }
}
