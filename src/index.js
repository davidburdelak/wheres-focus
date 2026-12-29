import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { checkPage } from './check.js';

export { checkPage } from './check.js';
export { createReport } from './report.js';

/** Opens a page in Chromium and checks it. Accepts an address, with or without https://, or a local file. */
export async function checkUrl(
  target,
  { viewport = { width: 1280, height: 800 }, wait = 1500, click = [], signal, ...options } = {},
) {
  const url = toUrl(target);
  const browser = await launch();
  signal?.addEventListener('abort', () => browser.close());
  try {
    signal?.throwIfAborted();
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const notLoaded = watchFailedFiles(page);
    const response = await page.goto(url, { waitUntil: 'load' });
    if (response && response.status() >= 400) throw new Error(`${url} answered with status ${response.status()}`);
    await page.waitForTimeout(wait);
    for (const selector of click) await page.click(selector, { timeout: 5000 });
    if (click.length) await page.waitForTimeout(500);
    return { ...(await checkPage(page, { closePopups: true, ...options })), notLoaded: [...notLoaded], clicked: click, browser: `Chromium ${browser.version()}` };
  } finally {
    await browser.close();
  }
}

function toUrl(target) {
  if (/^(https?|file):/.test(target)) return target;
  if (existsSync(target)) return pathToFileURL(resolve(target)).href;
  return /^(localhost|127\.)/.test(target) ? `http://${target}` : `https://${target}`;
}

/** Missing styles, scripts and fonts change how a page looks, so the reader has to know about them. */
function watchFailedFiles(page) {
  const urls = new Set();
  const matters = (request) => ['stylesheet', 'script', 'font'].includes(request.resourceType());
  page.on('requestfailed', (request) => matters(request) && urls.add(request.url()));
  page.on('response', (response) => response.status() >= 400 && matters(response.request()) && urls.add(response.url()));
  return urls;
}

/** Uses the browser that Playwright installed, or the Chrome that is already on the computer. */
async function launch() {
  try {
    return await chromium.launch();
  } catch (error) {
    if (!error.message.includes("Executable doesn't exist")) throw error;
    return chromium.launch({ channel: 'chrome' }).catch(() => {
      throw new Error('No browser found. Install Chrome or run: npx playwright install chromium');
    });
  }
}
