import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, list } from './helpers.js';

const EXPECTED = {
  'closed-menu': ['2.4.7 Menu one', '2.4.7 Menu two'],
  'covered-by-overlay': ['2.4.11 Under it'],
  'covered-frame': ['2.4.11 Pay'],
  'cookie-dialog': ['? 2.1.2 Consent'],
  csp: ['2.4.11 Under'],
  'edge-menu': ['2.4.7 Orders'],
  'empty-link': ['? 2.4.7 '],
  moving: ['? 2.4.7 Quiet'],
  'moving-closed-menu': ['2.4.7 Menu one', '2.4.7 Menu two'],
  'script-dialog-no-escape': ['? 2.1.2 Yes'],
  shadow: ['2.4.7 Inside'],
  transparent: ['2.4.7 Ghost'],
  'throws-focus-away': ['2.1.1 At once', '2.1.1 Field', '2.1.1 Later'],
  'trap-editor': ['2.1.2 Notes'],
  'trap-widget': ['2.1.2 Day'],
  'trap-with-exit': ['? 2.1.2 Code'],
  clean: [],
  'native-dialog': [],
  'partly-covered': [],
  'script-dialog': [],
  'slow-focus-style': [],
};

for (const [name, expected] of Object.entries(EXPECTED)) {
  test(`${name}: ${expected.join(', ') || 'no problems'}`, async () => {
    assert.deepEqual(list(await check(name, { tryFix: false, closePopups: false })), expected);
  });
}

test('a shop with a sticky header and a cookie bar is fixed by the suggested CSS', async () => {
  const { problems, fix } = await check('shop');
  const coveredBy = (selector) => problems.filter(({ cover }) => cover?.selector === selector).length;
  assert.equal(coveredBy('div.cookies'), 4);
  assert.equal(coveredBy('header'), 4);
  assert.deepEqual(problems.filter(({ rule }) => rule === 'invisible').map(({ name }) => name), ['Cart']);
  assert.equal(fix.before, 9);
  assert.equal(fix.after, 0);
});

test('a closed menu is fixed by making the whole menu inert', async () => {
  const { fix } = await check('closed-menu');
  assert.deepEqual([fix.css, fix.closedParts, fix.before, fix.after], ['', ['nav'], 2, 0]);
});

test('the page behind a dialog is checked once the dialog is closed', async () => {
  const held = await check('cookie-dialog', { closePopups: false });
  assert.equal(held.end, 'dialog');
  assert.ok(!held.stops.some(({ name }) => name === 'Behind'));
  const closed = await check('cookie-dialog', { click: ['text=Reject'] });
  assert.equal(closed.end, 'complete');
  assert.deepEqual(closed.stops.map(({ name }) => name), ['Behind', 'Contact']);
});

const POPUPS = {
  'script-dialog': [['Escape', null]],
  'native-dialog': [['Escape', null]],
  'cookie-dialog': [['Enter', 'Reject']],
  'popup-frame': [['Enter', 'Reject all']],
  'popup-mouse-only': [['click', 'No thanks']],
  'popup-no-button': [['removed', null]],
  'popup-no-focus': [['Enter', 'close']],
  'popup-shadow': [['Enter', 'Alle ablehnen']],
  'popups-in-a-row': [['Enter', 'Odrzuć'], ['Escape', null]],
};

for (const [name, expected] of Object.entries(POPUPS)) {
  test(`${name}: the popup is closed and the page behind it is checked`, async () => {
    const { popups, stops, end } = await check(name, { tryFix: false });
    assert.deepEqual(popups.map(({ closedWith, button }) => [closedWith, button]), expected);
    assert.equal(stops[0].name, 'Behind');
    assert.equal(end, 'complete');
  });
}

test('a problem behind a popup is found', async () => {
  const { problems } = await check('popup-no-focus', { tryFix: false });
  const found = problems.map(({ wcag, name, popup }) => [wcag, name, popup ?? null]);
  assert.deepEqual(found, [['2.4.11', 'Behind', '10% off'], ['2.4.11', 'Quiet', '10% off'], ['2.4.7', 'Quiet', null]]);
});

test('CSS that does not help is not suggested', async () => {
  const { fix } = await check('covered-by-overlay');
  assert.deepEqual([fix.css, fix.before, fix.after], ['', 1, 1]);
});

test('elements after a trap are still reached from the other side', async () => {
  const { problems } = await check('trap-editor', { tryFix: false });
  assert.deepEqual(problems[0].directions, ['Tab', 'Shift+Tab']);
});

test('the page is left as it was', async () => {
  const { chromium } = await import('playwright');
  const { checkPage } = await import('../src/index.js');
  const { pagePath } = await import('./helpers.js');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`file://${pagePath('shop')}`);
    const before = await page.content();
    await checkPage(page, { maxStops: 12 });
    assert.equal(await page.content(), before);
    assert.equal(await page.evaluate(() => document.adoptedStyleSheets.length), 0);
  } finally {
    await browser.close();
  }
});
