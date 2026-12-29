import type { WebGLRenderer } from 'three';

const TARGET_FRAME_RATE = 72; // klaras av alla Quest-modeller med god marginal

export type PlayMode = 'immersive-vr' | 'immersive-ar';

interface Hooks {
  /** Anropas direkt i klicket: ljud får bara startas då. */
  onClick(): void;
  onStart(mode: PlayMode): void;
  onEnd(mode: PlayMode): void;
}

const OPTIONS: Record<PlayMode, XRSessionInit> = {
  'immersive-vr': { requiredFeatures: ['local-floor'], optionalFeatures: ['layers'] },
  // Djupavkänning är avstängd: den verkliga golvytans djup skulle flimra genom skuggan och korgens fot.
  'immersive-ar': { requiredFeatures: ['local-floor'], optionalFeatures: ['anchors', 'plane-detection'] },
};

/** Kopplar startknapparna. `setReady` anger att innehållet för ett läge är laddat. */
export function setupSessions(renderer: WebGLRenderer, hooks: Hooks): { setReady(mode: PlayMode, ready: boolean): void } {
  const status = document.querySelector<HTMLParagraphElement>('#status')!;
  const buttons: Record<PlayMode, HTMLButtonElement> = {
    'immersive-vr': document.querySelector<HTMLButtonElement>('#enter')!,
    'immersive-ar': document.querySelector<HTMLButtonElement>('#enter-ar')!,
  };
  const modes = Object.keys(buttons) as PlayMode[];
  const supported: Record<PlayMode, boolean> = { 'immersive-vr': false, 'immersive-ar': false };
  const ready: Record<PlayMode, boolean> = { 'immersive-vr': false, 'immersive-ar': false };
  let busy = false;
  const xr = navigator.xr;

  const refresh = (): void => {
    for (const mode of modes) buttons[mode].disabled = busy || !supported[mode] || !ready[mode];
  };

  const explain = (): void => {
    if (!xr) {
      status.textContent = window.isSecureContext
        ? 'Den här webbläsaren saknar WebXR. Öppna sidan i Quests webbläsare.'
        : 'VR kräver HTTPS. Öppna sidan via en https-adress.';
    } else if (!modes.some((mode) => supported[mode])) {
      status.textContent = 'Inget headset hittades. Prova här: dra uppåt över bilden och släpp för att putta.';
    } else if (ready['immersive-vr']) {
      status.textContent = 'Ta upp kontrollerna och välj var du vill spela.';
    }
  };

  const enter = async (mode: PlayMode): Promise<void> => {
    if (!xr || busy) return;
    busy = true;
    refresh();
    hooks.onClick();
    let session: XRSession | undefined;
    try {
      session = await xr.requestSession(mode, OPTIONS[mode]);
      await renderer.xr.setSession(session);
      session.addEventListener('end', () => {
        busy = false;
        refresh();
        status.textContent = 'Välkommen tillbaka. Välj var du vill spela.';
        hooks.onEnd(mode);
      });
      hooks.onStart(mode);
      await setFrameRate(session);
    } catch (error) {
      await session?.end().catch(() => {});
      busy = false;
      refresh();
      status.textContent = `Spelet kunde inte starta: ${error instanceof Error ? error.message : error}`;
    }
  };

  for (const mode of modes) {
    buttons[mode].addEventListener('click', () => void enter(mode));
    void xr?.isSessionSupported(mode).catch(() => false).then((yes) => {
      supported[mode] = yes;
      refresh();
      explain();
    });
  }

  return {
    setReady(mode, value) {
      ready[mode] = value;
      refresh();
      if (value && mode === 'immersive-vr') explain();
    },
  };
}

async function setFrameRate(session: XRSession): Promise<void> {
  if (!session.supportedFrameRates?.includes(TARGET_FRAME_RATE)) return;
  // Går det inte att byta behåller headsetet sin egen bildfrekvens.
  await session.updateTargetFrameRate(TARGET_FRAME_RATE).catch(() => {});
}
