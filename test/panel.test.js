import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { request } from 'node:http';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { checkUrl } from '../src/index.js';
import { startPanel } from '../src/panel.js';
import { list, pagePath } from './helpers.js';

let panel;
let browser;
before(async () => {
  panel = await startPanel();
  browser = await chromium.launch();
});
after(async () => {
  await browser.close();
  panel.close();
});

const send = (method, path, headers) =>
  new Promise((resolve) => {
    request(panel.url + path, { method, headers }, (response) => resolve(response.resume().statusCode)).end('{}');
  });

test('a check in the panel ends with the report', async () => {
  const page = await browser.newPage();
  await page.goto(panel.url);
  // Each element stays in the list for a moment only, so they are collected as they appear.
  await page.evaluate(() => {
    window.reached = [];
    new MutationObserver((records) => {
      for (const { addedNodes } of records) for (const { textContent } of addedNodes) window.reached.push(textContent);
    }).observe(document.querySelector('ol'), { childList: true });
  });
  await page.getByLabel('Address of the page').fill(pagePath('closed-menu'));
  await page.getByRole('button', { name: 'Check' }).click();
  await page.getByRole('heading', { name: 'Done' }).waitFor();
  const reached = await page.evaluate(() => window.reached);
  assert.deepEqual(reached.slice(0, 4), ['1 Home', '2 Menu one', '3 Menu two', '4 Buy']);
  await page.frameLocator('iframe').getByRole('heading', { name: 'Keyboard users get lost in 2 places' }).waitFor();
  await page.close();
});

test('a popup in front of the page is closed without asking', async () => {
  const page = await browser.newPage();
  await page.goto(panel.url);
  await page.getByLabel('Address of the page').fill(pagePath('cookie-dialog'));
  await page.getByRole('button', { name: 'Check' }).click();
  await page.getByRole('heading', { name: 'Done' }).waitFor();
  await page.frameLocator('iframe').getByRole('heading', { name: 'No keyboard problems found here' }).waitFor();
  await page.frameLocator('iframe').getByText('closed with the keyboard, using “Reject”').waitFor();
  await page.close();
});

test('a check can be stopped and a wrong address is explained', async () => {
  const page = await browser.newPage();
  await page.goto(panel.url);
  await page.getByLabel('Address of the page').fill(pagePath('shop'));
  await page.getByRole('button', { name: 'Check' }).click();
  await page.getByText('1 Beans').waitFor();
  await page.getByRole('button', { name: 'Stop' }).click();
  await page.getByRole('heading', { name: 'Stopped' }).waitFor();

  await page.getByLabel('Address of the page').fill('http://127.0.0.1:9/');
  await page.getByRole('button', { name: 'Check' }).click();
  await page.getByRole('heading', { name: 'The page could not be checked' }).waitFor();
  await page.close();
});

test('other websites cannot use the panel', async () => {
  assert.equal(await send('GET', '/', { host: 'evil.example' }), 403);
  assert.equal(await send('POST', '/check', { 'content-type': 'text/plain' }), 404);
  assert.equal(await send('OPTIONS', '/check', { origin: 'https://evil.example' }), 404);
});

test('the panel passes its own check and axe-core', async () => {
  assert.deepEqual(list(await checkUrl(panel.url, { wait: 100 })), []);
  const page = await browser.newPage();
  await page.goto(panel.url);
  await page.addScriptTag({ path: createRequire(import.meta.url).resolve('axe-core') });
  const { violations } = await page.evaluate(() => window.axe.run());
  assert.deepEqual(violations.map(({ id }) => id), []);
  await page.close();
});
