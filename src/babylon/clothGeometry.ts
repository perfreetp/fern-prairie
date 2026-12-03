import {
  Mesh,
  VertexData,
  Vector3,
  Vector2,
  Scene,
  StandardMaterial,
  Color3
} from "@babylonjs/core";

/** 家具碰撞体：圆柱（桌椅腿）或带偏航的方盒（柜体/墙垛） */
export interface Collider {
  id: string;
  kind: "cylinder" | "box";
  center: Vector3;
  radius?: number;
  halfExtents?: Vector3;
  yaw?: number;
  height: number;
}

/** 边界弯折控制点：记录本地 UV 抓点与平面位移 */
export interface BendAnchor {
  id: string;
  u: number;
  v: number;
  dx: number;
  dz: number;
}

export interface RebuildOptions {
  width: number;
  length: number;
  resX: number;
  resZ: number;
  posX: number;
  posZ: number;
  rotationYRad: number;
  heightField: Float32Array;
  anchors: BendAnchor[];
  colliders: Collider[];
  boundary: Vector2[] | null;
  floorY: number;
  bendSigma: number;
  wrapHeight: number; // 绕家具腿隆起的最大高度
}

export interface ClothHit {
  index: number;
  world: Vector3;
  kind: "collider" | "boundary" | "floor";
}

const tmp = {
  v: new Vector3(),
  v2: new Vector3()
};

/** 2D 点在多边形内（射线法） */
export function pointInPolygon(p: Vector2, poly: Vector2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x,
      zi = poly[i].y;
    const xj = poly[j].x,
      zj = poly[j].y;
    const intersect =
      zi > p.y !== zj > p.y &&
      p.x < ((xj - xi) * (p.y - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** 点到线段最近点 */
function closestOnSegment(p: Vector2, a: Vector2, b: Vector2, out: Vector2): Vector2 {
  const abx = b.x - a.x,
    abz = b.y - a.y;
  const apx = p.x - a.x,
    apz = p.y - a.y;
  const len2 = abx * abx + abz * abz || 1e-9;
  let t = (apx * abx + apz * abz) / len2;
  t = Math.max(0, Math.min(1, t));
  out.set(a.x + abx * t, a.y + abz * t);
  return out;
}

/**
 * 挂毯可变形网格。
 * 管线：规则网格 → 弯折锚点平面位移 → 褶皱高度场 → 世界变换
 *      → 家具碰撞绕流/隆起 → 墙角边界夹持与收边 → 地面钳制 → 法线重算
 */
export class ClothGeometry {
  mesh: Mesh;
  private positions: Float32Array;
  private normals: Float32Array;
  private uvs: Float32Array;
  private indices: number[];
  private resX: number;
  private resZ: number;
  private width: number;
  private length: number;
  private worldPositions: Vector3[] = [];
  private localBase: Vector3[] = [];

  constructor(scene: Scene, name = "tapestry") {
    this.mesh = new Mesh(name, scene);
    this.resX = 1;
    this.resZ = 1;
    this.width = 1;
    this.length = 1;
    this.positions = new Float32Array(0);
    this.normals = new Float32Array(0);
    this.uvs = new Float32Array(0);
    this.indices = [];

    const mat = new StandardMaterial(`${name}-mat`, scene);
    mat.backFaceCulling = false;
    mat.specularColor = new Color3(0.08, 0.08, 0.08);
    this.mesh.material = mat;
  }

  get vertexCount() {
    return (this.resX + 1) * (this.resZ + 1);
  }

  /** 重新分配网格（尺寸/分辨率变化时） */
  allocate(width: number, length: number, resX: number, resZ: number) {
    this.width = width;
    this.length = length;
    this.resX = resX;
    this.resZ = resZ;
    const cols = resX + 1;
    const rows = resZ + 1;
    const n = cols * rows;
    this.positions = new Float32Array(n * 3);
    this.normals = new Float32Array(n * 3);
    this.uvs = new Float32Array(n * 2);
    this.worldPositions = new Array(n);
    this.localBase = new Array(n);

    this.indices = [];
    // 实测：该绕序经 ComputeNormals(rightHanded) 得到 +Y 朝上法线
    for (let z = 0; z < resZ; z++) {
      for (let x = 0; x < resX; x++) {
        const a = z * cols + x;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        this.indices.push(a, c, b, b, c, d);
      }
    }
    for (let i = 0; i < n; i++) {
      this.worldPositions[i] = new Vector3();
      this.localBase[i] = new Vector3();
    }
  }

  idx(x: number, z: number) {
    return z * (this.resX + 1) + x;
  }

  /** 本地规则坐标（米） */
  localCoord(ix: number, iz: number): [number, number] {
    const u = (ix / this.resX - 0.5) * this.width;
    const v = (iz / this.resZ - 0.5) * this.length;
    return [u, v];
  }

  getWorldPosition(vertexIndex: number): Vector3 {
    return this.worldPositions[vertexIndex];
  }

  forEachVertex(cb: (ix: number, iz: number, index: number) => void) {
    for (let z = 0; z <= this.resZ; z++) {
      for (let x = 0; x <= this.resX; x++) {
        cb(x, z, this.idx(x, z));
      }
    }
  }

  /** 世界坐标 → 本地平面坐标（忽略高度），用于画笔命中 */
  worldToLocal(world: Vector3, posX: number, posZ: number, rotY: number, out: Vector2): Vector2 {
    const dx = world.x - posX;
    const dz = world.z - posZ;
    const cos = Math.cos(-rotY);
    const sin = Math.sin(-rotY);
    out.set(dx * cos - dz * sin, dx * sin + dz * cos);
    return out;
  }

  rebuild(o: RebuildOptions): ClothHit[] {
    if (this.resX !== o.resX || this.resZ !== o.resZ || this.width !== o.width || this.length !== o.length) {
      this.allocate(o.width, o.length, o.resX, o.resZ);
    }
    const cosR = Math.cos(o.rotationYRad);
    const sinR = Math.sin(o.rotationYRad);
    const hits: ClothHit[] = [];
    const segClosest = new Vector2();
    const twoSigma2 = 2 * o.bendSigma * o.bendSigma;

    this.forEachVertex((ix, iz, vi) => {
      const [u, v] = this.localCoord(ix, iz);
      // —— 1. 弯折锚点的高斯加权平面位移（让挂毯绕家具腿/墙角走） ——
      let du = 0,
        dv = 0;
      for (const a of o.anchors) {
        if (a.dx === 0 && a.dz === 0) continue;
        const ddx = u - a.u;
        const ddv = v - a.v;
        const w = Math.exp(-(ddx * ddx + ddv * ddv) / twoSigma2);
        du += a.dx * w;
        dv += a.dz * w;
      }
      const lu = u + du;
      const lv = v + dv;

      // —— 2. 褶皱高度场 ——
      let y = o.heightField[vi] ?? 0;

      // —— 3. 本地 → 世界 ——
      let wx = o.posX + lu * cosR - lv * sinR;
      let wz = o.posZ + lu * sinR + lv * cosR;

      // —— 4. 家具碰撞：水平绕流 + 靠近时坡面隆起（顺下去，不穿插） ——
      for (const c of o.colliders) {
        if (c.kind === "cylinder") {
          const dx = wx - c.center.x;
          const dz = wz - c.center.z;
          const dist = Math.hypot(dx, dz);
          const r = (c.radius ?? 0.05) + 0.006;
          if (dist < r) {
            const nx = dist > 1e-6 ? dx / dist : 1;
            const nz = dist > 1e-6 ? dz / dist : 0;
            wx = c.center.x + nx * r;
            wz = c.center.z + nz * r;
            const t = 1 - dist / r;
            y = Math.max(y, o.wrapHeight * t * t);
            if (y > c.height) y = c.height;
            hits.push({ index: vi, world: new Vector3(wx, y, wz), kind: "collider" });
          } else if (dist < r * 2.2) {
            // 影响圈：平缓上坡，模拟布料包覆
            const t = 1 - (dist - r) / (r * 1.2);
            y = Math.max(y, o.wrapHeight * 0.55 * t * t);
          }
        } else {
          const he = c.halfExtents!;
          const yaw = c.yaw ?? 0;
          const dx = wx - c.center.x;
          const dz = wz - c.center.z;
          const lx = dx * Math.cos(-yaw) - dz * Math.sin(-yaw);
          const lz = dx * Math.sin(-yaw) + dz * Math.cos(-yaw);
          if (Math.abs(lx) < he.x && Math.abs(lz) < he.z) {
            const penX = he.x - Math.abs(lx);
            const penZ = he.z - Math.abs(lz);
            const signX = lx >= 0 ? 1 : -1;
            const signZ = lz >= 0 ? 1 : -1;
            let pushLx = 0,
              pushLz = 0;
            if (penX < penZ) pushLx = signX * (penX + 0.006);
            else pushLz = signZ * (penZ + 0.006);
            wx += pushLx * Math.cos(yaw) + pushLz * Math.sin(yaw);
            wz += -pushLx * Math.sin(yaw) + pushLz * Math.cos(yaw);
            const pen = Math.min(penX, penZ);
            y = Math.max(y, o.wrapHeight * 0.9 * Math.max(0, 1 - pen / Math.max(he.x, he.z)) ** 2);
            hits.push({ index: vi, world: new Vector3(wx, y, wz), kind: "collider" });
          }
        }
      }

      // —— 5. 铺装边界：越界夹持回多边形 + 近墙收边上翘 ——
      if (o.boundary && o.boundary.length >= 3) {
        const p = new Vector2(wx, wz);
        if (!pointInPolygon(p, o.boundary)) {
          let best = Infinity;
          const bestPt = new Vector2();
          const poly = o.boundary;
          for (let i = 0; i < poly.length; i++) {
            closestOnSegment(p, poly[i], poly[(i + 1) % poly.length], segClosest);
            const d = Vector2.Distance(p, segClosest);
            if (d < best) {
              best = d;
              bestPt.copyFrom(segClosest);
            }
          }
          wx = bestPt.x;
          wz = bestPt.y;
          y = Math.max(y, 0.012 + best * 0.15);
          hits.push({ index: vi, world: new Vector3(wx, y, wz), kind: "boundary" });
        }
        // 距墙 6cm 内收边上翘，避免与踢脚线穿插
        let wallDist = Infinity;
        const poly = o.boundary;
        for (let i = 0; i < poly.length; i++) {
          closestOnSegment(p, poly[i], poly[(i + 1) % poly.length], segClosest);
          wallDist = Math.min(wallDist, Vector2.Distance(p, segClosest));
        }
        if (wallDist < 0.06) {
          const t = 1 - wallDist / 0.06;
          y = Math.max(y, 0.018 * t * t);
        }
      }

      // —— 6. 地面钳制（布料厚度余量 4mm；仅当明显下穿才计为质检命中） ——
      const floorLine = o.floorY + 0.004;
      if (y < floorLine) {
        if (y < o.floorY - 0.002) hits.push({ index: vi, world: new Vector3(wx, floorLine, wz), kind: "floor" });
        y = floorLine;
      }

      const p3 = this.positions;
      p3[vi * 3] = wx;
      p3[vi * 3 + 1] = y;
      p3[vi * 3 + 2] = wz;
      this.worldPositions[vi].set(wx, y, wz);
      this.localBase[vi].set(lu, y, lv);

      // UV：规则铺法，图案随网格走（弯折处自然拉伸）
      this.uvs[vi * 2] = ix / this.resX;
      this.uvs[vi * 2 + 1] = iz / this.resZ;
    });

    const vertexData = new VertexData();
    vertexData.positions = this.positions;
    vertexData.indices = this.indices;
    vertexData.uvs = this.uvs;
    VertexData.ComputeNormals(this.positions, this.indices, this.normals, { useRightHandedSystem: true });
    vertexData.normals = this.normals;
    vertexData.applyToMesh(this.mesh, true);
    this.mesh.computeWorldMatrix(true);
    return hits;
  }

  /** 供画笔/手柄拾取：射线命中的最近顶点本地坐标 */
  pickVertexLocal(world: Vector3, posX: number, posZ: number, rotY: number): { index: number; local: Vector2; dist: number } | null {
    const local = new Vector2();
    this.worldToLocal(world, posX, posZ, rotY, local);
    let best = -1;
    let bestD = Infinity;
    const bestLocal = new Vector2();
    this.forEachVertex((ix, iz, vi) => {
      const [u, v] = this.localCoord(ix, iz);
      const d = (u - local.x) ** 2 + (v - local.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = vi;
        bestLocal.set(u, v);
      }
    });
    return best < 0 ? null : { index: best, local: bestLocal, dist: Math.sqrt(bestD) };
  }

  dispose() {
    this.mesh.dispose();
  }
}

/** 高度场画笔：在本地 UV 平面以高斯核刷写褶皱 */
export function paintHeightField(
  field: Float32Array,
  resX: number,
  resZ: number,
  width: number,
  length: number,
  center: Vector2,
  radius: number,
  strength: number,
  mode: "raise" | "lower" | "ridge" | "smooth" | "erase",
  ridgeAngleDeg: number
) {
  const cols = resX + 1;
  const angle = (ridgeAngleDeg * Math.PI) / 180;
  const dirX = Math.cos(angle);
  const dirV = Math.sin(angle);
  const twoR2 = 2 * radius * radius;

  if (mode === "smooth") {
    const copy = Float32Array.from(field);
    for (let z = 1; z < resZ; z++) {
      for (let x = 1; x < resX; x++) {
        const i = z * cols + x;
        const u = (x / resX - 0.5) * width;
        const v = (z / resZ - 0.5) * length;
        const d2 = (u - center.x) ** 2 + (v - center.y) ** 2;
        if (d2 > radius * radius) continue;
        const w = Math.exp(-d2 / twoR2) * strength;
        const avg =
          (copy[i - 1] + copy[i + 1] + copy[i - cols] + copy[i + cols] + 2 * copy[i]) / 6;
        field[i] = copy[i] * (1 - w) + avg * w;
      }
    }
    return;
  }

  for (let z = 0; z <= resZ; z++) {
    for (let x = 0; x <= resX; x++) {
      const i = z * cols + x;
      const u = (x / resX - 0.5) * width;
      const v = (z / resZ - 0.5) * length;
      const du = u - center.x;
      const dv = v - center.y;
      const d2 = du * du + dv * dv;
      if (d2 > radius * radius) continue;

      if (mode === "erase") {
        const w = Math.exp(-d2 / twoR2) * strength;
        field[i] *= 1 - w;
        continue;
      }

      let w = Math.exp(-d2 / twoR2);
      if (mode === "ridge") {
        // 各向异性：沿脊线方向拉长，垂直方向压窄成褶
        const along = du * dirX + dv * dirV;
        const perp = -du * dirV + dv * dirX;
        w = Math.exp(-(along * along / (2 * (radius * 1.6) ** 2) + perp * perp / (2 * (radius * 0.35) ** 2)));
      }
      const delta = w * strength * 0.028;
      if (mode === "raise" || mode === "ridge") field[i] = Math.min(0.12, field[i] + delta);
      else if (mode === "lower") field[i] = Math.max(-0.05, field[i] - delta);
    }
  }
}

export function clearHeightField(field: Float32Array) {
  field.fill(0);
}

export function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

export const _tmp = tmp;
