/// <reference types="vite/client" />
import './engine/ps1Materials';
import './style.css';
import { GameApp } from './game/gameApp';

const viewport = document.getElementById('viewport');
const uiRoot = document.getElementById('ui-root');

if (!viewport || !uiRoot) {
  throw new Error('Missing #viewport or #ui-root container');
}

const app = new GameApp(viewport, uiRoot);
if (import.meta.env.DEV) {
  (window as unknown as { __app?: GameApp }).__app = app;
}
app.init().catch((err) => {
  console.error('Fatal init error:', err);
  uiRoot.innerHTML = `
    <div class="modal-backdrop interactive">
      <div class="panel">
        <div class="panel-title" style="color:#ff5b47;">INITIALIZATION ERROR</div>
        <p style="margin-top:8px;">${String(err)}</p>
      </div>
    </div>
  `;
});
