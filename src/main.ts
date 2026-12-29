import { createElement } from "react";
import { createRoot } from "react-dom/client";
import "./proto/proto.css";
import { WardProto } from "./proto/WardProto";

// 生产环境才挂埋点脚本：本地开发不发事件，失败静默不影响游戏
if (import.meta.env.PROD) {
  const s = document.createElement("script");
  s.defer = true;
  s.src = "https://dash.haozi.dev/analytics.js";
  s.dataset.site = "game";
  document.head.append(s);
}

createRoot(document.getElementById("app")!).render(createElement(WardProto));
