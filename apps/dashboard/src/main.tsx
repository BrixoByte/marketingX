import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

// dark mode: manual toggle persisted, otherwise system preference
const saved = localStorage.getItem("theme");
if (saved) document.documentElement.dataset.theme = saved;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
