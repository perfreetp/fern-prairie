import {
  Engine,
  Scene,
  ArcRotateCamera,
  Vector3,
  Vector2,
  HemisphericLight,
  DirectionalLight,
  ShadowGenerator,
  MeshBuilder,
  StandardMaterial,
  Color3,
  Color4,
  PointerEventTypes,
  type IPointerEvent,
  Mesh,
  TransformNode,
  SceneLoader,
  Matrix,
  Quaternion
} from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import { state, setState, type ClothParamsLike } from "./studioTypes";
import {
  ClothGeometry,
  paintHeightField,
  clearHeightField,
  type Collider,
  type BendAnchor,
  type ClothHit
} from "./clothGeometry";
import { createTapestryTextures } from "./textures";
import { buildDemoRoom, type RoomBuildResult } from "./demoRoom";

// store 的 BendAnchor 类型在 studioTypes 中重新导出给 UI 用
export type { BendAnchor };

type HandleKind = "move" | "rotate" | "bend" | "boundary";

interface Handle {
  node: TransformNode;
  kind: HandleKind;
  anchorId?: string;
  boundaryIndex?: number;
  radius: number;
}

export class Studio {
  engine: Engine;
  scene: Scene;
  camera: ArcRotateCamera;
  private sun: DirectionalLight;
  private hemi: HemisphericLight;
  private shadows: ShadowGenerator;
  private cloth: ClothGeometry;
  private clothMat: StandardMaterial;
  private room: RoomBuildResult | null = null;
  private colliders: Collider[] = [];
  private boundary: Vector2[] = [];
  private boundaryMesh: Mesh | null = null;
  private handles: Handle[] = [];
  private handleLayer: TransformNode;
  private anchors: BendAnchor[] = [];
  private heightField: Float32Array;
  private dragging: Handle | null = null;
  private painting = false;
  private brushRing: Mesh;
  private patternFrame: TransformNode;
  private patternFrameMat: StandardMaterial;
  private boundaryMat: StandardMaterial;
  private hitMat: StandardMaterial;
  private hitMarkers: Mesh[] = [];
  private lastHits: ClothHit[] = [];
  private rebuildQueued = false;
  private resizeObs: () => void;
  private fpsTimer: number;
  private anchorSeq = 0;
  private fieldResX = 0;
  private fieldResZ = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.12, 0.13, 0.15, 1);

    // 高度场按默认网格精度预分配，保证首次 rebuild 有数据可读
    this.heightField = new Float32Array((state.cloth.resX + 1) * (state.cloth.resZ + 1));
    this.fieldResX = state.cloth.resX;
    this.fieldResZ = state.cloth.resZ;

    // 房间前侧（+Z）开口，相机位于开口外上方俯视，能完整看到地面挂毯与家具
    this.camera = new ArcRotateCamera("cam", Math.PI / 2, Math.PI / 2.75, 6.4, new Vector3(0, 0, -0.1), this.scene);
    this.camera.attachControl(canvas, true);
    this.camera.lowerRadiusLimit = 0.5;
    this.camera.upperRadiusLimit = 14;
    this.camera.lowerBetaLimit = 0.15;
    this.camera.upperBetaLimit = Math.PI / 2.02;
    this.camera.wheelPrecision = 30;
    this.camera.pinchPrecision = 40;
    this.camera.minZ = 0.02;

    this.hemi = new HemisphericLight("hemi", new Vector3(0.2, 1, 0.3), this.scene);
    this.hemi.intensity = 0.5;
    this.hemi.groundColor = new Color3(0.25, 0.22, 0.2);

    this.sun = new DirectionalLight("sun", new Vector3(-0.6, -0.9, -0.4), this.scene);
    this.sun.position = new Vector3(4, 6, 3);
    this.sun.intensity = 1.15;
    this.shadows = new ShadowGenerator(1024, this.sun);
    this.shadows.useBlurExponentialShadowMap = true;
    this.shadows.blurKernel = 16;
    this.shadows.darkness = 0.35;

    // 挂毯
    // 挂毯：StandardMaterial 在无 IBL 场景下受光稳定；绒面质感用凹凸 + 弱自发光模拟
    this.cloth = new ClothGeometry(this.scene, "tapestry");
    const { diffuse, bump } = createTapestryTextures(this.scene);
    this.clothMat = new StandardMaterial("tapestry-mat", this.scene);
    this.clothMat.diffuseTexture = diffuse;
    this.clothMat.bumpTexture = bump;
    this.clothMat.specularColor = new Color3(0.18, 0.14, 0.14);
    this.clothMat.specularPower = 32;
    this.clothMat.ambientColor = new Color3(0.35, 0.3, 0.3);
    this.clothMat.emissiveColor = new Color3(0.05, 0.03, 0.03);
    this.clothMat.backFaceCulling = false; // 挂毯是双面织物，且褶皱后任意角度都可能看到
    this.cloth.mesh.material = this.clothMat;
    this.cloth.mesh.receiveShadows = true;
    this.cloth.mesh.alwaysSelectAsActiveMesh = true;
    this.shadows.addShadowCaster(this.cloth.mesh);

    this.handleLayer = new TransformNode("handles", this.scene);
    this.brushRing = MeshBuilder.CreateTorus("brush-ring", { diameter: 0.44, thickness: 0.008, tessellation: 48 }, this.scene);
    const ringMat = new StandardMaterial("ring-mat", this.scene);
    ringMat.emissiveColor = new Color3(1, 0.75, 0.2);
    ringMat.disableLighting = true;
    this.brushRing.material = ringMat;
    this.brushRing.isPickable = false;
    this.brushRing.setEnabled(false);

    this.patternFrame = new TransformNode("pattern-frame", this.scene);
    this.patternFrameMat = new StandardMaterial("pf-mat", this.scene);
    this.patternFrameMat.emissiveColor = new Color3(1, 0.9, 0.35);
    this.patternFrameMat.disableLighting = true;

    this.boundaryMat = new StandardMaterial("boundary-mat", this.scene);
    this.boundaryMat.emissiveColor = new Color3(0.25, 0.85, 1);
    this.boundaryMat.disableLighting = true;

    this.hitMat = new StandardMaterial("hit-mat", this.scene);
    this.hitMat.emissiveColor = new Color3(1, 0.2, 0.2);
    this.hitMat.disableLighting = true;

    this.loadDemoRoom();
    this.bindPointer(canvas);
    this.applyLighting();
    this.queueRebuild();

    // 调试钩子（开发期检查几何/材质状态）
    (globalThis as Record<string, unknown>).__studio = this;

    this.engine.runRenderLoop(() => this.scene.render());
    this.resizeObs = () => this.engine.resize();
    window.addEventListener("resize", this.resizeObs);
    this.fpsTimer = window.setInterval(() => setState("fps", Math.round(this.engine.getFps())), 1000);
  }

  // ---------------- 房间 / 模型 ----------------

  loadDemoRoom() {
    this.room?.dispose();
    this.room = buildDemoRoom(this.scene);
    this.colliders = [...this.room.colliders];
    this.boundary = this.room.boundary.map((p) => new Vector2(p.x, p.y));
    for (const f of this.room.furniture) {
      f.receiveShadows = true;
      this.shadows.addShadowCaster(f);
    }
    setState({
      colliderCount: this.colliders.length,
      boundaryPointCount: this.boundary.length,
      boundaryClosed: true,
      modelName: "内置示例房间"
    });
    this.refreshBoundaryMesh();
    this.queueRebuild();
  }

  async importModel(file: File) {
    setState("busy", true);
    try {
      const url = URL.createObjectURL(file);
      const pluginExt = file.name.toLowerCase().endsWith(".gltf") ? ".gltf" : ".glb";
      // blob URL 不能改路径后缀：rootUrl 留空，完整 URL 作文件名，插件扩展名单独传
      const result = await SceneLoader.ImportMeshAsync("", "", url, this.scene, undefined, pluginExt);
      URL.revokeObjectURL(url);
      const meshes = result.meshes.filter((m): m is Mesh => m instanceof Mesh);
      const inferred: Collider[] = [];
      let k = 0;
      for (const m of meshes) {
        m.receiveShadows = true;
        this.shadows.addShadowCaster(m);
        // 启发式：窄高网格 → 圆柱腿；矮宽 → 盒体
        const bi = m.getBoundingInfo().boundingBox;
        const ext = bi.maximum.subtract(bi.minimum);
        const center = bi.minimum.add(ext.scale(0.5));
        if (ext.y > 0.25 && Math.max(ext.x, ext.z) < 0.18) {
          inferred.push({
            id: `inferred-leg-${k++}`,
            kind: "cylinder",
            center: new Vector3(center.x, 0, center.z),
            radius: Math.max(ext.x, ext.z) / 2 + 0.005,
            height: ext.y
          });
        } else if (ext.y > 0.1 && ext.x > 0.2) {
          inferred.push({
            id: `inferred-box-${k++}`,
            kind: "box",
            center: new Vector3(center.x, 0, center.z),
            halfExtents: new Vector3(ext.x / 2, ext.y / 2, ext.z / 2),
            yaw: 0,
            height: ext.y
          });
        }
      }
      this.room?.dispose();
      this.room = null;
      this.colliders = inferred;
      // 未识别边界时给一个默认大框，用户可用边界工具自行标
      if (this.boundary.length === 0) {
        this.boundary = [
          new Vector2(-2.8, -2.3),
          new Vector2(2.8, -2.3),
          new Vector2(2.8, 2.3),
          new Vector2(-2.8, 2.3)
        ];
      }
      setState({
        colliderCount: inferred.length,
        modelName: file.name,
        boundaryPointCount: this.boundary.length,
        hint: `已导入 ${file.name}，自动识别 ${inferred.length} 个碰撞体；可用「边界」工具校正铺装边界`
      });
      this.refreshBoundaryMesh();
      this.queueRebuild();
    } catch (e) {
      setState("hint", `模型导入失败：${(e as Error).message}（支持 .glb/.gltf）`);
    } finally {
      setState("busy", false);
    }
  }

  // ---------------- 边界（需求 1） ----------------

  private refreshBoundaryMesh() {
    this.boundaryMesh?.dispose();
    if (this.boundary.length < 2) return;
    const pts = this.boundary.map((p) => new Vector3(p.x, 0.012, p.y));
    pts.push(pts[0].clone());
    this.boundaryMesh = MeshBuilder.CreateTube("boundary-tube", { path: pts, radius: 0.012, tessellation: 6 }, this.scene);
    this.boundaryMesh.material = this.boundaryMat;
    this.boundaryMesh.isPickable = false;
  }

  addBoundaryPoint() {
    const last = this.boundary[this.boundary.length - 1] ?? new Vector2(-1, 1);
    const prev = this.boundary[this.boundary.length - 2] ?? new Vector2(1, 1);
    const mid = last.add(prev).scale(0.5);
    this.boundary.push(new Vector2(mid.x, mid.y + 0.25));
    setState({ boundaryPointCount: this.boundary.length, boundaryClosed: false });
    this.refreshBoundaryMesh();
    this.queueRebuild();
  }

  closeBoundary() {
    if (this.boundary.length >= 3) {
      setState("boundaryClosed", true);
      this.refreshBoundaryMesh();
      this.queueRebuild();
    }
  }

  resetBoundary() {
    if (this.room) {
      this.boundary = this.room.boundary.map((p) => new Vector2(p.x, p.y));
    } else {
      this.boundary = [];
    }
    setState({ boundaryPointCount: this.boundary.length, boundaryClosed: true });
    this.refreshBoundaryMesh();
    this.queueRebuild();
  }

  // ---------------- 手柄（需求 2/3） ----------------

  private clearHandles() {
    for (const h of this.handles) h.node.dispose();
    this.handles = [];
  }

  private makeHandle(name: string, color: Color3, kind: HandleKind, radius: number, extra?: Partial<Handle>): Handle {
    const mesh = MeshBuilder.CreateSphere(name, { diameter: radius * 2, segments: 12 }, this.scene);
    const mat = new StandardMaterial(`${name}-mat`, this.scene);
    mat.emissiveColor = color;
    mat.disableLighting = true;
    mesh.material = mat;
    mesh.parent = this.handleLayer;
    const h: Handle = { node: mesh, kind, radius, ...extra };
    this.handles.push(h);
    return h;
  }

  refreshHandles() {
    this.clearHandles();
    const c = state.cloth;
    const rot = (c.rotationY * Math.PI) / 180;
    if (state.tool === "place") {
      this.makeHandle("handle-move", new Color3(0.3, 0.9, 1), "move", 0.07);
      this.makeHandle("handle-rotate", new Color3(1, 0.8, 0.25), "rotate", 0.055);
      this.updateHandleTransforms();
    } else if (state.tool === "bend") {
      for (const a of this.anchors) {
        this.makeHandle(`handle-bend-${a.id}`, new Color3(1, 0.45, 0.35), "bend", 0.05, { anchorId: a.id });
      }
      this.updateHandleTransforms();
    } else if (state.tool === "boundary") {
      this.boundary.forEach((_, i) => {
        this.makeHandle(`handle-boundary-${i}`, new Color3(0.3, 0.9, 1), "boundary", 0.05, { boundaryIndex: i });
      });
      this.updateHandleTransforms();
    }
  }

  private updateHandleTransforms() {
    const c = state.cloth;
    const rot = (c.rotationY * Math.PI) / 180;
    for (const h of this.handles) {
      if (h.kind === "move") {
        h.node.position.set(c.posX, 0.05, c.posZ);
      } else if (h.kind === "rotate") {
        const off = Math.min(c.width, c.length) * 0.62;
        h.node.position.set(c.posX + Math.sin(rot) * off, 0.05, c.posZ + Math.cos(rot) * off);
      } else if (h.kind === "bend") {
        const a = this.anchors.find((x) => x.id === h.anchorId);
        if (a) {
          const lx = (a.u - 0.5) * c.width + a.dx;
          const lz = (a.v - 0.5) * c.length + a.dz;
          h.node.position.set(
            c.posX + lx * Math.cos(rot) - lz * Math.sin(rot),
            0.05,
            c.posZ + lx * Math.sin(rot) + lz * Math.cos(rot)
          );
        }
      } else if (h.kind === "boundary" && h.boundaryIndex !== undefined) {
        const p = this.boundary[h.boundaryIndex];
        h.node.position.set(p.x, 0.05, p.y);
      }
    }
  }

  addBendAnchorAtPointer() {
    const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (m) => m === this.cloth.mesh);
    if (!pick?.hit || !pick.pickedPoint) return;
    const p = pick.pickedPoint;
    const c = state.cloth;
    const local = new Vector2();
    this.cloth.worldToLocal(p, c.posX, c.posZ, (c.rotationY * Math.PI) / 180, local);
    const u = local.x / c.width + 0.5;
    const v = local.y / c.length + 0.5;
    if (u < 0.02 || u > 0.98 || v < 0.02 || v > 0.98) {
      setState("hint", "弯折控制点需放在挂毯边缘附近");
      return;
    }
    const id = `a${this.anchorSeq++}`;
    this.anchors.push({ id, u, v, dx: 0, dz: 0 });
    setState("hint", "已添加弯折控制点：拖动它让挂毯绕过家具腿/墙角");
    this.refreshHandles();
  }

  removeBendAnchor(id: string) {
    this.anchors = this.anchors.filter((a) => a.id !== id);
    this.refreshHandles();
    this.queueRebuild();
  }

  clearAnchors() {
    this.anchors = [];
    this.refreshHandles();
    this.queueRebuild();
  }

  // ---------------- 指针交互 ----------------

  private bindPointer(canvas: HTMLCanvasElement) {
    this.scene.onPointerObservable.add((info) => {
      const evt = info.event as IPointerEvent;
      switch (info.type) {
        case PointerEventTypes.POINTERDOWN:
          this.onPointerDown(evt);
          break;
        case PointerEventTypes.POINTERMOVE:
          this.onPointerMove(evt);
          break;
        case PointerEventTypes.POINTERUP:
          if (this.dragging) this.camera.attachControl(this.engine.getRenderingCanvas()!, true);
          this.dragging = null;
          this.painting = false;
          break;
      }
    });
    canvas.addEventListener("pointerleave", () => this.brushRing.setEnabled(false));
  }

  private groundPoint(): Vector3 | null {
    const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (m) => m === this.room?.floor || m.name === "floor");
    if (pick?.hit && pick.pickedPoint) return pick.pickedPoint;
    // 无地面网格时用 y=0 平面求交
    const ray = this.scene.createPickingRay(this.scene.pointerX, this.scene.pointerY, Matrix.Identity(), this.camera);
    const t = -ray.origin.y / ray.direction.y;
    if (t <= 0) return null;
    return ray.origin.add(ray.direction.scale(t));
  }

  private onPointerDown(evt: IPointerEvent) {
    if (evt.button === 2) {
      // 右键删除弯折控制点
      const picked = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (m) =>
        this.handles.some((h) => h.node === m && h.kind === "bend")
      );
      if (picked?.hit) {
        const h = this.handles.find((x) => x.node === picked.pickedMesh);
        if (h?.anchorId) {
          this.removeBendAnchor(h.anchorId);
          setState("hint", "已删除弯折控制点");
        }
      }
      return;
    }
    if (evt.button !== 0) return;
    const picked = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (m) =>
      this.handles.some((h) => h.node === m)
    );
    if (picked?.hit) {
      const h = this.handles.find((x) => x.node === picked.pickedMesh);
      if (h) {
        this.dragging = h;
        this.camera.detachControl();
        return;
      }
    }
    if (state.tool === "bend") {
      this.addBendAnchorAtPointer();
      return;
    }
    if (state.tool === "brush") {
      this.painting = true;
      this.applyBrush();
    }
  }

  private onPointerMove(_evt: IPointerEvent) {
    const gp = this.groundPoint();
    if (this.dragging && gp) {
      this.handleDrag(this.dragging, gp);
      return;
    }
    if (state.tool === "brush") {
      this.brushRing.setEnabled(true);
      const c = state.cloth;
      this.brushRing.position.set(gp?.x ?? 0, 0.03, gp?.z ?? 0);
      this.brushRing.scaling.setAll((state.brush.radius * 2) / 0.44);
      if (this.painting) this.applyBrush();
    } else {
      this.brushRing.setEnabled(false);
    }
  }

  private handleDrag(h: Handle, gp: Vector3) {
    const c = state.cloth;
    if (h.kind === "move") {
      setState("cloth", { posX: gp.x, posZ: gp.z });
    } else if (h.kind === "rotate") {
      const ang = Math.atan2(gp.x - c.posX, gp.z - c.posZ);
      let deg = (ang * 180) / Math.PI;
      deg = Math.round(deg * 2) / 2;
      setState("cloth", "rotationY", deg);
    } else if (h.kind === "bend" && h.anchorId) {
      const a = this.anchors.find((x) => x.id === h.anchorId);
      if (a) {
        const rot = (c.rotationY * Math.PI) / 180;
        const dx = gp.x - c.posX;
        const dz = gp.z - c.posZ;
        const lx = dx * Math.cos(-rot) - dz * Math.sin(-rot);
        const lz = dx * Math.sin(-rot) + dz * Math.cos(-rot);
        const baseX = (a.u - 0.5) * c.width;
        const baseZ = (a.v - 0.5) * c.length;
        a.dx = Math.max(-0.5, Math.min(0.5, lx - baseX));
        a.dz = Math.max(-0.5, Math.min(0.5, lz - baseZ));
      }
    } else if (h.kind === "boundary" && h.boundaryIndex !== undefined) {
      this.boundary[h.boundaryIndex].set(gp.x, gp.z);
      this.refreshBoundaryMesh();
    }
    this.updateHandleTransforms();
    this.queueRebuild();
  }

  private applyBrush() {
    const gp = this.groundPoint();
    if (!gp) return;
    const c = state.cloth;
    const local = new Vector2();
    this.cloth.worldToLocal(gp, c.posX, c.posZ, (c.rotationY * Math.PI) / 180, local);
    paintHeightField(
      this.heightField,
      c.resX,
      c.resZ,
      c.width,
      c.length,
      local,
      state.brush.radius,
      state.brush.strength,
      state.brush.mode,
      state.brush.ridgeAngle
    );
    this.queueRebuild();
  }

  // ---------------- 褶皱 / 材质（需求 4/6） ----------------

  resetWrinkles() {
    clearHeightField(this.heightField);
    this.queueRebuild();
  }

  resizeCloth() {
    const c = state.cloth;
    const n = (c.resX + 1) * (c.resZ + 1);
    const next = new Float32Array(n);
    const old = this.heightField;
    if (old.length > 0 && this.fieldResX > 0 && this.fieldResZ > 0 && old.length !== n) {
      // 双线性重采样，尺寸/分辨率变化时尽量保留已刷褶皱
      const oldCols = this.fieldResX + 1;
      const oldRows = this.fieldResZ + 1;
      for (let z = 0; z <= c.resZ; z++) {
        for (let x = 0; x <= c.resX; x++) {
          const fx = (x / c.resX) * this.fieldResX;
          const fz = (z / c.resZ) * this.fieldResZ;
          const x0 = Math.floor(fx),
            z0 = Math.floor(fz);
          const tx = fx - x0,
            tz = fz - z0;
          const i00 = old[Math.min(z0, oldRows - 1) * oldCols + Math.min(x0, oldCols - 1)];
          const i10 = old[Math.min(z0, oldRows - 1) * oldCols + Math.min(x0 + 1, oldCols - 1)];
          const i01 = old[Math.min(z0 + 1, oldRows - 1) * oldCols + Math.min(x0, oldCols - 1)];
          const i11 = old[Math.min(z0 + 1, oldRows - 1) * oldCols + Math.min(x0 + 1, oldCols - 1)];
          next[z * (c.resX + 1) + x] =
            i00 * (1 - tx) * (1 - tz) + i10 * tx * (1 - tz) + i01 * (1 - tx) * tz + i11 * tx * tz;
        }
      }
    } else if (old.length === n) {
      next.set(old);
    }
    this.heightField = next;
    this.fieldResX = c.resX;
    this.fieldResZ = c.resZ;
    this.queueRebuild();
  }

  applyMaterialParams() {
    const c = state.cloth;
    // 绒高 → 凹凸强度与高光（绒越高，表面越柔、高光越散）
    this.clothMat.bumpTexture!.level = 0.15 + c.pileHeight * 1.1;
    this.clothMat.specularPower = 48 - c.pileHeight * 36;
    this.clothMat.specularColor = new Color3(0.1 + c.pileHeight * 0.14, 0.08 + c.pileHeight * 0.1, 0.08);
    // 绒面走向：旋转凹凸纹理与底色纹理
    const pileRad = (c.pileDirection * Math.PI) / 180;
    (this.clothMat.bumpTexture as unknown as { uAng: number }).uAng = pileRad;
    (this.clothMat.diffuseTexture as unknown as { uAng: number }).uAng = pileRad;
    const soft = c.shadowFollowPile ? c.shadowSoftness * (0.6 + c.pileHeight * 0.8) : c.shadowSoftness;
    this.shadows.blurKernel = Math.round(4 + soft * 28);
    this.shadows.darkness = 0.5 - soft * 0.25;
  }

  applyLighting() {
    const l = state.light;
    const az = (l.azimuth * Math.PI) / 180;
    const el = (l.elevation * Math.PI) / 180;
    const dir = new Vector3(
      -Math.cos(el) * Math.sin(az),
      -Math.sin(el),
      -Math.cos(el) * Math.cos(az)
    );
    this.sun.direction = dir;
    this.sun.position = dir.scale(-7).add(new Vector3(0, 0.5, 0));
    this.sun.intensity = l.intensity;
    this.shadows.blurKernel = Math.round(4 + l.softness * 28);
    this.shadows.darkness = 0.5 - l.softness * 0.25;
    this.hemi.intensity = 0.25 + (1 - l.softness) * 0.35;
  }

  // ---------------- 图案对位框（需求 7） ----------------

  refreshPatternFrame() {
    for (const child of this.patternFrame.getChildTransformNodes(true)) child.dispose();
    const c = state.cloth;
    this.patternFrame.setEnabled(c.showPatternFrame);
    if (!c.showPatternFrame) return;
    const rot = (c.rotationY * Math.PI) / 180;
    this.patternFrame.position.set(c.posX, 0.02, c.posZ);
    this.patternFrame.rotationQuaternion = Quaternion.FromEulerAngles(0, rot, 0);
    const w = c.width,
      l = c.length;
    const mat = this.patternFrameMat;
    const makeBar = (name: string, x: number, z: number, sx: number, sz: number) => {
      const bar = MeshBuilder.CreateBox(name, { width: sx, height: 0.006, depth: sz }, this.scene);
      bar.position.set(x, 0, z);
      bar.parent = this.patternFrame;
      bar.material = mat;
      bar.isPickable = false;
    };
    const t = 0.018;
    makeBar("pf-n", 0, -l / 2, w, t);
    makeBar("pf-s", 0, l / 2, w, t);
    makeBar("pf-w", -w / 2, 0, t, l);
    makeBar("pf-e", w / 2, 0, t, l);
    // 中线 + 三分对位线
    makeBar("pf-cx", 0, 0, t * 0.6, l);
    makeBar("pf-cz", 0, 0, w, t * 0.6);
    for (const f of [1 / 3, 2 / 3]) {
      makeBar(`pf-v${f}`, (f - 0.5) * w, 0, t * 0.5, l);
      makeBar(`pf-h${f}`, 0, (f - 0.5) * l, w, t * 0.5);
    }
  }

  // ---------------- 几何重建 ----------------

  queueRebuild() {
    if (this.rebuildQueued) return;
    this.rebuildQueued = true;
    // 合并同一帧内的多次编辑（拖拽时高频触发）
    setTimeout(() => {
      this.rebuildQueued = false;
      this.rebuild();
    }, 16);
  }

  private rebuild() {
    const c = state.cloth;
    if (this.heightField.length !== (c.resX + 1) * (c.resZ + 1)) {
      this.resizeCloth();
      return;
    }
    const boundary = state.boundaryClosed && this.boundary.length >= 3 ? this.boundary : null;
    const hits = this.cloth.rebuild({
      width: c.width,
      length: c.length,
      resX: c.resX,
      resZ: c.resZ,
      posX: c.posX,
      posZ: c.posZ,
      rotationYRad: (c.rotationY * Math.PI) / 180,
      heightField: this.heightField,
      anchors: this.anchors,
      colliders: this.colliders,
      boundary,
      floorY: 0,
      bendSigma: Math.max(c.width, c.length) * 0.14,
      wrapHeight: 0.05 + c.pileHeight * 0.05
    });
    this.lastHits = hits;
    this.applyMaterialParams();
    this.refreshPatternFrame();
    this.updateHandleTransforms();
    // 几何变化后刷新质检标记；若已有报告则同步最新计数，避免显示过期结果
    if (state.report) this.syncReport();
    this.updateHitMarkers();
  }

  /** 依据当前 lastHits 重算质检报告（不切换工具） */
  private syncReport() {
    const byKind = { collider: new Set<number>(), boundary: new Set<number>(), floor: new Set<number>() };
    let worst: Vector3 | null = null;
    for (const h of this.lastHits) {
      byKind[h.kind].add(h.index);
      if (!worst || h.world.y > worst.y) worst = h.world.clone();
    }
    setState("report", {
      colliderHits: byKind.collider.size,
      boundaryHits: byKind.boundary.size,
      floorHits: byKind.floor.size,
      worstPoint: worst ? [worst.x, worst.y, worst.z] : null,
      checkedAt: Date.now()
    });
  }

  private updateHitMarkers() {
    for (const m of this.hitMarkers) m.dispose();
    this.hitMarkers = [];
    if (state.tool !== "inspect" || this.lastHits.length === 0) return;
    const seen = new Set<number>();
    const mat = this.hitMat;
    for (const h of this.lastHits) {
      if (seen.has(h.index)) continue;
      seen.add(h.index);
      const s = MeshBuilder.CreateSphere(`hit-${h.index}`, { diameter: 0.035, segments: 8 }, this.scene);
      s.position.copyFrom(h.world);
      s.position.y += 0.02;
      s.material = mat;
      s.isPickable = false;
      this.hitMarkers.push(s);
      if (this.hitMarkers.length >= 40) break;
    }
  }

  // ---------------- 质检（需求 8） ----------------

  runQualityCheck() {
    this.syncReport();
    this.setTool("inspect");
    this.updateHitMarkers();
  }

  frameCameraTo(target: "overview" | "corner" | "cloth") {
    if (target === "overview") {
      this.camera.alpha = Math.PI / 2;
      this.camera.beta = Math.PI / 2.75;
      this.camera.radius = 6.4;
      this.camera.target.set(0, 0, -0.1);
    } else if (target === "cloth") {
      const c = state.cloth;
      this.camera.target.set(c.posX, 0.05, c.posZ);
      this.camera.radius = Math.max(c.width, c.length) * 1.6;
      this.camera.beta = Math.PI / 2.8;
    } else {
      // 局部放大墙角收边：取后左墙角内侧，机位在房间内斜上方，避免穿墙
      this.camera.target.set(-2.55, 0.02, -2.15);
      this.camera.alpha = Math.PI / 3.4;
      this.camera.beta = Math.PI / 3.6;
      this.camera.radius = 1.35;
    }
  }

  // ---------------- 导出效果图（需求 9） ----------------

  exportImage() {
    this.scene.render();
    const url = this.engine.getRenderingCanvas()!.toDataURL("image/png");
    const link = document.createElement("a");
    link.href = url;
    link.download = `tapestry-layout-${Date.now()}.png`;
    link.click();
    setState("hint", "效果图已导出（PNG，含透视与实时光影）");
  }

  /** 公开的挂毯参数变更入口：更新 store 并触发几何重建（UI 与自动化测试共用） */
  patchCloth(patch: Partial<ClothParamsLike>) {
    const resizing = "resX" in patch || "resZ" in patch || "width" in patch || "length" in patch;
    setState("cloth", patch);
    if (resizing) this.resizeCloth();
    else this.queueRebuild();
  }

  setTool(tool: string) {
    setState("tool", tool as never);
    this.camera.attachControl(this.engine.getRenderingCanvas()!, true);
    this.dragging = null;
    this.refreshHandles();
    this.updateHitMarkers();
    const hints: Record<string, string> = {
      place: "拖动中心手柄移动挂毯，拖动外圈黄色手柄调整铺设角度",
      bend: "点击挂毯边缘添加弯折控制点，拖动手柄让挂毯绕过家具腿/墙角；右键手柄可删除",
      brush: "在挂毯上按住拖动刷褶皱；脊状褶皱沿设定走向生成",
      boundary: "拖动青色边界点校正铺装边界（墙角）",
      inspect: "红色球标记仍穿插/越界的位置，放大检查墙角收边",
      select: "自由环视场景"
    };
    setState("hint", hints[tool] ?? "");
  }

  dispose() {
    clearInterval(this.fpsTimer);
    window.removeEventListener("resize", this.resizeObs);
    this.scene.dispose();
    this.engine.dispose();
  }
}
