import { useCallback, useEffect, useRef, useState } from "react";
import {
  canDischarge,
  createInitialState,
  legalActions,
  reduce,
  stabilizeCost,
  type ActionType,
  type GameState,
  type LevelDef,
  type Patient,
  type PlayerAction,
} from "../core";
import { levels, nightOrder } from "../levels";
import { generateVerifiedShift, todaySeedString } from "../dailyShift";
import {
  computeEarnedStamps,
  getAllNightStamps,
  isDevMode,
  isNightUnlocked,
  nextNightId,
  recordNightStamps,
  setDevMode,
  STAMP_META,
  unlockedNightIndex,
  unlockNextNight,
  type NightStamp,
} from "../progress";
import { coachHint, disabledReason } from "../ui/coach";
import { countdown, exposureStatus } from "../ui/forecast";
import { isMuted, play, toggleMuted, type SfxName } from "../ui/sfx";
import { ArchiveBookModal } from "./ArchiveBookModal";
import { ClipboardDrawer } from "./ClipboardDrawer";
import { playFoley } from "./foley";
import { HandoverBriefing, NIGHT_BRIEFINGS } from "./HandoverBriefing";
import {
  ThreeWardEngine,
  type CorridorProjection,
  type ProjectedBedTag,
} from "./threeWard";

function routeFromParams(): { levelId: string | null } {
  try {
    const params = new URLSearchParams(window.location.search);
    const lvl = params.get("level");
    const unlockRaw = params.get("unlock");
    const dev = params.get("dev");
    if (dev === "1" || dev === "0") {
      setDevMode(dev === "1");
    }
    if (unlockRaw != null) {
      const unlock = Number(unlockRaw);
      if (Number.isInteger(unlock) && unlock >= 0) {
        localStorage.setItem(
          "8beds.unlockedNight",
          String(Math.min(unlock, nightOrder.length - 1)),
        );
      }
    }
    if (lvl && levels[lvl]) return { levelId: lvl };
  } catch {
    /* 非浏览器环境忽略 */
  }
  return { levelId: null };
}

const SHOWCASE_NIGHT = "night-03";

const PITCH_PRESETS = [
  { key: "std", label: "标准", polar: 0.90 },
  { key: "high", label: "俯视", polar: 0.54 },
  { key: "low", label: "低角", polar: 1.08 },
] as const;

const ACTION_LABEL: Record<ActionType, string> = {
  ADMIT: "安排床位",
  SCAN: "检测",
  STABILIZE: "治疗",
  ISOLATE: "隔离",
  HAND_HYGIENE: "洗手",
};

const ACTION_KEY: Record<ActionType, string> = {
  ADMIT: "Q",
  SCAN: "W",
  STABILIZE: "E",
  ISOLATE: "R",
  HAND_HYGIENE: "F",
};

const ACTION_DESC: Record<ActionType, string> = {
  ADMIT: "让走廊里排第一的人住进这张空床",
  SCAN: "花钱做化验，拿到结果",
  STABILIZE: "动手治病，病情轻一级",
  ISOLATE: "拉上帘子，围住这张床",
  HAND_HYGIENE: "把手洗干净，避免传病",
};

const FLASH_PRIORITY: Array<[RegExp, string, "red" | "amber" | "green" | "cyan"]> = [
  [/^MISDIAGNOSIS/, "方向治反了 —— 他当场就没了", "red"],
  [/^DIED/, "有一个病人死了", "red"],
  [/^WINDOW_CLOSED/, "超过了抢救期限 —— 他带着残疾离开病房", "red"],
  [/^QUEUE_PRESSURE/, "走廊站不下了 —— 还在等的人病情都重了一级", "amber"],
  [/^STABILIZE_INEFFECTIVE/, "治疗没有起作用 —— 这个人得先做检测", "amber"],
  [/^BED_UNIT_EXPOSURE/, "这张床上还留着病菌 —— 刚住进来的人立刻沾上", "amber"],
  [/^EXPOSURE_ESCALATE/, "有人被传染，病情加重了一级", "amber"],
  [/^HAND_CONTAMINATED/, "你的手脏了 —— 先洗手再去接触不会传病的病人", "amber"],
  [/^ISOLATED/, "帘子挂上了 —— 这一床已经隔开", "cyan"],
  [/^STABILIZED/, "治疗完成，他的病情轻了一级", "cyan"],
  [/^DISCHARGED/, "他出院了，床位空出来了", "green"],
  [/^DETERIORATED/, "他的病情自己加重了一级", "amber"],
  [/^ADMITTED/, "走廊里第一个人住进了床位", "cyan"],
  [/^SCANNED/, "检测完成，结果出来了", "cyan"],
  [/^HAND_WASHED/, "手洗干净了", "green"],
  [/^SKIPPED_HAND/, "这只手空过去了", "cyan"],
  [/^REJECTED/, "这一下没能做成", "amber"],
];

function resolveFlash(events: string[]): { text: string; sev: "red" | "amber" | "green" | "cyan" } {
  for (const [re, text, sev] of FLASH_PRIORITY) {
    if (events.some((e) => re.test(e))) return { text, sev };
  }
  return { text: "", sev: "cyan" };
}

function playSfxFor(events: string[], outcome: string): void {
  if (outcome === "WIN") return void playFoley("dawn");
  if (outcome === "LOSE") return void playFoley("flatline");
  const priority: Array<[RegExp, SfxName | "foley:wash" | "foley:isolate" | "foley:discharge" | "foley:treat" | "foley:scan"]> = [
    [/^MISDIAGNOSIS/, "reverse"],
    [/^DIED/, "reverse"],
    [/^WINDOW_CLOSED/, "escalate"],
    [/^QUEUE_PRESSURE/, "escalate"],
    [/^BED_UNIT_EXPOSURE/, "escalate"],
    [/^EXPOSURE_ESCALATE/, "escalate"],
    [/^HAND_CONTAMINATED/, "escalate"],
    [/^HAND_WASHED/, "foley:wash"],
    [/^SKIPPED_HAND/, "click"],
    [/^ISOLATED/, "foley:isolate"],
    [/^DISCHARGED/, "foley:discharge"],
    [/^STABILIZED/, "foley:treat"],
    [/^ADMITTED/, "admit"],
    [/^SCANNED/, "foley:scan"],
    [/^STABILIZE_INEFFECTIVE/, "escalate"],
  ];
  for (const [re, name] of priority) {
    if (events.some((e) => re.test(e))) {
      if (name === "foley:wash") playFoley("wash");
      else if (name === "foley:isolate") playFoley("curtain");
      else if (name === "foley:discharge") playFoley("discharge");
      else if (name === "foley:treat") playFoley("treat");
      else if (name === "foley:scan") playFoley("scan");
      else play(name);
      return;
    }
  }
}

function ActionIcon({ kind }: { kind: ActionType | "SKIP_HAND" }) {
  switch (kind) {
    case "ADMIT":
      return (
        <svg className="cmd-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
          <path d="M3 16h16M5 16v-4a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v4" />
          <path d="M18 5v6m-3-3h6" stroke="#7ce6f5" />
        </svg>
      );
    case "SCAN":
      return (
        <svg className="cmd-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
          <path d="M4 8V5h3M17 5h3v3M4 16v3h3M17 19h3v-3" />
          <path d="M6 12h12" stroke="#7ce6f5" />
          <circle cx="12" cy="12" r="2.2" fill="#7ce6f5" stroke="none" />
        </svg>
      );
    case "STABILIZE":
      return (
        <svg className="cmd-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
          <path d="M12 5v14M5 12h14" stroke="#6ee6b2" />
        </svg>
      );
    case "ISOLATE":
      return (
        <svg className="cmd-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
          <path d="M3 5h18" />
          <path d="M6 5v14M10 5v14M14 5v14M18 5v14" stroke="#7ce6f5" />
        </svg>
      );
    case "HAND_HYGIENE":
      return (
        <svg className="cmd-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
          <path d="M12 3c2.6 3.8 5.5 7 5.5 10.6a5.5 5.5 0 0 1-11 0C6.5 10 9.4 6.8 12 3z" fill="rgba(124,230,245,0.22)" stroke="#7ce6f5" />
        </svg>
      );
    case "SKIP_HAND":
      return (
        <svg className="cmd-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 6l8 6-8 6V6zM17 6v12" />
        </svg>
      );
  }
}

export function WardProto() {
  const [activeNight, setActiveNight] = useState<string | null>(() => routeFromParams().levelId);
  const [customLevel, setCustomLevel] = useState<LevelDef | null>(null);
  const [state, setState] = useState<GameState>(() =>
    createInitialState(levels[routeFromParams().levelId ?? SHOWCASE_NIGHT]),
  );
  const [undoStack, setUndoStack] = useState<GameState[]>([]);
  const [turnStartState, setTurnStartState] = useState<GameState>(() =>
    createInitialState(levels[routeFromParams().levelId ?? SHOWCASE_NIGHT]),
  );
  const [nightStamps, setNightStamps] = useState<Record<string, NightStamp[]>>(() => getAllNightStamps());
  const [earnedStamps, setEarnedStamps] = useState<NightStamp[]>([]);
  const [selectedBed, setSelectedBed] = useState<number | null>(null);
  const [hoveredBed, setHoveredBed] = useState<number | null>(null);
  const [hoveredAction, setHoveredAction] = useState<ActionType | "SKIP_HAND" | null>(null);
  const [flash, setFlash] = useState<{ text: string; sev: "red" | "amber" | "green" | "cyan"; seq: number }>({
    text: "",
    sev: "cyan",
    seq: 0,
  });
  const [muted, setMuted] = useState<boolean>(() => isMuted());
  const [dismissedTips, setDismissedTips] = useState<Set<string>>(() => new Set());
  const [briefingOpen, setBriefingOpen] = useState<boolean>(() => {
    const initial = routeFromParams().levelId;
    return initial != null && Boolean(NIGHT_BRIEFINGS[initial]);
  });
  const seenBriefingsRef = useRef<Set<string>>(
    new Set(routeFromParams().levelId ? [routeFromParams().levelId!] : []),
  );
  const [tags, setTags] = useState<ProjectedBedTag[]>([]);
  const [corridorProj, setCorridorProj] = useState<CorridorProjection>({ x: 0, y: 0, visible: false });
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [pitchIdx, setPitchIdx] = useState<number>(0);
  const [winModalReady, setWinModalReady] = useState<boolean>(false);
  const [loseModalReady, setLoseModalReady] = useState<boolean>(false);
  const [devMode, setDevModeState] = useState<boolean>(() => isDevMode());
  const [easterHint, setEasterHint] = useState<string>("");
  const easterTapsRef = useRef(0);
  const easterTimerRef = useRef<number | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ThreeWardEngine | null>(null);
  const stateRef = useRef(state);
  const selectedBedRef = useRef(selectedBed);
  const activeNightRef = useRef(activeNight);
  stateRef.current = state;
  selectedBedRef.current = selectedBed;
  activeNightRef.current = activeNight;

  const dispatchRef = useRef<(action: PlayerAction) => void>(() => {});
  const menuMode = activeNight == null;

  const selectBedToggle = useCallback((bedId: number | null) => {
    if (bedId == null) {
      setSelectedBed(null);
      return;
    }
    playFoley("paper");
    setSelectedBed((prev) => (prev === bedId ? null : bedId));
  }, []);

  // 初始化 Three.js 3D 微缩病房引擎（菜单与病房复用同一个 WebGL 上下文，无缝推镜）
  useEffect(() => {
    const container = stageRef.current;
    if (!container) return;
    const engine = new ThreeWardEngine(
      container,
      {
        state: stateRef.current,
        selectedBed: selectedBedRef.current,
        hoveredAction: null,
        clipboardOpen: selectedBedRef.current != null,
        menuMode: activeNightRef.current == null,
      },
      {
        onSelectBed: (id) => selectBedToggle(id),
        onHoverBed: (id) => setHoveredBed(id),
        onClickSanitizer: () => dispatchRef.current({ type: "HAND_HYGIENE" }),
        onTagsUpdate: (nextTags) => setTags(nextTags),
        onCorridorUpdate: (proj) => setCorridorProj(proj),
        onZoomChange: (pct) => setZoomPct(pct),
      },
    );
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [selectBedToggle]);

  // 同步游戏状态到 WebGL 引擎
  useEffect(() => {
    engineRef.current?.sync({
      state,
      selectedBed,
      hoveredAction,
      clipboardOpen: selectedBed != null,
      menuMode,
    });
  }, [state, selectedBed, hoveredAction, menuMode]);

  // 胜利时先解锁下一夜、记录值班印章，并留出 1.2s 欣赏无遮挡的 3D 黎明晨曦再弹出结算卡
  useEffect(() => {
    if (menuMode || state.outcome !== "WIN" || !activeNight) {
      setWinModalReady(false);
      setEarnedStamps([]);
      return;
    }
    if (!customLevel) {
      unlockNextNight(activeNight);
    }
    const stamps = computeEarnedStamps(state);
    setEarnedStamps(stamps);
    if (stamps.length > 0) {
      setNightStamps(recordNightStamps(activeNight, stamps));
    }
    const t = window.setTimeout(() => setWinModalReady(true), 1200);
    return () => window.clearTimeout(t);
  }, [menuMode, state, activeNight, customLevel]);

  // 失败时先收起病历夹，留出 1.65s 完整呈现心跳归零 + 红灯闪烁 + 医生团队围床抢救，再柔和过渡到档案册
  useEffect(() => {
    if (menuMode || state.outcome !== "LOSE" || !activeNight) {
      setLoseModalReady(false);
      return;
    }
    setSelectedBed(null);
    const t = window.setTimeout(() => setLoseModalReady(true), 1650);
    return () => window.clearTimeout(t);
  }, [menuMode, state.outcome, activeNight]);

  const loadNightState = useCallback((id: string, showBriefingIfFirst = true) => {
    const next = createInitialState(levels[id]);
    stateRef.current = next;
    setCustomLevel(null);
    setActiveNight(id);
    setState(next);
    setUndoStack([]);
    setTurnStartState(next);
    setSelectedBed(null);
    setHoveredBed(null);
    setHoveredAction(null);
    setFlash({ text: "", sev: "cyan", seq: 0 });
    setDismissedTips(new Set());
    setWinModalReady(false);
    setLoseModalReady(false);
    setPitchIdx(0);
    if (showBriefingIfFirst && NIGHT_BRIEFINGS[id] && !seenBriefingsRef.current.has(id)) {
      seenBriefingsRef.current.add(id);
      setBriefingOpen(true);
    } else {
      setBriefingOpen(false);
    }
    engineRef.current?.resetDoctor();
    engineRef.current?.resetCamera();
    document.title = `夜 ${id.slice(-2)} · ${levels[id].title} — 八张床`;
  }, []);

  const startCustomShift = useCallback((seedLabel: string) => {
    play("click");
    const { level } = generateVerifiedShift(seedLabel);
    const next = createInitialState(level);
    stateRef.current = next;
    setCustomLevel(level);
    setActiveNight(level.id);
    setState(next);
    setUndoStack([]);
    setTurnStartState(next);
    setSelectedBed(null);
    setHoveredBed(null);
    setHoveredAction(null);
    setFlash({ text: `已发班（${seedLabel}）· 求解器已验证可解`, sev: "cyan", seq: Date.now() });
    setDismissedTips(new Set());
    setBriefingOpen(false);
    setWinModalReady(false);
    setLoseModalReady(false);
    setPitchIdx(0);
    engineRef.current?.resetDoctor();
    engineRef.current?.resetCamera();
    document.title = `${level.title} — 八张床`;
  }, []);

  const enterMenuState = useCallback(() => {
    const showcase = createInitialState(levels[SHOWCASE_NIGHT]);
    stateRef.current = showcase;
    setCustomLevel(null);
    setActiveNight(null);
    setState(showcase);
    setUndoStack([]);
    setTurnStartState(showcase);
    setSelectedBed(null);
    setHoveredBed(null);
    setHoveredAction(null);
    setFlash({ text: "", sev: "cyan", seq: 0 });
    setBriefingOpen(false);
    setWinModalReady(false);
    setLoseModalReady(false);
    engineRef.current?.resetDoctor();
    document.title = "八张床";
  }, []);

  const undoOneStep = useCallback(() => {
    engineRef.current?.flushPendingImpact();
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      stateRef.current = last;
      setState(last);
      setWinModalReady(false);
      setLoseModalReady(false);
      setFlash((f) => ({ text: "已撤销上一手", sev: "cyan", seq: f.seq + 1 }));
      play("click");
      return prev.slice(0, -1);
    });
  }, []);

  const resetCurrentTurn = useCallback(() => {
    engineRef.current?.flushPendingImpact();
    const target = turnStartState;
    stateRef.current = target;
    setState(target);
    setUndoStack((prev) => prev.filter((s) => s.turn < target.turn));
    setWinModalReady(false);
    setLoseModalReady(false);
    setFlash((f) => ({ text: "已回到本回合开始", sev: "cyan", seq: f.seq + 1 }));
    play("click");
  }, [turnStartState]);

  const openLevel = useCallback(
    (id: string) => {
      play("click");
      history.pushState({ level: id }, "", `?level=${id}`);
      loadNightState(id);
    },
    [loadNightState],
  );

  const exitToMenu = useCallback(() => {
    play("click");
    if (history.state?.level) {
      history.back();
    } else {
      history.replaceState(null, "", location.pathname);
      enterMenuState();
    }
  }, [enterMenuState]);

  const switchNight = useCallback(
    (id: string) => {
      play("click");
      if (id !== activeNightRef.current) {
        history.replaceState({ level: id }, "", `?level=${id}`);
      }
      loadNightState(id);
    },
    [loadNightState],
  );

  // 浏览器前进/后退同步视图
  useEffect(() => {
    const onPop = () => {
      const r = routeFromParams();
      if (r.levelId) loadNightState(r.levelId);
      else enterMenuState();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [loadNightState, enterMenuState]);

  const handleFooterTap = useCallback(() => {
    easterTapsRef.current += 1;
    if (easterTimerRef.current != null) window.clearTimeout(easterTimerRef.current);
    easterTimerRef.current = window.setTimeout(() => {
      easterTapsRef.current = 0;
      setEasterHint("");
    }, 2500);
    if (easterTapsRef.current >= 2 && easterTapsRef.current < 5) {
      setEasterHint(`再点 ${5 - easterTapsRef.current} 下…`);
    } else if (easterTapsRef.current >= 5) {
      easterTapsRef.current = 0;
      if (easterTimerRef.current != null) window.clearTimeout(easterTimerRef.current);
      const next = !isDevMode();
      setDevMode(next);
      setDevModeState(next);
      setEasterHint("");
      play(next ? "discharge" : "click");
    }
  }, []);

  const selectedPatient: Patient | null =
    selectedBed != null && state.beds[selectedBed]
      ? state.patients[state.beds[selectedBed]!]
      : null;

  const isUsable = useCallback(
    (type: ActionType): boolean => {
      const legal = legalActions(state);
      if (type === "HAND_HYGIENE") return legal.some((a) => a.type === "HAND_HYGIENE");
      if (type === "ADMIT") return legal.some((a) => a.type === "ADMIT" && a.bedId === selectedBed);
      if (!selectedPatient) return false;
      return legal.some((a) => a.type === type && "patientId" in a && a.patientId === selectedPatient.id);
    },
    [state, selectedBed, selectedPatient],
  );

  const dispatch = useCallback(
    (action: PlayerAction) => {
      // 先结算上一笔尚未落地的动作回调，确保连续操作基于最新状态推演
      engineRef.current?.flushPendingImpact();
      const cur = stateRef.current;
      if (cur.outcome !== "ONGOING") return;
      const result = reduce(cur, action);

      const commit = () => {
        if (result.accepted) {
          setUndoStack((prev) => [...prev.slice(-39), cur]);
          if (result.state.turn > cur.turn) {
            setTurnStartState(result.state);
          }
        }
        stateRef.current = result.state;
        setState(result.state);
        const nextFlash = resolveFlash(result.events);
        setFlash((prev) => ({ ...nextFlash, seq: prev.seq + 1 }));
        playSfxFor(result.events, result.state.outcome);
        if (result.accepted && action.type === "ADMIT") {
          setSelectedBed(action.bedId);
        }
      };

      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (!result.accepted || action.type === "SKIP_HAND" || reducedMotion || !engineRef.current) {
        commit();
        return;
      }

      const sb = selectedBedRef.current;
      if (action.type === "ADMIT") {
        engineRef.current.performAction("ADMIT", action.bedId, commit, 0.85);
      } else if (action.type === "SCAN") {
        engineRef.current.performAction("SCAN", sb, commit, 1.05);
      } else if (action.type === "STABILIZE") {
        const discharged = result.events.some((e) => e.startsWith("DISCHARGED"));
        const failed = result.events.some((e) => e.startsWith("MISDIAGNOSIS") || e.startsWith("DIED"));
        engineRef.current.performAction(
          failed ? "ERROR" : discharged ? "DISCHARGE" : "STABILIZE",
          sb,
          commit,
          1.15,
        );
      } else if (action.type === "ISOLATE") {
        engineRef.current.performAction("ISOLATE", sb, commit, 0.9);
      } else if (action.type === "HAND_HYGIENE") {
        engineRef.current.performAction("HAND_HYGIENE", null, commit, 0.95);
      } else {
        commit();
      }
    },
    [],
  );
  dispatchRef.current = dispatch;

  const triggerAction = useCallback(
    (type: ActionType) => {
      const reason = disabledReason(type, state, selectedBed);
      if (reason) {
        play("click");
        setFlash((prev) => ({ text: reason, sev: "amber", seq: prev.seq + 1 }));
        return;
      }
      if (type === "ADMIT") {
        if (selectedBed == null) return;
        dispatch({ type: "ADMIT", bedId: selectedBed });
        return;
      }
      if (type === "HAND_HYGIENE") {
        dispatch({ type: "HAND_HYGIENE" });
        return;
      }
      if (!selectedPatient) return;
      dispatch({ type, patientId: selectedPatient.id } as PlayerAction);
    },
    [state, selectedBed, selectedPatient, dispatch],
  );

  // 键盘快捷键（仅病房模式生效）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (menuMode) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undoOneStep();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (briefingOpen) {
        if (e.key === "Enter" || e.key === " " || e.key === "Escape") {
          e.preventDefault();
          playFoley("paper");
          setBriefingOpen(false);
        }
        return;
      }
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "BUTTON" || t.tagName === "INPUT")) return;
      if (e.key.toLowerCase() === "z" && undoStack.length > 0 && state.outcome !== "WIN") {
        e.preventDefault();
        undoOneStep();
        return;
      }
      if (state.outcome !== "ONGOING") return;
      if (/^[1-8]$/.test(e.key)) {
        e.preventDefault();
        selectBedToggle(Number(e.key));
        return;
      }
      if (e.key === "Escape") {
        setSelectedBed(null);
        return;
      }
      // 方向键进行镜头相对平移（避免与技能快捷键 W/R 冲突）
      if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        const step = 48;
        if (e.key === "ArrowLeft") engineRef.current?.panByScreen(step, 0);
        else if (e.key === "ArrowRight") engineRef.current?.panByScreen(-step, 0);
        else if (e.key === "ArrowUp") engineRef.current?.panByScreen(0, step);
        else engineRef.current?.panByScreen(0, -step);
        return;
      }
      if (e.key === " " && state.ap > 0) {
        e.preventDefault();
        dispatch({ type: "SKIP_HAND" });
        return;
      }
      const k = e.key.toUpperCase();
      const map: Record<string, ActionType> = {
        Q: "ADMIT",
        W: "SCAN",
        E: "STABILIZE",
        R: "ISOLATE",
        F: "HAND_HYGIENE",
      };
      if (map[k] && state.enabledActions.includes(map[k])) {
        e.preventDefault();
        triggerAction(map[k]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuMode, briefingOpen, state.outcome, state.ap, state.enabledActions, dispatch, triggerAction, selectBedToggle, undoOneStep, undoStack.length]);

  const hint = coachHint(state, selectedBed);
  const tipKey = hint.title && hint.body ? (hint.tipKey ?? hint.highlight ?? "tip") : null;
  const showTip = state.outcome === "ONGOING" && !briefingOpen && tipKey != null && !dismissedTips.has(tipKey);

  const dirty = state.handHygieneEnabled && state.handState === "CONTAMINATED";
  const dischargedNow = Object.values(state.patients).filter((q) => q.discharged).length;

  const hoveredCost = (() => {
    if (!hoveredAction || state.outcome !== "ONGOING") return 0;
    if (hoveredAction === "SKIP_HAND") return state.ap > 0 ? 1 : 0;
    if (!isUsable(hoveredAction)) return 0;
    if (hoveredAction === "STABILIZE" && selectedPatient) return stabilizeCost(state, selectedPatient);
    if (hoveredAction === "ISOLATE") return state.isolateCost;
    return 1;
  })();

  const dockHint = (() => {
    if (!hoveredAction || state.outcome !== "ONGOING") return null;
    if (hoveredAction === "SKIP_HAND") return { text: "空过这只手（空格键）", warn: false };
    const why = !isUsable(hoveredAction) ? disabledReason(hoveredAction, state, selectedBed) : "";
    if (why) return { text: why, warn: true };
    if (hoveredAction === "STABILIZE" && selectedPatient) {
      const cost = stabilizeCost(state, selectedPatient);
      if (selectedPatient.axisIntervention === "MIRROR") {
        const scanned = selectedPatient.revealed.includes("riskProfile");
        if (!scanned) {
          return {
            text: `花 ${cost} 只手 · 还没查清该往哪个方向治（先检测更稳妥）`,
            warn: true,
          };
        }
        return {
          text:
            selectedPatient.acuity >= 2
              ? `花 ${cost} 只手 · 已查清方向，病情轻一级`
              : `花 ${cost} 只手 · 已查清方向，治好后自动出院`,
          warn: false,
        };
      }
      return {
        text:
          selectedPatient.acuity >= 2
            ? `花 ${cost} 只手 · 病情轻一级（还出不了院）`
            : `花 ${cost} 只手 · 治好他，他会自己出院`,
        warn: false,
      };
    }
    return { text: ACTION_DESC[hoveredAction], warn: false };
  })();

  const urgentList = Object.values(state.patients)
    .filter((q) => q.alive && !q.discharged)
    .map((q) => ({ q, cd: countdown(q) }))
    .filter((x) => x.cd.turnsToDeath != null)
    .sort((a, b) => {
      const d = (a.cd.turnsToDeath ?? 99) - (b.cd.turnsToDeath ?? 99);
      return d !== 0 ? d : b.q.acuity - a.q.acuity;
    })
    .slice(0, 2);

  const briefingHighlights = new Set(
    briefingOpen && activeNight ? (NIGHT_BRIEFINGS[activeNight]?.points.map((pt) => pt.highlight) ?? []) : [],
  );

  return (
    <div className="game-shell">
      <div ref={stageRef} className="ward-canvas" />

      {menuMode ? (
        <div className="menu-overlay">
          {devMode && (
            <button
              type="button"
              className="dev-badge"
              onClick={() => {
                setDevMode(false);
                setDevModeState(false);
                play("click");
              }}
            >
              DEV · 点击关闭
            </button>
          )}
          <div className="menu-panel">
            <div className="menu-brand">
              <h1 className="menu-title">八张床</h1>
              <div className="menu-subtitle">8 BEDS</div>
            </div>

            <div className="menu-list" role="list">
              {nightOrder.map((lvlId) => {
                const unlocked = isNightUnlocked(lvlId) || devMode;
                const isHero = lvlId === "night-00";
                const stamps = nightStamps[lvlId] ?? [];
                return (
                  <button
                    key={lvlId}
                    type="button"
                    disabled={!unlocked}
                    className={`menu-item${isHero ? " hero" : ""}${unlocked ? "" : " locked"}`}
                    onClick={() => {
                      if (unlocked) openLevel(lvlId);
                    }}
                  >
                    <div className="menu-item-row">
                      <span className="menu-item-no">夜 {lvlId.slice(-2)}</span>
                      <span className="menu-item-t">{levels[lvlId].title}</span>
                      {stamps.length > 0 && (
                        <span className="menu-stamps">
                          {stamps.map((st) => (
                            <span key={st} className={`menu-stamp ${STAMP_META[st].tone}`}>
                              {STAMP_META[st].label}
                            </span>
                          ))}
                        </span>
                      )}
                      {!unlocked && <span className="menu-item-lock">未解锁</span>}
                    </div>
                    {isHero && (
                      <div className="menu-item-desc">
                        教学夜：4 位失血病人，练熟「安排床位」与「治疗」两招基本功。
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {(() => {
              const dailyUnlocked = unlockedNightIndex() >= 3 || devMode;
              const today = todaySeedString();
              return (
                <div className={`menu-daily-box${dailyUnlocked ? "" : " locked"}`}>
                  <div className="menu-daily-head">
                    <span className="menu-daily-title">每日夜班</span>
                    <span className="menu-daily-sub">
                      {dailyUnlocked ? `今日 ${today} · 求解器实测可解` : "通过夜 02 解锁"}
                    </span>
                  </div>
                  <div className="menu-daily-actions">
                    <button
                      type="button"
                      disabled={!dailyUnlocked}
                      className="menu-daily-btn primary"
                      onClick={() => startCustomShift(today)}
                    >
                      今日值班
                    </button>
                    <button
                      type="button"
                      disabled={!dailyUnlocked}
                      className="menu-daily-btn"
                      onClick={() => {
                        const randSeed = String(1000 + Math.floor(Math.random() * 9000));
                        startCustomShift(randSeed);
                      }}
                    >
                      随机发一班
                    </button>
                  </div>
                </div>
              );
            })()}

            <div className="menu-footer" onClick={handleFooterTap}>
              {easterHint || "八张床 · 一个夜班 · 手只有这么多"}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="world-tags-layer">
        {tags.map((t) => {
          if (!t.visible) return null;
          const pid = state.beds[t.id];
          const p = pid ? state.patients[pid] : null;
          const isSel = selectedBed === t.id;
          const isExpanded = isSel || hoveredBed === t.id;
          if (!p) {
            return (
              <button
                key={t.id}
                type="button"
                className={`world-tag empty${isExpanded ? " expanded" : ""}${isSel ? " selected" : ""}`}
                style={{ left: t.x, top: t.y }}
                onMouseEnter={() => setHoveredBed(t.id)}
                onMouseLeave={() => setHoveredBed((prev) => (prev === t.id ? null : prev))}
                onClick={() => selectBedToggle(t.id)}
              >
                0{t.id}
              </button>
            );
          }

          const tier = Math.min(Math.max(p.acuity, 0), 2);
          const cd = countdown(p);
          const ex = state.infectionEnabled ? exposureStatus(state, p) : null;
          let badge = "";
          let badgeCls = "";
          if (canDischarge(p)) {
            badge = "可出院";
            badgeCls = "green";
          } else if (ex?.disclosed && ex.willEscalate) {
            badge = "被传染";
            badgeCls = "red";
          } else if (p.timeWindow && p.windowClock > 0 && !p.sequela) {
            badge = `期限${p.windowClock}`;
            badgeCls = p.windowClock <= 1 ? "red" : "warn";
          } else if (cd.turnsToDeath != null && cd.turnsToDeath <= 2) {
            badge = `${cd.turnsToDeath}回合`;
            badgeCls = "red";
          } else if (p.disruptive) {
            badge = "神志不清";
            badgeCls = "warn";
          }

          return (
            <button
              key={t.id}
              type="button"
              className={`world-tag${tier >= 2 ? " crit" : ""}${isExpanded ? " expanded" : ""}${isSel ? " selected" : ""}`}
              style={{ left: t.x, top: t.y }}
              onMouseEnter={() => setHoveredBed(t.id)}
              onMouseLeave={() => setHoveredBed((prev) => (prev === t.id ? null : prev))}
              onClick={() => selectBedToggle(t.id)}
            >
              {isExpanded && (
                <div className={`wt-ribbon a${tier}`}>
                  <span className="wt-name">{p.chiefComplaint}</span>
                </div>
              )}
              <div className="wt-row">
                <span className={`wt-dot a${tier}`} />
                <span className="wt-num">0{t.id}</span>
                {badge && <span className={`wt-sub ${badgeCls}`}>{badge}</span>}
              </div>
            </button>
          );
        })}

        {corridorProj.visible && (state.queue.length > 0 || state.queueLimit != null) && (() => {
          const over = state.queueLimit != null && state.queue.length > state.queueLimit;
          const first = state.queue.length > 0 ? state.patients[state.queue[0]] : null;
          const firstTier = first ? Math.min(Math.max(first.acuity, 0), 2) : 0;
          return (
            <button
              type="button"
              className={`corridor-tag${over ? " over" : ""}`}
              style={{ left: corridorProj.x, top: corridorProj.y }}
              onClick={() => {
                const emptyId = [1, 2, 3, 4, 5, 6, 7, 8].find((id) => state.beds[id] == null);
                if (emptyId != null) {
                  selectBedToggle(emptyId);
                  setFlash((prev) => ({
                    text: `已选中 ${emptyId} 号空床 —— 点「安排床位」让走廊第一人住进来`,
                    sev: "cyan",
                    seq: prev.seq + 1,
                  }));
                } else {
                  setFlash((prev) => ({
                    text: "现在没有空床，先治好一个人让他出院",
                    sev: "amber",
                    seq: prev.seq + 1,
                  }));
                }
              }}
            >
              <div className="ct-head">
                走廊排队 {state.queueLimit != null ? `${state.queue.length}/${state.queueLimit}` : state.queue.length}
              </div>
              {first ? (
                <>
                  <div className="wt-row">
                    <span className={`wt-dot a${firstTier}`} />
                    <span className="wt-name">{first.chiefComplaint}</span>
                    {state.queue.length > 1 && <span className="wt-num">+{state.queue.length - 1}</span>}
                  </div>
                  {first.deteriorationClock > 0 && (
                    <div className={`wt-sub${over ? " warn" : ""}`}>
                      {over ? "超员会一起加重" : `还能等 ${first.deteriorationClock} 回合`}
                    </div>
                  )}
                </>
              ) : (
                <div className="wt-num">没有人等待</div>
              )}
            </button>
          );
        })()}
      </div>

      <div className="hud-top-left">
        <button type="button" className="hud-icon-btn" onClick={exitToMenu}>
          返回
        </button>
        <div className="game-title">八张床</div>
        {activeNight && (
          <div className="night-pill">
            {customLevel ? customLevel.title : `夜 ${activeNight.slice(-2)} · ${levels[activeNight].title}`}
          </div>
        )}
      </div>

      <div className="hud-top-right">
        <div className="hud-stats">
          <div className="status-block">
            <span className="status-kicker">出院</span>
            <span className="status-num">
              {dischargedNow}/{state.totalPatients}
            </span>
          </div>

          {state.sequelaLimit != null && (
            <div className={`status-block${state.sequelaCount > state.sequelaLimit ? " danger" : ""}`}>
              <span className="status-kicker">残疾</span>
              <span className="status-num">
                {state.sequelaCount}/{state.sequelaLimit}
              </span>
            </div>
          )}

          <div className="status-block">
            <span className="status-kicker">回合</span>
            <span className="status-num">
              {state.turn}/{state.maxTurns}
            </span>
          </div>

          <div className="status-block">
            <span className="status-kicker">手</span>
            <div className="ap-bars" aria-label={`剩余 ${state.ap} 只手`}>
              {Array.from({ length: state.actionPointsPerTurn }).map((_, idx) => {
                const isOn = idx < state.ap;
                const willSpend = isOn && hoveredCost > 0 && idx >= state.ap - hoveredCost;
                return (
                  <span
                    key={idx}
                    className={`ap-seg${isOn ? " on" : ""}${dirty ? " dirty" : ""}${willSpend ? " spend" : ""}`}
                  />
                );
              })}
            </div>
            {state.handHygieneEnabled && (
              <span className={`glove-tag${dirty ? " dirty" : ""}`}>
                {dirty ? "手脏" : "干净"}
              </span>
            )}
          </div>
        </div>

        <div className="hud-utils">
          <button
            type="button"
            className="hud-icon-btn"
            disabled={undoStack.length === 0 || state.outcome === "WIN"}
            title="撤销上一手 (Z)"
            onClick={undoOneStep}
          >
            撤销
          </button>

          {state.ap < state.actionPointsPerTurn && state.outcome === "ONGOING" && (
            <button
              type="button"
              className="hud-icon-btn"
              title="回到本回合开始"
              onClick={resetCurrentTurn}
            >
              重来本回合
            </button>
          )}

          {activeNight && !customLevel && NIGHT_BRIEFINGS[activeNight] && (
            <button
              type="button"
              className="hud-icon-btn"
              onClick={() => {
                playFoley("paper");
                setBriefingOpen((v) => !v);
              }}
            >
              交班
            </button>
          )}

          <button
            type="button"
            className="hud-icon-btn"
            onClick={() => {
              toggleMuted();
              setMuted(isMuted());
              play("click");
            }}
          >
            {muted ? "音效 关" : "音效 开"}
          </button>
          <button
            type="button"
            className="hud-icon-btn"
            onClick={() => {
              if (customLevel) {
                const next = createInitialState(customLevel);
                stateRef.current = next;
                setState(next);
                setUndoStack([]);
                setTurnStartState(next);
                setSelectedBed(null);
                setWinModalReady(false);
                setLoseModalReady(false);
                engineRef.current?.resetDoctor();
              } else if (activeNight) {
                switchNight(activeNight);
              }
            }}
          >
            重开
          </button>
        </div>
      </div>

      {flash.text && state.outcome === "ONGOING" && (
        <div key={flash.seq} className={`flash-float ${flash.sev}`}>
          {flash.text}
        </div>
      )}

      <div className="hud-bottom-left">
        {showTip && (
          <div className="whisper-note" role="status">
            <div className="whisper-head">
              <span className="whisper-title-row">
                <span className="whisper-tag">TIPS</span>
                <span>{hint.title}</span>
              </span>
              <button
                type="button"
                className="whisper-close"
                onClick={() => {
                  if (tipKey) {
                    setDismissedTips((prev) => new Set(prev).add(tipKey));
                  }
                }}
                aria-label="收起提示"
              >
                ×
              </button>
            </div>
            <div>{hint.body}</div>
          </div>
        )}

        {urgentList.length > 0 && state.outcome === "ONGOING" && (
          <div className="urgent-mini">
            <div className="urgent-mini-label">谁最快撑不住</div>
            {urgentList.map(({ q, cd }) => {
              const n = cd.turnsToDeath ?? 0;
              const where = q.bedId != null ? `0${q.bedId}床` : "走廊";
              return (
                <button
                  key={q.id}
                  type="button"
                  className={`urgent-row-btn${n <= 2 ? " red" : ""}`}
                  onClick={() => {
                    if (q.bedId != null) selectBedToggle(q.bedId);
                  }}
                >
                  <span className="urgent-row-main">
                    <span className="urgent-dot" aria-hidden="true" />
                    <span>
                      {where} · {q.chiefComplaint}
                    </span>
                  </span>
                  <span className="urgent-row-t">{n}回合</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {!dockHint && <div className="orbit-hint">左键拖拽旋转 · 右键/中键/Shift+拖拽或方向键平移 · 滚轮缩放</div>}

      <div className="dock-anchor">
        {dockHint && (
          <div className={`dock-hint-strip${dockHint.warn ? " warn" : ""}`}>
            {dockHint.text}
          </div>
        )}
        <div className="command-deck">
          {state.enabledActions.map((type) => {
            const usable = state.outcome === "ONGOING" && isUsable(type);
            const cost =
              type === "STABILIZE" && selectedPatient
                ? stabilizeCost(state, selectedPatient)
                : type === "ISOLATE"
                  ? state.isolateCost
                  : 1;
            const spotlight =
              (hint.highlight === "admit" && type === "ADMIT") ||
              ((hint.highlight === "stabilize" || briefingHighlights.has("stabilize")) && type === "STABILIZE") ||
              ((hint.highlight === "scan" || briefingHighlights.has("scan")) && type === "SCAN") ||
              ((hint.highlight === "isolate" || briefingHighlights.has("isolate")) && type === "ISOLATE") ||
              (briefingHighlights.has("hands") && type === "HAND_HYGIENE");

            return (
              <button
                key={type}
                type="button"
                className={`cmd-btn${usable ? "" : " disabled"}${spotlight ? " spotlight" : ""}`}
                onMouseEnter={() => setHoveredAction(type)}
                onMouseLeave={() => setHoveredAction(null)}
                onClick={() => triggerAction(type)}
              >
                <div className="cmd-meta">
                  <span className="cmd-key">{ACTION_KEY[type]}</span>
                  <span className={`cmd-cost${cost >= 2 ? " heavy" : ""}`}>{cost}手</span>
                </div>
                <ActionIcon kind={type} />
                <span className="cmd-label">{ACTION_LABEL[type]}</span>
              </button>
            );
          })}

          <button
            type="button"
            className={`cmd-btn${state.outcome === "ONGOING" && state.ap > 0 ? "" : " disabled"}`}
            onMouseEnter={() => setHoveredAction("SKIP_HAND")}
            onMouseLeave={() => setHoveredAction(null)}
            onClick={() => {
              if (state.ap > 0) dispatch({ type: "SKIP_HAND" });
            }}
          >
            <div className="cmd-meta">
              <span className="cmd-key">SPC</span>
              <span className="cmd-cost">1手</span>
            </div>
            <ActionIcon kind="SKIP_HAND" />
            <span className="cmd-label">跳过</span>
          </button>
        </div>
      </div>

      <div className="camera-bar" aria-label="镜头控制">
        <button
          type="button"
          className="cam-btn"
          title="向左旋转"
          onClick={() => engineRef.current?.adjustAzimuth(-0.22)}
        >
          左转
        </button>
        <button
          type="button"
          className="cam-btn"
          title="向右旋转"
          onClick={() => engineRef.current?.adjustAzimuth(0.22)}
        >
          右转
        </button>
        <span className="cam-sep" />
        <button
          type="button"
          className="cam-btn"
          title="缩小"
          onClick={() => engineRef.current?.adjustZoom(1.4)}
        >
          -
        </button>
        <span className="cam-readout">{zoomPct}%</span>
        <button
          type="button"
          className="cam-btn"
          title="放大"
          onClick={() => engineRef.current?.adjustZoom(-1.4)}
        >
          +
        </button>
        <span className="cam-sep" />
        <button
          type="button"
          className="cam-btn"
          title="切换俯仰角度"
          onClick={() => {
            setPitchIdx((prev) => {
              const next = (prev + 1) % PITCH_PRESETS.length;
              engineRef.current?.setPolar(PITCH_PRESETS[next].polar);
              return next;
            });
          }}
        >
          {PITCH_PRESETS[pitchIdx].label}
        </button>
        <button
          type="button"
          className="cam-btn"
          title="重置镜头"
          onClick={() => {
            engineRef.current?.resetCamera();
            setPitchIdx(0);
          }}
        >
          复位
        </button>
      </div>

      <ClipboardDrawer
        state={state}
        selectedBed={selectedBed}
        onClose={() => setSelectedBed(null)}
      />

      {briefingOpen && activeNight && !customLevel && state.outcome === "ONGOING" && (
        <HandoverBriefing
          nightId={activeNight}
          nightTitle={levels[activeNight].title}
          onStart={() => {
            playFoley("paper");
            setBriefingOpen(false);
          }}
        />
      )}

      {activeNight && (
        <ArchiveBookModal
          state={state}
          nightId={customLevel ? "每日" : activeNight}
          nightTitle={customLevel ? customLevel.title : levels[activeNight].title}
          nextNight={customLevel ? null : nextNightId(activeNight)}
          winModalReady={winModalReady}
          loseModalReady={loseModalReady}
          canUndo={undoStack.length > 0}
          earnedStamps={earnedStamps}
          onUndo={undoOneStep}
          onNextNight={(id) => switchNight(id)}
          onReplay={() => {
            if (customLevel) {
              const next = createInitialState(customLevel);
              stateRef.current = next;
              setState(next);
              setUndoStack([]);
              setTurnStartState(next);
              setSelectedBed(null);
              setWinModalReady(false);
              setLoseModalReady(false);
              engineRef.current?.resetDoctor();
            } else {
              switchNight(activeNight);
            }
          }}
          onExitMenu={exitToMenu}
        />
      )}
        </>
      )}
    </div>
  );
}
