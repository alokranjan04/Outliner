import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.js";
import { openWorkspace } from "./workspace.js";
import "./app.css";

const root = createRoot(document.getElementById("root")!);
root.render(<p className="app-status">Opening your outline…</p>);

openWorkspace().then(
  (workspace) => {
    root.render(
      <StrictMode>
        <App workspace={workspace} />
      </StrictMode>,
    );
  },
  (error: unknown) => {
    console.error(error);
    root.render(
      <p className="app-status app-status-error" role="alert">
        Outliner couldn't open its local storage:{" "}
        {error instanceof Error ? error.message : String(error)}
      </p>,
    );
  },
);
