/**
 * A handle on the running game for the screenshot tool and the console.
 */
export interface GardenHooks {
  ready: boolean;
  error: string | null;
  /** resolves after `frames` more frames have rendered */
  settle(frames: number): Promise<void>;
  stats: { frame: number; fps: number; triangles: number; calls: number };
}

declare global {
  interface Window {
    __garden: GardenHooks;
  }
}

export function installHooks(): GardenHooks {
  const hooks: GardenHooks = {
    ready: false,
    error: null,
    settle: () => Promise.resolve(),
    stats: { frame: 0, fps: 0, triangles: 0, calls: 0 },
  };
  window.__garden = hooks;
  window.addEventListener('error', (e) => (hooks.error ??= String(e.message)));
  window.addEventListener('unhandledrejection', (e) => (hooks.error ??= String(e.reason)));
  return hooks;
}
