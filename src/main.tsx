import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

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
        channelCount: projectStore.getState().project.channels.length,
        pianoRollOpen: ui.pianoRoll !== null,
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
