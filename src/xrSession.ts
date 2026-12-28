import type { WebGLRenderer } from 'three';

const TARGET_FRAME_RATE = 72; // klaras av alla Quest-modeller med god marginal

export async function setupEnterVr(renderer: WebGLRenderer, onEnter: () => void): Promise<void> {
  const button = document.querySelector<HTMLButtonElement>('#enter')!;
  const status = document.querySelector<HTMLParagraphElement>('#status')!;
  const xr = navigator.xr;

  if (!xr) {
    status.textContent = window.isSecureContext
      ? 'Den här webbläsaren saknar WebXR. Öppna sidan i Quests webbläsare.'
      : 'VR kräver HTTPS. Öppna sidan via en https-adress.';
    return;
  }
  if (!(await xr.isSessionSupported('immersive-vr').catch(() => false))) {
    status.textContent = 'Inget headset hittades. Prova här: dra uppåt över bilden och släpp för att putta.';
    return;
  }

  button.disabled = false;
  status.textContent = 'Ta upp kontrollerna och tryck på knappen.';

  button.addEventListener('click', async () => {
    button.disabled = true;
    onEnter(); // ljud får bara startas av ett klick
    try {
      const session = await xr.requestSession('immersive-vr', {
        requiredFeatures: ['local-floor'],
        optionalFeatures: ['layers'],
      });
      session.addEventListener('end', () => {
        button.disabled = false;
        status.textContent = 'Välkommen tillbaka. Tryck för att gå in igen.';
      });
      await renderer.xr.setSession(session);
      await setFrameRate(session);
    } catch (error) {
      button.disabled = false;
      status.textContent = `VR kunde inte starta: ${error instanceof Error ? error.message : error}`;
    }
  });
}

async function setFrameRate(session: XRSession): Promise<void> {
  if (!session.supportedFrameRates?.includes(TARGET_FRAME_RATE)) return;
  // Går det inte att byta behåller headsetet sin egen bildfrekvens.
  await session.updateTargetFrameRate(TARGET_FRAME_RATE).catch(() => {});
}
