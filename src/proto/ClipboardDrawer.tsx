import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { canDischarge, isBedIsolated } from "../core/rules";
import type { GameState, Patient } from "../core/types";
import { ACUITY_ZH } from "../ui/coach";
import { countdownText, exposureStatus } from "../ui/forecast";

const FLAG_MARK: Record<string, string> = { high: " ↑", low: " ↓", critical: " !!" };

const HIDDEN_KEY_ZH: Record<string, string> = {
  riskProfile: "病情",
  transmission: "会不会把病传给别人",
  disposition: "能不能出院",
};

const HIDDEN_ZH: Record<string, string> = {
  trauma: "受了外伤",
  critical: "病得很重",
  mild: "病得轻",
  airway: "呼吸可能会出问题",
  source: "他正在把病传给别人",
  carrier: "他身上带着病菌，但自己看不出毛病",
  NONE: "不会",
  LOW: "会，只是传得慢",
  HIGH: "会，而且传得快",
  STABLE: "能，病情已经稳定",
};

interface ClipboardDrawerProps {
  state: GameState;
  selectedBed: number | null;
  onClose: () => void;
}

/** 钢笔手绘状态小图标（取代生硬的左竖条引用框）。 */
function InkGlyph({ kind }: { kind: "red" | "amber" | "green" | "cyan" | "calm" }) {
  if (kind === "red") {
    return (
      <svg className="ink-glyph" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path
          d="M9.4 2.2c3.8-.3 6.9 2.5 6.6 6.7-.3 4-3.1 7.1-7.2 6.8-3.8-.3-6.6-3.1-6.5-7 .1-3.6 3.1-6.2 7.1-6.5z"
          stroke="#a82626"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <path d="M9 5.5v4.6" stroke="#a82626" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="9" cy="12.7" r="1.05" fill="#a82626" />
      </svg>
    );
  }
  if (kind === "amber") {
    return (
      <svg className="ink-glyph" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path
          d="M2.5 11.2c2-3.4 3.8 2.6 5.8-.6s3.8 2.6 7-1.4"
          stroke="#9e6210"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (kind === "green") {
    return (
      <svg className="ink-glyph" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path
          d="M3.2 9.8l3.7 3.8L14.8 4.6"
          stroke="#1c6446"
          strokeWidth="2.0"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === "cyan") {
    return (
      <svg className="ink-glyph" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path
          d="M3 9h12M9 3v12"
          stroke="#166272"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.78"
        />
      </svg>
    );
  }
  return null;
}

/**
 * 实体做旧纸质值班病历夹（参考 Papers, Please 等档案游戏质感）：
 * - 印刷表格（等宽/无衬线字段名、装订孔、双线表头）
 * - 医生蓝黑钢笔潦草批注（龙藏体手写字体 + 红笔圈注/波浪下划线）
 * - 热敏锯齿化验回报单 + 金属回形针淡黄交接便利贴
 * - 零左竖条引用方框
 */
export function ClipboardDrawer({ state, selectedBed, onClose }: ClipboardDrawerProps) {
  const [dragPos, setDragPos] = useState({ x: 0, y: 0 });
  const wrapRef = useRef<HTMLElement | null>(null);
  const dragRef = useRef<{
    sx: number;
    sy: number;
    ox: number;
    oy: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  } | null>(null);

  // 切换床位或收起时复位拖拽偏移
  useEffect(() => {
    setDragPos({ x: 0, y: 0 });
  }, [selectedBed]);

  const onHeaderPointerDown = (e: ReactPointerEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    const el = wrapRef.current;
    const rect = el?.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // 以当前未偏移基准计算全屏安全拖动边界，支持桌面端与手机端自由拖动放置
    const baseLeft = rect ? rect.left - dragPos.x : vw - 260;
    const baseRight = rect ? rect.right - dragPos.x : vw - 8;
    const baseTop = rect ? rect.top - dragPos.y : 72;
    const baseBottom = rect ? rect.bottom - dragPos.y : vh - 80;
    dragRef.current = {
      sx: e.clientX,
      sy: e.clientY,
      ox: dragPos.x,
      oy: dragPos.y,
      minX: 6 - baseLeft,
      maxX: vw - 6 - baseRight,
      minY: 50 - baseTop,
      maxY: vh - 76 - baseBottom,
    };
    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const nx = Math.max(d.minX, Math.min(d.maxX, d.ox + (ev.clientX - d.sx)));
      const ny = Math.max(d.minY, Math.min(d.maxY, d.oy + (ev.clientY - d.sy)));
      setDragPos({ x: nx, y: ny });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const open = selectedBed != null;
  const pid = open ? state.beds[selectedBed] : null;
  const p: Patient | null = pid ? state.patients[pid] : null;
  const isolated = open && state.infectionEnabled && isBedIsolated(state, selectedBed);
  const bedRisk = open && state.bedUnitEnabled ? (state.bedRisk[selectedBed] ?? 0) : 0;

  return (
    <aside
      ref={wrapRef}
      className={`clipboard-wrap${open ? " open" : ""}`}
      style={open && (dragPos.x !== 0 || dragPos.y !== 0) ? { translate: `${dragPos.x}px ${dragPos.y}px` } : undefined}
      aria-label="值班病历夹"
      aria-hidden={!open}
    >
      <div className="clipboard-board">
        <div
          className="clipboard-clip"
          aria-hidden="true"
          onPointerDown={onHeaderPointerDown}
          title="按住拖动病历夹"
        >
          <div className="clip-bar" />
        </div>

        <div className="clipboard-paper">
          <div className="paper-grain-overlay" aria-hidden="true" />
          <div className="binder-holes" aria-hidden="true">
            <span className="binder-hole" />
            <span className="binder-hole" />
          </div>
          <div className="coffee-ring" aria-hidden="true" />

          {open && (
            <>
              <div className="paper-header" onPointerDown={onHeaderPointerDown} title="可按住拖动病历夹位置">
                <div>
                  <div className="paper-kicker">夜班交接病历单 · 床位 0{selectedBed}</div>
                  <h2 className="paper-title">{p ? p.chiefComplaint : "空床"}</h2>
                </div>
                <button
                  type="button"
                  className="paper-close"
                  onClick={onClose}
                  aria-label="收起病历"
                >
                  ×
                </button>
              </div>

              {p && (
                <div className="stamp-row">
                  <span className={`rubber-stamp s${Math.min(p.acuity, 2)}`}>
                    {ACUITY_ZH[Math.min(p.acuity, 2)]}灯
                  </span>
                  {p.revealed.includes("riskProfile") && (
                    <span className="rubber-stamp cyan">已检测</span>
                  )}
                  {isolated && <span className="rubber-stamp cyan">已隔离</span>}
                  {canDischarge(p) && <span className="rubber-stamp green">可出院</span>}
                </div>
              )}

              {!p ? (
                <div className="paper-section">
                  <p className="paper-note">
                    这张床上现在没有人。如果走廊有人排队，可以点底部「安排床位」让他住进来。
                  </p>
                  {bedRisk > 0 && (
                    <p className="ink-note amber">
                      <InkGlyph kind="amber" />
                      <span>这张床上还留着病菌。新住进来的人会立刻沾上。</span>
                    </p>
                  )}
                </div>
              ) : (
                <>
                  {(() => {
                    const cd = countdownText(p);
                    const kind = !cd.urgent ? "calm" : p.acuity >= 2 ? "red" : "amber";
                    return (
                      <div className={`ink-note ${kind}`}>
                        {kind !== "calm" && <InkGlyph kind={kind} />}
                        <span>{cd.detail ? `${cd.text}（${cd.detail}）` : cd.text}</span>
                      </div>
                    );
                  })()}

                  {p.disruptive && (
                    <div className="ink-note amber">
                      <InkGlyph kind="amber" />
                      <span>他神志不清、又喊又动：旁边几床做治疗都要多花 1 只手。</span>
                    </div>
                  )}

                  {p.timeWindow && p.windowClock > 0 && !p.sequela && (
                    <div className={`ink-note ${p.windowClock <= 1 ? "red" : "amber"}`}>
                      <InkGlyph kind={p.windowClock <= 1 ? "red" : "amber"} />
                      <span>
                        抢救期限只剩 {p.windowClock} 个回合。超过这个期限，他会带着残疾离开病房
                        {state.sequelaLimit === 0 ? "，这一夜不允许任何人留下残疾" : ""}。
                      </span>
                    </div>
                  )}

                  {bedRisk > 0 && (
                    <div className="ink-note amber">
                      <InkGlyph kind="amber" />
                      <span>这张床上还留着病菌。新住进来的人会立刻沾上。</span>
                    </div>
                  )}

                  {p.utterance && (
                    <div className="paper-section">
                      <div className="paper-label">患者原话</div>
                      <p className="paper-quote">“{p.utterance}”</p>
                    </div>
                  )}

                  {p.vitals.length > 0 && (
                    <div className="paper-section">
                      <div className="paper-label">生命指标</div>
                      <div className="paper-vitals">
                        {p.vitals.map((v) => {
                          const isCrit = v.flag === "critical";
                          const isWarn = v.flag === "high" || v.flag === "low";
                          const valText = `${v.value}${v.flag ? (FLAG_MARK[v.flag] ?? "") : ""}`;
                          return (
                            <div
                              key={v.label}
                              className={`pv-row${isCrit ? " red" : isWarn ? " amber" : ""}`}
                            >
                              <span className="pv-label">{v.label}</span>
                              {isCrit ? (
                                <span className="vital-circled">
                                  <span className="pv-val paper-hand-val">{valText}</span>
                                  <svg
                                    className="pen-circle-svg"
                                    viewBox="0 0 110 38"
                                    preserveAspectRatio="none"
                                    aria-hidden="true"
                                  >
                                    <path
                                      d="M10 21C6 9 32 3 62 4c28 1 43 7 40 17-3 10-28 15-56 14C20 34 6 29 12 16c4-9 22-12 48-11"
                                      fill="none"
                                      stroke="#b32424"
                                      strokeWidth="2.1"
                                      strokeLinecap="round"
                                      opacity="0.88"
                                    />
                                  </svg>
                                </span>
                              ) : isWarn ? (
                                <span className="vital-underlined">
                                  <span className="pv-val paper-hand-val">{valText}</span>
                                  <svg
                                    className="pen-wave-svg"
                                    viewBox="0 0 90 10"
                                    preserveAspectRatio="none"
                                    aria-hidden="true"
                                  >
                                    <path
                                      d="M2 6c8-5 16 4 24-1s16 4 24-1 16 4 24-1 10 2 14-1"
                                      fill="none"
                                      stroke="#b06212"
                                      strokeWidth="1.9"
                                      strokeLinecap="round"
                                      opacity="0.86"
                                    />
                                  </svg>
                                </span>
                              ) : (
                                <span className="pv-val">{valText}</span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {p.keyClue && (
                    <div className="sticky-note" role="note">
                      <svg className="paperclip-svg" viewBox="0 0 28 54" fill="none" aria-hidden="true">
                        <path
                          d="M19 14v25a9 9 0 0 1-18 0V11a6 6 0 0 1 12 0v26a3 3 0 0 1-6 0V16"
                          stroke="#5c6873"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                        />
                        <path
                          d="M19 14v25a9 9 0 0 1-18 0V11a6 6 0 0 1 12 0v26a3 3 0 0 1-6 0V16"
                          stroke="rgba(255,255,255,0.45)"
                          strokeWidth="0.9"
                          strokeLinecap="round"
                        />
                      </svg>
                      <div className="sticky-note-kicker">
                        值班交接便签
                        <svg
                          className="sticky-underline-svg"
                          viewBox="0 0 88 6"
                          preserveAspectRatio="none"
                          aria-hidden="true"
                        >
                          <path
                            d="M1 4c18-3 42 2 86-1"
                            fill="none"
                            stroke="#a83226"
                            strokeWidth="1.4"
                            strokeLinecap="round"
                            opacity="0.72"
                          />
                        </svg>
                      </div>
                      <p className="sticky-note-body">{p.keyClue}</p>
                    </div>
                  )}

                  {p.revealed.includes("riskProfile") && p.scanResult && (
                    <div className="lab-slip">
                      <div className="lab-slip-head">化验单回报</div>
                      <p className="lab-slip-body">{p.scanResult}</p>
                    </div>
                  )}

                  {p.axisIntervention === "MIRROR" &&
                    p.acuity > 0 &&
                    !p.revealed.includes("riskProfile") && (
                      <div className="ink-note amber">
                        <InkGlyph kind="amber" />
                        <span>
                          两种病长得几乎一样，病历上没写他是哪一种，现在没有把握该往哪个方向治。
                        </span>
                      </div>
                    )}

                  {p.revealed.length > 0 && (
                    <div className="paper-section">
                      <div className="paper-label">已查明</div>
                      {p.revealed.map((k) => (
                        <div key={k} className="paper-fact">
                          <span className="paper-fact-k">{HIDDEN_KEY_ZH[k] ?? k}：</span>
                          <span className="paper-fact-v">{HIDDEN_ZH[p.hidden[k]] ?? p.hidden[k]}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {state.infectionEnabled && (() => {
                    const ex = exposureStatus(state, p);
                    if (!ex.disclosed && !isolated) return null;
                    return (
                      <div className="paper-section">
                        {ex.disclosed && (ex.dose > 0 || ex.value > 0) && (
                          <p className={`ink-note ${ex.dose > 0 ? "red" : "calm"}`}>
                            {ex.dose > 0 && <InkGlyph kind="red" />}
                            <span>
                              {ex.dose > 0
                                ? `旁边床有人在传病给他：每个回合末都会传一次，这个回合末他就会加重一级${
                                    p.escalations > 0 ? `（已经因此加重过 ${p.escalations} 次）` : ""
                                  }。`
                                : "他身上还留着被传染的风险，但现在没有人往这边传。"}
                            </span>
                          </p>
                        )}
                        {isolated && (
                          <p className="ink-note cyan">
                            <InkGlyph kind="cyan" />
                            <span>他四周的帘子都挂上了，病传不出去，也传不进来。</span>
                          </p>
                        )}
                      </div>
                    );
                  })()}

                  {p.deteriorationClock > 0 && (
                    <div className="paper-note-muted">
                      接下来 {p.deteriorationClock} 个回合之内，他的病情不会自己加重。
                    </div>
                  )}

                  {canDischarge(p) && (
                    <div className="ink-note green">
                      <InkGlyph kind="green" />
                      <span>病情已经稳定，他会自己出院。</span>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </aside>
  );
}
