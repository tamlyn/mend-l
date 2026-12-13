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

/** the hooks, as seen by the page that renders the frames */
export interface PageHooks extends GardenHooks {
  /** counts a rendered frame and resolves any `settle` it completes */
  endFrame(): void;
}

export function installHooks(): PageHooks {
  const waiters: { frame: number; resolve: () => void }[] = [];
  const hooks: PageHooks = {
    ready: false,
    error: null,
    settle: (frames) => new Promise((resolve) => waiters.push({ frame: hooks.stats.frame + frames, resolve })),
    stats: { frame: 0, fps: 0, triangles: 0, calls: 0 },
    endFrame() {
      const frame = ++hooks.stats.frame;
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (frame >= waiters[i]!.frame) waiters.splice(i, 1)[0]!.resolve();
      }
    },
  };
  window.__garden = hooks;
  window.addEventListener('error', (e) => (hooks.error ??= String(e.message)));
  window.addEventListener('unhandledrejection', (e) => (hooks.error ??= String(e.reason)));
  return hooks;
}
