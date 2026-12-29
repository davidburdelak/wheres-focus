import * as inPage from './in-page.js';
import { popupAround } from './popups.js';

const PRESSES_TO_CALL_IT_STUCK = 3;
const PRESSES_FOR_ELEMENTS_WITH_PARTS = 30;

/** Finds the focused element, going into iframes. Returns null when focus has left the page or was dropped. */
async function findFocus(page) {
  let frame = page.mainFrame();
  let found = null;
  const framePath = [];
  for (;;) {
    const handle = (await frame.evaluateHandle(inPage.findFocused)).asElement();
    if (!handle) return found;
    const info = await handle.evaluate(inPage.describe);
    const selector = [...framePath, await handle.evaluate(inPage.selectorOf)].join(' in ');
    found = { handle, frames: [...(found?.isFrame ? [...found.frames, found.handle] : [])], ...info, selector, isFrame: false };
    found.key = `${framePath.join('|')}#${info.id}`;
    const inner = await handle.contentFrame();
    if (!inner) return found;
    found.isFrame = true;
    framePath.push(selector);
    frame = inner;
  }
}

/** Finds an element that got focus from the last press but threw it away, for example with blur(). */
async function findLostFocus(page) {
  const handle = (await page.evaluateHandle(inPage.lastFocused)).asElement();
  if (!handle) return null;
  const info = await handle.evaluate(inPage.describe);
  const selector = await handle.evaluate(inPage.selectorOf);
  return { handle, frames: [], ...info, selector, isFrame: false, isLost: true, key: `#${info.id}` };
}

/** Puts focus back at the very start of the document. */
export async function resetFocus(page) {
  await page.evaluate(() => {
    document.activeElement?.blur();
    const { body } = document;
    const before = body.getAttribute('tabindex');
    body.setAttribute('tabindex', '-1');
    body.focus({ preventScroll: true });
    if (before === null) body.removeAttribute('tabindex');
    else body.setAttribute('tabindex', before);
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  });
}

/**
 * Presses a key until focus has been everywhere it goes.
 * `visit` runs on each new stop while the stop still has focus.
 */
export async function walk(page, { key = 'Tab', maxStops, visit }) {
  const stops = [];
  const visited = new Map();
  const visitedBeforeLeaving = new Set();
  let hasLeftPage = false;
  let pressesInPlace = 0;
  let revisited = new Set();
  let lastKey = null;

  const addStop = async (focus) => {
    const stop = { number: stops.length + 1, ...focus };
    visited.set(focus.key, stop);
    stops.push(stop);
    lastKey = focus.key;
    await visit(stop);
  };

  // An open dialog or a field with autofocus has focus before the first press.
  const initial = await findFocus(page);
  if (initial) await addStop(initial);

  while (stops.length < maxStops) {
    await page.evaluate(inPage.watchFocus);
    await page.keyboard.press(key);
    const focus = (await findFocus(page)) ?? (await findLostFocus(page));

    if (!focus) {
      if (hasLeftPage) return { stops, end: 'complete', trap: null };
      hasLeftPage = true;
      for (const key of visited.keys()) visitedBeforeLeaving.add(key);
      lastKey = null;
      revisited = new Set();
      continue;
    }

    if (!visited.has(focus.key)) {
      revisited = new Set();
      pressesInPlace = 0;
      await addStop(focus);
      continue;
    }

    if (visitedBeforeLeaving.has(focus.key)) return { stops, end: 'complete', trap: null };

    pressesInPlace = focus.key === lastKey ? pressesInPlace + 1 : 0;
    const allowed = focus.hasParts ? PRESSES_FOR_ELEMENTS_WITH_PARTS : PRESSES_TO_CALL_IT_STUCK;
    const isStuck = pressesInPlace >= allowed;
    const isCircling = focus.key !== lastKey && revisited.has(focus.key);
    lastKey = focus.key;
    revisited.add(focus.key);
    if (isStuck || isCircling) {
      const members = isStuck ? [visited.get(focus.key)] : [...revisited].map((member) => visited.get(member));
      // Before Escape, which may take it away. A guided tour can also send focus to one part of the page.
      let popup = await popupAround(page, members);
      for (const member of members) popup ??= await popupAround(page, [member]);
      return { stops, end: 'trapped', trap: { stops: members, popup, exit: await findExit(page, key, revisited) } };
    }
  }
  return { stops, end: 'limit', trap: null };
}

/** Tries the ways out that a keyboard user would try. */
async function findExit(page, key, inside) {
  const opposite = key === 'Tab' ? 'Shift+Tab' : 'Tab';
  const isOut = async () => {
    const focus = await findFocus(page);
    return !focus || !inside.has(focus.key);
  };
  const pressUntilOut = async (attempt) => {
    for (let press = 0; press <= inside.size; press++) {
      await page.keyboard.press(attempt);
      if (await isOut()) return true;
    }
    return false;
  };
  await page.keyboard.press('Escape');
  if ((await isOut()) || (await pressUntilOut(key))) return 'Escape';
  return (await pressUntilOut(opposite)) ? opposite : null;
}
