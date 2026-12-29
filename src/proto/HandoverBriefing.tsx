import type { Highlight } from "../ui/coach";

export interface BriefingPoint {
  icon: "hand" | "scan" | "curtain" | "wash" | "clock" | "queue" | "bed";
  tag: string;
  text: string;
  highlight: Highlight;
}

export interface NightBriefing {
  subtitle: string;
  points: BriefingPoint[];
}

export const NIGHT_BRIEFINGS: Record<string, NightBriefing> = {
  "night-00": {
    subtitle: "基本交班",
    points: [
      {
        icon: "hand",
        tag: "每回合 3 只手",
        text: "先点一张床，再点底部动作；手用光才进入下一回合。",
        highlight: "hands",
      },
      {
        icon: "bed",
        tag: "治好自动出院",
        text: "治疗让红变黄、黄变绿；变绿的病人会自己出院。",
        highlight: "stabilize",
      },
    ],
  },
  "night-01": {
    subtitle: "新增：化验检测",
    points: [
      {
        icon: "scan",
        tag: "先查清再动手",
        text: "两种表现相同的病治法正好相反，不检测直接治疗会立刻出事。",
        highlight: "scan",
      },
    ],
  },
  "night-02": {
    subtitle: "新增：邻床传染与隔离帘",
    points: [
      {
        icon: "curtain",
        tag: "唯一一套隔离帘",
        text: "会传病的人每回合末都会传染邻床；围上新人，旧床的帘会自动撤掉。",
        highlight: "isolate",
      },
      {
        icon: "bed",
        tag: "隔离不治病",
        text: "围住只能挡住向外传，床上的病人仍会继续变差。",
        highlight: "bed",
      },
    ],
  },
  "night-03": {
    subtitle: "新增：无症状传染源",
    points: [
      {
        icon: "scan",
        tag: "不止一人在传病",
        text: "今晚有一位看不出症状也在传病，先查清楚再决定帘子围谁。",
        highlight: "scan",
      },
    ],
  },
  "night-04": {
    subtitle: "新增：手部卫生与神志不清",
    points: [
      {
        icon: "wash",
        tag: "脏手会带菌",
        text: "碰过会传病的人手就脏了，再去碰别人会把病菌带过去，记得点「洗手」。",
        highlight: "hands",
      },
      {
        icon: "bed",
        tag: "神志不清的邻居",
        text: "神志不清的人躺在床上时，旁边几床做治疗都要多花 1 只手。",
        highlight: "bed",
      },
    ],
  },
  "night-05": {
    subtitle: "新增：抢救期限、走廊上限与留菌床",
    points: [
      {
        icon: "clock",
        tag: "抢救期限与走廊上限",
        text: "走廊超过 2 人，回合末等候者一起加重；带期限的病人超期会落下残疾，今晚不允许残疾。",
        highlight: "queue",
      },
      {
        icon: "bed",
        tag: "离床会留菌",
        text: "会传病的人出院后，原床位仍留有病菌，下一个住进来的人会立刻沾上。",
        highlight: "bed",
      },
    ],
  },
  "night-06": {
    subtitle: "终夜：全机制同场",
    points: [
      {
        icon: "clock",
        tag: "9 人 · 10 回合",
        text: "镜像病、多传染源、脏手、留菌床与神志不清今晚同时在场。",
        highlight: "turns",
      },
      {
        icon: "queue",
        tag: "极窄余量",
        text: "走廊最多站 1 人，整夜最多允许 1 人落下残疾。",
        highlight: "queue",
      },
    ],
  },
};

function BriefingIcon({ kind }: { kind: BriefingPoint["icon"] }) {
  switch (kind) {
    case "hand":
      return (
        <svg className="bf-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M5 12h14M5 8h10M5 16h12" />
        </svg>
      );
    case "scan":
      return (
        <svg className="bf-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M4 8V5h3M17 5h3v3M4 16v3h3M17 19h3v-3M6 12h12" />
        </svg>
      );
    case "curtain":
      return (
        <svg className="bf-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M3 5h18M6 5v14M10 5v14M14 5v14M18 5v14" />
        </svg>
      );
    case "wash":
      return (
        <svg className="bf-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
          <path d="M12 3c2.8 4 5.5 7.2 5.5 10.6a5.5 5.5 0 0 1-11 0C6.5 10.2 9.2 7 12 3z" />
        </svg>
      );
    case "clock":
      return (
        <svg className="bf-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <circle cx="12" cy="12" r="8" />
          <path d="M12 8v4l3 2" />
        </svg>
      );
    case "queue":
      return (
        <svg className="bf-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <circle cx="8" cy="8" r="2.5" />
          <circle cx="16" cy="8" r="2.5" />
          <path d="M4 18c0-2.5 2-4 4-4s4 1.5 4 4M12 18c0-2.5 2-4 4-4s4 1.5 4 4" />
        </svg>
      );
    case "bed":
      return (
        <svg className="bf-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M3 16h18M5 16v-5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v5" />
        </svg>
      );
  }
}

interface HandoverBriefingProps {
  nightId: string;
  nightTitle: string;
  onStart: () => void;
}

/**
 * 实体牛皮纸/便签式开局交班卡：
 * 悬于 3D 实景病房上方，不遮黑全屏，每夜只讲 1-2 条本夜新增要点，
 * 配合 3D 病房和底部技能栏的同步高亮，一扫即懂。
 */
export function HandoverBriefing({ nightId, nightTitle, onStart }: HandoverBriefingProps) {
  const briefing = NIGHT_BRIEFINGS[nightId];
  if (!briefing) return null;

  return (
    <div className="briefing-anchor" role="dialog" aria-label={`夜 ${nightId.slice(-2)} 交班要点`}>
      <div className="briefing-card">
        <div className="paper-grain-overlay" aria-hidden="true" />
        <svg className="briefing-clip" viewBox="0 0 28 54" fill="none" aria-hidden="true">
          <path
            d="M19 14v25a9 9 0 0 1-18 0V11a6 6 0 0 1 12 0v26a3 3 0 0 1-6 0V16"
            stroke="#5c6873"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>

        <div className="briefing-head">
          <div>
            <div className="briefing-kicker">
              夜 {nightId.slice(-2)} · {nightTitle}
            </div>
            <div className="briefing-sub">{briefing.subtitle}</div>
          </div>
          <span className="briefing-stamp">交班要点</span>
        </div>

        <div className="briefing-points">
          {briefing.points.map((pt, idx) => (
            <div key={idx} className="briefing-point">
              <div className="bf-icon-wrap">
                <BriefingIcon kind={pt.icon} />
              </div>
              <div className="bf-copy">
                <div className="bf-tag">{pt.tag}</div>
                <div className="bf-text">{pt.text}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="briefing-foot">
          <span className="briefing-key-hint">按 Enter 或空格开始</span>
          <button type="button" className="briefing-start-btn" onClick={onStart}>
            开始值班
          </button>
        </div>
      </div>
    </div>
  );
}
