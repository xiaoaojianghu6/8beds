import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./proto.css";
import { WardProto } from "./WardProto";

const root = document.getElementById("proto-root")!;
createRoot(root).render(
  <StrictMode>
    <WardProto />
  </StrictMode>,
);
