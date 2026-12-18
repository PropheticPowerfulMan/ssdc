import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import MandatoryUpdate from "./components/MandatoryUpdate";
import "./styles/globals.css";
import "./styles/identity.css";
import { demo, initializeIdentity } from "./services/api";
import { startReleases } from "./services/release";
async function start() {
  let startupError = "";
  if (!demo) {
    try {
      await initializeIdentity();
    } catch {
      startupError =
        "Connexion indisponible. Vérifiez le service d’identité puis rechargez la page.";
    }
  }
  startReleases();
  createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App startupError={startupError} />
      <MandatoryUpdate />
    </React.StrictMode>,
  );
}
void start();
