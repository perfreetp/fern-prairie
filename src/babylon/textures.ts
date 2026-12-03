import { DynamicTexture, Texture } from "@babylonjs/core";
import type { Scene } from "@babylonjs/core/scene";

/** 程序化织锦挂毯纹理：色织图案 + 灰度凹凸（绒面起伏） */
export function createTapestryTextures(scene: Scene, size = 512) {
  // ---------- 漫反射：古典边框 + 中心团花 ----------
  const diffuse = new DynamicTexture("tapestry-diffuse", { width: size, height: size }, scene, false);
  const ctx = diffuse.getContext() as CanvasRenderingContext2D;

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, "#7a1f24");
  grad.addColorStop(0.5, "#8f2a2c");
  grad.addColorStop(1, "#68181d");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // 织物经纬细纹
  ctx.globalAlpha = 0.12;
  for (let i = 0; i < size; i += 3) {
    ctx.fillStyle = i % 6 === 0 ? "#ffffff" : "#000000";
    ctx.fillRect(i, 0, 1, size);
    ctx.fillRect(0, i, size, 1);
  }
  ctx.globalAlpha = 1;

  // 外边框（藏蓝 + 金线）
  const m = size * 0.055;
  ctx.lineWidth = m * 0.5;
  ctx.strokeStyle = "#1d2a4a";
  ctx.strokeRect(m * 0.6, m * 0.6, size - m * 1.2, size - m * 1.2);
  ctx.lineWidth = m * 0.12;
  ctx.strokeStyle = "#c9a45c";
  ctx.strokeRect(m * 1.05, m * 1.05, size - m * 2.1, size - m * 2.1);

  // 边框内重复纹样
  const inner = m * 1.5;
  ctx.strokeStyle = "#c9a45c";
  ctx.fillStyle = "#c9a45c";
  ctx.lineWidth = 3;
  const band = m * 0.9;
  const step = size / 16;
  for (let i = 0; i < 16; i++) {
    const t = inner + step * (i + 0.5);
    drawDiamond(ctx, t, inner - band * 0.45, band * 0.42);
    drawDiamond(ctx, t, size - inner + band * 0.45, band * 0.42);
    drawDiamond(ctx, inner - band * 0.45, t, band * 0.42);
    drawDiamond(ctx, size - inner + band * 0.45, t, band * 0.42);
  }

  // 中心团花
  const c = size / 2;
  const palette = ["#c9a45c", "#2f4a7a", "#a03a3a", "#e0c98a"];
  for (let ring = 5; ring >= 1; ring--) {
    const r = (size * 0.28 * ring) / 5;
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.fillStyle = palette[ring % palette.length];
    ctx.globalAlpha = ring === 1 ? 0.95 : 0.55;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.ellipse(
      c + Math.cos(a) * size * 0.16,
      c + Math.sin(a) * size * 0.16,
      size * 0.045,
      size * 0.018,
      a,
      0,
      Math.PI * 2
    );
    ctx.fillStyle = k % 2 ? "#e0c98a" : "#1d2a4a";
    ctx.fill();
  }
  // 四角角花
  for (const [sx, sy] of [
    [inner * 2.1, inner * 2.1],
    [size - inner * 2.1, inner * 2.1],
    [inner * 2.1, size - inner * 2.1],
    [size - inner * 2.1, size - inner * 2.1]
  ]) {
    ctx.beginPath();
    ctx.arc(sx, sy, size * 0.05, 0, Math.PI * 2);
    ctx.fillStyle = "#2f4a7a";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sx, sy, size * 0.028, 0, Math.PI * 2);
    ctx.fillStyle = "#c9a45c";
    ctx.fill();
  }
  diffuse.hasAlpha = false;
  diffuse.update();

  // ---------- 凹凸：灰度织物浮雕 ----------
  const bump = new DynamicTexture("tapestry-bump", { width: size, height: size }, scene, false);
  const bctx = bump.getContext() as CanvasRenderingContext2D;
  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, size, size);
  bctx.globalAlpha = 0.5;
  for (let i = 0; i < size; i += 2) {
    bctx.fillStyle = i % 4 === 0 ? "#9a9a9a" : "#666666";
    bctx.fillRect(i, 0, 1, size);
    bctx.fillRect(0, i, size, 1);
  }
  bctx.globalAlpha = 1;
  // 凸起的边框与团花
  bctx.strokeStyle = "#b8b8b8";
  bctx.lineWidth = m * 0.5;
  bctx.strokeRect(m * 0.6, m * 0.6, size - m * 1.2, size - m * 1.2);
  bctx.lineWidth = m * 0.12;
  bctx.strokeRect(m * 1.05, m * 1.05, size - m * 2.1, size - m * 2.1);
  for (let ring = 5; ring >= 1; ring--) {
    bctx.beginPath();
    bctx.arc(c, c, (size * 0.28 * ring) / 5, 0, Math.PI * 2);
    bctx.fillStyle = ring % 2 ? "#a8a8a8" : "#909090";
    bctx.fill();
  }
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    bctx.beginPath();
    bctx.ellipse(
      c + Math.cos(a) * size * 0.16,
      c + Math.sin(a) * size * 0.16,
      size * 0.045,
      size * 0.018,
      a,
      0,
      Math.PI * 2
    );
    bctx.fillStyle = "#c0c0c0";
    bctx.fill();
  }
  bump.update();

  // 显式钳制：保证不同 GPU/驱动（含 SwiftShader）下整幅采样一致
  for (const t of [diffuse, bump]) {
    t.wrapU = Texture.CLAMP_ADDRESSMODE;
    t.wrapV = Texture.CLAMP_ADDRESSMODE;
    t.updateSamplingMode(Texture.BILINEAR_SAMPLINGMODE);
    t.anisotropicFilteringLevel = 4;
  }

  return { diffuse, bump };
}

function drawDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
  ctx.stroke();
}
