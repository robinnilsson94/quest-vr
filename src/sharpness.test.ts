import type { WebXRManager } from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bufferScale, Sharpness, STEPS } from './sharpness';

const QUEST3 = 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) OculusBrowser/40';

describe('skärpa', () => {
  beforeEach(() => vi.stubGlobal('navigator', { userAgent: QUEST3 }));
  const setup = (saved: string | null = null) => {
    const store = new Map(saved === null ? [] : [['quest-vr-bildsteg', saved]]);
    const request = vi.fn();
    const xr = {
      setFramebufferScaleFactor: vi.fn(), setFoveation: vi.fn(), getReferenceSpace: () => ({}),
      getFrame: () => ({ getViewerPose: () => ({ views: [{ requestViewportScale: request }, {}] }) }),
    };
    const sharp = new Sharpness(xr as unknown as WebXRManager, { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) });
    return { sharp, xr, request, store };
  };

  it('ger bara Quest 3 större bildyta', () => {
    expect(bufferScale(QUEST3)).toBe(1.2);
    expect(bufferScale('X11; Linux x86_64; Quest 3S')).toBe(1);
    expect(bufferScale('X11; Linux x86_64; Quest 2')).toBe(1);
  });

  it('ber om 90 bilder per sekund på Quest 3 och går till 72 om det inte räcker', () => {
    const { sharp } = setup();
    const updateTargetFrameRate = vi.fn(() => Promise.resolve());
    sharp.begin({ supportedFrameRates: new Float32Array([72, 80, 90, 120]), frameRate: 72, updateTargetFrameRate } as unknown as XRSession);
    expect(updateTargetFrameRate).toHaveBeenLastCalledWith(90);
    for (let i = 0; i < 5; i++) sharp.measured(88);
    expect(sharp.current).toBe(STEPS[0]);
    for (let i = 0; i < 3; i++) sharp.measured(75);
    expect(sharp.current).toBe(STEPS[1]);
    for (let i = 0; i < 5; i++) sharp.measured(72);
    expect(sharp.current).toBe(STEPS[1]);
  });

  it('håller Quest 2 på 72', () => {
    vi.stubGlobal('navigator', { userAgent: 'X11; Linux x86_64; Quest 2' });
    expect(setup().sharp.current.rate).toBe(72);
  });

  it('växlar ned först efter tre långsamma sekunder i rad', () => {
    const { sharp, request, store } = setup();
    for (const fps of [50, 50, 90, 50, 50]) sharp.measured(fps);
    expect(sharp.current).toBe(STEPS[0]);
    sharp.measured(50);
    expect(sharp.current).toBe(STEPS[1]);
    sharp.apply();
    expect(request).not.toHaveBeenCalled();
    for (let i = 0; i < 6; i++) sharp.measured(50);
    sharp.apply();
    expect(request).toHaveBeenCalledWith(0.85);
    expect(store.get('quest-vr-bildsteg')).toBe('3');
  });

  it('stannar på sista steget och provar ett steg skarpare nästa gång', () => {
    const { sharp } = setup('99');
    expect(sharp.current).toBe(STEPS[STEPS.length - 1]);
    for (let i = 0; i < 30; i++) sharp.measured(20);
    expect(sharp.current).toBe(STEPS[STEPS.length - 1]);
    expect(setup('2').sharp.current).toBe(STEPS[1]);
    expect(setup('skräp').sharp.current).toBe(STEPS[0]);
  });
});
