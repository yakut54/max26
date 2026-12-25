import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import "./styles/base.css";
import { Dashboard } from "./dashboard/Dashboard.tsx";

createRoot(document.getElementById("root")!).render(<StrictMode><Dashboard/></StrictMode>);
