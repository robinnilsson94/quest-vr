import type { WebXRManager } from 'three';

const KEY = 'quest-vr-bildsteg';
/** Under denna andel av målet räknas en sekund som långsam. */
const ENOUGH = 0.92;
/** Sekunder i rad under gränsen innan nästa steg tas. */
const PATIENCE = 3;

interface Step {
  /** Bilder per sekund som headsetet ombeds köra. */
  rate: number;
  /** 0 = lika skarpt överallt, 1 = grövst i ytterkanten. */
  foveation: number;
  /** Andel av bildytan som ritas. Kan ändras medan man spelar. */
  viewport: number;
}
/** De extra bilderna offras först, sedan ytterkanten där man sällan tittar, sist hela bildens skärpa. */
export const STEPS: readonly Step[] = [
  { rate: 90, foveation: 0.5, viewport: 1 },
  { rate: 72, foveation: 0.5, viewport: 1 },
  { rate: 72, foveation: 1, viewport: 1 },
  { rate: 72, foveation: 1, viewport: 0.85 },
  { rate: 72, foveation: 1, viewport: 0.72 },
];

/**
 * Bildytans storlek i förhållande till webbläsarens förval, som ligger klart under vad Quest 3:s skärm kan visa.
 * Quest 3S har lägre upplösning på skärmen och får nöja sig med förvalet.
 */
export const bufferScale = (userAgent: string): number => (/Quest 3(?!S)/.test(userAgent) ? 1.2 : 1);

/** Quest 2 och äldre stannar på 72 bilder per sekund. */
const firstStep = (userAgent: string): number => (/Quest 3/.test(userAgent) ? 0 : 1);

/** Börjar så skarpt och snabbt headsetet klarar och växlar ned när bildfrekvensen sviktar. Minns steget till nästa gång. */
export class Sharpness {
  private step: number;
  private slow = 0;
  private session: XRSession | null = null;

  constructor(private readonly xr: WebXRManager, private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null) {
    const saved = Math.trunc(Number(storage?.getItem(KEY) ?? 0)) || 0;
    // Ett steg skarpare än sist: det som gick trögt kan ha varit tillfälligt.
    this.step = Math.min(STEPS.length - 1, Math.max(firstStep(navigator.userAgent), saved - 1));
    xr.setFramebufferScaleFactor(bufferScale(navigator.userAgent));
    xr.setFoveation(this.current.foveation);
  }

  get current(): Step {
    return STEPS[this.step]!;
  }

  /** Anropas en gång i sekunden under en session. */
  measured(fps: number): void {
    this.slow = fps < this.current.rate * ENOUGH ? this.slow + 1 : 0;
    if (this.slow < PATIENCE || this.step === STEPS.length - 1) return;
    this.slow = 0;
    this.step++;
    this.xr.setFoveation(this.current.foveation);
    this.requestRate();
    try {
      this.storage?.setItem(KEY, String(this.step));
    } catch { /* privat läge: då minns vi bara den här gången */ }
  }

  /** Anropas varje bildruta; gäller från nästa. */
  apply(): void {
    const { viewport } = this.current;
    if (viewport === 1) return;
    const space = this.xr.getReferenceSpace();
    const pose = space && this.xr.getFrame()?.getViewerPose(space);
    if (!pose) return;
    for (const view of pose.views) view.requestViewportScale?.(viewport);
  }

  /** En ny session börjar mätningen från noll. */
  begin(session: XRSession): void {
    this.session = session;
    this.slow = 0;
    this.xr.setFoveation(this.current.foveation);
    this.requestRate();
  }

  private requestRate(): void {
    const { session } = this;
    const { rate } = this.current;
    if (!session?.supportedFrameRates?.includes(rate) || session.frameRate === rate) return;
    // Går det inte att byta behåller headsetet sin egen bildfrekvens.
    void session.updateTargetFrameRate(rate).catch(() => {});
  }
}

export function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
