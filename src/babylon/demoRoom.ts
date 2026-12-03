import {
  MeshBuilder,
  StandardMaterial,
  Color3,
  Vector3,
  Mesh,
  Scene,
  DynamicTexture,
  Texture
} from "@babylonjs/core";
import type { Collider } from "./clothGeometry";

export interface RoomBuildResult {
  floor: Mesh;
  boundary: Vector2Like[];
  colliders: Collider[];
  furniture: Mesh[];
  dispose: () => void;
}

export interface Vector2Like {
  x: number;
  y: number;
}

function woodTexture(scene: Scene): DynamicTexture {
  const size = 512;
  const tex = new DynamicTexture("floor-wood", { width: size, height: size }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = "#8a6a4a";
  ctx.fillRect(0, 0, size, size);
  const plankH = size / 8;
  for (let p = 0; p < 8; p++) {
    const y = p * plankH;
    const shade = 110 + ((p * 37) % 40);
    ctx.fillStyle = `rgb(${shade + 28},${shade + 4},${shade - 24})`;
    ctx.fillRect(0, y, size, plankH - 2);
    ctx.strokeStyle = "rgba(40,25,12,0.7)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
    // 木纹
    ctx.strokeStyle = "rgba(60,40,22,0.35)";
    ctx.lineWidth = 1;
    for (let g = 0; g < 14; g++) {
      const gy = y + 6 + g * (plankH / 15);
      ctx.beginPath();
      ctx.moveTo(0, gy);
      for (let x = 0; x <= size; x += 32) {
        ctx.lineTo(x, gy + Math.sin(x * 0.05 + g + p) * 2.5);
      }
      ctx.stroke();
    }
    // 错缝
    const seamX = (p % 2 === 0 ? 0.33 : 0.66) * size;
    ctx.beginPath();
    ctx.moveTo(seamX, y);
    ctx.lineTo(seamX, y + plankH);
    ctx.stroke();
  }
  tex.update();
  return tex;
}

/**
 * 内置示例房间：6m × 5m，含桌（四条腿）、椅、柜、墙角。
 * 返回可用于碰撞与边界夹持的结构化数据。
 */
export function buildDemoRoom(scene: Scene): RoomBuildResult {
  const disposables: { dispose: () => void }[] = [];
  const furniture: Mesh[] = [];
  const colliders: Collider[] = [];

  // 地面
  const floorTex = woodTexture(scene);
  const floor = MeshBuilder.CreateGround("floor", { width: 6, height: 5, subdivisions: 2 }, scene);
  const floorMat = new StandardMaterial("floor-mat", scene);
  floorMat.diffuseTexture = floorTex;
  floorMat.specularColor = new Color3(0.05, 0.05, 0.05);
  floor.material = floorMat;
  disposables.push(floor, floorMat, floorTex);

  const wallMat = new StandardMaterial("wall-mat", scene);
  wallMat.diffuseColor = new Color3(0.86, 0.83, 0.78);
  wallMat.specularColor = Color3.Black();
  disposables.push(wallMat);

  // 三面墙（前侧开放，方便观察）
  const wallH = 2.8;
  const back = MeshBuilder.CreateBox("wall-back", { width: 6, height: wallH, depth: 0.12 }, scene);
  back.position.set(0, wallH / 2, -2.5);
  const left = MeshBuilder.CreateBox("wall-left", { width: 0.12, height: wallH, depth: 5 }, scene);
  left.position.set(-3, wallH / 2, 0);
  const right = MeshBuilder.CreateBox("wall-right", { width: 0.12, height: wallH, depth: 5 }, scene);
  right.position.set(3, wallH / 2, 0);
  for (const w of [back, left, right]) {
    w.material = wallMat;
    w.isPickable = false;
    disposables.push(w);
  }
  // 踢脚线
  const baseMat = new StandardMaterial("base-mat", scene);
  baseMat.diffuseColor = new Color3(0.55, 0.42, 0.3);
  const baseBack = MeshBuilder.CreateBox("base-back", { width: 6, height: 0.08, depth: 0.02 }, scene);
  baseBack.position.set(0, 0.04, -2.43);
  const baseLeft = MeshBuilder.CreateBox("base-left", { width: 0.02, height: 0.08, depth: 5 }, scene);
  baseLeft.position.set(-2.93, 0.04, 0);
  const baseRight = MeshBuilder.CreateBox("base-right", { width: 0.02, height: 0.08, depth: 5 }, scene);
  baseRight.position.set(2.93, 0.04, 0);
  for (const b of [baseBack, baseLeft, baseRight]) {
    b.material = baseMat;
    disposables.push(b);
  }
  disposables.push(baseMat);

  const woodMat = new StandardMaterial("wood-furniture", scene);
  woodMat.diffuseColor = new Color3(0.45, 0.3, 0.18);
  woodMat.specularColor = new Color3(0.12, 0.1, 0.08);
  disposables.push(woodMat);
  const darkWood = new StandardMaterial("dark-wood", scene);
  darkWood.diffuseColor = new Color3(0.3, 0.19, 0.11);
  disposables.push(darkWood);

  const addLeg = (name: string, x: number, z: number, h: number, r: number) => {
    const leg = MeshBuilder.CreateCylinder(name, { height: h, diameter: r * 2, tessellation: 12 }, scene);
    leg.position.set(x, h / 2, z);
    leg.material = woodMat;
    furniture.push(leg);
    disposables.push(leg);
    colliders.push({ id: name, kind: "cylinder", center: new Vector3(x, 0, z), radius: r, height: h });
  };

  // 餐桌 1.4 × 0.9，高 0.75，位于房间偏右
  const tableTop = MeshBuilder.CreateBox("table-top", { width: 1.4, height: 0.05, depth: 0.9 }, scene);
  tableTop.position.set(1.1, 0.75, -0.6);
  tableTop.material = woodMat;
  furniture.push(tableTop);
  disposables.push(tableTop);
  for (const [dx, dz] of [
    [-0.62, -0.38],
    [0.62, -0.38],
    [-0.62, 0.38],
    [0.62, 0.38]
  ]) {
    addLeg(`table-leg-${dx}-${dz}`, 1.1 + dx, -0.6 + dz, 0.73, 0.035);
  }

  // 椅子（带四条细腿）
  const chairSeat = MeshBuilder.CreateBox("chair-seat", { width: 0.45, height: 0.04, depth: 0.45 }, scene);
  chairSeat.position.set(1.1, 0.45, 0.35);
  chairSeat.material = darkWood;
  furniture.push(chairSeat);
  disposables.push(chairSeat);
  for (const [dx, dz] of [
    [-0.19, -0.19],
    [0.19, -0.19],
    [-0.19, 0.19],
    [0.19, 0.19]
  ]) {
    addLeg(`chair-leg-${dx}-${dz}`, 1.1 + dx, 0.35 + dz, 0.44, 0.022);
  }
  const chairBack = MeshBuilder.CreateBox("chair-back", { width: 0.45, height: 0.5, depth: 0.04 }, scene);
  chairBack.position.set(1.1, 0.72, 0.56);
  chairBack.material = darkWood;
  disposables.push(chairBack);

  // 矮柜（方盒碰撞），贴后墙
  const cabinet = MeshBuilder.CreateBox("cabinet", { width: 1.2, height: 0.8, depth: 0.45 }, scene);
  cabinet.position.set(-1.6, 0.4, -2.25);
  cabinet.material = darkWood;
  furniture.push(cabinet);
  disposables.push(cabinet);
  colliders.push({
    id: "cabinet",
    kind: "box",
    center: new Vector3(-1.6, 0, -2.25),
    halfExtents: new Vector3(0.6, 0.4, 0.225),
    yaw: 0,
    height: 0.8
  });

  // 铺装边界：比房间内净空略小，模拟实际可铺区域
  const b = 0.18;
  const boundary: Vector2Like[] = [
    { x: -3 + b, y: -2.5 + b },
    { x: 3 - b, y: -2.5 + b },
    { x: 3 - b, y: 2.5 - b },
    { x: -3 + b, y: 2.5 - b }
  ];

  return {
    floor,
    boundary,
    colliders,
    furniture,
    dispose: () => disposables.forEach((d) => d.dispose())
  };
}
