import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import "./styles/base.css";
import { Dashboard } from "./dashboard/Dashboard.tsx";
import { ToastProvider } from "./ui/feedback/Toast.tsx";

createRoot(document.getElementById("root")!).render(
  <StrictMode><ToastProvider><Dashboard /></ToastProvider></StrictMode>,
);
