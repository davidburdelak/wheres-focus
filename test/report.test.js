import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { checkUrl, createReport } from '../src/index.js';
import { check, list, pagePath } from './helpers.js';

const cli = fileURLToPath(new URL('../bin/wheres-focus.js', import.meta.url));
const run = (...args) =>
  new Promise((resolve) => {
    execFile(process.execPath, [cli, ...args], (error, stdout, stderr) => resolve({ code: error?.code ?? 0, stdout, stderr }));
  });

test('the report passes its own check and axe-core', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'wheres-focus-')), 'report.html');
  await writeFile(file, createReport(await check('trap-widget')));
  const url = pathToFileURL(file).href;
  assert.deepEqual(list(await checkUrl(url, { wait: 100 })), []);

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(url);
    await page.addScriptTag({ path: createRequire(import.meta.url).resolve('axe-core') });
    const { violations } = await page.evaluate(() => window.axe.run());
    assert.deepEqual(violations.map(({ id }) => id), []);
    await page.getByRole('button', { name: 'Next' }).click();
    assert.equal(await page.locator('output').textContent(), '2 of 3');
  } finally {
    await browser.close();
  }
});

test('text from the page is escaped in the report', async () => {
  const result = await check('shadow', { tryFix: false });
  result.title = '<script>alert(1)</script>';
  result.problems[0].name = '<img src=x onerror=alert(1)>';
  const html = createReport(result);
  assert.ok(!html.includes('<script>alert(1)'));
  assert.ok(!html.includes('<img src=x'));
});

test('exit codes and output of the command', async () => {
  const output = join(await mkdtemp(join(tmpdir(), 'wheres-focus-')), 'out.html');
  const clean = await run(pagePath('partly-covered'), '--wait', '0', '-o', output);
  assert.equal(clean.code, 0);
  assert.match(clean.stdout, /No problems found/);
  assert.match(await readFile(output, 'utf8'), /No keyboard problems found here/);

  const failing = await run(pagePath('transparent'), '--wait', '0', '--json');
  assert.equal(failing.code, 1);
  assert.equal(JSON.parse(failing.stdout).problems[0].wcag, '2.4.7');

  assert.equal((await run(pagePath('moving'), '--wait', '0', '-o', output)).code, 0);
  assert.equal((await run('http://127.0.0.1:9/')).code, 2);
  assert.equal((await run('--viewport', 'wide', pagePath('clean'))).code, 2);
  assert.equal((await run('one.html', 'two.html')).code, 2);
});

test('--click runs before the check and --zoom uses a small window', async () => {
  const clicked = await run(pagePath('shop'), '--click', 'text=Accept', '--max-stops', '3', '--wait', '0', '--no-fix', '--json');
  assert.equal(JSON.parse(clicked.stdout).stops.length, 3);
  const zoomed = await run(pagePath('partly-covered'), '--zoom', '--wait', '0', '--json');
  assert.deepEqual(JSON.parse(zoomed.stdout).viewport, { width: 320, height: 256 });
});
