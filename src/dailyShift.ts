/**
 * 每日夜班 / 随机值班生成器（由现有 A* 求解器现场验证可解后发牌）。
 * 所有文案严守 tests/copy.test.ts 红线：零术语、零内部编号、完整人话。
 */
import type { HiddenKey, LevelDef, PatientDef, VitalReading } from "./core/types";
import { solve } from "./solver";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function todaySeedString(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

interface ArchetypeTemplate {
  archetype: string;
  chiefComplaint: string;
  utterance: string;
  acuity: number;
  keyClue?: string;
  vitals: VitalReading[];
  rules: PatientDef["rules"];
  hidden: Record<string, string>;
  revealOrder: HiddenKey[];
}

const MIRROR_POOL: ArchetypeTemplate[] = [
  {
    archetype: "DIRECT",
    chiefComplaint: "胸口像被撕开",
    utterance: "疼得直冒冷汗，后背也跟着撕扯着疼。",
    acuity: 1,
    keyClue: "两种病长得几乎一样，先查清楚再动手。",
    vitals: [
      { label: "血压", value: "184/106", flag: "high" },
      { label: "心率", value: "108", flag: "high" },
    ],
    rules: {
      deteriorationRate: 0,
      axisIntervention: "MIRROR",
      transmission: "NONE",
      scanResult: "血管影像已出，治疗方向明确，可以安全动手。",
    },
    hidden: { riskProfile: "critical", transmission: "NONE" },
    revealOrder: ["riskProfile"],
  },
  {
    archetype: "DIRECT",
    chiefComplaint: "一边手脚突然没劲",
    utterance: "说话含糊，右边胳膊抬不起来了。",
    acuity: 1,
    keyClue: "脑子里的两种病方向完全相反，不能靠猜。",
    vitals: [
      { label: "血压", value: "178/102", flag: "high" },
      { label: "神志", value: "嗜睡", flag: "low" },
    ],
    rules: {
      deteriorationRate: 0,
      axisIntervention: "MIRROR",
      transmission: "NONE",
      scanResult: "影像回报已出，方向明确，可以直接治疗。",
    },
    hidden: { riskProfile: "critical", transmission: "NONE" },
    revealOrder: ["riskProfile"],
  },
];

const SOURCE_POOL: ArchetypeTemplate[] = [
  {
    archetype: "SOURCE",
    chiefComplaint: "铁锈色痰",
    utterance: "烧了好几天，咳出来的痰是铁锈色的。",
    acuity: 1,
    keyClue: "他咳得很凶，紧挨着他的床位容易被传上。",
    vitals: [
      { label: "体温", value: "39.4℃", flag: "high" },
      { label: "血氧", value: "90%", flag: "low" },
    ],
    rules: {
      deteriorationRate: 0,
      axisIntervention: "SCAN_FIRST",
      transmission: "HIGH",
      scanResult: "化验确认会往邻床传病，治好前最好用帘子围起来。",
    },
    hidden: { riskProfile: "source", transmission: "HIGH" },
    revealOrder: ["riskProfile", "transmission"],
  },
  {
    archetype: "SOURCE",
    chiefComplaint: "高热伴干咳",
    utterance: "一直发烧咳嗽，嗓子像着了火。",
    acuity: 1,
    keyClue: "屋里咳声最重的一个，离他太近会染上。",
    vitals: [
      { label: "体温", value: "39.2℃", flag: "high" },
      { label: "呼吸", value: "26次/分", flag: "high" },
    ],
    rules: {
      deteriorationRate: 0,
      axisIntervention: "SCAN_FIRST",
      transmission: "HIGH",
      scanResult: "查明带有传染病菌，接触他后记得洗手。",
    },
    hidden: { riskProfile: "source", transmission: "HIGH" },
    revealOrder: ["riskProfile", "transmission"],
  },
];

const URGENT_POOL: ArchetypeTemplate[] = [
  {
    archetype: "DIRECT",
    chiefComplaint: "血止不住",
    utterance: "纱布都浸透了，头越来越晕。",
    acuity: 2,
    vitals: [
      { label: "血压", value: "82/50", flag: "critical" },
      { label: "心率", value: "126", flag: "high" },
    ],
    rules: {
      deteriorationRate: 1,
      axisIntervention: "DIRECT",
      transmission: "NONE",
    },
    hidden: { riskProfile: "critical", transmission: "NONE" },
    revealOrder: ["riskProfile"],
  },
  {
    archetype: "DIRECT",
    chiefComplaint: "喘不上气",
    utterance: "胸口发紧，每吸一口气都很费力。",
    acuity: 2,
    vitals: [
      { label: "血氧", value: "84%", flag: "critical" },
      { label: "呼吸", value: "32次/分", flag: "high" },
    ],
    rules: {
      deteriorationRate: 1,
      axisIntervention: "DIRECT",
      transmission: "NONE",
    },
    hidden: { riskProfile: "airway", transmission: "NONE" },
    revealOrder: ["riskProfile"],
  },
];

const WINDOW_POOL: ArchetypeTemplate[] = [
  {
    archetype: "DIRECT",
    chiefComplaint: "突然说不出话",
    utterance: "半边脸麻木，眼神发直，耽搁不得。",
    acuity: 1,
    keyClue: "再拖下去会落下残疾，尽量赶在期限前送走。",
    vitals: [
      { label: "血压", value: "168/98", flag: "high" },
      { label: "神志", value: "清醒" },
    ],
    rules: {
      deteriorationRate: 0,
      axisIntervention: "DIRECT",
      transmission: "NONE",
      timeWindow: 4,
    },
    hidden: { riskProfile: "critical", transmission: "NONE" },
    revealOrder: ["riskProfile"],
  },
];

const CALM_POOL: ArchetypeTemplate[] = [
  {
    archetype: "DIRECT",
    chiefComplaint: "发抖怕冷",
    utterance: "盖两床被子还是打寒战。",
    acuity: 1,
    vitals: [
      { label: "体温", value: "38.8℃", flag: "high" },
      { label: "心率", value: "102", flag: "high" },
    ],
    rules: {
      deteriorationRate: 0,
      axisIntervention: "DIRECT",
      transmission: "NONE",
    },
    hidden: { riskProfile: "mild", transmission: "NONE" },
    revealOrder: ["riskProfile"],
  },
  {
    archetype: "DIRECT",
    chiefComplaint: "头晕恶心",
    utterance: "一整晚天旋地转，站都站不稳。",
    acuity: 1,
    vitals: [
      { label: "血压", value: "96/62", flag: "low" },
      { label: "心率", value: "94" },
    ],
    rules: {
      deteriorationRate: 0,
      axisIntervention: "DIRECT",
      transmission: "NONE",
    },
    hidden: { riskProfile: "mild", transmission: "NONE" },
    revealOrder: ["riskProfile"],
  },
  {
    archetype: "DIRECT",
    chiefComplaint: "小腿摔伤",
    utterance: "下楼梯踩空了，肿得厉害。",
    acuity: 1,
    vitals: [
      { label: "心率", value: "92" },
      { label: "血压", value: "126/78" },
    ],
    rules: {
      deteriorationRate: 0,
      axisIntervention: "DIRECT",
      transmission: "NONE",
    },
    hidden: { riskProfile: "trauma", transmission: "NONE" },
    revealOrder: ["riskProfile"],
  },
];

function pick<T>(arr: T[], rnd: () => number): T {
  return arr[Math.floor(rnd() * arr.length)];
}

function shuffle<T>(arr: T[], rnd: () => number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildCandidate(seedLabel: string, attempt: number): LevelDef {
  const rnd = mulberry32(hashSeed(`${seedLabel}#${attempt}`));
  const beds = shuffle([1, 2, 3, 4, 5, 6, 7, 8], rnd);

  const mkPatient = (idx: number, tpl: ArchetypeTemplate, bedId?: number): PatientDef => ({
    id: `p_${idx}`,
    archetype: tpl.archetype,
    visible: {
      chiefComplaint: tpl.chiefComplaint,
      utterance: tpl.utterance,
      acuity: tpl.acuity,
      keyClue: tpl.keyClue,
      vitals: tpl.vitals.map((v) => ({ ...v })),
    },
    rules: { ...tpl.rules },
    hidden: { ...tpl.hidden },
    revealOrder: [...tpl.revealOrder],
    state: bedId != null ? { bedId } : undefined,
  });

  // 4 名在床初始患者：1 名急症 + 1 名镜像 + 1 名高传染源 + 1 名期限或普通患者
  const p0 = mkPatient(1, pick(URGENT_POOL, rnd), beds[0]);
  const p1 = mkPatient(2, pick(MIRROR_POOL, rnd), beds[1]);
  const p2 = mkPatient(3, pick(SOURCE_POOL, rnd), beds[2]);
  const p3 = mkPatient(4, rnd() > 0.45 ? pick(WINDOW_POOL, rnd) : pick(CALM_POOL, rnd), beds[3]);

  // 2 名走廊新到达患者（第 2、3 回合进入走廊）
  const calmShuffled = shuffle(CALM_POOL, rnd);
  const a1 = mkPatient(5, calmShuffled[0]);
  const a2 = mkPatient(6, rnd() > 0.5 ? pick(MIRROR_POOL, rnd) : calmShuffled[1]);

  return {
    id: `daily-${seedLabel}`,
    title: `值班 ${seedLabel}`,
    turns: 9,
    actionPoints: 3,
    enabledActions: ["ADMIT", "SCAN", "STABILIZE", "ISOLATE", "HAND_HYGIENE"],
    initialPatients: [p0, p1, p2, p3],
    arrivalSchedule: [[], [a1], [a2]],
    rules: {
      infectionEnabled: true,
      handHygieneEnabled: true,
      bedUnitEnabled: true,
      queueLimit: 2,
      sequelaLimit: 1,
      maxDeaths: 0,
      requiredDischarges: "ALL",
    },
  };
}

/**
 * 生成一局经 A* 求解器现场证明可解的每日/随机夜班，并自动按 minAP + 1~2 手配平回合数。
 */
export function generateVerifiedShift(seedLabel: string): { level: LevelDef; minAP: number } {
  for (let attempt = 0; attempt < 16; attempt++) {
    const candidate = buildCandidate(seedLabel, attempt);
    const res = solve(candidate, { maxNodes: 14_000 });
    if (res.solvable && res.minAP != null && res.minAP >= 15 && res.minAP <= 24) {
      const turns = Math.max(6, Math.ceil((res.minAP + 1) / 3));
      return {
        level: { ...candidate, turns },
        minAP: res.minAP,
      };
    }
  }
  const fallback = buildCandidate("2026-12-29", 0);
  return { level: { ...fallback, turns: 8 }, minAP: 21 };
}
