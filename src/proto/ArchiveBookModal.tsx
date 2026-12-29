import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { GameState } from "../core/types";
import { STAMP_META, type NightStamp } from "../progress";
import { buildReview } from "../ui/review";
import { resolveTips } from "../ui/tips";
import { playFoley } from "./foley";

interface ArchiveBookModalProps {
  state: GameState;
  nightId: string;
  nightTitle: string;
  nextNight: string | null;
  winModalReady: boolean;
  loseModalReady: boolean;
  canUndo?: boolean;
  earnedStamps?: NightStamp[];
  onUndo?: () => void;
  onNextNight: (nextId: string) => void;
  onReplay: () => void;
  onExitMenu: () => void;
}

interface RiffleState {
  id: number;
  dir: "next" | "prev";
  count: number;
}

const ARCHIVE_LEAF_CODES = [
  "卷 1998-04",
  "卷 2001-11",
  "卷 2004-07",
  "卷 2007-02",
  "卷 2009-09",
  "卷 2012-06",
  "卷 2015-10",
];

/**
 * 立体厚典籍《夜班事件与历史病案册》（失败）与《晨间交班签收单》（胜利）。
 * - 硬壳皮革包边 + 铜角护角 + 圆弧凸筋书脊 + 16px 立体厚书页切口 + 暗红丝带书签，呼应 3D 病房质感
 * - 固定高度绝不刷新跳动；翻阅历史病案时连翻 6–7 页过场档案纸（带错峰纸张音效），最终稳稳停在目标病案处
 * - 统一手写体，只摆客观事实，无免责声明与说教
 */
export function ArchiveBookModal({
  state,
  nightId,
  nightTitle,
  nextNight,
  winModalReady,
  loseModalReady,
  canUndo,
  earnedStamps,
  onUndo,
  onNextNight,
  onReplay,
  onExitMenu,
}: ArchiveBookModalProps) {
  const [pageIdx, setPageIdx] = useState(0);
  const [riffle, setRiffle] = useState<RiffleState | null>(null);
  const timersRef = useRef<number[]>([]);

  const clearTimers = () => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  };

  useEffect(() => {
    clearTimers();
    setPageIdx(0);
    setRiffle(null);
    return clearTimers;
  }, [state.outcome, nightId, state.turn]);

  const discharged = Object.values(state.patients).filter((q) => q.discharged).length;
  const statsParts = [
    `出院 ${discharged} / ${state.totalPatients}`,
    state.sequelaCount > 0 ? `残疾 ${state.sequelaCount}` : null,
    `死亡 ${state.deaths}`,
    `回合 ${state.turn} / ${state.maxTurns}`,
    state.infectionEnabled && state.infectionEvents > 0
      ? `传染 ${state.infectionEvents} 次`
      : null,
  ].filter(Boolean);

  const tips = state.outcome === "LOSE" ? resolveTips(state, 3) : [];
  const totalPages = 1 + tips.length;

  const goToPage = (next: number) => {
    if (next < 0 || next >= totalPages || next === pageIdx) return;
    clearTimers();
    const dir: "next" | "prev" = next > pageIdx ? "next" : "prev";
    // 从本夜记录翻入历史卷宗（或翻回）时连翻 7 页厚纸；卷宗之间翻 5 页
    const leafCount = pageIdx === 0 || next === 0 ? 7 : 5;
    setRiffle({ id: Date.now(), dir, count: leafCount });
    setPageIdx(next);

    // 连续三次错峰翻纸音效，还原厚典籍“刷刷刷”的翻书手感
    playFoley("paper");
    timersRef.current.push(
      window.setTimeout(() => playFoley("paper"), 135),
      window.setTimeout(() => playFoley("paper"), 280),
      window.setTimeout(() => setRiffle(null), 920),
    );
  };

  // 键盘翻页与快捷确认
  useEffect(() => {
    if (state.outcome === "ONGOING") return;
    if (state.outcome === "WIN" && !winModalReady) return;
    if (state.outcome === "LOSE" && !loseModalReady) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (state.outcome === "LOSE") {
        if (e.key === "ArrowRight") {
          e.preventDefault();
          if (pageIdx + 1 < totalPages) goToPage(pageIdx + 1);
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          if (pageIdx > 0) goToPage(pageIdx - 1);
        } else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          if (pageIdx + 1 < totalPages) goToPage(pageIdx + 1);
          else onReplay();
        }
      } else if (state.outcome === "WIN") {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          if (nextNight) onNextNight(nextNight);
          else onReplay();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state.outcome, winModalReady, loseModalReady, pageIdx, totalPages, nextNight, onNextNight, onReplay]);

  if (state.outcome === "ONGOING") return null;

  // ── 胜利：晨间交班签收单 ──────────────────────────────────
  if (state.outcome === "WIN") {
    if (!winModalReady) return null;
    return (
      <div className="archive-backdrop dawn">
        <div className="dawn-signoff" role="dialog" aria-label="晨间交班签收单">
          <div className="paper-grain-overlay" aria-hidden="true" />
          <div className="signoff-head">
            <div>
              <div className="archive-kicker">
                晨间交班签收单 · 夜 {nightId.slice(-2)} · {nightTitle}
              </div>
              <h2 className="signoff-title">全部出院了</h2>
            </div>
            <span className="archive-stamp green">准予交班</span>
          </div>

          <div className="signoff-photo-wrap">
            <img
              className="signoff-photo"
              src="/assets/art/illustrations/ending_win_dawn.jpg"
              alt="黎明病房"
            />
          </div>

          <div className="archive-ledger-row">
            {statsParts.map((part, i) => (
              <span key={i} className="archive-ledger-item">
                {part}
              </span>
            ))}
          </div>

          {earnedStamps && earnedStamps.length > 0 && (
            <div className="signoff-stamps" aria-label="本夜值班印章">
              {earnedStamps.map((st) => (
                <span key={st} className={`signoff-stamp-chip ${STAMP_META[st].tone}`}>
                  {STAMP_META[st].label}
                </span>
              ))}
            </div>
          )}

          <div className="archive-actions">
            {nextNight && (
              <button
                type="button"
                className="archive-btn primary"
                onClick={() => onNextNight(nextNight)}
              >
                下一夜
              </button>
            )}
            <button type="button" className="archive-btn" onClick={onReplay}>
              重玩本夜
            </button>
            <button type="button" className="archive-btn ghost" onClick={onExitMenu}>
              返回夜班列表
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── 失败仪式：前 1.65s 展示心跳归零波形与 3D 围床抢救红灯，再过渡到立体典籍 ──
  if (!loseModalReady) {
    return (
      <div className="code-blue-overlay" aria-live="assertive">
        <div className="code-blue-strip">
          <svg className="flatline-svg" viewBox="0 0 180 28" fill="none" aria-hidden="true">
            <path
              d="M2 15h34l6-11 7 21 6-14 4 4h119"
              stroke="#ff4248"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="code-blue-label">
            {state.deaths > 0 ? "心跳归零 · 正在抢救" : "抢救告警 · 值班终止"}
          </span>
        </div>
      </div>
    );
  }

  // ── 失败：立体厚典籍硬壳大书 + 连翻多页档案册 ──────────────
  const review = buildReview(state);
  const facts = review.lines.filter(
    (l) => l.kind === "fatal" || l.kind === "cause" || l.kind === "gap",
  );
  const stampText =
    review.kind === "deaths"
      ? "值班终止"
      : review.kind === "sequela"
        ? "超期致残"
        : "超时未清";

  return (
    <div className="archive-backdrop">
      <div className="archive-scene">
        <div
          className={`archive-book${pageIdx > 0 ? " deep-opened" : ""}`}
          role="dialog"
          aria-label="夜班档案册"
        >
          {/* 硬壳四角金属护角 */}
          <span className="book-corner tl" aria-hidden="true" />
          <span className="book-corner tr" aria-hidden="true" />
          <span className="book-corner bl" aria-hidden="true" />
          <span className="book-corner br" aria-hidden="true" />

          {/* 左侧圆弧立体皮质书脊与凸筋 */}
          <div className="archive-spine" aria-hidden="true">
            <span className="spine-band" />
            <span className="spine-band" />
            <span className="spine-title">夜班卷宗</span>
            <span className="spine-band" />
            <span className="spine-band" />
          </div>

          {/* 暗红丝带书签 */}
          <div className="book-ribbon" aria-hidden="true" />

          {/* 顶部索引书签 */}
          <div className="archive-tabs" role="tablist" aria-label="档案页签">
            <button
              type="button"
              role="tab"
              aria-selected={pageIdx === 0}
              className={`archive-tab${pageIdx === 0 ? " active" : ""}`}
              onClick={() => goToPage(0)}
            >
              本夜记录
            </button>
            {tips.map((t, idx) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={pageIdx === idx + 1}
                className={`archive-tab${pageIdx === idx + 1 ? " active" : ""}`}
                onClick={() => goToPage(idx + 1)}
              >
                病案 0{idx + 1}
              </button>
            ))}
          </div>

          {/* 立体厚书页切口框架（左已翻叠页 + 右厚纸切口 + 下厚纸切口） */}
          <div className="archive-book-stage">
            <div className="book-pages-left" aria-hidden="true" />
            <div className="book-pages-right" aria-hidden="true" />
            <div className="book-pages-bottom" aria-hidden="true" />

            {/* 第 0 页：本夜事故记录 */}
            <div
              className={`archive-sheet${pageIdx > 0 ? " turned" : ""}${pageIdx === 0 ? " active" : ""}`}
              style={{ zIndex: totalPages }}
              aria-hidden={pageIdx !== 0}
            >
              <div className="archive-sheet-front">
                <div className="paper-grain-overlay" aria-hidden="true" />
                <div className="archive-holes" aria-hidden="true">
                  <span className="binder-hole" />
                  <span className="binder-hole" />
                  <span className="binder-hole" />
                </div>
                <div className="coffee-ring" aria-hidden="true" />

                <div className="archive-page-head">
                  <div>
                    <div className="archive-kicker">
                      夜班事故记录单 · 夜 {nightId.slice(-2)} · {nightTitle}
                    </div>
                    <h2 className="archive-hand-title">{review.headline}</h2>
                  </div>
                  <span className="archive-stamp red">{stampText}</span>
                </div>

                <div className="archive-ledger-row">
                  {statsParts.map((part, i) => (
                    <span key={i} className="archive-ledger-item">
                      {part}
                    </span>
                  ))}
                </div>

                <div className="archive-sheet-scroll">
                  <div className="archive-facts-list">
                    {facts.map((line, i) => (
                      <div key={i} className="archive-fact-entry">
                        <div className={`archive-fact-tag${line.kind === "fatal" ? " red" : ""}`}>
                          {line.label}
                        </div>
                        <p className="archive-hand-body">{line.body}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="archive-page-foot">
                  <span className="archive-page-num">第 1 / {totalPages} 卷</span>
                  <div className="archive-actions">
                    {tips.length > 0 && (
                      <button
                        type="button"
                        className="archive-btn primary"
                        onClick={() => goToPage(1)}
                      >
                        翻阅历史病案 ({tips.length}) →
                      </button>
                    )}
                    {canUndo && onUndo && (
                      <button type="button" className="archive-btn" onClick={onUndo}>
                        撤销上一手
                      </button>
                    )}
                    <button type="button" className="archive-btn" onClick={onReplay}>
                      再值一班
                    </button>
                    <button type="button" className="archive-btn ghost" onClick={onExitMenu}>
                      返回夜班列表
                    </button>
                  </div>
                </div>

                {tips.length > 0 && (
                  <button
                    type="button"
                    className="archive-dogear"
                    onClick={() => goToPage(1)}
                    title="翻阅历史病案"
                    aria-label="翻阅历史病案"
                  />
                )}
              </div>
              <div className="archive-sheet-back" aria-hidden="true" />
            </div>

            {/* 第 1..K 页：历史病案摘录 */}
            {tips.map((tip, idx) => {
              const pNum = idx + 1;
              const isTurned = pageIdx > pNum;
              const isActive = pageIdx === pNum;
              return (
                <div
                  key={tip.id}
                  className={`archive-sheet${isTurned ? " turned" : ""}${isActive ? " active" : ""}`}
                  style={{ zIndex: totalPages - pNum }}
                  aria-hidden={!isActive}
                >
                  <div className="archive-sheet-front">
                    <div className="paper-grain-overlay" aria-hidden="true" />
                    <div className="archive-holes" aria-hidden="true">
                      <span className="binder-hole" />
                      <span className="binder-hole" />
                      <span className="binder-hole" />
                    </div>
                    <div className="coffee-ring" aria-hidden="true" />

                    <div className="archive-page-head">
                      <div>
                        <div className="archive-kicker">
                          历史病案摘录 · 卷宗 0{pNum} / 0{tips.length}
                          {tip.subject ? ` · ${tip.subject}` : ""}
                        </div>
                        <h2 className="archive-hand-title case">{tip.label}</h2>
                      </div>
                      {tip.source ? (
                        <span className="archive-stamp slate">{tip.source}</span>
                      ) : (
                        <span className="archive-stamp slate">归档记录</span>
                      )}
                    </div>

                    <div className="archive-sheet-scroll">
                      <div className="archive-case-sections">
                        <div className="archive-case-block">
                          <div className="archive-kicker-sub">本夜经过</div>
                          <p className="archive-hand-body">{tip.segments.you}</p>
                        </div>

                        <div className="archive-case-block">
                          <div className="archive-kicker-sub">临床事实</div>
                          <p className="archive-hand-body">{tip.segments.medicine}</p>
                        </div>

                        {tip.segments.reality && (
                          <div className="archive-case-block">
                            <div className="archive-kicker-sub">公开记录</div>
                            <p className="archive-hand-body emphasis">{tip.segments.reality}</p>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="archive-page-foot">
                      <span className="archive-page-num">
                        第 {pNum + 1} / {totalPages} 卷
                      </span>
                      <div className="archive-actions">
                        <button
                          type="button"
                          className="archive-btn ghost"
                          onClick={() => goToPage(pNum - 1)}
                        >
                          ← 上一页
                        </button>
                        {pNum + 1 < totalPages && (
                          <button
                            type="button"
                            className="archive-btn primary"
                            onClick={() => goToPage(pNum + 1)}
                          >
                            下一份病案 →
                          </button>
                        )}
                        {canUndo && onUndo && (
                          <button type="button" className="archive-btn" onClick={onUndo}>
                            撤销上一手
                          </button>
                        )}
                        <button type="button" className="archive-btn" onClick={onReplay}>
                          再值一班
                        </button>
                        <button type="button" className="archive-btn ghost" onClick={onExitMenu}>
                          返回夜班列表
                        </button>
                      </div>
                    </div>

                    {pNum + 1 < totalPages && (
                      <button
                        type="button"
                        className="archive-dogear"
                        onClick={() => goToPage(pNum + 1)}
                        title="翻到下一份病案"
                        aria-label="翻到下一份病案"
                      />
                    )}
                  </div>
                  <div className="archive-sheet-back" aria-hidden="true" />
                </div>
              );
            })}

            {/* 连翻多页过场层：翻阅历史卷宗时 5–7 页做旧纸张快速掠过书脊，再稳稳停在目标档案 */}
            {riffle && (
              <div className="archive-riffle-layer" aria-hidden="true">
                {Array.from({ length: riffle.count }).map((_, i) => (
                  <div
                    key={`${riffle.id}-${i}`}
                    className={`archive-riffle-leaf ${riffle.dir}`}
                    style={
                      {
                        "--leaf-i": i,
                        zIndex: 40 + (riffle.dir === "next" ? riffle.count - i : i),
                      } as CSSProperties
                    }
                  >
                    <div className="riffle-front">
                      <div className="riffle-code">
                        {ARCHIVE_LEAF_CODES[i % ARCHIVE_LEAF_CODES.length]}
                      </div>
                      <div className="riffle-lines">
                        <span style={{ width: "68%" }} />
                        <span style={{ width: "86%" }} />
                        <span style={{ width: "74%" }} />
                        <span style={{ width: "90%" }} />
                        <span style={{ width: "58%" }} />
                        <span style={{ width: "82%" }} />
                      </div>
                    </div>
                    <div className="riffle-back" />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
