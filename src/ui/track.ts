/**
 * 埋点出口 —— 全部游戏内事件的唯一入口。
 *
 * 为什么要包一层：
 *   1. 开发环境一律不发（dev 事件会把真实数据搅脏，也白花钱）；
 *   2. analytics.js 是异步加载的，页面早期触发的事件不能因为它没到就丢；
 *   3. 埋点失败绝不能影响游戏逻辑，所以全程 try/catch + 可选链。
 *
 * 事件口径（看板 game 页按这些字段聚合）：
 *   guide       { step, night }            开场说明翻到第几步
 *   level_start { night }                  进入某一夜（黑幕退场、真正能操作了）
 *   action      { name, night, turn, ap }  每一次动手
 *   level_clear { night, turns }           通关
 *   level_fail  { night, turn, deaths, reason } 失败（reason = 判负归因）
 */
type Props = Record<string, string | number | boolean>;

export function track(ev: string, props: Props = {}): void {
  if (import.meta.env.DEV) return;
  try {
    const ha = (window as unknown as { ha?: { track(e: string, p: Props): void } }).ha;
    ha?.track(ev, props);
  } catch {
    /* 统计失败静默 */
  }
}

/** 判负归因：优先用结算页算出的原因类别，退回结局本身。 */
export function failReason(outcome: string, deaths: number, unhandled: number): string {
  if (outcome === "TIMEOUT" || outcome === "timeout") return "回合用完还有人没走";
  if (deaths > 0) return "有人死了";
  if (unhandled > 0) return "有人没治好就出院了";
  return "未知";
}