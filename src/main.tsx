import { DRUM_KEY_IDS } from './model/patterns';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

// Offline support and "Install ChopDeck": only in the built app. The development server shares
// the address http://localhost:5173, so there any earlier offline copy is switched off.
if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    window.addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => undefined));
  } else {
    void navigator.serviceWorker.getRegistrations().then((all) => all.forEach((r) => void r.unregister()));
    void caches?.keys().then((names) => names.filter((n) => n.startsWith('chopdeck-app-')).forEach((n) => void caches.delete(n)));
  }
}

const params = new URLSearchParams(location.search);
const root = document.querySelector<HTMLDivElement>('#app')!;

if (params.has('diag') || params.has('proof')) {
  // The plain Milestone 0 pages: engine self-tests and the technical proof.
  void import('./ui/diag/plainPages').then((m) => m.startPlainPage(params.has('diag') ? 'diag' : 'proof'));
} else {
  void Promise.all([
    import('@fontsource-variable/geist'),
    import('@fontsource-variable/geist-mono'),
    import('./ui/tokens.css'),
    import('./ui/App'),
    import('./bridge/engineBridge'),
    import('./bridge/keyboard'),
    import('./store/projectStore'),
    import('./store/uiStore'),
    import('./bridge/session'),
  ]).then(([, , , { App }, bridge, keyboard, { projectStore }, { uiStore }, session]) => {
    // Sound engine first, then the saved project (which needs the engine to decode its songs).
    void bridge.startBridge().then(session.startSession);
    keyboard.attachKeyboard(() => {
      const ui = uiStore.getState();
      return {
        workspace: ui.workspace,
        channelCount: projectStore.getState().project.channels.filter((c) => c.instrument === null).length,
        drumSlots: DRUM_KEY_IDS.map((id) => projectStore.getState().project.channels.some((c) => c.id === id)),
        pianoRollOpen: ui.pianoRoll !== null,
        hasClipboard: ui.clipboard !== null,
        selection: ui.selection?.kind ?? null,
      };
    }, bridge.runAction, () => uiStore.getState().dialog !== null || uiStore.getState().blocked !== null);
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });
}
