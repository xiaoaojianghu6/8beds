/**
 * Three.js 3D 立体微缩病房核心引擎。
 * 统一 WebGL 光影、PCF 柔影、ACESFilmic 色调映射、柔和 Bloom、
 * 受限球面轨道旋转镜头（拖拽旋转/俯仰、滚轮缩放、Shift/右键平移、病历夹自动左偏镜头），
 * 以及 3D 空间动作特效与屏幕坐标投影。
 */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { allEdges, edgeKey, edgesOfBed, isScreened, isTransmitting } from "../core/rules";
import type { ActionType, GameState, Patient } from "../core/types";
import { countdown } from "../ui/forecast";
import {
  createFabricTexture,
  createPatientFaceTexture,
  createStainTexture,
  drawEcgFrame,
  type PatientEyeMood,
} from "./textures";
import { loadWardModels, normalizeModel } from "./assetLoader";
import { playFoley } from "./foley";
import {
  BED_WORLD_POS,
  buildArchitecture,
  buildBedRig,
  buildCurtainRig,
  buildDoctorRig,
  buildWaitingPerson,
  DOCTOR_HOME_POS,
  SANITIZER_WORLD,
  WARD_X_MAX,
  type BedRig,
  type CurtainRig,
  type DoctorRig,
  type WaitingPersonRig,
} from "./threeModels";

export interface OrbitTarget {
  azimuth: number;   // 水平旋转角（受限 [0.18, 1.28]，防止后墙挡住病床）
  polar: number;     // 俯仰角（受限 [0.46, 1.12]）
  distance: number;  // 缩放距离（受限 [9.5, 22.0]）
  panX: number;
  panZ: number;
}

export const DEFAULT_ORBIT: OrbitTarget = {
  azimuth: 0.56,
  polar: 0.88,
  distance: 19.6,
  panX: 0.35,
  panZ: 0.15,
};

/** 手机竖屏默认“竖斜”视角：从走廊门厅斜望向窗边，走廊候诊区、排队患者与 8 张床完整纵深入画。 */
export const PORTRAIT_ORBIT: OrbitTarget = {
  azimuth: 1.12,
  polar: 0.74,
  distance: 22.8,
  panX: 0.95,
  panZ: 0.25,
};

function defaultOrbitFor(w: number, h: number): OrbitTarget {
  return w / Math.max(1, h) < 0.85 ? { ...PORTRAIT_ORBIT } : { ...DEFAULT_ORBIT };
}

export interface ProjectedBedTag {
  id: number;
  x: number;
  y: number;
  visible: boolean;
}

export interface Ward3DFx {
  kind: "SCAN" | "STABILIZE" | "ISOLATE" | "DISCHARGE" | "HAND_HYGIENE" | "ADMIT" | "ERROR";
  bedId: number | null;
  start: number;
  duration: number;
}

export interface CorridorProjection {
  x: number;
  y: number;
  visible: boolean;
}

export interface EngineCallbacks {
  onSelectBed: (bedId: number | null) => void;
  onHoverBed?: (bedId: number | null) => void;
  onClickSanitizer: () => void;
  onTagsUpdate: (tags: ProjectedBedTag[]) => void;
  onCorridorUpdate: (proj: CorridorProjection) => void;
  onZoomChange: (pct: number) => void;
}

interface SyncState {
  state: GameState;
  selectedBed: number | null;
  hoveredAction: ActionType | "SKIP_HAND" | null;
  clipboardOpen: boolean;
  menuMode: boolean;
}

export function clampOrbit(o: OrbitTarget): OrbitTarget {
  return {
    azimuth: Math.max(0.18, Math.min(1.28, o.azimuth)),
    polar: Math.max(0.46, Math.min(1.12, o.polar)),
    distance: Math.max(9.5, Math.min(24.5, o.distance)),
    panX: Math.max(-3.8, Math.min(3.8, o.panX)),
    panZ: Math.max(-2.4, Math.min(2.4, o.panZ)),
  };
}

export class ThreeWardEngine {
  private container: HTMLElement;
  private cb: EngineCallbacks;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();

  private beds: Record<number, BedRig> = {};
  private curtains: Map<string, CurtainRig> = new Map();
  private waitingRigs: WaitingPersonRig[] = [];
  private doctorRig: DoctorRig;
  private sanitizerMesh: THREE.Mesh;
  private sanitizerLight: THREE.PointLight;
  private sanitizerMat: THREE.MeshStandardMaterial;

  // 粒子与特效网格
  private dustPoints: THREE.Points;
  private spreadParticles: THREE.Points;
  private spreadPosArr: Float32Array;
  private spreadRibbons: Map<string, THREE.Mesh> = new Map();
  private scanPlane: THREE.Mesh;
  private scanCone: THREE.Mesh;
  private pulseRing: THREE.Mesh;
  private admitLine: THREE.Line;
  private healCrosses: THREE.Group[] = [];
  private soapBubbles: THREE.Mesh[] = [];
  private hourHand: THREE.Mesh;
  private minuteHand: THREE.Mesh;
  private hemiLight: THREE.HemisphereLight;
  private moonLight: THREE.DirectionalLight;
  private dawnOverlays: THREE.MeshBasicMaterial[];
  private moonPatches: THREE.MeshBasicMaterial[];
  private dawnMix = 0;
  private lastFootstep = 0;
  private fxList: Ward3DFx[] = [];
  private shake = 0;

  // 失败抢救仪式：急诊红灯闪烁 + 3 名增援医生冲进病房围床抢救
  private rescueTeam: DoctorRig[] = [];
  private emergencyLight: THREE.PointLight;
  private emergencyBeaconMat: THREE.MeshStandardMaterial;
  private codeBlueBedId: number | null = null;

  // 医生平滑移动与趣味动作状态（到达床旁瞬间触发动作与 3D 特效，动画中段提交状态）
  private docTarget = DOCTOR_HOME_POS.clone();
  private docAction: { kind: Ward3DFx["kind"]; start: number; duration: number; bedId: number | null } | null = null;
  private pendingArrivalFx: {
    kind: Ward3DFx["kind"];
    bedId: number | null;
    duration: number;
    onImpact?: () => void;
  } | null = null;
  private activeImpact: (() => void) | null = null;
  private impactTimer: number | null = null;

  // 镜头目标与阻尼当前态
  public targetOrbit: OrbitTarget = { ...DEFAULT_ORBIT };
  private liveOrbit: OrbitTarget = { ...DEFAULT_ORBIT };
  private liveShiftX = 0;
  private liveShiftZ = 0;

  private syncData: SyncState;
  private hoveredBed: number | null = null;
  private raf = 0;
  private lastTagsPush = 0;
  private drag = { active: false, moved: false, panMode: false, sx: 0, sy: 0, lx: 0, ly: 0, startOrbit: { ...DEFAULT_ORBIT } };
  private activePointers = new Map<number, { x: number; y: number }>();
  private pinchStartDist: number | null = null;
  private pinchStartOrbitDist = DEFAULT_ORBIT.distance;
  private fabricTex: THREE.CanvasTexture;
  private eyeTextures: Record<PatientEyeMood, THREE.CanvasTexture>;
  private disposed = false;

  constructor(container: HTMLElement, initialSync: SyncState, cb: EngineCallbacks) {
    this.container = container;
    this.syncData = initialSync;
    this.cb = cb;

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    const initOrbit = defaultOrbitFor(w, h);
    this.targetOrbit = { ...initOrbit };
    this.liveOrbit = { ...initOrbit };

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c1724);
    this.scene.fog = new THREE.FogExp2(0x0c1724, 0.014);

    this.camera = new THREE.PerspectiveCamera(28, w / h, 0.5, 100);

    // 柔和 Bloom 后处理（高阈值 0.94 防泛白过曝，保留灯罩纹理与监护屏微光）
    try {
      const comp = new EffectComposer(this.renderer);
      comp.addPass(new RenderPass(this.scene, this.camera));
      const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.18, 0.32, 0.94);
      comp.addPass(bloom);
      this.composer = comp;
    } catch {
      this.composer = null;
    }

    // 物理克制光影层级：清冷月光穿窗射入 + 屋顶内柔和顶光补亮 + 靠门侧暖灯分区
    const hemi = new THREE.HemisphereLight(0xa4c8e4, 0x344658, 0.98);
    this.scene.add(hemi);
    this.hemiLight = hemi;

    const moonLight = new THREE.DirectionalLight(0xc2e2ff, 2.6);
    moonLight.position.set(-12.8, 4.5, 1.5);
    moonLight.castShadow = true;
    moonLight.shadow.mapSize.set(2048, 2048);
    moonLight.shadow.camera.near = 2;
    moonLight.shadow.camera.far = 30;
    const sc = 9.0;
    moonLight.shadow.camera.left = -sc;
    moonLight.shadow.camera.right = sc;
    moonLight.shadow.camera.top = sc;
    moonLight.shadow.camera.bottom = -sc;
    moonLight.shadow.bias = -0.0004;
    moonLight.shadow.normalBias = 0.02;
    moonLight.shadow.radius = 3;
    this.scene.add(moonLight);
    this.moonLight = moonLight;

    // 极轻暖色轮廓补光 + 屋内屋顶下方的柔和顶光（微调位置远离床前，消除高光圆斑）
    const rimLight = new THREE.DirectionalLight(0xffe0b8, 0.44);
    rimLight.position.set(8, 5.0, 6.5);
    this.scene.add(rimLight);

    const ceilingSoft = new THREE.PointLight(0xdce8f4, 1.28, 18, 1.45);
    ceilingSoft.position.set(0.0, 2.58, -0.35);
    this.scene.add(ceilingSoft);

    // 构建建筑场景
    const arch = buildArchitecture();
    this.scene.add(arch.group);
    this.sanitizerMesh = arch.sanitizerMesh;
    this.sanitizerLight = arch.sanitizerLight;
    this.sanitizerMat = arch.sanitizerMat;
    this.hourHand = arch.hourHand;
    this.minuteHand = arch.minuteHand;
    this.dawnOverlays = arch.dawnOverlays;
    this.moonPatches = arch.moonPatches;

    // 共享材质贴图与四态病患表情贴图缓存
    this.fabricTex = createFabricTexture();
    this.eyeTextures = {
      mild: createPatientFaceTexture("mild"),
      moderate: createPatientFaceTexture("moderate"),
      critical: createPatientFaceTexture("critical"),
      disruptive: createPatientFaceTexture("disruptive"),
    };
    const stainTex = createStainTexture();

    // 8 张 3D 病床 + 患者 + 监护仪
    for (let id = 1; id <= 8; id++) {
      const rig = buildBedRig(id, this.fabricTex, stainTex);
      this.beds[id] = rig;
      this.scene.add(rig.group);
    }

    // 10 条邻接边的 3D 竖褶隔离帘
    for (const [a, b] of allEdges()) {
      const key = edgeKey(a, b);
      const pa = BED_WORLD_POS[a];
      const pb = BED_WORLD_POS[b];
      const horiz = Math.abs(pa.z - pb.z) < 0.1;
      const rig = buildCurtainRig(this.fabricTex);
      rig.group.position.set((pa.x + pb.x) * 0.5, 0, (pa.z + pb.z) * 0.5);
      rig.group.rotation.y = horiz ? Math.PI / 2 : 0;
      rig.group.visible = false;
      this.curtains.set(key, rig);
      this.scene.add(rig.group);
    }

    // 4 个走廊候诊 3D 坐姿人物（直接坐在原木长椅上，彩色便服）
    for (let i = 0; i < 4; i++) {
      const wr = buildWaitingPerson(i);
      wr.group.position.set(WARD_X_MAX + 1.38, 0, -0.68 + i * 0.46);
      wr.group.rotation.y = -Math.PI / 2;
      wr.group.visible = false;
      this.waitingRigs.push(wr);
      this.scene.add(wr.group);
    }

    // 可走动值班医生
    this.doctorRig = buildDoctorRig();
    this.doctorRig.group.position.copy(DOCTOR_HOME_POS);
    this.scene.add(this.doctorRig.group);

    // 月光浮尘
    const dustCount = 90;
    const dustArr = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustArr[i * 3] = (Math.sin(i * 19.3) * 0.5) * 11;
      dustArr[i * 3 + 1] = 0.4 + ((i * 0.13) % 2.8);
      dustArr[i * 3 + 2] = (Math.cos(i * 11.7) * 0.5) * 6.5;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute("position", new THREE.BufferAttribute(dustArr, 3));
    this.dustPoints = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({ color: 0xb6e0f5, size: 0.055, transparent: true, opacity: 0.45 }),
    );
    this.scene.add(this.dustPoints);

    // 空气传染发光粒子池
    this.spreadPosArr = new Float32Array(80 * 3);
    const spGeo = new THREE.BufferGeometry();
    spGeo.setAttribute("position", new THREE.BufferAttribute(this.spreadPosArr, 3));
    this.spreadParticles = new THREE.Points(
      spGeo,
      new THREE.PointsMaterial({
        color: 0xf5a84b,
        size: 0.13,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.scene.add(this.spreadParticles);

    // 10 条邻接边的 3D 体积柔和传染弧形流带（严格按不剧透条件显隐）
    for (const [a, b] of allEdges()) {
      const key = edgeKey(a, b);
      const pa = BED_WORLD_POS[a];
      const pb = BED_WORLD_POS[b];
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(pa.x, 0.72, pa.z),
        new THREE.Vector3((pa.x + pb.x) * 0.5, 1.32, (pa.z + pb.z) * 0.5),
        new THREE.Vector3(pb.x, 0.72, pb.z),
      );
      const ribbon = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 24, 0.022, 8, false),
        new THREE.MeshBasicMaterial({
          color: 0xf5a84b,
          transparent: true,
          opacity: 0.0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      ribbon.visible = false;
      this.spreadRibbons.set(key, ribbon);
      this.scene.add(ribbon);
    }

    // 检测激光面 + 医用扫描光锥
    this.scanPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1.36, 1.38),
      new THREE.MeshBasicMaterial({
        color: 0x70ecff,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.scanPlane.visible = false;
    this.scene.add(this.scanPlane);

    this.scanCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.65, 1.5, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x76ecff,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.scanCone.visible = false;
    this.scene.add(this.scanCone);

    // 治疗浮起发光 3D 「+」十字粒子池
    const crossMat = new THREE.MeshBasicMaterial({ color: 0x5ef2b6, transparent: true, opacity: 0.9 });
    for (let i = 0; i < 4; i++) {
      const cg = new THREE.Group();
      cg.add(new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.06, 0.04), crossMat.clone()));
      cg.add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.20, 0.04), crossMat.clone()));
      cg.visible = false;
      this.healCrosses.push(cg);
      this.scene.add(cg);
    }

    // 洗手浮起发光泡泡粒子池
    const bubMat = new THREE.MeshBasicMaterial({ color: 0x8ef2ff, transparent: true, opacity: 0.8 });
    for (let i = 0; i < 7; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 10), bubMat.clone());
      b.visible = false;
      this.soapBubbles.push(b);
      this.scene.add(b);
    }

    // 治疗 / 出院光环
    this.pulseRing = new THREE.Mesh(
      new THREE.RingGeometry(0.65, 0.85, 36),
      new THREE.MeshBasicMaterial({
        color: 0x52ebb0,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.pulseRing.rotation.x = -Math.PI / 2;
    this.pulseRing.visible = false;
    this.scene.add(this.pulseRing);

    // 入住引导虚线
    const admitGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(WARD_X_MAX, 0.04, 0),
      new THREE.Vector3(0, 0.04, 0),
      new THREE.Vector3(0, 0.04, 0),
    ]);
    this.admitLine = new THREE.Line(
      admitGeo,
      new THREE.LineDashedMaterial({ color: 0x4ee8a8, dashSize: 0.25, gapSize: 0.18 }),
    );
    this.admitLine.visible = false;
    this.scene.add(this.admitLine);

    // 失败抢救：急诊红灯警示灯罩（位于双开门上方）与脉动红光
    this.emergencyLight = new THREE.PointLight(0xff2028, 0, 14, 1.5);
    this.emergencyLight.position.set(0, 3.1, 0);
    this.scene.add(this.emergencyLight);

    this.emergencyBeaconMat = new THREE.MeshStandardMaterial({
      color: 0x5c181c,
      emissive: 0xff1e28,
      emissiveIntensity: 0,
      roughness: 0.25,
      metalness: 0.2,
    });
    const beaconDome = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.14, 0.18, 16),
      this.emergencyBeaconMat,
    );
    beaconDome.position.set(WARD_X_MAX - 0.15, 2.72, 0);
    this.scene.add(beaconDome);

    // 3 名增援抢救医生（平时隐藏在双开门外，失败瞬间冲入病房围床抢救）
    for (let i = 0; i < 3; i++) {
      const rDoc = buildDoctorRig();
      rDoc.group.position.set(WARD_X_MAX + 0.55 + i * 0.4, 0, (i - 1) * 0.45);
      rDoc.group.visible = false;
      this.rescueTeam.push(rDoc);
      this.scene.add(rDoc.group);
    }

    // 绑定事件
    const dom = this.renderer.domElement;
    dom.addEventListener("pointerdown", this.handlePointerDown);
    window.addEventListener("pointermove", this.handlePointerMove);
    window.addEventListener("pointerup", this.handlePointerUp);
    window.addEventListener("pointercancel", this.handlePointerUp);
    dom.addEventListener("wheel", this.handleWheel, { passive: false });
    dom.addEventListener("contextmenu", this.handleContextMenu);
    window.addEventListener("resize", this.handleResize);

    // 异步热加载 Sculta 硬表面 GLB 与可选的免费人物热插槽 GLB
    void loadWardModels().then((models) => {
      if (this.disposed) return;
      if (models.bed_frame) {
        for (let id = 1; id <= 8; id++) {
          const rig = this.beds[id];
          const inst = normalizeModel(models.bed_frame, { y: 0.95 });
          rig.frameSlot.clear();
          rig.frameSlot.add(inst);
          rig.frameFallback.visible = false;
        }
      }
      if (models.nurse_station) {
        const deskInst = normalizeModel(models.nurse_station, { x: 1.72 });
        arch.nurseSlot.clear();
        arch.nurseSlot.add(deskInst);
        arch.nurseFallback.visible = false;
      }
      if (models.window_frame) {
        for (const ws of arch.windowSlots) {
          const wInst = normalizeModel(models.window_frame, { y: 1.80 });
          ws.slot.clear();
          ws.slot.add(wInst);
          ws.fallback.visible = false;
        }
      }
      if (models.double_door) {
        const dInst = normalizeModel(models.double_door, { y: 2.13 });
        arch.doorSlot.clear();
        arch.doorSlot.add(dInst);
        arch.doorFallback.visible = false;
      }
      if (models.waiting_bench) {
        const bInst = normalizeModel(models.waiting_bench, { x: 1.86 });
        arch.benchSlot.clear();
        arch.benchSlot.add(bInst);
        arch.benchFallback.visible = false;
      }
      if (models.wall_clock) {
        const cInst = normalizeModel(models.wall_clock, { y: 0.56 });
        // 让挂钟底部中心偏移成圆心对齐墙面挂点
        cInst.position.set(0, -0.28, 0);
        arch.clockSlot.clear();
        arch.clockSlot.add(cInst);
      }
      if (models.iv_stand) {
        for (let id = 1; id <= 8; id++) {
          const rig = this.beds[id];
          const ivInst = normalizeModel(models.iv_stand, { y: 1.62 });
          rig.ivSlot.clear();
          rig.ivSlot.add(ivInst);
          rig.ivFallback.visible = false;
        }
      }
      if (models.doctor) {
        const docInst = normalizeModel(models.doctor, { y: 1.32 });
        this.doctorRig.group.clear();
        this.doctorRig.group.add(docInst);
      }
    });

    this.loop();
  }

  public sync(next: SyncState): void {
    const leavingMenu = this.syncData.menuMode && !next.menuMode;
    this.syncData = next;
    if (leavingMenu) {
      this.resetCamera();
    }
  }

  /** 立即结算正在等待医生到达或动画中段的待提交状态，避免连续快击丢失指令。 */
  public flushPendingImpact(): void {
    if (this.impactTimer != null) {
      window.clearTimeout(this.impactTimer);
      this.impactTimer = null;
    }
    const fn = this.activeImpact ?? this.pendingArrivalFx?.onImpact ?? null;
    this.activeImpact = null;
    if (this.pendingArrivalFx) {
      this.pendingArrivalFx.onImpact = undefined;
    }
    fn?.();
  }

  private clearPendingAction(): void {
    if (this.impactTimer != null) {
      window.clearTimeout(this.impactTimer);
      this.impactTimer = null;
    }
    this.pendingArrivalFx = null;
    this.activeImpact = null;
    this.docAction = null;
  }

  /**
   * 医生先走向目标位置，到达后触发动作与 3D 特效，动画中段（约 0.24s 后）
   * 才通过 onImpact 提交病人状态变化，确保视觉逻辑严丝合缝。
   */
  public performAction(
    kind: Ward3DFx["kind"],
    bedId: number | null,
    onImpact?: () => void,
    duration = 1.05,
  ): void {
    this.flushPendingImpact();
    const now = performance.now() / 1000;
    if (kind === "ERROR") {
      this.shake = 1.0;
      this.fxList.push({ kind, bedId, start: now, duration });
      onImpact?.();
      return;
    }

    if (bedId != null) {
      const b = BED_WORLD_POS[bedId];
      this.docTarget.set(b.x, 0, bedId <= 4 ? -0.35 : 0.35);
      this.pendingArrivalFx = { kind, bedId, duration: Math.max(duration, 1.05), onImpact };
    } else if (kind === "HAND_HYGIENE") {
      this.docTarget.set(SANITIZER_WORLD.x - 0.1, 0, -2.18);
      this.pendingArrivalFx = { kind, bedId: null, duration: 0.95, onImpact };
    } else if (kind === "ADMIT") {
      this.docTarget.set(3.8, 0, 0.1);
      this.pendingArrivalFx = { kind, bedId: null, duration: 0.85, onImpact };
    } else {
      onImpact?.();
    }
  }

  public triggerFx(kind: Ward3DFx["kind"], bedId: number | null, duration = 0.95): void {
    this.performAction(kind, bedId, undefined, duration);
  }

  public resetDoctor(): void {
    this.clearPendingAction();
    this.dawnMix = 0;
    this.doctorRig.group.position.copy(DOCTOR_HOME_POS);
    this.docTarget.copy(DOCTOR_HOME_POS);
  }

  /** 按当前镜头朝向在地面 XZ 平面内进行受限相对平移（输入为屏幕像素位移）。 */
  public panByScreen(dxPx: number, dyPx: number): void {
    this.camera.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    right.y = 0;
    if (right.lengthSq() > 1e-6) right.normalize();

    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() > 1e-6) forward.normalize();

    const scale = this.targetOrbit.distance * 0.0014;
    const nextPanX = this.targetOrbit.panX - right.x * dxPx * scale + forward.x * dyPx * scale;
    const nextPanZ = this.targetOrbit.panZ - right.z * dxPx * scale + forward.z * dyPx * scale;
    this.targetOrbit = clampOrbit({ ...this.targetOrbit, panX: nextPanX, panZ: nextPanZ });
  }

  public adjustAzimuth(delta: number): void {
    this.targetOrbit = clampOrbit({ ...this.targetOrbit, azimuth: this.targetOrbit.azimuth + delta });
  }

  public setPolar(polar: number): void {
    this.targetOrbit = clampOrbit({ ...this.targetOrbit, polar });
  }

  public adjustZoom(deltaDist: number): void {
    this.targetOrbit = clampOrbit({ ...this.targetOrbit, distance: this.targetOrbit.distance + deltaDist });
    this.cb.onZoomChange(Math.round((DEFAULT_ORBIT.distance / this.targetOrbit.distance) * 100));
  }

  public resetCamera(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.targetOrbit = defaultOrbitFor(w, h);
    this.cb.onZoomChange(100);
  }

  private handleContextMenu = (e: MouseEvent) => e.preventDefault();

  private handleResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer?.setSize(w, h);
  };

  private handleWheel = (e: WheelEvent) => {
    if (this.syncData.menuMode) return;
    e.preventDefault();
    this.adjustZoom(e.deltaY > 0 ? 1.15 : -1.15);
  };

  private handlePointerDown = (e: PointerEvent) => {
    if (this.syncData.menuMode) return;
    if (e.button === 1) e.preventDefault();
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      this.pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      this.pinchStartOrbitDist = this.targetOrbit.distance;
      this.drag.active = false;
      this.drag.moved = true;
      return;
    }
    this.drag = {
      active: true,
      moved: false,
      panMode: e.button === 1 || e.button === 2 || e.shiftKey,
      sx: e.clientX,
      sy: e.clientY,
      lx: e.clientX,
      ly: e.clientY,
      startOrbit: { ...this.targetOrbit },
    };
  };

  private handlePointerMove = (e: PointerEvent) => {
    if (this.syncData.menuMode) return;
    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (this.activePointers.size === 2 && this.pinchStartDist != null) {
      const pts = Array.from(this.activePointers.values());
      const curDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (curDist > 10) {
        const ratio = this.pinchStartDist / curDist;
        this.targetOrbit = clampOrbit({
          ...this.targetOrbit,
          distance: this.pinchStartOrbitDist * ratio,
        });
        this.cb.onZoomChange(Math.round((DEFAULT_ORBIT.distance / this.targetOrbit.distance) * 100));
      }
      return;
    }

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );

    if (this.drag.active) {
      const dx = e.clientX - this.drag.sx;
      const dy = e.clientY - this.drag.sy;
      const stepX = e.clientX - this.drag.lx;
      const stepY = e.clientY - this.drag.ly;
      this.drag.lx = e.clientX;
      this.drag.ly = e.clientY;
      if (Math.hypot(dx, dy) > 5) {
        this.drag.moved = true;
        if (this.drag.panMode) {
          this.panByScreen(stepX, stepY);
        } else {
          this.targetOrbit = clampOrbit({
            ...this.drag.startOrbit,
            azimuth: this.drag.startOrbit.azimuth - dx * 0.0055,
            polar: this.drag.startOrbit.polar - dy * 0.0045,
          });
        }
      }
      return;
    }

    // 悬停探测
    const hit = this.pickObject();
    if (hit.bedId !== this.hoveredBed) {
      this.hoveredBed = hit.bedId;
      this.cb.onHoverBed?.(hit.bedId);
    }
    this.renderer.domElement.style.cursor = hit.bedId != null || hit.sanitizer ? "pointer" : "grab";
  };

  private handlePointerUp = (e: PointerEvent) => {
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size < 2) {
      this.pinchStartDist = null;
    }
    if (this.syncData.menuMode) return;
    if (!this.drag.active) return;
    const wasDrag = this.drag.moved;
    this.drag.active = false;
    this.drag.moved = false;
    if (wasDrag) return;
    if (this.syncData.state.outcome !== "ONGOING") return;

    const hit = this.pickObject();
    if (hit.sanitizer) {
      this.cb.onClickSanitizer();
      return;
    }
    this.cb.onSelectBed(hit.bedId);
  };

  private pickObject(): { bedId: number | null; sanitizer: boolean } {
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const targets: THREE.Object3D[] = Object.values(this.beds).map((b) => b.hitMesh);
    if (this.syncData.state.handHygieneEnabled) targets.push(this.sanitizerMesh);
    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return { bedId: null, sanitizer: false };
    const ud = hits[0].object.userData;
    if (ud.sanitizer) return { bedId: null, sanitizer: true };
    if (typeof ud.bedId === "number") return { bedId: ud.bedId, sanitizer: false };
    return { bedId: null, sanitizer: false };
  }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now() / 1000;
    const { state, selectedBed, hoveredAction, clipboardOpen, menuMode } = this.syncData;

    // 1. 阻尼更新球面轨道镜头（主菜单模式下缓慢环绕，病房居右给左侧菜单留白）
    if (menuMode) {
      this.targetOrbit = {
        azimuth: 0.62 + Math.sin(now * 0.18) * 0.24,
        polar: 0.82,
        distance: 17.8,
        panX: -1.65,
        panZ: 0.1,
      };
    }
    const tO = this.targetOrbit;
    const lO = this.liveOrbit;
    lO.azimuth += (tO.azimuth - lO.azimuth) * 0.14;
    lO.polar += (tO.polar - lO.polar) * 0.14;
    lO.distance += (tO.distance - lO.distance) * 0.14;
    lO.panX += (tO.panX - lO.panX) * 0.16;
    lO.panZ += (tO.panZ - lO.panZ) * 0.16;

    const wantShift = !menuMode && clipboardOpen && window.innerWidth > 900 ? 1.55 : 0;
    this.liveShiftX += (wantShift - this.liveShiftX) * 0.12;

    // 竖屏手机自适应镜头拉远，确保走廊与 8 张床完整可见；底部病历半屏打开时把病房自然上移
    const aspect = this.camera.aspect || 1;
    const portraitScale = aspect < 1 ? Math.min(1.66, 1 / Math.max(0.60, aspect * 1.02)) : 1;
    const effDist = lO.distance * portraitScale;
    const wantShiftZ = !menuMode && clipboardOpen && window.innerWidth <= 900 ? 1.35 : 0;
    this.liveShiftZ += (wantShiftZ - this.liveShiftZ) * 0.14;

    const lookAt = new THREE.Vector3(lO.panX + this.liveShiftX, 0.55, lO.panZ + this.liveShiftZ);
    const camX = lookAt.x + effDist * Math.sin(lO.polar) * Math.sin(lO.azimuth);
    const camY = lookAt.y + effDist * Math.cos(lO.polar);
    const camZ = lookAt.z + effDist * Math.sin(lO.polar) * Math.cos(lO.azimuth);

    if (this.shake > 0.01) {
      this.shake = Math.max(0, this.shake - 0.04);
      this.camera.position.set(
        camX + Math.sin(now * 65) * this.shake * 0.22,
        camY + Math.cos(now * 58) * this.shake * 0.14,
        camZ,
      );
    } else {
      this.camera.position.set(camX, camY, camZ);
    }
    this.camera.lookAt(lookAt);

    // 2. 更新洗手液站发光状态
    this.sanitizerMesh.visible = state.handHygieneEnabled;
    this.sanitizerLight.visible = state.handHygieneEnabled;
    if (state.handHygieneEnabled) {
      const dirty = state.handState === "CONTAMINATED";
      const col = dirty ? 0xf2b048 : 0x6cd8eb;
      this.sanitizerMat.color.setHex(col);
      this.sanitizerMat.emissive.setHex(col);
      this.sanitizerMat.emissiveIntensity = dirty ? 1.2 + Math.sin(now * 5.2) * 0.8 : 0.7;
      this.sanitizerLight.color.setHex(col);
    }

    // 2.5 失败抢救状态：锁定出事床位、红灯闪烁、增援医生围床心肺复苏
    if (state.outcome === "LOSE") {
      if (this.codeBlueBedId == null) {
        const deadP = Object.values(state.patients).find((q) => q.acuity >= 3 && !q.discharged && q.homeBed != null);
        if (deadP?.homeBed != null) {
          this.codeBlueBedId = deadP.homeBed;
        } else if (selectedBed != null && state.beds[selectedBed] != null) {
          this.codeBlueBedId = selectedBed;
        } else {
          let bestBed = 3;
          let bestAcuity = -1;
          for (let id = 1; id <= 8; id++) {
            const q = state.beds[id] ? state.patients[state.beds[id]!] : null;
            if (q && q.acuity > bestAcuity) {
              bestAcuity = q.acuity;
              bestBed = id;
            }
          }
          this.codeBlueBedId = bestBed;
        }
      }
      const cbPos = BED_WORLD_POS[this.codeBlueBedId];
      const strobe = 0.5 + 0.5 * Math.sin(now * 8.5);
      this.emergencyLight.position.set(cbPos.x, 3.0, cbPos.z);
      this.emergencyLight.intensity = 2.6 + strobe * 4.2;
      this.emergencyBeaconMat.emissiveIntensity = 1.6 + strobe * 3.8;

      // 主值班医生与 3 名增援医生围住出事床位做抢救动作
      const rescueSpots: Array<[number, number]> = [
        [cbPos.x - 1.05, cbPos.z + 0.25],
        [cbPos.x + 1.05, cbPos.z + 0.2],
        [cbPos.x + 0.15, cbPos.z + 1.25],
      ];
      this.docTarget.set(cbPos.x - 0.55, 0, cbPos.z + 1.15);
      for (let i = 0; i < this.rescueTeam.length; i++) {
        const rDoc = this.rescueTeam[i];
        rDoc.group.visible = true;
        const [tx, tz] = rescueSpots[i];
        const dx = tx - rDoc.group.position.x;
        const dz = tz - rDoc.group.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.08) {
          const step = Math.min(dist, 0.11);
          rDoc.group.position.x += (dx / dist) * step;
          rDoc.group.position.z += (dz / dist) * step;
          rDoc.group.rotation.y = Math.atan2(dx, dz);
          const stride = Math.sin(now * 16 + i * 1.4);
          rDoc.leftLeg.rotation.x = stride * 0.45;
          rDoc.rightLeg.rotation.x = -stride * 0.45;
          rDoc.group.position.y = Math.abs(stride) * 0.04;
        } else {
          // 围床面向病床做节律性按压/抢救动作
          rDoc.group.rotation.y = Math.atan2(cbPos.x - rDoc.group.position.x, cbPos.z - rDoc.group.position.z);
          rDoc.leftLeg.rotation.x = 0;
          rDoc.rightLeg.rotation.x = 0;
          const cpr = Math.sin(now * 11 + i * 0.9);
          rDoc.group.position.y = Math.abs(cpr) * 0.025;
          rDoc.rightArm.rotation.x = -0.85 - cpr * 0.28;
          rDoc.leftArm.rotation.x = -0.82 - cpr * 0.25;
        }
      }
    } else if (this.codeBlueBedId != null || this.emergencyLight.intensity > 0) {
      this.codeBlueBedId = null;
      this.emergencyLight.intensity = 0;
      this.emergencyBeaconMat.emissiveIntensity = 0;
      for (let i = 0; i < this.rescueTeam.length; i++) {
        const rDoc = this.rescueTeam[i];
        rDoc.group.visible = false;
        rDoc.group.position.set(WARD_X_MAX + 0.55 + i * 0.4, 0, (i - 1) * 0.45);
        rDoc.rightArm.rotation.x = 0;
        rDoc.leftArm.rotation.x = 0;
      }
    }

    // 3. 更新 8 张床与患者动画、ECG 波形
    for (let id = 1; id <= 8; id++) {
      const rig = this.beds[id];
      const pid = state.beds[id];
      const p: Patient | null = pid ? state.patients[pid] : null;
      const isSel = selectedBed === id;
      const isHov = this.hoveredBed === id;

      rig.patientGroup.visible = p != null;
      rig.emptyFoldedBlanket.visible = p == null;

      const isFlatlineBed = state.outcome === "LOSE" && this.codeBlueBedId === id;
      const tier = p ? Math.min(Math.max(p.acuity, 0), 2) : null;
      // 隔帧刷新 ECG 省性能但足够流畅；出事床位显示心跳归零平线
      if (Math.floor(now * 30 + id) % 2 === 0) drawEcgFrame(rig.ecg, now, tier, isFlatlineBed);

      if (isFlatlineBed && !p) {
        // 即使死亡患者已从床位清除，抢救期间仍保留病床红灯与急促红环闪烁
        const strobe = 0.5 + 0.5 * Math.sin(now * 8.5);
        rig.statusBulbMat.color.setHex(0xff3038);
        rig.statusBulbMat.emissive.setHex(0xff2028);
        rig.statusBulbMat.emissiveIntensity = 2.2 + strobe * 2.6;
        rig.statusLight.intensity = 1.6 + strobe * 1.8;
        rig.criticalRing.visible = true;
        (rig.criticalRing.material as THREE.MeshBasicMaterial).opacity = 0.55 + strobe * 0.35;
        rig.criticalPulse.visible = true;
        rig.criticalPulse.scale.setScalar(1.0 + strobe * 0.34);
        (rig.criticalPulse.material as THREE.MeshBasicMaterial).opacity = (1 - strobe) * 0.65;
      }

      if (p) {
        const isTrauma =
          p.chiefComplaint.includes("外伤") || p.chiefComplaint.includes("撞") || p.chiefComplaint.includes("摔");
        const isFever =
          p.chiefComplaint.includes("烧") || p.chiefComplaint.includes("热") || p.chiefComplaint.includes("感");
        const hasFeverTowel =
          p.chiefComplaint.includes("烧") ||
          p.chiefComplaint.includes("热") ||
          p.chiefComplaint.includes("发抖") ||
          p.chiefComplaint.includes("寒战") ||
          p.chiefComplaint.includes("高热");
        const hasResp =
          p.chiefComplaint.includes("痰") || p.chiefComplaint.includes("咳") || p.chiefComplaint.includes("喘");
        const isCritical = p.acuity >= 2 || (p.revealed.includes("riskProfile") && p.hidden.riskProfile === "critical");

        // 基于患者 ID 的稳定哈希，做纯外观差异化（绝不读取 transmission / hidden，严守不剧透）
        let h = 0;
        for (let ci = 0; ci < p.id.length; ci++) h += p.id.charCodeAt(ci);
        const hairPalette = [0x222933, 0x3b2d24, 0x2f3338, 0x6e6a66];
        const gownPalette = [0x92b8c6, 0x9eb8b2, 0x8ea8bd, 0xa8bcc4];
        const capPalette = [0xdcd3c2, 0x8ea8a0, 0x7b96ad, 0xc7a78e];
        rig.hairMat.color.setHex(hairPalette[h % hairPalette.length]);
        rig.gownMat.color.setHex(gownPalette[h % gownPalette.length]);
        rig.patientCapMat.color.setHex(capPalette[h % capPalette.length]);

        rig.traumaBandage.visible = isTrauma;
        rig.oxygenMask.visible = isCritical;
        rig.feverTowel.visible = hasFeverTowel && !isTrauma;
        rig.patientCap.visible = (h % 5 === 0 || h % 5 === 2) && !isTrauma && !hasFeverTowel;
        rig.hairGroup.visible = !rig.patientCap.visible;
        // 口罩仅由部分患者佩戴，与实际传播状态解耦（避免变成剧透标记）
        rig.faceMask.visible = !isCritical && ((hasResp && h % 3 !== 0) || h % 4 === 1);
        rig.feverTintMat.color.setHex(isCritical ? 0xbec4c8 : isFever ? 0xe5a28c : 0xdcbba2);

        // 动态表情贴图：危重显眼螺旋眼，中症微蹙担忧眉眼，神志不清惊惶圆眼，轻症平静弯眉眼
        const mood: PatientEyeMood = p.disruptive
          ? "disruptive"
          : p.acuity >= 2
            ? "critical"
            : p.acuity === 1
              ? "moderate"
              : "mild";
        const wantTex = this.eyeTextures[mood];
        if (rig.faceEyesMat.map !== wantTex) {
          rig.faceEyesMat.map = wantTex;
          rig.faceEyesMat.needsUpdate = true;
        }

        const breath = 1 + Math.sin(now * (p.acuity >= 2 ? 4.2 : 2.1) + id) * 0.045;
        rig.blanketMesh.scale.y = breath;
        rig.patientGroup.position.x = p.disruptive ? Math.sin(now * 16) * 0.035 : 0;

        const bCol = tier === 2 ? 0xff5252 : tier === 1 ? 0xf2b048 : 0x4ee0a2;
        rig.statusBulbMat.color.setHex(bCol);
        rig.statusBulbMat.emissive.setHex(bCol);
        rig.statusBulbMat.emissiveIntensity = tier === 2 ? 2.4 + Math.sin(now * 8) * 1.2 : 1.6;

        rig.statusLight.intensity = tier === 2 ? 1.2 + Math.sin(now * 6) * 0.55 : 0;

        // 病危或致命倒计时：无框双环心跳波动（红色仅留给病危与致命告警）
        const cd = countdown(p);
        const isRedAlert =
          tier === 2 ||
          (cd.turnsToDeath != null && cd.turnsToDeath <= 2) ||
          (p.timeWindow != null && p.windowClock <= 1 && !p.sequela);
        if (isRedAlert) {
          rig.criticalRing.visible = true;
          (rig.criticalRing.material as THREE.MeshBasicMaterial).opacity =
            0.46 + Math.sin(now * 5.2 + id) * 0.14;

          const beat = (now * 1.15 + id * 0.17) % 1;
          const lub = beat < 0.42 ? beat / 0.42 : 0;
          const dub = beat >= 0.30 && beat < 0.78 ? (beat - 0.30) / 0.48 : 0;
          const wave = Math.max(lub, dub);
          rig.criticalPulse.visible = true;
          rig.criticalPulse.scale.setScalar(1.0 + wave * 0.28);
          (rig.criticalPulse.material as THREE.MeshBasicMaterial).opacity =
            wave > 0 ? (1 - wave) * 0.52 : 0;
        } else {
          rig.criticalRing.visible = false;
          rig.criticalPulse.visible = false;
        }

        if (p.disruptive) {
          const rp = (now * 0.8 + id * 0.2) % 1;
          rig.disruptiveRing.scale.setScalar(0.85 + rp * 0.65);
          (rig.disruptiveRing.material as THREE.MeshBasicMaterial).opacity = (1 - rp) * 0.65;
        } else {
          (rig.disruptiveRing.material as THREE.MeshBasicMaterial).opacity = 0;
        }
      } else {
        rig.statusBulbMat.color.setHex(0x3a5468);
        rig.statusBulbMat.emissive.setHex(0x162430);
        rig.statusBulbMat.emissiveIntensity = 0.2;
        rig.statusLight.intensity = 0;
        rig.criticalRing.visible = false;
        rig.criticalPulse.visible = false;
        (rig.disruptiveRing.material as THREE.MeshBasicMaterial).opacity = 0;
      }

      const bedRisk = state.bedUnitEnabled ? (state.bedRisk[id] ?? 0) : 0;
      (rig.stainDecal.material as THREE.MeshBasicMaterial).opacity = bedRisk >= 2 ? 0.82 : bedRisk === 1 ? 0.48 : 0;

      if (isSel) {
        rig.selectFrame.visible = true;
        rig.selectFrameMat.color.setHex(0x6ce2f6);
        rig.selectFrameMat.opacity = 0.84 + Math.sin(now * 4) * 0.10;
      } else if (isHov) {
        rig.selectFrame.visible = true;
        rig.selectFrameMat.color.setHex(0xa8e8f5);
        rig.selectFrameMat.opacity = 0.42;
      } else {
        rig.selectFrame.visible = false;
        rig.selectFrameMat.opacity = 0;
      }
    }

    // 4. 更新走廊排队 3D 人物
    this.waitingRigs.forEach((wr, idx) => {
      const pid = state.queue[idx];
      if (!pid) {
        wr.group.visible = false;
        return;
      }
      const p = state.patients[pid];
      wr.group.visible = true;
      wr.group.position.y = Math.sin(now * 2.2 + idx * 1.1) * 0.025;
      const col = p.acuity >= 2 ? 0xff5454 : p.acuity === 1 ? 0xf2b048 : 0x4ee0a2;
      wr.beaconMat.color.setHex(col);
      wr.beaconMat.emissive.setHex(col);
      wr.beacon.rotation.y = now * 1.8 + idx;
    });

    // 5. 更新墙面挂钟指针（随回合数从 23:00 推向 06:00）
    const shiftFrac = Math.min(1, (state.turn - 1) / Math.max(1, state.maxTurns));
    const hourAngle = -((23 + shiftFrac * 7) / 12) * Math.PI * 2;
    const minAngle = -(shiftFrac * 7) * Math.PI * 2;
    this.hourHand.rotation.z = hourAngle;
    this.minuteHand.rotation.z = minAngle;

    // 5a. 通关胜利后平滑过渡至黎明金光（窗外晨曦 + 室内暖色天光）
    const targetDawn = state.outcome === "WIN" ? 1 : 0;
    this.dawnMix += (targetDawn - this.dawnMix) * 0.028;
    const dm = this.dawnMix;
    if (dm > 0.001 || targetDawn === 0) {
      const bg = new THREE.Color(0x0c1724).lerp(new THREE.Color(0x253248), dm);
      this.scene.background = bg;
      if (this.scene.fog) (this.scene.fog as THREE.FogExp2).color.copy(bg);
      this.moonLight.color.setHex(0xc2e2ff).lerp(new THREE.Color(0xffd094), dm);
      this.moonLight.intensity = 2.6 + dm * 0.7;
      this.moonLight.position.y = 4.5 + dm * 1.3;
      this.hemiLight.color.setHex(0xa4c8e4).lerp(new THREE.Color(0xffe0be), dm);
      this.hemiLight.groundColor.setHex(0x344658).lerp(new THREE.Color(0x5e504b), dm);
      this.hemiLight.intensity = 0.98 + dm * 0.34;
      for (const mat of this.dawnOverlays) mat.opacity = dm * 0.98;
      const patchCol = new THREE.Color(0xffffff).lerp(new THREE.Color(0xffd59e), dm);
      for (const pm of this.moonPatches) {
        pm.color.copy(patchCol);
        pm.opacity = 0.24 + dm * 0.14;
      }
    }

    // 5b. 更新医生关节行走 + 趣味动作演出（治疗泵手/检测举屏/拉帘挥臂/搓手洗手/招手迎接）
    const doc = this.doctorRig.group.position;
    const dx = this.docTarget.x - doc.x;
    const dz = this.docTarget.z - doc.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.05) {
      const step = Math.min(dist, 0.22);
      doc.x += (dx / dist) * step;
      doc.z += (dz / dist) * step;
      this.doctorRig.group.rotation.y = Math.atan2(dx, dz);

      const stride = Math.sin(now * 18) * 0.48;
      this.doctorRig.leftLeg.rotation.x = stride;
      this.doctorRig.rightLeg.rotation.x = -stride;
      this.doctorRig.rightArm.rotation.x = stride * 0.7;
      this.doctorRig.rightArm.rotation.z = 0;
      this.doctorRig.leftArm.rotation.x = -0.75 + stride * 0.25;
      this.doctorRig.group.position.y = Math.abs(Math.sin(now * 18)) * 0.05;
      this.doctorRig.group.rotation.x = 0;
      if (now - this.lastFootstep > 0.27) {
        this.lastFootstep = now;
        playFoley("footstep");
      }
    } else {
      // 刚到达目标床旁：点燃趣味演出与 3D 特效，动画中段（0.24s）再结算病人状态变化
      if (this.pendingArrivalFx) {
        const pf = this.pendingArrivalFx;
        this.pendingArrivalFx = null;
        this.docAction = { kind: pf.kind, start: now, duration: pf.duration, bedId: pf.bedId };
        this.fxList.push({
          kind: pf.kind,
          bedId: pf.bedId,
          start: now,
          duration: pf.kind === "ISOLATE" ? 0.42 : pf.duration,
        });
        if (pf.onImpact) {
          this.activeImpact = pf.onImpact;
          this.impactTimer = window.setTimeout(() => {
            this.impactTimer = null;
            const fn = this.activeImpact;
            this.activeImpact = null;
            fn?.();
          }, 240);
        }
        // 转身朝向床位患者
        if (pf.bedId != null) {
          this.doctorRig.group.rotation.y = pf.bedId <= 4 ? Math.PI : 0;
        }
      }
      this.doctorRig.leftLeg.rotation.x *= 0.85;
      this.doctorRig.rightLeg.rotation.x *= 0.85;

      const da = this.docAction;
      if (da && now < da.start + da.duration) {
        const u = (now - da.start) / da.duration;
        if (da.kind === "STABILIZE" || da.kind === "DISCHARGE") {
          // 俯身两拍按压治疗动作
          const pump = Math.sin(u * Math.PI * 4);
          this.doctorRig.group.rotation.x = 0.22 + Math.abs(pump) * 0.1;
          this.doctorRig.rightArm.rotation.x = -1.1 + pump * 0.42;
          this.doctorRig.leftArm.rotation.x = -1.1 - pump * 0.42;
          this.doctorRig.group.position.y = Math.abs(pump) * 0.035;
        } else if (da.kind === "SCAN") {
          // 举起平板扫描
          this.doctorRig.leftArm.rotation.x = -1.45 + Math.sin(u * Math.PI * 2) * 0.12;
          this.doctorRig.rightArm.rotation.x = -0.3;
          this.doctorRig.group.rotation.x = 0.08;
        } else if (da.kind === "ISOLATE") {
          // 横向挥臂拉帘动作
          this.doctorRig.rightArm.rotation.x = -1.2;
          this.doctorRig.rightArm.rotation.z = -0.8 + u * 1.6;
        } else if (da.kind === "HAND_HYGIENE") {
          // 快速对搓洗手
          const rub = Math.sin(now * 24) * 0.35;
          this.doctorRig.leftArm.rotation.x = -1.15 + rub;
          this.doctorRig.rightArm.rotation.x = -1.15 - rub;
          this.doctorRig.group.position.y = Math.abs(Math.sin(now * 16)) * 0.025;
        } else if (da.kind === "ADMIT") {
          // 朝门口招手迎接
          this.doctorRig.group.rotation.y = Math.PI / 2;
          this.doctorRig.rightArm.rotation.z = -2.2 + Math.sin(now * 16) * 0.45;
        }
      } else {
        this.doctorRig.rightArm.rotation.x *= 0.85;
        this.doctorRig.rightArm.rotation.z *= 0.85;
        this.doctorRig.leftArm.rotation.x += (-0.75 - this.doctorRig.leftArm.rotation.x) * 0.15;
        this.doctorRig.group.rotation.x *= 0.85;
        this.doctorRig.group.position.y = 0;
      }
    }

    // 6. 更新 3D 竖褶隔离帘与悬停全息预览 + 传染空气粒子
    const previewIso = hoveredAction === "ISOLATE" && selectedBed != null;
    const targetEdges = previewIso ? new Set(edgesOfBed(selectedBed)) : new Set<string>();
    const isoFx = this.fxList.find((f) => f.kind === "ISOLATE");
    const drop = isoFx ? Math.min(1, (now - isoFx.start) / isoFx.duration) : 1;

    let spreadIdx = 0;
    for (const [a, b] of allEdges()) {
      const key = edgeKey(a, b);
      const rig = this.curtains.get(key)!;
      const screened = state.infectionEnabled && isScreened(state, key);
      const willAdd = previewIso && targetEdges.has(key) && !screened;
      const willRemove = previewIso && screened && !targetEdges.has(key);

      if (screened && !willRemove) {
        rig.group.visible = true;
        rig.mesh.scale.y = drop;
        rig.mesh.position.y = 1.78 - 0.84 * drop;
        rig.mat.color.setHex(0x62cddf);
        rig.mat.emissive.setHex(0x1f7688);
        rig.mat.emissiveIntensity = 0.45;
        rig.mat.opacity = 0.64;
        rig.mesh.rotation.x = Math.sin(now * 1.6 + a) * 0.025;
      } else if (willAdd) {
        rig.group.visible = true;
        rig.mesh.scale.y = 1;
        rig.mesh.position.y = 0.94;
        rig.mat.color.setHex(0x88f2ff);
        rig.mat.emissive.setHex(0x52daf0);
        rig.mat.emissiveIntensity = 0.9 + Math.sin(now * 8) * 0.35;
        rig.mat.opacity = 0.52;
      } else if (willRemove) {
        rig.group.visible = true;
        rig.mesh.scale.y = 1;
        rig.mesh.position.y = 0.94;
        rig.mat.color.setHex(0xffc254);
        rig.mat.emissive.setHex(0xd4841c);
        rig.mat.emissiveIntensity = 0.85 + Math.sin(now * 8) * 0.3;
        rig.mat.opacity = 0.48;
      } else {
        rig.group.visible = false;
      }

      // 空气传染发光粒子与 3D 体积弧形流带（严守不剧透纪律）
      const ribbon = this.spreadRibbons.get(key);
      let edgeVisible = false;
      if (state.infectionEnabled && !screened) {
        const pA = state.beds[a] ? state.patients[state.beds[a]!] : null;
        const pB = state.beds[b] ? state.patients[state.beds[b]!] : null;
        const emit = (fromId: number, toId: number) => {
          const fa = BED_WORLD_POS[fromId];
          const tb = BED_WORLD_POS[toId];
          for (let i = 0; i < 6 && spreadIdx < 80; i++) {
            const t = (now * 0.72 + i / 6) % 1;
            this.spreadPosArr[spreadIdx * 3] = fa.x + (tb.x - fa.x) * t + Math.sin(now * 3 + i) * 0.08;
            this.spreadPosArr[spreadIdx * 3 + 1] = 0.78 + Math.sin(t * Math.PI) * 0.54;
            this.spreadPosArr[spreadIdx * 3 + 2] = fa.z + (tb.z - fa.z) * t + Math.cos(now * 2.5 + i) * 0.08;
            spreadIdx++;
          }
        };
        if (pA && pB && isTransmitting(pA) && (pA.revealed.includes("transmission") || pB.exposure > 0)) {
          emit(a, b);
          edgeVisible = true;
        }
        if (pA && pB && isTransmitting(pB) && (pB.revealed.includes("transmission") || pA.exposure > 0)) {
          emit(b, a);
          edgeVisible = true;
        }
      }
      if (ribbon) {
        ribbon.visible = edgeVisible;
        if (edgeVisible) {
          (ribbon.material as THREE.MeshBasicMaterial).opacity =
            0.24 + Math.sin(now * 3.8 + a + b) * 0.10;
          ribbon.position.y = Math.sin(now * 2.6 + a) * 0.035;
        }
      }
    }
    for (let i = spreadIdx; i < 80; i++) {
      this.spreadPosArr[i * 3 + 1] = -99;
    }
    this.spreadParticles.geometry.attributes.position.needsUpdate = true;

    // 7. 入住悬停引导线
    if (hoveredAction === "ADMIT" && selectedBed != null && state.beds[selectedBed] == null) {
      const bp = BED_WORLD_POS[selectedBed];
      const posAttr = this.admitLine.geometry.attributes.position as THREE.BufferAttribute;
      posAttr.setXYZ(0, WARD_X_MAX, 0.05, 0);
      posAttr.setXYZ(1, bp.x, 0.05, 0);
      posAttr.setXYZ(2, bp.x, 0.05, bp.z);
      posAttr.needsUpdate = true;
      this.admitLine.computeLineDistances();
      this.admitLine.visible = true;
    } else {
      this.admitLine.visible = false;
    }

    // 8. 活跃 3D 动作特效（检测激光扫面/光锥、治疗发光「+」十字、洗手泡泡）
    this.fxList = this.fxList.filter((f) => now - f.start < f.duration);
    const scanFx = this.fxList.find((f) => f.kind === "SCAN" && f.bedId != null);
    if (scanFx && scanFx.bedId != null) {
      const t = (now - scanFx.start) / scanFx.duration;
      const bp = BED_WORLD_POS[scanFx.bedId];
      this.scanPlane.visible = true;
      this.scanPlane.position.set(bp.x, 0.72, bp.z - 0.8 + t * 1.6);
      this.scanCone.visible = true;
      this.scanCone.position.set(bp.x, 1.35, bp.z + Math.sin(t * Math.PI * 2) * 0.25);
    } else {
      this.scanPlane.visible = false;
      this.scanCone.visible = false;
    }

    const pulseFx = this.fxList.find((f) => (f.kind === "STABILIZE" || f.kind === "DISCHARGE" || f.kind === "ADMIT") && f.bedId != null);
    if (pulseFx && pulseFx.bedId != null) {
      const t = (now - pulseFx.start) / pulseFx.duration;
      const bp = BED_WORLD_POS[pulseFx.bedId];
      this.pulseRing.visible = true;
      this.pulseRing.position.set(bp.x, 0.08 + t * 1.25, bp.z);
      this.pulseRing.scale.setScalar(0.7 + t * 0.9);
      const pm = this.pulseRing.material as THREE.MeshBasicMaterial;
      pm.color.setHex(pulseFx.kind === "DISCHARGE" ? 0x7effbe : 0x5ee0f5);
      pm.opacity = (1 - t) * 0.85;

      this.healCrosses.forEach((cg, idx) => {
        cg.visible = true;
        const ang = idx * (Math.PI / 2) + t * 1.8;
        cg.position.set(
          bp.x + Math.cos(ang) * 0.55,
          0.95 + t * 0.95 + idx * 0.14,
          bp.z + Math.sin(ang) * 0.55,
        );
        cg.rotation.y = now * 2.5 + idx;
        cg.children.forEach((ch) => {
          ((ch as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t);
        });
      });
    } else {
      this.pulseRing.visible = false;
      this.healCrosses.forEach((cg) => {
        cg.visible = false;
      });
    }

    const washFx = this.fxList.find((f) => f.kind === "HAND_HYGIENE");
    if (washFx) {
      const t = (now - washFx.start) / washFx.duration;
      this.soapBubbles.forEach((b, idx) => {
        b.visible = true;
        const a = idx * 0.9;
        b.position.set(
          SANITIZER_WORLD.x + Math.cos(a) * (0.18 + t * 0.45),
          SANITIZER_WORLD.y + t * 0.85 + (idx % 3) * 0.12,
          SANITIZER_WORLD.z + 0.35 + Math.sin(a) * 0.25,
        );
        (b.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
      });
    } else {
      this.soapBubbles.forEach((b) => {
        b.visible = false;
      });
    }

    // 微尘缓缓漂移
    this.dustPoints.rotation.y = now * 0.015;

    // 9. 渲染帧
    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // 10. 投影 8 张床的世界标签坐标（约 30Hz 推给 React；主菜单模式下隐藏）
    if (now - this.lastTagsPush > 0.033) {
      this.lastTagsPush = now;
      if (menuMode) {
        this.cb.onTagsUpdate([]);
        this.cb.onCorridorUpdate({ x: 0, y: 0, visible: false });
      } else {
        const w = this.container.clientWidth || window.innerWidth;
        const h = this.container.clientHeight || window.innerHeight;
        const tags: ProjectedBedTag[] = [];
        for (let id = 1; id <= 8; id++) {
          const bp = BED_WORLD_POS[id];
          // 锚定在床尾边缘，让床体、枕头、患者与监护屏完全无遮挡
          const v = new THREE.Vector3(bp.x, 0.54, bp.z + 0.92).project(this.camera);
          tags.push({
            id,
            x: (v.x * 0.5 + 0.5) * w,
            y: (-v.y * 0.5 + 0.5) * h,
            visible: v.z < 1 && v.x > -1.05 && v.x < 1.05 && v.y > -1.05 && v.y < 1.05,
          });
        }
        this.cb.onTagsUpdate(tags);
        const cv = new THREE.Vector3(WARD_X_MAX + 1.15, 1.72, 0).project(this.camera);
        const rawCx = (cv.x * 0.5 + 0.5) * w;
        const rawCy = (-cv.y * 0.5 + 0.5) * h;
        const cx = Math.max(54, Math.min(w - 58, rawCx));
        const cy = Math.max(82, Math.min(h - 110, rawCy));
        this.cb.onCorridorUpdate({
          x: cx,
          y: cy,
          visible: cv.z < 1 && rawCx > -120 && rawCx < w + 120 && rawCy > -80 && rawCy < h + 80,
        });
      }
    }
  };

  public dispose(): void {
    this.disposed = true;
    this.clearPendingAction();
    cancelAnimationFrame(this.raf);
    const dom = this.renderer.domElement;
    dom.removeEventListener("pointerdown", this.handlePointerDown);
    window.removeEventListener("pointermove", this.handlePointerMove);
    window.removeEventListener("pointerup", this.handlePointerUp);
    window.removeEventListener("pointercancel", this.handlePointerUp);
    dom.removeEventListener("wheel", this.handleWheel);
    dom.removeEventListener("contextmenu", this.handleContextMenu);
    window.removeEventListener("resize", this.handleResize);
    this.renderer.dispose();
    dom.remove();
  }
}
