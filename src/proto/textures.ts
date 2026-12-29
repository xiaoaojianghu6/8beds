/**
 * 程序化 PBR 贴图与实时心电监护仪 Canvas 贴图生成器。
 * 确保地砖、墙面、织物与床头屏幕拥有真实的粗糙度变化与微颗粒质感，杜绝塑料纯色面。
 */
import * as THREE from "three";

export interface FloorTextures {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

export interface WallTextures {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  return [c, ctx];
}

export function createFloorTextures(): FloorTextures {
  const size = 512;
  const [dc, d] = makeCanvas(size, size);
  const [rc, r] = makeCanvas(size, size);
  const [bc, b] = makeCanvas(size, size);

  // 温润中灰青石板水磨石（大幅提亮，摆脱黑不溜秋，层次通透）
  d.fillStyle = "#365066";
  d.fillRect(0, 0, size, size);
  r.fillStyle = "#6e6e6e";
  r.fillRect(0, 0, size, size);
  b.fillStyle = "#909090";
  b.fillRect(0, 0, size, size);

  const tiles = 4;
  const step = size / tiles;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const shade = Math.round((rand() - 0.5) * 14);
      d.fillStyle = `rgb(${58 + shade}, ${84 + shade}, ${106 + shade})`;
      d.fillRect(tx * step + 2, ty * step + 2, step - 4, step - 4);

      const rough = Math.round(86 + rand() * 32);
      r.fillStyle = `rgb(${rough},${rough},${rough})`;
      r.fillRect(tx * step + 3, ty * step + 3, step - 6, step - 6);
    }
  }

  // 细腻水磨石骨料斑点
  for (let i = 0; i < 2200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const sz = 1 + rand() * 2.2;
    const bright = rand() > 0.55;
    d.fillStyle = bright ? "rgba(130, 174, 198, 0.08)" : "rgba(8, 16, 24, 0.14)";
    d.fillRect(x, y, sz, sz);
    const bv = bright ? 162 : 126;
    b.fillStyle = `rgb(${bv},${bv},${bv})`;
    b.fillRect(x, y, sz, sz);
  }

  // 哑光砖缝
  d.strokeStyle = "#101b26";
  d.lineWidth = 4;
  r.strokeStyle = "#dcdcdc"; // 砖缝哑光
  r.lineWidth = 5;
  b.strokeStyle = "#303030"; // 砖缝凹陷
  b.lineWidth = 5;
  for (let i = 0; i <= tiles; i++) {
    const p = i * step;
    d.beginPath(); d.moveTo(p, 0); d.lineTo(p, size); d.moveTo(0, p); d.lineTo(size, p); d.stroke();
    r.beginPath(); r.moveTo(p, 0); r.lineTo(p, size); r.moveTo(0, p); r.lineTo(size, p); r.stroke();
    b.beginPath(); b.moveTo(p, 0); b.lineTo(p, size); b.moveTo(0, p); b.lineTo(size, p); b.stroke();
  }

  const map = new THREE.CanvasTexture(dc);
  map.colorSpace = THREE.SRGBColorSpace;
  const roughnessMap = new THREE.CanvasTexture(rc);
  const bumpMap = new THREE.CanvasTexture(bc);

  for (const t of [map, roughnessMap, bumpMap]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3.2, 1.9);
    t.anisotropy = 4;
  }
  return { map, roughnessMap, bumpMap };
}

export function createWallTextures(): WallTextures {
  const size = 256;
  const [dc, d] = makeCanvas(size, size);
  const [bc, b] = makeCanvas(size, size);

  d.fillStyle = "#3a5268";
  d.fillRect(0, 0, size, size);
  b.fillStyle = "#808080";
  b.fillRect(0, 0, size, size);

  // 哑光墙漆细微颗粒
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 2400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const light = rand() > 0.5;
    d.fillStyle = light ? "rgba(180,210,228,0.035)" : "rgba(6,12,18,0.055)";
    d.fillRect(x, y, 2, 2);
    b.fillStyle = light ? "rgba(170,170,170,0.4)" : "rgba(95,95,95,0.4)";
    b.fillRect(x, y, 2, 2);
  }

  // 轻微水平护墙板暗缝
  d.fillStyle = "rgba(10, 18, 26, 0.25)";
  d.fillRect(0, 168, size, 3);

  const map = new THREE.CanvasTexture(dc);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bc);
  for (const t of [map, bumpMap]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2.5, 1);
  }
  return { map, bumpMap };
}

export function createFabricTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  // 温和鼠尾草蓝灰织物底色，在暗夜地板上清晰柔和不沉闷
  ctx.fillStyle = "#628b9c";
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? "rgba(255,250,240,0.065)" : "rgba(18,32,44,0.055)";
    ctx.fillRect(0, y, 128, 2);
  }
  for (let x = 0; x < 128; x += 6) {
    ctx.fillStyle = "rgba(255,250,240,0.035)";
    ctx.fillRect(x, 0, 1, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

export function createMoonlightGradient(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  // 边缘羽化严格收敛在画布内（r <= 122），彻底消除光斑四边硬边界
  const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 122);
  g.addColorStop(0, "rgba(162, 220, 250, 0.32)");
  g.addColorStop(0.48, "rgba(120, 188, 228, 0.14)");
  g.addColorStop(1, "rgba(120, 188, 228, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

export function createStainTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 118);
  g.addColorStop(0, "rgba(226, 166, 72, 0.58)");
  g.addColorStop(0.48, "rgba(186, 128, 42, 0.30)");
  g.addColorStop(1, "rgba(186, 128, 42, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  // 边缘有机斑点
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const rad = 52 + (i % 4) * 14;
    ctx.fillStyle = "rgba(226, 166, 72, 0.2)";
    ctx.beginPath();
    ctx.arc(128 + Math.cos(a) * rad, 128 + Math.sin(a) * rad, 14 + (i % 3) * 8, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

export function createNightSkyTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "#0b1a30");
  g.addColorStop(0.55, "#153052");
  g.addColorStop(1, "#1e3d5e");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);

  // 星星
  let seed = 9001;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 90; i++) {
    const x = rand() * 512;
    const y = rand() * 140;
    const r = rand() > 0.85 ? 1.5 : 0.85;
    ctx.fillStyle = `rgba(220, 240, 255, ${0.3 + rand() * 0.6})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 为左墙三扇内嵌窗洞生成连续深邃的夜景背板纹理（无任何飘浮在墙外的 3D 楼体）。 */
export function createWindowSceneTexture(index: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 360);
  const g = ctx.createLinearGradient(0, 0, 0, 360);
  g.addColorStop(0, "#061121");
  g.addColorStop(0.52, "#0f2642");
  g.addColorStop(0.86, "#1b3856");
  g.addColorStop(1, "#122436");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 360);

  let seed = 7711 + index * 313;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // 星星
  for (let i = 0; i < 42; i++) {
    const x = rand() * 256;
    const y = rand() * 195;
    const r = rand() > 0.86 ? 1.5 : 0.85;
    ctx.fillStyle = `rgba(218, 236, 255, ${0.28 + rand() * 0.56})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 第一扇窗内嵌柔和清冷满月与淡青月晕
  if (index === 0) {
    const mx = 166;
    const my = 96;
    const halo = ctx.createRadialGradient(mx, my, 12, mx, my, 84);
    halo.addColorStop(0, "rgba(196, 228, 255, 0.36)");
    halo.addColorStop(0.42, "rgba(130, 184, 228, 0.14)");
    halo.addColorStop(1, "rgba(130, 184, 228, 0)");
    ctx.fillStyle = halo;
    ctx.fillRect(mx - 90, my - 90, 180, 180);

    ctx.fillStyle = "#dceafa";
    ctx.beginPath();
    ctx.arc(mx, my, 24, 0, Math.PI * 2);
    ctx.fill();
    // 淡淡月海纹理
    ctx.fillStyle = "rgba(142, 168, 198, 0.22)";
    ctx.beginPath();
    ctx.arc(mx - 6, my - 4, 8, 0, Math.PI * 2);
    ctx.arc(mx + 8, my + 6, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  // 轻薄夜云
  ctx.fillStyle = "rgba(128, 168, 206, 0.08)";
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.ellipse(40 + i * 95 + (index * 23) % 40, 148 + (i % 2) * 26, 72, 10, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 远层城市剪影
  const farSkyline: number[][] = [
    [0, 118, 54], [48, 142, 62], [104, 106, 50], [148, 134, 62], [202, 112, 60],
  ];
  ctx.fillStyle = "#0e1d30";
  for (const [bx, h, bw] of farSkyline) {
    const jitter = ((index * 17 + bx) % 24) - 10;
    ctx.fillRect(bx, 360 - (h + jitter), bw, h + jitter);
  }

  // 近层屋顶剪影 + 稀疏暖色窗灯
  const nearSkyline: number[][] = [
    [-6, 86, 68], [58, 108, 56], [110, 74, 64], [170, 98, 52], [218, 82, 48],
  ];
  ctx.fillStyle = "#07101c";
  for (let bi = 0; bi < nearSkyline.length; bi++) {
    const [bx, hBase, bw] = nearSkyline[bi];
    const h = hBase + ((index * 29 + bi * 13) % 26) - 10;
    const topY = 360 - h;
    ctx.fillRect(bx, topY, bw, h);
    for (let wy = topY + 14; wy < 346; wy += 18) {
      for (let wx = bx + 10; wx < bx + bw - 12; wx += 14) {
        if (rand() > 0.72) {
          ctx.fillStyle = rand() > 0.35 ? "rgba(232, 190, 110, 0.78)" : "rgba(130, 192, 214, 0.42)";
          ctx.fillRect(wx, wy, 5, 7);
        }
      }
    }
    ctx.fillStyle = "#07101c";
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 通关胜利时的黎明窗景背板（同一套城市屋顶剪影，转为温润粉金晨曦）。 */
export function createWindowDawnTexture(index: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 360);
  const g = ctx.createLinearGradient(0, 0, 0, 360);
  g.addColorStop(0, "#3a567d");
  g.addColorStop(0.38, "#8f6e84");
  g.addColorStop(0.72, "#e49b6c");
  g.addColorStop(1, "#ffd599");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 360);

  // 第 1/2 扇窗之间浮现柔和金晖日出
  if (index === 1 || index === 2) {
    const sx = index === 1 ? 210 : 44;
    const sy = 250;
    const sunHalo = ctx.createRadialGradient(sx, sy, 10, sx, sy, 150);
    sunHalo.addColorStop(0, "rgba(255, 244, 214, 0.85)");
    sunHalo.addColorStop(0.45, "rgba(255, 206, 134, 0.42)");
    sunHalo.addColorStop(1, "rgba(255, 190, 120, 0)");
    ctx.fillStyle = sunHalo;
    ctx.fillRect(0, 0, 256, 360);
  }

  // 柔和晨雾云缕
  ctx.fillStyle = "rgba(255, 232, 204, 0.22)";
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.ellipse(38 + i * 92 + (index * 21) % 30, 136 + (i % 2) * 34, 78, 11, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 同构远近屋顶剪影（略微染上暖晨雾色）
  const farSkyline: number[][] = [
    [0, 118, 54], [48, 142, 62], [104, 106, 50], [148, 134, 62], [202, 112, 60],
  ];
  ctx.fillStyle = "#524c62";
  for (const [bx, h, bw] of farSkyline) {
    const jitter = ((index * 17 + bx) % 24) - 10;
    ctx.fillRect(bx, 360 - (h + jitter), bw, h + jitter);
  }

  const nearSkyline: number[][] = [
    [-6, 86, 68], [58, 108, 56], [110, 74, 64], [170, 98, 52], [218, 82, 48],
  ];
  ctx.fillStyle = "#2d3242";
  for (let bi = 0; bi < nearSkyline.length; bi++) {
    const [bx, hBase, bw] = nearSkyline[bi];
    const h = hBase + ((index * 29 + bi * 13) % 26) - 10;
    ctx.fillRect(bx, 360 - h, bw, h);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 后墙值班信息白板/软木板 Canvas 纹理，替代多余壁灯填充视觉节奏。 */
export function createDutyBoardTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  ctx.fillStyle = "#2b3d4a";
  ctx.fillRect(0, 0, 512, 256);

  // 细暗格线
  ctx.strokeStyle = "rgba(164, 200, 218, 0.08)";
  ctx.lineWidth = 1;
  for (let x = 24; x < 512; x += 28) {
    ctx.beginPath(); ctx.moveTo(x, 12); ctx.lineTo(x, 244); ctx.stroke();
  }
  for (let y = 24; y < 256; y += 28) {
    ctx.beginPath(); ctx.moveTo(12, y); ctx.lineTo(500, y); ctx.stroke();
  }

  // 左侧八张床平面简图
  ctx.strokeStyle = "rgba(218, 232, 238, 0.42)";
  ctx.lineWidth = 2;
  ctx.strokeRect(26, 48, 230, 168);
  ctx.fillStyle = "rgba(220, 234, 242, 0.65)";
  ctx.font = "bold 16px sans-serif";
  ctx.fillText("NIGHT SHIFT · 01-08", 28, 34);

  for (let r = 0; r < 2; r++) {
    for (let col = 0; col < 4; col++) {
      const bx = 42 + col * 52;
      const by = 66 + r * 78;
      ctx.fillStyle = "rgba(104, 152, 168, 0.28)";
      ctx.fillRect(bx, by, 38, 52);
      ctx.strokeStyle = "rgba(196, 224, 236, 0.55)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx, by, 38, 52);
    }
  }

  // 右侧钉住的米黄值班便签与红/青磁扣
  const notes = [
    { x: 286, y: 36, w: 94, h: 112, rot: -0.04, col: "#dfd2b4", pin: "#d46a5c" },
    { x: 394, y: 52, w: 90, h: 92, rot: 0.05, col: "#c9d9d8", pin: "#5eb8c9" },
    { x: 304, y: 162, w: 158, h: 66, rot: -0.015, col: "#e4d8c0", pin: "#e2b25c" },
  ];
  for (const n of notes) {
    ctx.save();
    ctx.translate(n.x + n.w / 2, n.y + n.h / 2);
    ctx.rotate(n.rot);
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.fillRect(-n.w / 2 + 3, -n.h / 2 + 4, n.w, n.h);
    ctx.fillStyle = n.col;
    ctx.fillRect(-n.w / 2, -n.h / 2, n.w, n.h);
    ctx.strokeStyle = "rgba(42, 54, 62, 0.35)";
    ctx.lineWidth = 1.5;
    for (let ly = -n.h / 2 + 24; ly < n.h / 2 - 10; ly += 14) {
      ctx.beginPath();
      ctx.moveTo(-n.w / 2 + 12, ly);
      ctx.lineTo(n.w / 2 - 14, ly);
      ctx.stroke();
    }
    ctx.fillStyle = n.pin;
    ctx.beginPath();
    ctx.arc(0, -n.h / 2 + 9, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export type PatientEyeMood = "mild" | "moderate" | "critical" | "disruptive";

/** 床上病患的风格化高对比度眼睛贴图（128x64 透明底，区分轻/中/危重螺旋眼/神志不清）。 */
export function createPatientFaceTexture(mood: PatientEyeMood): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 64);
  ctx.clearRect(0, 0, 128, 64);

  const ink = "#1a2028";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const drawCatchlightEye = (cx: number, cy: number, rx: number, ry: number) => {
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(cx + rx * 0.34, cy - ry * 0.32, Math.max(2.0, rx * 0.30), 0, Math.PI * 2);
    ctx.fill();
  };

  if (mood === "mild") {
    // 轻症：放松的弯眉 + 明亮小圆眼
    ctx.strokeStyle = "#483d38";
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(36, 28, 12, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(92, 28, 12, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();

    drawCatchlightEye(36, 38, 7.2, 6.2);
    drawCatchlightEye(92, 38, 7.2, 6.2);
  } else if (mood === "moderate") {
    // 中症：微蹙担忧八字眉 + 淡红晕 + 小圆眼
    ctx.fillStyle = "rgba(220, 118, 102, 0.28)";
    ctx.beginPath();
    ctx.ellipse(24, 49, 11, 5.5, 0, 0, Math.PI * 2);
    ctx.ellipse(104, 49, 11, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#3a2f2b";
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(22, 24);
    ctx.lineTo(48, 16);
    ctx.moveTo(106, 24);
    ctx.lineTo(80, 16);
    ctx.stroke();

    drawCatchlightEye(36, 37, 7.4, 6.8);
    drawCatchlightEye(92, 37, 7.4, 6.8);
  } else if (mood === "critical") {
    // 危重：清晰醒目的多圈晕眩螺旋眼 @ @（远景一眼可辨）
    ctx.strokeStyle = ink;
    ctx.lineWidth = 4.2;
    for (const cx of [35, 93]) {
      ctx.beginPath();
      const turns = 2.25;
      const steps = 42;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const ang = t * turns * Math.PI * 2;
        const rad = 2.0 + t * 14.5;
        const x = cx + Math.cos(ang) * rad;
        const y = 34 + Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else {
    // 神志不清：一大一小惊惶圆圈眼 + 紧张折眉
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(20, 17); ctx.lineTo(34, 11); ctx.lineTo(48, 18);
    ctx.moveTo(80, 18); ctx.lineTo(94, 11); ctx.lineTo(108, 17);
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3.8;
    ctx.beginPath(); ctx.arc(36, 38, 12.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(92, 38, 8.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    ctx.fillStyle = ink;
    ctx.beginPath(); ctx.arc(34, 38, 4.0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(94, 38, 3.2, 0, Math.PI * 2); ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface EcgMonitor {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
}

export function createEcgMonitor(): EcgMonitor {
  const [canvas, ctx] = makeCanvas(128, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { canvas, ctx, texture };
}

export function drawEcgFrame(
  mon: EcgMonitor,
  time: number,
  tier: number | null,
  flatline = false,
): void {
  const { ctx, canvas } = mon;
  ctx.fillStyle = flatline ? "#1a0608" : "#08141c";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // 细背景网格
  ctx.strokeStyle = flatline ? "rgba(255, 72, 72, 0.22)" : "rgba(86, 180, 196, 0.14)";
  ctx.lineWidth = 1;
  for (let x = 0; x < 128; x += 16) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 64); ctx.stroke();
  }
  for (let y = 0; y < 64; y += 16) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke();
  }

  // 心跳归零平线 + 闪烁 00 告警
  if (flatline) {
    const pulse = 0.65 + Math.sin(time * 9) * 0.35;
    ctx.strokeStyle = `rgba(255, 58, 58, ${pulse.toFixed(2)})`;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(0, 36);
    ctx.lineTo(128, 36);
    ctx.stroke();
    ctx.fillStyle = `rgba(255, 86, 86, ${pulse.toFixed(2)})`;
    ctx.font = "bold 14px monospace";
    ctx.fillText("00", 100, 18);
    mon.texture.needsUpdate = true;
    return;
  }

  if (tier == null) {
    ctx.strokeStyle = "rgba(120, 160, 180, 0.45)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 34);
    ctx.lineTo(128, 34);
    ctx.stroke();
    mon.texture.needsUpdate = true;
    return;
  }

  const col = tier >= 2 ? "#ff5c5c" : tier === 1 ? "#f6ba50" : "#4ee0a2";
  const speed = tier >= 2 ? 2.4 : tier === 1 ? 1.5 : 0.9;
  const amp = tier >= 2 ? 22 : tier === 1 ? 16 : 12;

  ctx.strokeStyle = col;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  for (let x = 0; x <= 128; x += 2) {
    const phase = ((x / 64) + time * speed) % 1;
    let y = 36;
    if (phase > 0.18 && phase < 0.24) y -= 4;
    else if (phase > 0.30 && phase < 0.34) y += 5;
    else if (phase >= 0.34 && phase < 0.39) y -= amp;
    else if (phase >= 0.39 && phase < 0.44) y += amp * 0.65;
    else if (phase > 0.56 && phase < 0.66) y -= 6;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  mon.texture.needsUpdate = true;
}
