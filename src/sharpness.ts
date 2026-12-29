import type { WebXRManager } from 'three';

const KEY = 'quest-vr-skarpa';
/** Sekunder i rad under gränsen innan nästa steg tas. */
const PATIENCE = 3;

interface Step {
  /** 0 = lika skarpt överallt, 1 = grövst i ytterkanten. */
  foveation: number;
  /** Andel av bildytan som ritas. Kan ändras medan man spelar. */
  viewport: number;
}
/** Ytterkanten offras först; där tittar man sällan. Sedan minskas hela bilden. */
export const STEPS: readonly Step[] = [
  { foveation: 0.5, viewport: 1 },
  { foveation: 1, viewport: 1 },
  { foveation: 1, viewport: 0.85 },
  { foveation: 1, viewport: 0.72 },
];

/**
 * Bildytans storlek i förhållande till webbläsarens förval, som ligger klart under vad Quest 3:s skärm kan visa.
 * Quest 3S har lägre upplösning på skärmen och får nöja sig med förvalet.
 */
export const bufferScale = (userAgent: string): number => (/Quest 3(?!S)/.test(userAgent) ? 1.2 : 1);

/** Börjar så skarpt headsetet klarar och växlar ned när bildfrekvensen sviktar. Minns steget till nästa gång. */
export class Sharpness {
  private step: number;
  private slow = 0;

  constructor(private readonly xr: WebXRManager, private readonly minFps: number, private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null) {
    const saved = Math.trunc(Number(storage?.getItem(KEY) ?? 0)) || 0;
    // Ett steg skarpare än sist: det som gick trögt kan ha varit tillfälligt.
    this.step = Math.min(STEPS.length - 1, Math.max(0, saved - 1));
    xr.setFramebufferScaleFactor(bufferScale(navigator.userAgent));
    xr.setFoveation(this.current.foveation);
  }

  get current(): Step {
    return STEPS[this.step]!;
  }

  /** Anropas en gång i sekunden under en session. */
  measured(fps: number): void {
    this.slow = fps < this.minFps ? this.slow + 1 : 0;
    if (this.slow < PATIENCE || this.step === STEPS.length - 1) return;
    this.slow = 0;
    this.step++;
    this.xr.setFoveation(this.current.foveation);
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

  /** En ny session ska börja mätningen från noll. */
  restart(): void {
    this.slow = 0;
    this.xr.setFoveation(this.current.foveation);
  }
}

export function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
