/**
 * 统一风格的 3D 微缩病房建模模块（Three.js）。
 * 全部建筑、病床、患者、医生、走廊长椅与等候人物共享同一套光影、阴影与材质管线，
 * 杜绝「2D 贴纸 + 简陋方块/圆柱」的拼贴感。
 */
import * as THREE from "three";
import {
  createDutyBoardTexture,
  createEcgMonitor,
  createFloorTextures,
  createMoonlightGradient,
  createWallTextures,
  createWindowDawnTexture,
  createWindowSceneTexture,
  type EcgMonitor,
} from "./textures";

export const WARD_X_MIN = -5.2;
export const WARD_X_MAX = 5.2;
export const WARD_Z_MIN = -3.0;
export const WARD_Z_MAX = 3.0;

export const BED_WORLD_POS: Record<number, { x: number; z: number }> = {
  1: { x: -3.45, z: -1.62 },
  2: { x: -1.45, z: -1.62 },
  3: { x: 0.55, z: -1.62 },
  4: { x: 2.55, z: -1.62 },
  5: { x: -3.45, z: 1.62 },
  6: { x: -1.45, z: 1.62 },
  7: { x: 0.55, z: 1.62 },
  8: { x: 2.55, z: 1.62 },
};

export const SANITIZER_WORLD = new THREE.Vector3(4.35, 1.18, -2.84);
export const DOOR_WORLD = new THREE.Vector3(5.05, 0, 0);
export const DOCTOR_HOME_POS = new THREE.Vector3(3.75, 0, 0.12);

export interface BedRig {
  id: number;
  group: THREE.Group;
  frameFallback: THREE.Group;
  frameSlot: THREE.Group;
  ivFallback: THREE.Group;
  ivSlot: THREE.Group;
  hitMesh: THREE.Mesh;
  patientGroup: THREE.Group;
  emptyFoldedBlanket: THREE.Mesh;
  blanketMesh: THREE.Mesh;
  headSkin: THREE.Mesh;
  hairGroup: THREE.Group;
  hairMat: THREE.MeshStandardMaterial;
  gownMat: THREE.MeshStandardMaterial;
  patientCap: THREE.Group;
  patientCapMat: THREE.MeshStandardMaterial;
  feverTowel: THREE.Group;
  faceMask: THREE.Group;
  faceEyesMat: THREE.MeshBasicMaterial;
  traumaBandage: THREE.Group;
  oxygenMask: THREE.Group;
  feverTintMat: THREE.MeshStandardMaterial;
  ecg: EcgMonitor;
  statusLight: THREE.PointLight;
  statusBulbMat: THREE.MeshStandardMaterial;
  selectFrame: THREE.Group;
  selectFrameMat: THREE.MeshBasicMaterial;
  criticalRing: THREE.Mesh;
  criticalPulse: THREE.Mesh;
  stainDecal: THREE.Mesh;
  disruptiveRing: THREE.Mesh;
}

export interface DoctorRig {
  group: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  tabletGlowMat: THREE.MeshStandardMaterial;
}

export interface CurtainRig {
  group: THREE.Group;
  mesh: THREE.Mesh;
  rail: THREE.Mesh;
  mat: THREE.MeshPhysicalMaterial;
}

export interface WaitingPersonRig {
  group: THREE.Group;
  beaconMat: THREE.MeshStandardMaterial;
  beacon: THREE.Mesh;
  bodyMat: THREE.MeshStandardMaterial;
}

function roundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

const WAIT_SHIRTS = [0xd49658, 0x6ea394, 0xc47b6c, 0x7a96b8];
const WAIT_HAIR = [0x262d36, 0x3a2c24, 0x2b3036, 0x4b4642];
const WAIT_CAPS = [0xdcd2be, 0x7d9890, 0xb8866c, 0x7a8fa6];

/** 打造一个自然坐在木条长椅上的精致微缩候诊患者（针织帽、分片发丝、开衫领口、候诊单与部分口罩）。 */
export function buildWaitingPerson(colorIdx = 0): WaitingPersonRig {
  const group = new THREE.Group();

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe0bfa6, roughness: 0.70 });
  const hairMat = new THREE.MeshStandardMaterial({
    color: WAIT_HAIR[colorIdx % WAIT_HAIR.length],
    roughness: 0.86,
  });
  const bodyMat = new THREE.MeshStandardMaterial({
    color: WAIT_SHIRTS[colorIdx % WAIT_SHIRTS.length],
    roughness: 0.82,
  });
  const innerShirtMat = new THREE.MeshStandardMaterial({ color: 0xebe6db, roughness: 0.88 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x314252, roughness: 0.86 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x1c242e, roughness: 0.68 });
  const maskMat = new THREE.MeshStandardMaterial({ color: 0xbfe2ee, roughness: 0.75 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.30 });

  // 坐姿弯曲大腿与小腿（臀部坐在 y=0.45 椅面，双脚着地 y=0.03）
  for (const sx of [-0.09, 0.09]) {
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.24, 5, 10), pantsMat);
    thigh.rotation.x = Math.PI / 2;
    thigh.position.set(sx, 0.49, 0.14);
    thigh.castShadow = true;
    group.add(thigh);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.30, 5, 10), pantsMat);
    shin.position.set(sx, 0.26, 0.27);
    shin.castShadow = true;
    group.add(shin);

    const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.08, 4, 8), shoeMat);
    shoe.rotation.x = Math.PI / 2;
    shoe.position.set(sx, 0.04, 0.32);
    shoe.castShadow = true;
    group.add(shoe);
  }

  // 轻微前倾开衫躯干 + 内搭白领
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.138, 0.30, 6, 12), bodyMat);
  torso.scale.set(1.06, 1, 0.74);
  torso.position.set(0, 0.74, 0.02);
  torso.rotation.x = 0.08;
  torso.castShadow = true;
  group.add(torso);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.092, 0.06, 14), innerShirtMat);
  collar.position.set(0, 0.91, 0.035);
  collar.rotation.x = 0.12;
  group.add(collar);

  // 自然搭在膝前的袖口双臂 + 双手捏着淡黄候诊号纸
  for (const sx of [-0.185, 0.185]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.043, 0.24, 5, 10), bodyMat);
    arm.position.set(sx, 0.69, 0.11);
    arm.rotation.set(-0.62, 0, sx < 0 ? 0.18 : -0.18);
    arm.castShadow = true;
    group.add(arm);

    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.039, 0.008, 6, 12), innerShirtMat);
    cuff.position.set(sx * 0.88, 0.60, 0.20);
    cuff.rotation.x = Math.PI * 0.32;
    group.add(cuff);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.034, 8, 8), skinMat);
    hand.position.set(sx * 0.56, 0.58, 0.22);
    group.add(hand);
  }
  const slip = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.008, 0.075),
    new THREE.MeshStandardMaterial({ color: 0xf2ebd8, roughness: 0.88 }),
  );
  slip.position.set(0, 0.58, 0.23);
  slip.rotation.set(-0.28, 0.18, 0);
  group.add(slip);

  // 头部、小耳朵与微缩眉眼
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.128, 16, 14), skinMat);
  head.position.set(0, 1.07, 0.04);
  head.castShadow = true;
  group.add(head);

  for (const ex of [-0.124, 0.124]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 8), skinMat);
    ear.scale.set(0.65, 1, 0.85);
    ear.position.set(ex, 1.06, 0.04);
    group.add(ear);
  }
  const highlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (const ex of [-0.042, 0.042]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0145, 10, 8), eyeMat);
    eye.scale.set(1.0, 0.96, 0.72);
    eye.position.set(ex, 1.076, 0.159);
    group.add(eye);
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.0042, 6, 6), highlightMat);
    spark.position.set(ex + 0.005, 1.081, 0.168);
    group.add(spark);
  }

  // 偶数位戴软针织帽或暖围巾，奇数位分片层次短发（1 号戴纯装饰医用口罩，与剧透无关）
  const useBeanie = colorIdx % 2 === 0;
  if (useBeanie) {
    const capMat = new THREE.MeshStandardMaterial({
      color: WAIT_CAPS[colorIdx % WAIT_CAPS.length],
      roughness: 0.9,
    });
    const capDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.135, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
      capMat,
    );
    capDome.position.set(0, 1.095, 0.028);
    capDome.rotation.x = -0.24;
    group.add(capDome);

    const brim = new THREE.Mesh(new THREE.TorusGeometry(0.126, 0.022, 8, 22), capMat);
    brim.position.set(0, 1.115, 0.032);
    brim.rotation.x = Math.PI / 2 - 0.24;
    group.add(brim);

    // 颈部小针织围巾
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.026, 8, 18), capMat);
    scarf.position.set(0, 0.935, 0.038);
    scarf.rotation.x = Math.PI / 2 + 0.1;
    group.add(scarf);
  } else {
    const crown = new THREE.Mesh(
      new THREE.SphereGeometry(0.134, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.54),
      hairMat,
    );
    crown.position.set(0, 1.09, 0.024);
    crown.rotation.x = -0.32;
    group.add(crown);

    const bang = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.11, 5, 10), hairMat);
    bang.rotation.set(0, 0.2, Math.PI / 2 - 0.22);
    bang.position.set(-0.02, 1.158, 0.118);
    group.add(bang);

    const backLock = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10), hairMat);
    backLock.scale.set(1.0, 0.88, 0.72);
    backLock.position.set(0, 1.055, -0.055);
    group.add(backLock);
  }

  // 纯装饰性医用口罩（仅槽位 1，与传播机制完全解耦），补齐挂到双耳的白绳
  if (colorIdx === 1) {
    const mask = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.088, 0.068, 14, 1, true, -0.95, 1.9), maskMat);
    mask.position.set(0, 1.032, 0.086);
    mask.material.side = THREE.DoubleSide;
    group.add(mask);

    const earLoopMat = new THREE.MeshStandardMaterial({ color: 0xf4f8fa, roughness: 0.72 });
    for (const sx of [-1, 1]) {
      const loopCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx * 0.072, 1.056, 0.140),
        new THREE.Vector3(sx * 0.120, 1.064, 0.088),
        new THREE.Vector3(sx * 0.130, 1.062, 0.032),
        new THREE.Vector3(sx * 0.118, 1.028, 0.056),
        new THREE.Vector3(sx * 0.072, 1.008, 0.134),
      ]);
      const loopMesh = new THREE.Mesh(new THREE.TubeGeometry(loopCurve, 14, 0.0046, 6, false), earLoopMat);
      group.add(loopMesh);
    }
  }

  // 头顶病情小光珠
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xe2a648,
    emissive: 0xe2a648,
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.060, 12, 12), beaconMat);
  beacon.position.set(0, 1.35, 0.04);
  group.add(beacon);

  return { group, beaconMat, beacon, bodyMat };
}

/** 打造可关节摆臂迈步的精致微缩 3D 夜班医生（修身白大褂、金属细框眼镜、护士/值班帽、听诊器听头、发髻与平板）。 */
export function buildDoctorRig(): DoctorRig {
  const group = new THREE.Group();

  const coatMat = new THREE.MeshStandardMaterial({
    color: 0xe6eef2,
    roughness: 0.64,
    side: THREE.DoubleSide,
  });
  const lapelMat = new THREE.MeshStandardMaterial({ color: 0xf4f8fa, roughness: 0.58 });
  const scrubMat = new THREE.MeshStandardMaterial({ color: 0x326f7e, roughness: 0.72 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xdcbca3, roughness: 0.68 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x22272f, roughness: 0.84 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x161e26, roughness: 0.58 });
  const stethTubeMat = new THREE.MeshStandardMaterial({ color: 0x1d2934, roughness: 0.45 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0xc2ccd4, metalness: 0.72, roughness: 0.26 });
  const tealTrimMat = new THREE.MeshStandardMaterial({ color: 0x4fb4c8, roughness: 0.42 });
  const tabletMat = new THREE.MeshStandardMaterial({ color: 0x1d2c38, metalness: 0.45, roughness: 0.35 });
  const tabletGlowMat = new THREE.MeshStandardMaterial({
    color: 0x7ce6f5,
    emissive: 0x56c8dc,
    emissiveIntensity: 1.85,
    roughness: 0.15,
  });

  // 左/右腿关节（更利落的比例）
  const makeLeg = (sx: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(sx, 0.46, 0);
    const pant = new THREE.Mesh(new THREE.CapsuleGeometry(0.050, 0.30, 5, 10), scrubMat);
    pant.position.y = -0.22;
    pant.castShadow = true;
    pivot.add(pant);
    const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.075, 4, 8), shoeMat);
    shoe.rotation.x = Math.PI / 2;
    shoe.position.set(0, -0.43, 0.032);
    shoe.castShadow = true;
    pivot.add(shoe);
    return pivot;
  };
  const leftLeg = makeLeg(-0.078);
  const rightLeg = makeLeg(0.078);
  group.add(leftLeg, rightLeg);

  // 修身洗手衣内搭躯干
  const inner = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.34, 6, 14), scrubMat);
  inner.scale.set(1.02, 1, 0.66);
  inner.position.set(0, 0.72, 0);
  inner.castShadow = true;
  group.add(inner);

  // 薄款修身前开襟白大褂（告别笨重方肩与厚桶身）
  const coatShell = new THREE.Mesh(
    new THREE.CylinderGeometry(0.136, 0.168, 0.56, 18, 1, true, 0.36, Math.PI * 1.78),
    coatMat,
  );
  coatShell.position.set(0, 0.62, -0.008);
  coatShell.rotation.y = Math.PI * 0.11;
  coatShell.castShadow = true;
  group.add(coatShell);

  // 圆润柔肩
  const shoulderCap = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.22, 6, 12), coatMat);
  shoulderCap.rotation.z = Math.PI / 2;
  shoulderCap.scale.set(0.95, 1, 0.92);
  shoulderCap.position.set(0, 0.90, -0.006);
  shoulderCap.castShadow = true;
  group.add(shoulderCap);

  // 左右精致翻领 + 左胸口袋与青色笔帽 + 胸牌
  for (const sx of [-1, 1]) {
    const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.16, 0.018), lapelMat);
    lapel.position.set(sx * 0.062, 0.825, 0.082);
    lapel.rotation.set(-0.22, sx * -0.18, sx * 0.26);
    group.add(lapel);
  }
  const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 0.010), lapelMat);
  pocket.position.set(0.072, 0.74, 0.128);
  group.add(pocket);
  const pen = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.045, 6), tealTrimMat);
  pen.position.set(0.064, 0.778, 0.128);
  group.add(pen);

  const badge = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.032, 0.008), lapelMat);
  badge.position.set(-0.076, 0.755, 0.126);
  group.add(badge);
  const badgeBar = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.009, 0.009), tealTrimMat);
  badgeBar.position.set(-0.076, 0.766, 0.127);
  group.add(badgeBar);

  // 细节听诊器（绕领管线 + 胸前 Y 分支 + 抛光金属听头圆片）
  const stethNeck = new THREE.Mesh(new THREE.TorusGeometry(0.094, 0.0095, 8, 22, Math.PI * 1.32), stethTubeMat);
  stethNeck.position.set(0, 0.945, 0.038);
  stethNeck.rotation.x = Math.PI * 0.52;
  stethNeck.rotation.z = Math.PI * 0.84;
  group.add(stethNeck);

  const stethDrop = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.16, 6), stethTubeMat);
  stethDrop.position.set(0.025, 0.805, 0.118);
  stethDrop.rotation.z = -0.14;
  group.add(stethDrop);

  const chestpiece = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.012, 16), metalMat);
  chestpiece.rotation.x = Math.PI / 2;
  chestpiece.position.set(0.036, 0.725, 0.126);
  group.add(chestpiece);

  // 左/右修长袖臂（左臂手持银边发光平板）
  const makeArm = (sx: number, withTablet: boolean) => {
    const pivot = new THREE.Group();
    pivot.position.set(sx, 0.895, 0);
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.040, 0.29, 6, 12), coatMat);
    sleeve.position.y = -0.165;
    sleeve.castShadow = true;
    pivot.add(sleeve);

    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.007, 6, 14), scrubMat);
    cuff.position.y = -0.305;
    cuff.rotation.x = Math.PI / 2;
    pivot.add(cuff);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 10), skinMat);
    hand.position.y = -0.345;
    pivot.add(hand);

    if (withTablet) {
      pivot.rotation.x = -0.75;
      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.188, 0.018, 0.138), metalMat);
      bezel.position.set(0.04, -0.34, 0.082);
      pivot.add(bezel);
      const tablet = new THREE.Mesh(new THREE.BoxGeometry(0.178, 0.020, 0.128), tabletMat);
      tablet.position.set(0.04, -0.34, 0.082);
      pivot.add(tablet);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.10), tabletGlowMat);
      scr.rotation.x = -Math.PI / 2;
      scr.position.set(0.04, -0.328, 0.082);
      pivot.add(scr);
    }
    return pivot;
  };
  const leftArm = makeArm(-0.185, true);
  const rightArm = makeArm(0.185, false);
  group.add(leftArm, rightArm);

  // 头部、小耳朵、分片发型与后发髻
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.128, 18, 16), skinMat);
  head.position.set(0, 1.125, 0);
  head.castShadow = true;
  group.add(head);

  for (const ex of [-0.122, 0.122]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 8), skinMat);
    ear.scale.set(0.65, 1, 0.85);
    ear.position.set(ex, 1.118, 0.0);
    group.add(ear);
  }

  const hairCrown = new THREE.Mesh(
    new THREE.SphereGeometry(0.133, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat,
  );
  hairCrown.position.set(0, 1.148, -0.018);
  hairCrown.rotation.x = -0.32;
  hairCrown.castShadow = true;
  group.add(hairCrown);

  const bangL = new THREE.Mesh(new THREE.CapsuleGeometry(0.030, 0.10, 5, 10), hairMat);
  bangL.rotation.set(0.1, -0.25, Math.PI / 2 - 0.25);
  bangL.position.set(-0.045, 1.21, 0.072);
  group.add(bangL);

  const bangR = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.08, 5, 10), hairMat);
  bangR.rotation.set(0.1, 0.25, -(Math.PI / 2 - 0.30));
  bangR.position.set(0.052, 1.208, 0.072);
  group.add(bangR);

  const bun = new THREE.Mesh(new THREE.SphereGeometry(0.056, 12, 10), hairMat);
  bun.position.set(0, 1.125, -0.142);
  group.add(bun);

  // 精致值班医护折帽（白帽体 + 青绿细饰边，远看识别度极高）
  const capGroup = new THREE.Group();
  capGroup.position.set(0, 1.258, -0.016);
  capGroup.rotation.x = -0.16;
  const capBody = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.048, 0.072), lapelMat);
  capBody.castShadow = true;
  capGroup.add(capBody);
  const capStripe = new THREE.Mesh(new THREE.BoxGeometry(0.168, 0.010, 0.012), tealTrimMat);
  capStripe.position.set(0, -0.004, 0.034);
  capGroup.add(capStripe);
  group.add(capGroup);

  // 金属细框眼镜（双环 + 鼻梁 + 镜腿）
  for (const gx of [-0.042, 0.042]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.0045, 8, 18), metalMat);
    rim.position.set(gx, 1.132, 0.122);
    group.add(rim);

    const temple = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.005, 0.11), metalMat);
    temple.position.set(gx < 0 ? -0.088 : 0.088, 1.132, 0.068);
    temple.rotation.y = gx < 0 ? 0.25 : -0.25;
    group.add(temple);
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.005, 0.005), metalMat);
  bridge.position.set(0, 1.135, 0.124);
  group.add(bridge);

  // 医生镜片后的两颗精神高光圆眼（微缩器件化点睛）
  const docEyeMat = new THREE.MeshStandardMaterial({ color: 0x1a2028, roughness: 0.22 });
  const docSparkMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (const ex of [-0.042, 0.042]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0142, 10, 8), docEyeMat);
    eye.scale.set(1.0, 1.0, 0.65);
    eye.position.set(ex, 1.132, 0.119);
    group.add(eye);
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.0042, 6, 6), docSparkMat);
    spark.position.set(ex + 0.005, 1.137, 0.127);
    group.add(spark);
  }

  // 微小脚下识别光环
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.20, 0.235, 28),
    new THREE.MeshBasicMaterial({ color: 0x6cd8eb, transparent: true, opacity: 0.45, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.012;
  group.add(ring);

  return { group, leftLeg, rightLeg, leftArm, rightArm, tabletGlowMat };
}

/** 打造一张高细节 3D 病床 + 床上患者 + 床头实时 ECG 监护仪 + 输液架。 */
export function buildBedRig(id: number, fabricTex: THREE.CanvasTexture, stainTex: THREE.CanvasTexture): BedRig {
  const group = new THREE.Group();
  const pos = BED_WORLD_POS[id];
  group.position.set(pos.x, 0, pos.z);

  const steelMat = new THREE.MeshStandardMaterial({ color: 0x5c7588, metalness: 0.55, roughness: 0.36 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x263544, metalness: 0.6, roughness: 0.42 });
  const mattressMat = new THREE.MeshStandardMaterial({ color: 0xdfe6ea, roughness: 0.88 });
  const pillowMat = new THREE.MeshStandardMaterial({ color: 0xf4efe5, roughness: 0.92 });
  const blanketMat = new THREE.MeshStandardMaterial({
    color: 0x73a0b2,
    map: fabricTex,
    roughness: 0.9,
  });
  const cabinetMat = new THREE.MeshStandardMaterial({ color: 0x826045, roughness: 0.72 });

  // 点击碰撞盒（透明，覆盖整床）
  const hitMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.56, 1.35, 1.72),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitMesh.position.set(0, 0.62, 0);
  hitMesh.userData = { bedId: id };
  group.add(hitMesh);

  // 选中 / 悬停地面四角括号（无实体矩形框遮挡地砖）
  const selectFrame = new THREE.Group();
  const selectFrameMat = new THREE.MeshBasicMaterial({
    color: 0x6ce2f6,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const armLen = 0.24;
  const armThick = 0.032;
  const hGeo = new THREE.PlaneGeometry(armLen, armThick);
  const vGeo = new THREE.PlaneGeometry(armThick, armLen);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const hBar = new THREE.Mesh(hGeo, selectFrameMat);
      hBar.rotation.x = -Math.PI / 2;
      hBar.position.set(sx * (0.78 - armLen / 2), 0.018, sz * (0.88 - armThick / 2));
      selectFrame.add(hBar);

      const vBar = new THREE.Mesh(vGeo, selectFrameMat);
      vBar.rotation.x = -Math.PI / 2;
      vBar.position.set(sx * (0.78 - armThick / 2), 0.018, sz * (0.88 - armLen / 2));
      selectFrame.add(vBar);
    }
  }
  selectFrame.visible = false;
  group.add(selectFrame);

  // 病危无框 3D 心跳倒计时双环（取代实体红矩形毯）
  const criticalRing = new THREE.Mesh(
    new THREE.RingGeometry(0.86, 0.94, 48),
    new THREE.MeshBasicMaterial({
      color: 0xff4c4c,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  criticalRing.rotation.x = -Math.PI / 2;
  criticalRing.position.y = 0.015;
  criticalRing.visible = false;
  group.add(criticalRing);

  const criticalPulse = new THREE.Mesh(
    new THREE.RingGeometry(0.88, 0.93, 48),
    new THREE.MeshBasicMaterial({
      color: 0xff4c4c,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  criticalPulse.rotation.x = -Math.PI / 2;
  criticalPulse.position.y = 0.017;
  criticalPulse.visible = false;
  group.add(criticalPulse);

  // 床面/地面留菌污渍
  const stainDecal = new THREE.Mesh(
    new THREE.PlaneGeometry(1.68, 1.68),
    new THREE.MeshBasicMaterial({
      map: stainTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );
  stainDecal.rotation.x = -Math.PI / 2;
  stainDecal.position.y = 0.016;
  group.add(stainDecal);

  // 神志不清的躁动波纹环
  const disruptiveRing = new THREE.Mesh(
    new THREE.RingGeometry(0.76, 0.84, 36),
    new THREE.MeshBasicMaterial({
      color: 0xf2b44f,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
    }),
  );
  disruptiveRing.rotation.x = -Math.PI / 2;
  disruptiveRing.position.y = 0.025;
  group.add(disruptiveRing);

  // 可热替换的病床机械框架（Sculta GLB 加载成功后自动替换 frameFallback）
  const frameFallback = new THREE.Group();
  const frameSlot = new THREE.Group();
  group.add(frameFallback, frameSlot);

  // 4 个带轮子的床脚（兜底几何体）
  for (const [lx, lz] of [[-0.42, -0.74], [0.42, -0.74], [-0.42, 0.74], [0.42, 0.74]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.06), darkMetalMat);
    leg.position.set(lx, 0.22, lz);
    leg.castShadow = true;
    frameFallback.add(leg);

    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 12), darkMetalMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(lx, 0.055, lz);
    frameFallback.add(wheel);
  }

  // 床架底梁与圆角床板（兜底几何体）
  const basePlate = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.08, 1.62), steelMat);
  basePlate.position.set(0, 0.38, 0);
  basePlate.castShadow = true;
  basePlate.receiveShadow = true;
  frameFallback.add(basePlate);

  // 软床垫（保留动态材质）
  const mattress = new THREE.Mesh(
    new THREE.ExtrudeGeometry(roundedRectShape(0.92, 1.54, 0.08), {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.02,
      bevelSegments: 2,
    }),
    mattressMat,
  );
  mattress.rotation.x = Math.PI / 2;
  mattress.position.set(0, 0.56, 0);
  mattress.castShadow = true;
  mattress.receiveShadow = true;
  group.add(mattress);

  // 床头板 & 床尾板（兜底几何体）
  const headboard = new THREE.Mesh(
    new THREE.ExtrudeGeometry(roundedRectShape(1.02, 0.52, 0.09), { depth: 0.06, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015 }),
    steelMat,
  );
  headboard.position.set(0, 0.64, -0.82);
  headboard.castShadow = true;
  frameFallback.add(headboard);

  const footboard = new THREE.Mesh(
    new THREE.ExtrudeGeometry(roundedRectShape(1.0, 0.36, 0.08), { depth: 0.055, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015 }),
    steelMat,
  );
  footboard.position.set(0, 0.52, 0.77);
  footboard.castShadow = true;
  frameFallback.add(footboard);

  // 两侧防护栏（兜底几何体）
  for (const sx of [-0.49, 0.49]) {
    const railTop = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.88), steelMat);
    railTop.position.set(sx, 0.72, -0.05);
    frameFallback.add(railTop);
    for (const rz of [-0.40, 0.0, 0.32]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.24, 0.025), darkMetalMat);
      post.position.set(sx, 0.60, rz);
      frameFallback.add(post);
    }
  }

  // 圆润饱满软枕头（告别锐角方盒）
  const pillow = new THREE.Mesh(new THREE.SphereGeometry(0.28, 18, 12), pillowMat);
  pillow.scale.set(1.12, 0.30, 0.64);
  pillow.position.set(0, 0.62, -0.52);
  pillow.castShadow = true;
  group.add(pillow);

  // 空床柔圆叠被
  const emptyFoldedBlanket = new THREE.Mesh(
    new THREE.ExtrudeGeometry(roundedRectShape(0.84, 0.56, 0.08), {
      depth: 0.085,
      bevelEnabled: true,
      bevelThickness: 0.032,
      bevelSize: 0.025,
      bevelSegments: 3,
    }),
    blanketMat,
  );
  emptyFoldedBlanket.rotation.x = Math.PI / 2;
  emptyFoldedBlanket.position.set(0, 0.665, 0.36);
  emptyFoldedBlanket.castShadow = true;
  group.add(emptyFoldedBlanket);

  // 床上患者组（精细器件化：病号服领口、手臂轮廓、闭目眉眼、分层发丝/针织帽/退热湿毛巾/医用口罩）
  const patientGroup = new THREE.Group();
  const feverTintMat = new THREE.MeshStandardMaterial({ color: 0xe4c4ac, roughness: 0.72 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x262e38, roughness: 0.85 });
  const gownMat = new THREE.MeshStandardMaterial({ color: 0x9cc0cc, roughness: 0.88 });
  const patientCapMat = new THREE.MeshStandardMaterial({ color: 0xdcd3c2, roughness: 0.90 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xeef3f6, roughness: 0.85 });

  // 柔圆鼓起被褥（带厚圆角边缘，彻底消除方盒感）
  const blanketMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(roundedRectShape(0.82, 0.96, 0.12), {
      depth: 0.12,
      bevelEnabled: true,
      bevelThickness: 0.055,
      bevelSize: 0.04,
      bevelSegments: 3,
    }),
    blanketMat,
  );
  blanketMesh.rotation.x = Math.PI / 2;
  blanketMesh.position.set(0, 0.725, 0.20);
  blanketMesh.castShadow = true;
  blanketMesh.receiveShadow = true;
  patientGroup.add(blanketMesh);

  // 暖奶油色翻领被边
  const foldEdge = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.76, 6, 12), pillowMat);
  foldEdge.rotation.z = Math.PI / 2;
  foldEdge.position.set(0, 0.725, -0.25);
  patientGroup.add(foldEdge);

  // 肩部病号服 + V 领白边 + 隐约搭在被边的双臂轮廓
  const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.28, 5, 10), gownMat);
  shoulders.rotation.z = Math.PI / 2;
  shoulders.scale.set(0.65, 1, 0.85);
  shoulders.position.set(0, 0.66, -0.34);
  patientGroup.add(shoulders);

  for (const sx of [-1, 1]) {
    const vTrim = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.016, 0.11), stripeMat);
    vTrim.position.set(sx * 0.042, 0.742, -0.325);
    vTrim.rotation.y = sx * 0.42;
    patientGroup.add(vTrim);

    const armBump = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.28, 5, 10), blanketMat);
    armBump.rotation.x = Math.PI / 2;
    armBump.position.set(sx * 0.28, 0.70, -0.02);
    patientGroup.add(armBump);
  }

  // 患者头部 + 小耳朵 + 柔和闭目休养眼弧
  const headSkin = new THREE.Mesh(new THREE.SphereGeometry(0.132, 16, 14), feverTintMat);
  headSkin.position.set(0, 0.74, -0.52);
  headSkin.castShadow = true;
  patientGroup.add(headSkin);

  for (const ex of [-0.125, 0.125]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), feverTintMat);
    ear.scale.set(0.65, 0.9, 0.85);
    ear.position.set(ex, 0.74, -0.52);
    patientGroup.add(ear);
  }
  // 弧形面部表情贴片（贴合朝向镜头的额面肤色区，避开发际线、退热毛巾与口罩）
  const faceGeo = new THREE.PlaneGeometry(0.168, 0.084, 10, 4);
  const fPos = faceGeo.attributes.position;
  for (let i = 0; i < fPos.count; i++) {
    const vx = fPos.getX(i);
    const vy = fPos.getY(i);
    fPos.setZ(i, -(vx * vx * 2.8 + vy * vy * 2.0));
  }
  faceGeo.computeVertexNormals();
  const faceEyesMat = new THREE.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    side: THREE.DoubleSide,
  });
  const faceDecal = new THREE.Mesh(faceGeo, faceEyesMat);
  faceDecal.renderOrder = 5;
  faceDecal.rotation.x = -0.78;
  faceDecal.position.set(0, 0.840, -0.422);
  patientGroup.add(faceDecal);

  // 精修分层发型（后移露出发额与眼睛，告别压眼半圆蘑菇头）
  const hairGroup = new THREE.Group();
  const hairCrown = new THREE.Mesh(
    new THREE.SphereGeometry(0.138, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.50),
    hairMat,
  );
  hairCrown.position.set(0, 0.748, -0.556);
  hairCrown.rotation.x = -1.24;
  hairGroup.add(hairCrown);
  const hairBang = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.10, 5, 10), hairMat);
  hairBang.rotation.z = Math.PI / 2;
  hairBang.position.set(-0.012, 0.846, -0.595);
  hairGroup.add(hairBang);
  patientGroup.add(hairGroup);

  // 柔软针织病人帽（与发型/退热贴/头绷带互斥，帽檐留出额头与眼睛）
  const patientCap = new THREE.Group();
  const capCrown = new THREE.Mesh(
    new THREE.SphereGeometry(0.142, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.50),
    patientCapMat,
  );
  capCrown.position.set(0, 0.748, -0.556);
  capCrown.rotation.x = -1.18;
  patientCap.add(capCrown);
  const capBrim = new THREE.Mesh(new THREE.TorusGeometry(0.128, 0.022, 8, 22), patientCapMat);
  capBrim.position.set(0, 0.764, -0.562);
  capBrim.rotation.x = Math.PI / 2 - 1.18;
  patientCap.add(capBrim);
  patientCap.visible = false;
  patientGroup.add(patientCap);

  // 折叠退热湿毛巾（仅针对可见发热/发抖主诉，轻搭眉上发际）
  const feverTowel = new THREE.Group();
  const towelMat = new THREE.MeshStandardMaterial({ color: 0xbde0ec, roughness: 0.92 });
  const towelMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(roundedRectShape(0.145, 0.056, 0.016), {
      depth: 0.020,
      bevelEnabled: true,
      bevelThickness: 0.007,
      bevelSize: 0.005,
      bevelSegments: 2,
    }),
    towelMat,
  );
  towelMesh.rotation.x = Math.PI / 2 - 0.55;
  towelMesh.position.set(0, 0.878, -0.548);
  feverTowel.add(towelMesh);
  feverTowel.visible = false;
  patientGroup.add(feverTowel);

  // 医用褶皱口罩（下移覆住口鼻，带两道浅褶与清晰挂到双耳的白绳）
  const faceMask = new THREE.Group();
  const maskClothMat = new THREE.MeshStandardMaterial({ color: 0xaad8ea, roughness: 0.78 });
  const maskPleatMat = new THREE.MeshStandardMaterial({ color: 0x8bc2d6, roughness: 0.82 });
  const maskPad = new THREE.Mesh(new THREE.BoxGeometry(0.118, 0.022, 0.058), maskClothMat);
  maskPad.position.set(0, 0.778, -0.402);
  maskPad.rotation.x = 0.98;
  faceMask.add(maskPad);
  for (const py of [-0.012, 0.012]) {
    const pleat = new THREE.Mesh(new THREE.BoxGeometry(0.114, 0.004, 0.006), maskPleatMat);
    pleat.position.set(0, 0.778 + py * 0.56, -0.391 + py * 0.45);
    pleat.rotation.x = 0.98;
    faceMask.add(pleat);
  }
  const strapMat = new THREE.MeshStandardMaterial({ color: 0xf4f8fa, roughness: 0.72 });
  for (const sx of [-1, 1]) {
    const loopCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.056, 0.790, -0.415),
      new THREE.Vector3(sx * 0.114, 0.774, -0.468),
      new THREE.Vector3(sx * 0.132, 0.750, -0.525),
      new THREE.Vector3(sx * 0.130, 0.732, -0.525),
      new THREE.Vector3(sx * 0.110, 0.742, -0.462),
      new THREE.Vector3(sx * 0.056, 0.766, -0.398),
    ]);
    const loopMesh = new THREE.Mesh(new THREE.TubeGeometry(loopCurve, 16, 0.0046, 6, false), strapMat);
    faceMask.add(loopMesh);
  }
  faceMask.visible = false;
  patientGroup.add(faceMask);

  // 外伤绷带（头带 + 侧纱布垫 + 手臂纱布）
  const traumaBandage = new THREE.Group();
  const headWrap = new THREE.Mesh(new THREE.TorusGeometry(0.136, 0.024, 6, 18), pillowMat);
  headWrap.position.set(0, 0.77, -0.52);
  headWrap.rotation.x = Math.PI * 0.42;
  traumaBandage.add(headWrap);
  const armWrap = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.24, 4, 8), pillowMat);
  armWrap.position.set(0.22, 0.75, -0.06);
  armWrap.rotation.set(Math.PI / 2, 0, 0.28);
  traumaBandage.add(armWrap);
  traumaBandage.visible = false;
  patientGroup.add(traumaBandage);

  // 危重吸氧面罩（下移覆住口鼻，让危重螺旋眼清晰可见）
  const oxygenMask = new THREE.Group();
  const mask = new THREE.Mesh(
    new THREE.ConeGeometry(0.052, 0.072, 12),
    new THREE.MeshStandardMaterial({ color: 0x9ce2ee, transparent: true, opacity: 0.72, roughness: 0.2 }),
  );
  mask.position.set(0, 0.782, -0.398);
  mask.rotation.x = -Math.PI * 0.22;
  oxygenMask.add(mask);
  const o2Tube = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0.03, 0.80, -0.40),
        new THREE.Vector3(0.32, 0.72, -0.34),
        new THREE.Vector3(0.56, 0.90, -0.48),
      ),
      14,
      0.007,
      6,
      false,
    ),
    new THREE.MeshStandardMaterial({ color: 0x8cdce8, transparent: true, opacity: 0.65, roughness: 0.3 }),
  );
  oxygenMask.add(o2Tube);
  oxygenMask.visible = false;
  patientGroup.add(oxygenMask);

  group.add(patientGroup);

  // 圆润暖木床头小柜：仅在 1/4/6 号床保留低辉度暖光小夜灯，其余床位摆放水杯与杯垫，形成自然光影疏密
  const cabinet = new THREE.Mesh(
    new THREE.ExtrudeGeometry(roundedRectShape(0.36, 0.34, 0.05), {
      depth: 0.44,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 2,
    }),
    cabinetMat,
  );
  cabinet.rotation.x = Math.PI / 2;
  cabinet.position.set(-0.70, 0.46, -0.56);
  cabinet.castShadow = true;
  cabinet.receiveShadow = true;
  group.add(cabinet);

  if (id === 4 || id === 7 || id === 8) {
    const miniLampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.06, 12), darkMetalMat);
    miniLampBase.position.set(-0.70, 0.51, -0.58);
    group.add(miniLampBase);
    const miniLampShade = new THREE.Mesh(
      new THREE.SphereGeometry(0.078, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.65),
      new THREE.MeshStandardMaterial({
        color: 0xf2d498,
        emissive: 0xe09f4a,
        emissiveIntensity: 0.76,
        roughness: 0.42,
      }),
    );
    miniLampShade.position.set(-0.70, 0.55, -0.58);
    group.add(miniLampShade);

    const lampSpill = new THREE.PointLight(0xffc26e, 0.85, 2.7, 2.0);
    lampSpill.position.set(-0.70, 0.68, -0.58);
    group.add(lampSpill);
  } else {
    const coaster = new THREE.Mesh(
      new THREE.CylinderGeometry(0.062, 0.062, 0.012, 14),
      new THREE.MeshStandardMaterial({ color: 0x9b7a54, roughness: 0.85 }),
    );
    coaster.position.set(-0.70, 0.486, -0.56);
    group.add(coaster);
    const glassCup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.040, 0.033, 0.105, 14),
      new THREE.MeshPhysicalMaterial({
        color: 0xb6e0ee,
        transparent: true,
        opacity: 0.46,
        roughness: 0.12,
      }),
    );
    glassCup.position.set(-0.70, 0.542, -0.56);
    group.add(glassCup);
  }

  // 床头生命监护仪（整体成组旋转，屏幕严丝合缝位于外表面，避免裁剪）
  const ecg = createEcgMonitor();
  const monGroup = new THREE.Group();
  monGroup.position.set(0.64, 0, -0.52);

  const monPost = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 1.04, 8), darkMetalMat);
  monPost.position.set(0, 0.52, 0);
  monGroup.add(monPost);

  const monHead = new THREE.Group();
  monHead.position.set(0, 1.08, 0);
  monHead.rotation.y = 0.42; // 朝向默认右前观测视角，ECG 清晰可读

  const monCase = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.27, 0.12), darkMetalMat);
  monCase.castShadow = true;
  monHead.add(monCase);

  const monScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.37, 0.20),
    new THREE.MeshBasicMaterial({ map: ecg.texture, toneMapped: false }),
  );
  monScreen.position.set(0, 0, 0.066);
  monHead.add(monScreen);

  // 状态指示灯球
  const statusBulbMat = new THREE.MeshStandardMaterial({
    color: 0x4ee0a2,
    emissive: 0x4ee0a2,
    emissiveIntensity: 2.0,
  });
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 10), statusBulbMat);
  bulb.position.set(0.18, 0.145, 0.03);
  monHead.add(bulb);

  monGroup.add(monHead);
  group.add(monGroup);

  const statusLight = new THREE.PointLight(0xe05252, 0, 3.2, 2);
  statusLight.position.set(0.55, 1.25, -0.25);
  group.add(statusLight);

  // 输液架（预留 iv_stand.glb 热替换槽位）
  const ivFallback = new THREE.Group();
  const ivSlot = new THREE.Group();
  ivSlot.position.set(-0.66, 0, -0.14);
  ivSlot.rotation.y = Math.PI * 0.12;
  group.add(ivFallback, ivSlot);

  const ivPole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 1.56, 8), steelMat);
  ivPole.position.set(-0.66, 0.78, -0.14);
  ivFallback.add(ivPole);
  const ivBag = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.15, 0.05),
    new THREE.MeshStandardMaterial({ color: 0xaadfed, transparent: true, opacity: 0.7, roughness: 0.15 }),
  );
  ivBag.position.set(-0.60, 1.44, -0.14);
  ivFallback.add(ivBag);

  return {
    id,
    group,
    frameFallback,
    frameSlot,
    ivFallback,
    ivSlot,
    hitMesh,
    patientGroup,
    emptyFoldedBlanket,
    blanketMesh,
    headSkin,
    hairGroup,
    hairMat,
    gownMat,
    patientCap,
    patientCapMat,
    feverTowel,
    faceMask,
    faceEyesMat,
    traumaBandage,
    oxygenMask,
    feverTintMat,
    ecg,
    statusLight,
    statusBulbMat,
    selectFrame,
    selectFrameMat,
    criticalRing,
    criticalPulse,
    stainDecal,
    disruptiveRing,
  };
}

/** 打造病房建筑结构：厚底板、雕刻窗洞墙、3D 视差夜景与月亮、月光光束、护士站、双开门长椅与壁灯。 */
export function buildArchitecture(): {
  group: THREE.Group;
  sanitizerMesh: THREE.Mesh;
  sanitizerLight: THREE.PointLight;
  sanitizerMat: THREE.MeshStandardMaterial;
  nurseFallback: THREE.Group;
  nurseSlot: THREE.Group;
  windowSlots: Array<{ fallback: THREE.Group; slot: THREE.Group }>;
  doorFallback: THREE.Group;
  doorSlot: THREE.Group;
  benchFallback: THREE.Group;
  benchSlot: THREE.Group;
  clockSlot: THREE.Group;
  hourHand: THREE.Mesh;
  minuteHand: THREE.Mesh;
  dawnOverlays: THREE.MeshBasicMaterial[];
  moonPatches: THREE.MeshBasicMaterial[];
} {
  const group = new THREE.Group();
  const floorTex = createFloorTextures();
  const wallTex = createWallTextures();
  const moonGrad = createMoonlightGradient();
  const dutyTex = createDutyBoardTexture();

  // 1. 建筑剖面厚底座
  const plinthMat = new THREE.MeshStandardMaterial({ color: 0x0f1a24, roughness: 0.85, metalness: 0.1 });
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.56, 6.4), plinthMat);
  plinth.position.set(0, -0.30, 0);
  plinth.receiveShadow = true;
  group.add(plinth);

  // 底部金属包边
  const trim = new THREE.Mesh(
    new THREE.BoxGeometry(10.88, 0.06, 6.48),
    new THREE.MeshStandardMaterial({ color: 0x2a4052, metalness: 0.5, roughness: 0.4 }),
  );
  trim.position.set(0, -0.04, 0);
  group.add(trim);

  // 2. 水磨石医院地砖（略微哑光柔缎，避免顶灯在地砖上形成刺眼圆斑）
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex.map,
    roughnessMap: floorTex.roughnessMap,
    bumpMap: floorTex.bumpMap,
    bumpScale: 0.02,
    roughness: 0.78,
    metalness: 0.03,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10.4, 6.0), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0.001, 0);
  floor.receiveShadow = true;
  group.add(floor);

  // 中央走廊微亮浅条带与导视双线
  const aisle = new THREE.Mesh(
    new THREE.PlaneGeometry(10.2, 1.32),
    new THREE.MeshStandardMaterial({ color: 0x263f52, roughness: 0.48, metalness: 0.12 }),
  );
  aisle.rotation.x = -Math.PI / 2;
  aisle.position.set(0, 0.004, 0);
  aisle.receiveShadow = true;
  group.add(aisle);

  for (const lz of [-0.66, 0.66]) {
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(10.0, 0.04),
      new THREE.MeshBasicMaterial({ color: 0x58b8cc, transparent: true, opacity: 0.35 }),
    );
    line.rotation.x = -Math.PI / 2;
    line.position.set(0, 0.006, lz);
    group.add(line);
  }

  // 3. 左后墙（X = -5.2）—— 真实雕刻出三扇深凹落地窗洞（非贴纸）
  const wallMat = new THREE.MeshStandardMaterial({
    map: wallTex.map,
    bumpMap: wallTex.bumpMap,
    bumpScale: 0.015,
    roughness: 0.9,
  });
  const wallH = 2.65;
  const wallT = 0.28;

  const leftWallShape = new THREE.Shape();
  leftWallShape.moveTo(-3.0, 0);
  leftWallShape.lineTo(3.0, 0);
  leftWallShape.lineTo(3.0, wallH);
  leftWallShape.lineTo(-3.0, wallH);
  leftWallShape.closePath();

  const winCenters = [-1.75, 0.0, 1.75];
  const winW = 1.28;
  const winBottom = 0.56;
  const winTop = 2.28;
  for (const wz of winCenters) {
    const hole = new THREE.Path();
    hole.moveTo(wz - winW / 2, winBottom);
    hole.lineTo(wz + winW / 2, winBottom);
    hole.lineTo(wz + winW / 2, winTop);
    hole.lineTo(wz - winW / 2, winTop);
    hole.closePath();
    leftWallShape.holes.push(hole);
  }

  const leftWallGeo = new THREE.ExtrudeGeometry(leftWallShape, { depth: wallT, bevelEnabled: false });
  const leftWall = new THREE.Mesh(leftWallGeo, wallMat);
  leftWall.rotation.y = Math.PI / 2;
  leftWall.position.set(WARD_X_MIN - wallT, 0, 0);
  leftWall.castShadow = true;
  leftWall.receiveShadow = true;
  group.add(leftWall);

  // 窗框、窗台、内嵌夜景背板 + 黎明晨曦叠层 + 柔和月光地面斑（零墙外飘浮楼体）
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x3a5266, metalness: 0.45, roughness: 0.4 });
  const windowSlots: Array<{ fallback: THREE.Group; slot: THREE.Group }> = [];
  const dawnOverlays: THREE.MeshBasicMaterial[] = [];
  const moonPatches: THREE.MeshBasicMaterial[] = [];
  winCenters.forEach((wz, wi) => {
    const winFallback = new THREE.Group();
    const winSlot = new THREE.Group();
    winSlot.position.set(WARD_X_MIN - 0.14, winBottom - 0.04, wz);
    winSlot.rotation.y = Math.PI / 2;
    group.add(winFallback, winSlot);
    windowSlots.push({ fallback: winFallback, slot: winSlot });

    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, winW + 0.14), frameMat);
    sill.position.set(WARD_X_MIN - 0.10, winBottom, wz);
    winFallback.add(sill);

    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.08, winTop - winBottom, 0.05), frameMat);
    mullion.position.set(WARD_X_MIN - 0.12, (winTop + winBottom) / 2, wz);
    winFallback.add(mullion);

    // 紧贴左墙外侧凹槽内的连续夜景贴片（旋转任何角度都没有悬浮建筑）
    const backing = new THREE.Mesh(
      new THREE.PlaneGeometry(winW + 0.04, winTop - winBottom + 0.04),
      new THREE.MeshBasicMaterial({ map: createWindowSceneTexture(wi), toneMapped: true }),
    );
    backing.rotation.y = Math.PI / 2;
    backing.position.set(WARD_X_MIN - 0.255, (winTop + winBottom) / 2, wz);
    group.add(backing);

    // 通关黎明晨曦叠层（平时 opacity=0，胜利后平滑渐显）
    const dawnMat = new THREE.MeshBasicMaterial({
      map: createWindowDawnTexture(wi),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: true,
    });
    const dawnPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(winW + 0.04, winTop - winBottom + 0.04),
      dawnMat,
    );
    dawnPlane.rotation.y = Math.PI / 2;
    dawnPlane.position.set(WARD_X_MIN - 0.250, (winTop + winBottom) / 2, wz);
    group.add(dawnPlane);
    dawnOverlays.push(dawnMat);

    // 淡蓝玻璃微反光
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(winW, winTop - winBottom),
      new THREE.MeshPhysicalMaterial({
        color: 0x9cd0ee,
        transparent: true,
        opacity: 0.12,
        roughness: 0.08,
      }),
    );
    glass.rotation.y = Math.PI / 2;
    glass.position.set(WARD_X_MIN - 0.14, (winTop + winBottom) / 2, wz);
    group.add(glass);

    // 柔和地面月光软光斑（配合真实屋顶窗洞月光，克制补柔光晕）
    const patchMat = new THREE.MeshBasicMaterial({
      map: moonGrad,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const patch = new THREE.Mesh(
      new THREE.PlaneGeometry(4.1, winW * 1.32),
      patchMat,
    );
    patch.rotation.x = -Math.PI / 2;
    patch.rotation.z = -Math.PI / 2;
    patch.position.set(WARD_X_MIN + 2.05, 0.008, wz);
    group.add(patch);
    moonPatches.push(patchMat);
  });

  // 隐形投射阴影的剖面屋顶（从上方俯视背面剔除完全不可见，但严密挡住左墙顶边泄漏的假月光，
  // 让月光只真实地从三扇窗洞射入病房，彻底消除 01/05 与 02/06 之间的墙顶阴影断层！）
  const shadowRoof = new THREE.Mesh(
    new THREE.PlaneGeometry(10.86, 6.46),
    new THREE.MeshBasicMaterial({
      color: 0x0b1520,
      side: THREE.FrontSide,
      shadowSide: THREE.DoubleSide,
    }),
  );
  shadowRoof.rotation.x = Math.PI / 2;
  shadowRoof.position.set(-0.14, wallH + 0.01, -0.04);
  shadowRoof.castShadow = true;
  shadowRoof.receiveShadow = false;
  group.add(shadowRoof);

  // 5. 右后墙（Z = -3.0）+ 腰线 + 4 盏暖色黄铜壁灯
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(10.68, wallH, wallT), wallMat);
  backWall.position.set(-0.14, wallH / 2, WARD_Z_MIN - wallT / 2);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  group.add(backWall);

  const wainscot = new THREE.Mesh(
    new THREE.BoxGeometry(10.4, 0.10, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x9c7652, metalness: 0.12, roughness: 0.62 }),
  );
  wainscot.position.set(0, 0.98, WARD_Z_MIN + 0.04);
  group.add(wainscot);

  // 墙面圆形黄铜挂钟热插槽（指针随回合推进走动）
  const clockX = 0.28;
  const clockSlot = new THREE.Group();
  clockSlot.position.set(clockX, 2.02, WARD_Z_MIN + 0.04);
  group.add(clockSlot);
  const handMat = new THREE.MeshBasicMaterial({ color: 0x1b2630 });
  const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.14, 0.015), handMat);
  hourHand.position.set(clockX, 2.02, WARD_Z_MIN + 0.085);
  const minuteHand = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.20, 0.015), handMat);
  minuteHand.position.set(clockX, 2.02, WARD_Z_MIN + 0.09);
  group.add(hourHand, minuteHand);

  // 橡木边框夜班值班信息板（替代多余壁灯，平衡后墙构图）
  const boardFrameMat = new THREE.MeshStandardMaterial({ color: 0x7c5a3c, roughness: 0.68 });
  const boardGroup = new THREE.Group();
  boardGroup.position.set(-1.35, 1.66, WARD_Z_MIN + 0.045);
  const boardBacking = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.80, 0.045), boardFrameMat);
  boardBacking.castShadow = true;
  boardBacking.receiveShadow = true;
  boardGroup.add(boardBacking);
  const boardFace = new THREE.Mesh(
    new THREE.PlaneGeometry(1.40, 0.68),
    new THREE.MeshStandardMaterial({ map: dutyTex, roughness: 0.84 }),
  );
  boardFace.position.z = 0.026;
  boardGroup.add(boardFace);
  group.add(boardGroup);

  // 仅保留 2 盏克制的下射暖光黄铜壁灯（搭配真实 SpotLight 洗墙光锥，杜绝灯罩白球过曝）
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xc99a52, metalness: 0.62, roughness: 0.32 });
  const sconceGlowMat = new THREE.MeshStandardMaterial({
    color: 0xe8c992,
    emissive: 0xd99b4c,
    emissiveIntensity: 0.76,
    roughness: 0.44,
  });
  for (const sx of [-2.85, 2.05]) {
    const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 16), brassMat);
    mount.rotation.x = Math.PI / 2;
    mount.position.set(sx, 1.98, WARD_Z_MIN + 0.025);
    group.add(mount);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.14), brassMat);
    arm.position.set(sx, 1.98, WARD_Z_MIN + 0.09);
    group.add(arm);

    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.135, 0.16, 16, 1, false), brassMat);
    shade.position.set(sx, 1.96, WARD_Z_MIN + 0.16);
    shade.castShadow = true;
    group.add(shade);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), sconceGlowMat);
    bulb.position.set(sx, 1.88, WARD_Z_MIN + 0.16);
    group.add(bulb);

    const wash = new THREE.SpotLight(0xffcb86, 4.9, 6.2, Math.PI * 0.32, 0.68, 2);
    wash.position.set(sx, 1.90, WARD_Z_MIN + 0.22);
    wash.target.position.set(sx, 0.25, WARD_Z_MIN + 0.38);
    group.add(wash, wash.target);
  }

  // 墙面洗手液站（Night 04+ 点击触发洗手）
  const sanitizerMat = new THREE.MeshStandardMaterial({
    color: 0x6cd8eb,
    emissive: 0x3eb0c4,
    emissiveIntensity: 0.8,
    roughness: 0.25,
  });
  const sanitizerMesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.44, 0.18), sanitizerMat);
  sanitizerMesh.position.copy(SANITIZER_WORLD);
  sanitizerMesh.userData = { sanitizer: true };
  group.add(sanitizerMesh);

  const sanitizerLight = new THREE.PointLight(0x56c8dc, 0.8, 3.0, 2);
  sanitizerLight.position.set(SANITIZER_WORLD.x, SANITIZER_WORLD.y + 0.12, SANITIZER_WORLD.z + 0.4);
  group.add(sanitizerLight);

  // 6. 右后角落精致护士站（预留 nurse_station.glb 热替换槽位）
  const nurseFallback = new THREE.Group();
  const nurseSlot = new THREE.Group();
  nurseSlot.position.set(4.15, 0, -2.02);
  group.add(nurseFallback, nurseSlot);

  const deskMat = new THREE.MeshStandardMaterial({ color: 0x2f485b, roughness: 0.65 });
  const deskTopMat = new THREE.MeshStandardMaterial({ color: 0x4c687c, roughness: 0.4 });
  const desk = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.82, 0.68), deskMat);
  desk.position.set(4.15, 0.41, -2.02);
  desk.castShadow = true;
  desk.receiveShadow = true;
  nurseFallback.add(desk);

  const deskTop = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.06, 0.78), deskTopMat);
  deskTop.position.set(4.15, 0.84, -2.02);
  nurseFallback.add(deskTop);

  // 电脑显示器（兜底）
  const pc = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.30, 0.05), frameMat);
  pc.position.set(3.92, 1.08, -2.14);
  nurseFallback.add(pc);
  // 发光屏幕常驻（匹配 Sculta 模型显示器位置）
  const pcScr = new THREE.Mesh(
    new THREE.PlaneGeometry(0.42, 0.25),
    new THREE.MeshBasicMaterial({ color: 0x62cbe0, toneMapped: false }),
  );
  pcScr.position.set(3.87, 1.12, -2.11);
  group.add(pcScr);

  // 暖色工作台灯骨架（兜底）
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.10, 0.04, 12), brassMat);
  lampBase.position.set(4.64, 0.89, -1.96);
  nurseFallback.add(lampBase);
  const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.34, 8), brassMat);
  lampStem.position.set(4.64, 1.06, -1.96);
  nurseFallback.add(lampStem);
  const lampShade = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.16, 14), sconceGlowMat);
  lampShade.position.set(4.64, 1.24, -1.96);
  nurseFallback.add(lampShade);

  // 真实暖光台灯局部光池（与冷月光拉开冷暖反差，不过曝）
  const deskLight = new THREE.PointLight(0xffb862, 2.0, 5.8, 2.0);
  deskLight.position.set(4.60, 1.48, -1.80);
  group.add(deskLight);

  // 病历文件夹（兜底）
  const folder = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.04, 0.30),
    new THREE.MeshStandardMaterial({ color: 0xd9cdb2, roughness: 0.9 }),
  );
  folder.position.set(4.32, 0.89, -1.86);
  folder.rotation.y = 0.22;
  nurseFallback.add(folder);

  // 7. 右侧双开圆视窗推门（预留 double_door.glb 热插槽）+ 走廊等候平台 + 长椅（预留 waiting_bench.glb）
  const doorFallback = new THREE.Group();
  const doorSlot = new THREE.Group();
  doorSlot.position.set(WARD_X_MAX - 0.02, 0, 0);
  doorSlot.rotation.y = Math.PI / 2;
  group.add(doorFallback, doorSlot);

  const doorFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 2.08, 1.58),
    new THREE.MeshStandardMaterial({ color: 0x4d7080, metalness: 0.28, roughness: 0.48 }),
  );
  doorFrame.position.set(WARD_X_MAX - 0.04, 1.04, 0);
  doorFallback.add(doorFrame);

  // 门口暖光溢出（照亮走廊候诊人物，保持层次柔和）
  const doorLight = new THREE.PointLight(0xffcc88, 1.75, 5.6, 2.0);
  doorLight.position.set(WARD_X_MAX + 0.75, 1.85, 0);
  group.add(doorLight);

  // 走廊延伸平台
  const extPlinth = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.52, 2.95), plinthMat);
  extPlinth.position.set(WARD_X_MAX + 1.05, -0.28, 0);
  extPlinth.receiveShadow = true;
  group.add(extPlinth);

  const extFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(2.1, 2.85),
    new THREE.MeshStandardMaterial({ color: 0x2e4558, roughness: 0.58 }),
  );
  extFloor.rotation.x = -Math.PI / 2;
  extFloor.position.set(WARD_X_MAX + 1.05, 0.002, 0);
  extFloor.receiveShadow = true;
  group.add(extFloor);

  // 走廊木条候诊长椅热插槽
  const benchFallback = new THREE.Group();
  const benchSlot = new THREE.Group();
  benchSlot.position.set(WARD_X_MAX + 1.48, 0, 0);
  benchSlot.rotation.y = -Math.PI / 2;
  group.add(benchFallback, benchSlot);

  const benchWood = new THREE.MeshStandardMaterial({ color: 0x9c724c, roughness: 0.72 });
  const benchSeat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 1.84), benchWood);
  benchSeat.position.set(WARD_X_MAX + 1.48, 0.42, 0);
  benchSeat.castShadow = true;
  benchFallback.add(benchSeat);

  // 保持病房上空干净通透，帘轨仅随实际围帘挂载
  return {
    group,
    sanitizerMesh,
    sanitizerLight,
    sanitizerMat,
    nurseFallback,
    nurseSlot,
    windowSlots,
    doorFallback,
    doorSlot,
    benchFallback,
    benchSlot,
    clockSlot,
    hourHand,
    minuteHand,
    dawnOverlays,
    moonPatches,
  };
}

/** 打造一片 3D 半透明竖褶医用围帘。 */
export function buildCurtainRig(fabricTex: THREE.CanvasTexture): CurtainRig {
  const group = new THREE.Group();
  const geo = new THREE.PlaneGeometry(1.42, 1.68, 22, 1);
  // 雕刻正弦竖褶，让灯光真实打在褶皱明暗面上
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    pos.setZ(i, Math.sin(x * 16) * 0.055);
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x62cddf,
    emissive: 0x1c6a7a,
    emissiveIntensity: 0.45,
    map: fabricTex,
    transparent: true,
    opacity: 0.62,
    roughness: 0.42,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.94;
  group.add(mesh);

  const rail = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.025, 1.54, 10),
    new THREE.MeshStandardMaterial({ color: 0xc2edf5, metalness: 0.75, roughness: 0.25 }),
  );
  rail.rotation.z = Math.PI / 2;
  rail.position.y = 1.80;
  group.add(rail);

  return { group, mesh, rail, mat };
}
