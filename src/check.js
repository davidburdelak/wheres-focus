import * as inPage from './in-page.js';
import { changesEveryTime, looksTheSame } from './pixels.js';
import { closePopup, describePopup, popupAround } from './popups.js';
import { resetFocus, walk } from './walk.js';

const FOCUS_RING = '{ outline: 2px solid #fff !important; box-shadow: 0 0 0 4px #000 !important; }';
/** With more elements than this, one rule for the whole page is easier to keep than a list. */
const MAX_LISTED_SELECTORS = 5;
/** Space, in px, for a focus ring between the element and the bar next to it. */
const ROOM_FOR_RING = 8;

const HIDE_IT_FROM_TAB =
  'If it is part of something closed, such as a menu, keep it out of the Tab order until it opens.';
const ADVICE = {
  'off screen': HIDE_IT_FROM_TAB,
  transparent: HIDE_IT_FROM_TAB,
  lost: 'Look for a script that calls blur() on it, often in onfocus, and remove it.',
  'no size': 'Check that its icon or picture has loaded. If it is meant to be hidden, keep it out of the Tab order.',
};

/** A cookie window, then a newsletter, then a chat. More than this is not worth waiting for. */
const MAX_POPUPS = 4;

const RULES = {
  hidden: { wcag: '2.4.11', title: 'Focus is completely covered' },
  invisible: { wcag: '2.4.7', title: 'Nothing shows where focus is' },
  lost: { wcag: '2.1.1', title: 'Focus is thrown away' },
  trap: { wcag: '2.1.2', title: 'Focus cannot get out' },
};

/** Checks the page as it is now. Only Tab, Shift+Tab and, inside a trap, Escape are pressed. */
export async function checkPage(page, { maxStops = 200, tryFix = true, closePopups = false, onProgress } = {}) {
  const popups = [];
  let mayPressButtons = true;
  let round = await runChecks(page, { maxStops, onProgress, isRetest: false });
  while (closePopups && round.popup && popups.length < MAX_POPUPS) {
    const closed = await closePopup(page, round.popup.handle, round.popup.stops, { mayPressButtons });
    if (closed) popups.push(summarizePopup(round, closed));
    else mayPressButtons = false; // The page was opened again, so the popup is back.
    await resetFocus(page);
    round = await runChecks(page, { maxStops, onProgress, isRetest: false });
  }
  const { heldBy, popup, ...before } = round;
  const fix = tryFix ? await findFix(page, before.problems, { maxStops, onProgress, heldBy }) : null;
  const isKnown = (problem) =>
    before.problems.some(({ rule, selector }) => rule === problem.rule && selector === problem.selector);
  await resetFocus(page);
  return {
    url: page.url(),
    title: await page.title(),
    viewport: page.viewportSize(),
    ...before,
    problems: [...popups.flatMap(({ problems }) => problems.filter((problem) => !isKnown(problem))), ...before.problems].sort(
      certainFirst,
    ),
    popups: popups.map(({ problems, ...rest }) => rest),
    fix,
  };
}

const certainFirst = (a, b) => Number(b.certain) - Number(a.certain);

function summarizePopup({ problems, popup }, { how, button = null }) {
  // Getting out with the keyboard answers the question of whether people can get out.
  const isProvenExit = how === 'Escape' || how === 'Enter';
  return {
    name: popup.name,
    selector: popup.selector,
    stops: popup.stops.length,
    closedWith: how,
    button,
    problems: problems
      .filter((problem) => !(isProvenExit && problem.rule === 'trap' && !problem.certain))
      // Of what is behind the popup, only the fact that focus goes there matters now. The rest is checked later.
      .filter((problem) => problem.rule === 'hidden' || popup.stops.some((stop) => problem.selector === stop.selector))
      .map((problem) => ({ ...problem, popup: popup.name })),
  };
}

/** Applies the changes to the open page, checks everything again and keeps only those that helped. */
async function findFix(page, problems, { maxStops, onProgress, heldBy }) {
  const rules = suggestRules(problems, page.viewportSize());
  const closedParts = findClosedParts(problems);
  if (!rules.length && !closedParts.length) return null;

  await applyChanges(page, rules, closedParts);
  const after = await runChecks(page, { maxStops, onProgress, isRetest: true, heldBy });
  await undoChanges(page, closedParts);

  const certain = problems.filter((problem) => problem.certain);
  const remaining = after.problems.filter((problem) => problem.certain);
  const isGone = ({ rule, selector }) =>
    !remaining.some((problem) => problem.rule === rule && problem.selector === selector);
  return {
    css: rules
      .filter(({ solves }) => certain.some((problem) => problem.rule === solves && !problem.closedPart && isGone(problem)))
      .map((rule) => rule.css)
      .join('\n'),
    closedParts: closedParts.filter((part) =>
      certain.filter((problem) => problem.closedPart === part).every(isGone),
    ),
    before: certain.length,
    after: remaining.length,
    remaining: remaining.map(({ rule, selector }) => ({ rule, selector })),
  };
}

function findClosedParts(problems) {
  const solvable = problems.filter((problem) => problem.certain && problem.isInPage && problem.closedPart);
  return [...new Set(solvable.map((problem) => problem.closedPart))];
}

async function applyChanges(page, rules, closedParts) {
  await page.evaluate(
    ({ css, selectors }) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      window[Symbol.for('wheres-focus.fix')] = sheet;
      document.adoptedStyleSheets.push(sheet);
      for (const selector of selectors) document.querySelector(selector).inert = true;
    },
    { css: rules.map((rule) => rule.css).join('\n'), selectors: closedParts },
  );
}

async function undoChanges(page, closedParts) {
  await page.evaluate((selectors) => {
    const sheet = window[Symbol.for('wheres-focus.fix')];
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet);
    for (const selector of selectors) document.querySelector(selector).inert = false;
  }, closedParts);
}

async function runChecks(page, { maxStops, onProgress, isRetest, heldBy = null }) {
  const problems = [];
  const report = (rule, stop, direction, details) => {
    const isSame = (problem) =>
      rule === 'trap' ? problem.members?.includes(stop.selector) : problem.selector === stop.selector;
    const known = problems.find((problem) => problem.rule === rule && isSame(problem));
    if (known) {
      if (!known.directions.includes(direction)) known.directions.push(direction);
      return;
    }
    problems.push({
      rule,
      ...RULES[rule],
      certain: true,
      name: stop.name,
      kind: stop.kind,
      selector: stop.selector,
      isInPage: stop.isInPage,
      directions: [direction],
      ...details,
    });
  };

  const visit = (direction) => async (stop) => {
    await stop.handle.evaluate(inPage.waitUntilStill);
    stop.place = await inspectPlace(stop);
    stop.box = await stop.handle.boundingBox();
    if (onProgress || (!isRetest && direction === 'Tab')) {
      stop.frame = await page.screenshot({ type: 'jpeg', quality: 60 });
    }
    stop.covered = !stop.isLost && Boolean(stop.place.cover) && (await isProvenHidden(page, stop.handle));
    if (stop.covered) {
      const { selector, ...cover } = stop.place.cover;
      report('hidden', stop, direction, {
        cover: { selector, ...cover },
        box: stop.box,
        frame: isRetest ? null : await photographUnderCover(page, stop.place.coverHandle),
        message: `${label(stop)} has focus, but ${selector} covers all of it.`,
      });
    }
    onProgress?.({
      step: direction,
      isRetest,
      number: stop.number,
      name: stop.name || `unnamed ${stop.kind}`,
      box: stop.box,
      frame: stop.frame,
      isCovered: stop.covered,
      found: problems.length,
    });
  };

  // On a fresh page the first Tab starts where the browser starts, so elements with autofocus stay focused.
  if (heldBy) await heldBy.focus();
  else if (isRetest) await resetFocus(page);
  const forward = await walk(page, { key: 'Tab', maxStops, visit: visit('Tab') });
  if (forward.trap) reportTrap(report, forward.trap, 'Tab');
  // Before the way back, which may press Escape and close it.
  const around = await popupAround(page, forward.stops);
  const popupAroundAll = around && (await around.handle.evaluate(inPage.hasPageBehind)) ? around : null;

  // People cannot get behind a dialog that keeps focus inside, so the way back has to start in it too.
  const isInDialog = Boolean(forward.trap?.popup && !forward.trap.exit);
  if (!isInDialog) await resetFocus(page);
  const backward = await walk(page, { key: 'Shift+Tab', maxStops, visit: visit('Shift+Tab') });
  if (backward.trap) reportTrap(report, backward.trap, 'Shift+Tab');

  const stops = [...forward.stops];
  for (const stop of backward.stops) if (!stops.some((known) => known.key === stop.key)) stops.push(stop);
  let coverInMiddle = null;
  for (const [index, stop] of stops.entries()) {
    onProgress?.({ step: 'compare', isRetest, number: index + 1, total: stops.length, found: problems.length });
    if (stop.isLost && !stop.isControl) continue;
    if (!stop.isLost && (stop.covered || stop.hasCaret || stop.isFrame || stop.isContainer)) continue;
    const verdict = stop.isLost ? { certain: true, cause: 'lost' } : await proveInvisible(page, stop, forward.stops[forward.stops.indexOf(stop) - 1]);
    coverInMiddle ??= verdict?.coveredBy ?? null;
    if (!verdict?.cause) continue;
    report(verdict.cause === 'lost' ? 'lost' : 'invisible', stop, forward.stops.includes(stop) ? 'Tab' : 'Shift+Tab', {
      certain: verdict.certain,
      cause: verdict.cause,
      advice: ADVICE[verdict.cause] ?? null,
      closedPart: verdict.closedPart ?? null,
      box: stop.box,
      frame: stop.frame ?? null,
      message: describeInvisible(stop, verdict),
    });
  }

  const popup = await findPopupInTheWay(page, { forward, popupAroundAll, stops, coverInMiddle });
  await resetFocus(page);
  const map = isRetest ? null : await photographPage(page, forward.stops);
  problems.sort(certainFirst);
  return {
    stops: forward.stops.map(({ number, name, kind, selector, box, frame }) => ({ number, name, kind, selector, box, frame })),
    end: isInDialog || popup?.isModal ? 'dialog' : forward.end,
    popup,
    heldBy: isInDialog ? forward.trap.stops[0].handle : null,
    problems,
    map,
  };
}

/** A popup that keeps people from using or seeing the page behind it. Small bars are left alone. */
async function findPopupInTheWay(page, { forward, popupAroundAll, stops, coverInMiddle }) {
  if (forward.trap?.popup) return { ...forward.trap.popup, stops: forward.trap.stops, isModal: true };
  if (popupAroundAll) return { ...popupAroundAll, stops: forward.stops, isModal: true };

  // It may have opened in the middle of the walk.
  const modal = (await page.evaluateHandle(inPage.findModal)).asElement();
  if (modal) return { ...(await describePopup(modal)), stops: await stopsInside(modal, stops), isModal: true };

  const covered = stops.find(({ place, covered }) => covered && (place.cover.isDialog || place.cover.isLarge));
  const cover = covered?.place.coverHandle ?? coverInMiddle;
  const popup = cover && (await popupAround(page, [{ handle: cover, frames: [] }]));
  return popup ? { ...popup, stops: await stopsInside(popup.handle, stops), isModal: false } : null;
}

async function stopsInside(popup, stops) {
  const inside = [];
  for (const stop of stops) {
    const outer = stop.frames[0] ?? stop.handle;
    if (await popup.evaluate((element, other) => element.contains(other), outer)) inside.push(stop);
  }
  return inside;
}

async function inspectPlace(stop) {
  const box = await stop.handle.boundingBox();
  for (const element of [stop.handle, ...stop.frames]) {
    const part = element === stop.handle || !box ? undefined : await toLocalArea(element, box);
    const result = await element.evaluateHandle(inPage.inspectPlace, part);
    const { onScreen, transparent } = await result.evaluate((value) => ({ ...value, cover: null }));
    const cover = (await result.getProperty('cover')).asElement();
    if (cover) {
      const selector = await cover.evaluate(inPage.selectorOf);
      return { onScreen, transparent, cover: { selector, ...(await cover.evaluate(inPage.describeCover)) }, coverHandle: cover };
    }
    if (!onScreen || transparent) return { onScreen, transparent, cover: null };
  }
  return { onScreen: true, transparent: false, cover: null };
}

/** Converts a box from page coordinates to those of the document that the frame is in. */
async function toLocalArea(frame, box) {
  const outer = await frame.boundingBox();
  const local = await frame.evaluate((element) => {
    const { left, top } = element.getBoundingClientRect();
    return { left, top };
  });
  const left = box.x - outer.x + local.left;
  const top = box.y - outer.y + local.top;
  return { left, top, right: left + box.width, bottom: top + box.height };
}

/**
 * Makes the element fully transparent. If the screen stays the same, no part of it was showing.
 * Something else on the screen can change in the same moment, so a difference has to repeat to count.
 */
async function isProvenHidden(page, handle) {
  const style = await handle.getAttribute('style');
  const setStyles = (styles) =>
    handle.evaluate((element, entries) => {
      for (const [name, value] of entries) element.style.setProperty(name, value, 'important');
    }, Object.entries(styles));
  for (let attempt = 0; attempt < 3; attempt++) {
    await setStyles({ transition: 'none', outline: 'none', 'box-shadow': 'none' });
    const shown = await page.screenshot({ animations: 'disabled' });
    await setStyles({ opacity: '0' });
    const removed = await page.screenshot({ animations: 'disabled' });
    await restoreStyle(handle, style);
    if (looksTheSame(shown, removed)) return true;
  }
  return false;
}

/** Fades the cover, so that people can see what is under it. */
async function photographUnderCover(page, cover) {
  const style = await cover.getAttribute('style');
  await cover.evaluate((element) => {
    element.style.setProperty('transition', 'none', 'important');
    element.style.setProperty('opacity', '0.3', 'important');
  });
  const image = await page.screenshot({ type: 'jpeg', quality: 60 });
  await restoreStyle(cover, style);
  return image;
}

function restoreStyle(handle, style) {
  return handle.evaluate((element, value) => {
    if (value === null) element.removeAttribute('style');
    else element.setAttribute('style', value);
  }, style);
}

/** Compares the screen with and without focus. Returns null when focus can be seen, and what is in the way when it cannot be checked. */
async function proveInvisible(page, { handle, isControl }, previous) {
  const focus = () => handle.evaluate((element) => element.focus({ focusVisible: true, preventScroll: true }));
  const blur = () => handle.evaluate((element) => element.blur());

  // In the middle of the screen, away from bars that would hide the focus ring too.
  const isAttached = await handle.evaluate((element) => {
    element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    return element.isConnected;
  });
  if (!isAttached) return null;
  await focus();
  await handle.evaluate(inPage.waitUntilStill);
  if (!(await handle.evaluate((element) => element.matches(':focus-visible')))) {
    return isControl && (await handle.evaluate(inPage.throwsFocusAway)) ? { certain: true, cause: 'lost' } : null;
  }
  const place = await handle.evaluateHandle(inPage.inspectPlace);
  const { onScreen, transparent } = await place.evaluate((value) => ({ ...value, cover: null }));
  const coveredBy = (await place.getProperty('cover')).asElement();
  if (coveredBy) return { coveredBy };

  // A closed menu next to the screen can leave a sliver of its focus ring on the edge. That is not a visible focus.
  const box = await handle.boundingBox();
  const hasSize = Boolean(box && box.width >= 1 && box.height >= 1);
  const ignore = !onScreen && hasSize ? grow(box, 12) : null;

  // Colors and rings that fade in are shown in their final state.
  const photograph = (area) => page.screenshot({ animations: 'disabled', ...(area && { clip: area }) });
  const changesNearby = async () => {
    const clip = cropToScreen(grow(await handle.boundingBox(), 8), page.viewportSize());
    if (!clip) return false;
    const focused = await photograph(clip);
    await blur();
    return !looksTheSame(focused, await photograph(clip));
  };
  if (onScreen && hasSize) {
    if (await changesNearby()) return null;
    // The same once more with a real key press, because a page can treat the two differently.
    if (previous && (await reachWithTab(page, previous.handle, handle)) && (await changesNearby())) return null;
    await focus();
  }
  // Nothing changed nearby. Focus may still show elsewhere, such as on a label or a card.
  const pairs = [];
  for (let round = 0; round < 3; round++) {
    await focus();
    const focused = await photograph();
    await blur();
    pairs.push([focused, await photograph()]);
    if (looksTheSame(...pairs[round], ignore)) break;
  }
  const isStill = looksTheSame(...pairs.at(-1), ignore);
  if (!isStill && changesEveryTime(pairs, ignore)) return null;

  const cause = !hasSize ? 'no size' : !onScreen ? 'off screen' : transparent ? 'transparent' : isStill ? 'no focus style' : 'moving page';
  // An icon font that did not load also leaves an empty link, so a person has to look at these.
  const certain = !['no size', 'moving page'].includes(cause);
  const isClosed = ['off screen', 'transparent'].includes(cause);
  const part = isClosed ? await handle.evaluateHandle(inPage.findClosedPart) : null;
  return { certain, cause, closedPart: part && (await part.evaluate(inPage.selectorOf)) };
}

async function reachWithTab(page, previous, handle) {
  try {
    await previous.focus();
    await page.keyboard.press('Tab');
    await handle.evaluate(inPage.waitUntilStill);
    return await handle.evaluate((element) => element.matches(':focus'));
  } catch {
    return false; // One of them is no longer on the page.
  }
}

const grow = ({ x, y, width, height }, by) => ({
  x: x - by,
  y: y - by,
  width: width + 2 * by,
  height: height + 2 * by,
});

/** Returns null when no part of the area is on the screen. */
function cropToScreen(area, screen) {
  const x = Math.max(0, area.x);
  const y = Math.max(0, area.y);
  const width = Math.min(screen.width, area.x + area.width) - x;
  const height = Math.min(screen.height, area.y + area.height) - y;
  return width >= 1 && height >= 1 ? { x, y, width, height } : null;
}

function reportTrap(report, { stops, popup, exit }, direction) {
  const inDialog = Boolean(popup);
  const [first] = stops;
  if (inDialog && exit === 'Escape') return;
  const where = stops.length === 1 ? label(first) : `${stops.length} elements, starting with ${label(first)}`;
  const advice = {
    Escape: 'Escape releases it. Check that the page tells people so.',
    Tab: 'Only Tab, the other direction, gets out.',
    'Shift+Tab': 'Only Shift+Tab, the other direction, gets out, so the rest of the page cannot be reached.',
  };
  report('trap', first, direction, {
    certain: !exit && !inDialog,
    exit,
    members: stops.map((stop) => stop.selector),
    box: first.box,
    frame: first.frame ?? null,
    message: `${direction} keeps focus on ${where}. ${
      exit
        ? advice[exit]
        : inDialog
          ? 'It is a dialog that Escape does not close. Check that one of its own buttons does.'
          : 'Tab, Shift+Tab and Escape do not get out.'
    }`,
  });
}

function describeInvisible(stop, { cause }) {
  if (cause === 'lost') return `${label(stop)} throws focus away as soon as it gets it, so it cannot be used with a keyboard.`;
  const reasons = {
    'off screen': 'it is outside the visible page',
    'no size': 'it takes up no space on the screen',
    transparent: 'it is fully transparent',
    'no focus style': 'the screen looks exactly the same with and without focus',
    'moving page': 'nothing changes near it. The page keeps moving, so check it by eye',
  };
  return `${label(stop)} has focus, but ${reasons[cause]}.`;
}

function label({ name, kind, selector }) {
  return name ? `“${name}” (${kind})` : `An unnamed ${kind} (${selector})`;
}

/** Only for problems that CSS in the page itself can solve, so not inside frames and shadow DOM. */
function suggestRules(problems, viewport) {
  const solvable = problems.filter((problem) => problem.certain && problem.isInPage);
  const rules = [];

  const bars = solvable
    .filter(({ cover }) => cover && !cover.isDialog && ['fixed', 'sticky'].includes(cover.position))
    .map(({ cover }) => cover);
  const isAtTop = (bar) => bar.top < bar.viewportHeight - bar.bottom;
  const top = Math.max(0, ...bars.filter(isAtTop).map((bar) => bar.bottom));
  const bottom = Math.max(0, ...bars.filter((bar) => !isAtTop(bar)).map((bar) => bar.viewportHeight - bar.top));
  if (bars.length && top + bottom < viewport.height * 0.8) {
    const padding = [
      top && `scroll-padding-top: ${Math.ceil(top + ROOM_FOR_RING)}px;`,
      bottom && `scroll-padding-bottom: ${Math.ceil(bottom + ROOM_FOR_RING)}px;`,
    ].filter(Boolean);
    rules.push({ solves: 'hidden', css: `html { ${padding.join(' ')} }` });
  }

  const withoutRing = solvable.filter((problem) => problem.cause === 'no focus style');
  if (withoutRing.length) {
    const selectors =
      withoutRing.length > MAX_LISTED_SELECTORS
        ? ':focus-visible'
        : withoutRing.map(({ selector }) => `${selector}:focus-visible`).join(', ');
    rules.push({ solves: 'invisible', css: `${selectors} ${FOCUS_RING}` });
  }
  return rules;
}

async function photographPage(page, stops) {
  const size = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    height: document.documentElement.scrollHeight,
  }));
  const height = Math.min(size.height, 12000);
  const points = [];
  for (const stop of stops) {
    const box = await stop.handle.boundingBox().catch(() => null);
    if (box && box.width && box.y < height) points.push({ number: stop.number, ...box });
  }
  const clip = { x: 0, y: 0, width: size.width, height };
  return { ...clip, points, image: await page.screenshot({ fullPage: true, clip, type: 'jpeg', quality: 60 }) };
}
