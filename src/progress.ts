import type { GameState } from "./core/types";
import { nightOrder } from "./levels";

const STORAGE_KEY = "8beds.unlockedNight";
const DEV_KEY = "8beds.dev";
const STAMPS_KEY = "8beds.stamps";

export type NightStamp = "no_infection" | "no_sequela" | "no_skip";

export const STAMP_META: Record<NightStamp, { label: string; tone: "green" | "cyan" | "amber" }> = {
  no_infection: { label: "零感染", tone: "cyan" },
  no_sequela: { label: "零残疾", tone: "green" },
  no_skip: { label: "满手不空", tone: "amber" },
};

/** 计算本局通关获得的值班印章（纯派生自终局状态，零规则侵入）。 */
export function computeEarnedStamps(state: GameState): NightStamp[] {
  if (state.outcome !== "WIN") return [];
  const earned: NightStamp[] = [];
  if (state.infectionEnabled && state.infectionEvents === 0) {
    earned.push("no_infection");
  }
  const hasWindow = Object.values(state.patients).some((p) => p.timeWindow != null);
  if (hasWindow && state.sequelaCount === 0) {
    earned.push("no_sequela");
  }
  const skipped = state.history.some((h) => h.action.type === "SKIP_HAND");
  if (!skipped) {
    earned.push("no_skip");
  }
  return earned;
}

export function getAllNightStamps(): Record<string, NightStamp[]> {
  try {
    const raw = storage()?.getItem(STAMPS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, NightStamp[]>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function recordNightStamps(levelId: string, stamps: NightStamp[]): Record<string, NightStamp[]> {
  const all = getAllNightStamps();
  const merged = Array.from(new Set([...(all[levelId] ?? []), ...stamps]));
  all[levelId] = merged;
  try {
    storage()?.setItem(STAMPS_KEY, JSON.stringify(all));
  } catch {
    /* ignore */
  }
  return all;
}

/**
 * 开发者模式：跳过解锁进度，任意关卡直接可玩。
 * 入口：URL `?dev=1` 开启、`?dev=0` 关闭（Boot 落到 localStorage，之后无需再带参数）。
 * 只影响本机浏览器，不影响普通玩家的解锁曲线。
 */
export function isDevMode(): boolean {
  try {
    return localStorage.getItem(DEV_KEY) === "1";
  } catch {
    return false;
  }
}

export function setDevMode(on: boolean): void {
  try {
    if (on) localStorage.setItem(DEV_KEY, "1");
    else localStorage.removeItem(DEV_KEY);
  } catch {
    /* ignore */
  }
}

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function unlockedNightIndex(): number {
  const raw = storage()?.getItem(STORAGE_KEY);
  const parsed = raw == null ? 0 : Number(raw);
  if (!Number.isInteger(parsed)) return 0;
  return Math.max(0, Math.min(parsed, nightOrder.length - 1));
}

export function isNightUnlocked(levelId: string): boolean {
  if (isDevMode()) {
    return nightOrder.includes(levelId as (typeof nightOrder)[number]);
  }
  const index = nightOrder.indexOf(levelId as (typeof nightOrder)[number]);
  return index >= 0 && index <= unlockedNightIndex();
}

export function unlockNextNight(levelId: string): void {
  const index = nightOrder.indexOf(levelId as (typeof nightOrder)[number]);
  if (index < 0) return;
  const nextIndex = Math.min(index + 1, nightOrder.length - 1);
  const current = unlockedNightIndex();
  if (nextIndex <= current) return;
  storage()?.setItem(STORAGE_KEY, String(nextIndex));
}

export function nextNightId(levelId: string): string | null {
  const index = nightOrder.indexOf(levelId as (typeof nightOrder)[number]);
  return index >= 0 && index + 1 < nightOrder.length ? nightOrder[index + 1] : null;
}
