import React from "react";
import { createRoot,hydrateRoot } from "react-dom/client";
import { App } from "./App.jsx";
import {ADMIN_ORIGIN} from './admin-origin.js';
import {startTelemetry} from './telemetry.js';
import {installPublicMetadata,readPublicBootstrap} from './public-metadata.js';
import "./styles.css";
import "./workspace-shell.css";
import "./workspace-responsive.css";
import "./readability.css";
import "./course-offer-workspace.css";
import "./brand-identity.css";

const adminSite = window.location.origin === ADMIN_ORIGIN;
if (adminSite) {
  document.title = '管理平台 · OneShowLearn';
} else {
  startTelemetry();
  installPublicMetadata();
}
const publicBootstrap = adminSite ? null : readPublicBootstrap();
const app=(
  <React.StrictMode>
    <App publicBootstrap={publicBootstrap}/>
  </React.StrictMode>
);
if(publicBootstrap?.kind==='home')hydrateRoot(document.getElementById('root'),app);
else createRoot(document.getElementById('root')).render(app);
