/**
 * Boots the game in a WebGPU-capable headless Chromium, waits for it to be
 * ready and saves a screenshot. Any unrecognised --flag is passed through as
 * a URL parameter. --page gallery.html shoots the plant gallery instead.
 * --load shots/late.json opens a save written by `tools/balance.ts --save`.
 *
 *   npx tsx tools/shoot.ts --out shots/walk.png --zoom walk --tod 0.4 --keys KeyW:2000
 */

import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { launchWebGPU } from './launch';

const BASE = process.env['GARDEN_URL'] ?? 'http://localhost:5180';

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (!a.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      out[a.slice(2)] = next;
      i++;
    } else out[a.slice(2)] = '1';
  }
  return out;
}

async function main(): Promise<void> {
  const { w = '1600', h = '900', out = `shots/shot-${Date.now()}.png`, settle = '30', keys, page: path = '', load, ...rest } = parseArgs(
    process.argv.slice(2),
  );
  const q = new URLSearchParams({ freeze: '1', title: '0', tutorial: '0', ...rest });
  const url = `${BASE}/${path}?${q.toString()}`;
  console.log(`[shoot] ${url} → ${out}`);

  const { browser } = await launchWebGPU();
  const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: 1 });
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') console.log(`[page:${m.type()}] ${m.text()}`);
  });
  page.on('pageerror', (e) => console.error('[pageerror]', e.message));

  if (load) {
    const key = `space-garden:${rest['seed'] ?? 1}`;
    await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [key, readFileSync(load, 'utf8')] as const);
  }
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__garden && (window.__garden.ready || window.__garden.error !== null), undefined, {
    timeout: 60000,
    polling: 100,
  });
  const error = await page.evaluate(() => window.__garden.error);
  if (error) throw new Error(`game reported an error: ${error}`);
  await page.evaluate(async (n) => window.__garden.settle(n), Number(settle));

  // --keys "KeyW:2000,move:800:450,Mouse0:100,wait:500" holds each key or
  // mouse button in turn for that many ms; move points the mouse at a pixel.
  // KeyA+KeyB holds keys together, and KeyW:500:hold doesn't let go, so the
  // screenshot catches what happens while a key is down
  for (const step of keys?.split(',') ?? []) {
    const [code = '', a = '500', b = '0'] = step.split(':');
    if (code === 'move') {
      await page.mouse.move(Number(a), Number(b));
      await page.waitForTimeout(50);
    } else if (code === 'wait') {
      await page.waitForTimeout(Number(a));
    } else if (code.startsWith('Mouse')) {
      const button = (['left', 'middle', 'right'] as const)[Number(code.slice(5))] ?? 'left';
      await page.mouse.down({ button });
      await page.waitForTimeout(Number(a));
      await page.mouse.up({ button });
    } else {
      const chord = code.split('+');
      for (const k of chord) await page.keyboard.down(k);
      await page.waitForTimeout(Number(a));
      if (b !== 'hold') for (const k of chord) await page.keyboard.up(k);
    }
  }

  mkdirSync(dirname(out), { recursive: true });
  await page.screenshot({ path: out });
  console.log(`[stats] ${await page.evaluate(() => JSON.stringify(window.__garden.stats))}`);
  await browser.close();
}

main().catch((e: unknown) => {
  console.error('[shoot] FAILED:', e instanceof Error ? e.message : e);
  process.exit(1);
});
