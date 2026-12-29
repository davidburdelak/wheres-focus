// These functions are serialized and run inside the page, so each one has to be self-contained.

/** The focused element of this document, looking through open shadow roots. */
export function findFocused() {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active === document.body || active === document.documentElement ? null : active;
}

/** Notes which element gets focus, so that one that throws it away at once can still be found. */
export function watchFocus() {
  const key = Symbol.for('wheres-focus.focused');
  if (!(key in window)) {
    addEventListener('focus', (event) => {
      const [target] = event.composedPath();
      if (target instanceof Element) window[key] = target;
    }, true);
  }
  window[key] = null;
}

export function lastFocused() {
  const element = window[Symbol.for('wheres-focus.focused')];
  return element?.isConnected && element.checkVisibility() ? element : null;
}

/** True when the element takes focus and then drops it without passing it on. */
export async function throwsFocusAway(element) {
  let gotFocus = false;
  element.addEventListener('focus', () => { gotFocus = true; }, { once: true });
  element.focus();
  for (let frame = 0; frame < 3; frame++) await new Promise((resolve) => requestAnimationFrame(resolve));
  return gotFocus && element.checkVisibility() && [null, document.body].includes(document.activeElement);
}

export function nameOfPopup(popup) {
  const label = popup.getAttribute('aria-label') ?? document.getElementById(popup.getAttribute('aria-labelledby'))?.textContent;
  const text = label ?? popup.querySelector('h1, h2, h3, h4')?.textContent ?? popup.innerText ?? '';
  return text.replace(/\s+/g, ' ').trim().slice(0, 60);
}

export function describe(element) {
  const ids = (window[Symbol.for('wheres-focus.ids')] ??= { next: 0, map: new WeakMap() });
  if (!ids.map.has(element)) ids.map.set(element, ids.next++);

  const clean = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
  const root = element.getRootNode();
  const labelledBy = (element.getAttribute('aria-labelledby') ?? '')
    .split(/\s+/)
    .map((id) => (id ? root.getElementById(id)?.textContent : ''))
    .join(' ');
  const name =
    clean(labelledBy) ||
    clean(element.getAttribute('aria-label')) ||
    clean([...(element.labels ?? [])].map((label) => label.textContent).join(' ')) ||
    clean(element.innerText) ||
    clean(element.querySelector('img[alt]')?.alt) ||
    clean(element.getAttribute('title') ?? element.getAttribute('placeholder'));

  const textInputs = ['text', 'search', 'email', 'url', 'tel', 'password', 'number'];
  const partInputs = ['date', 'time', 'datetime-local', 'month', 'week'];
  const kinds = { a: 'link', select: 'list', textarea: 'text field', summary: 'disclosure', iframe: 'frame' };
  const isTextInput = element.localName === 'input' && textInputs.includes(element.type);

  return {
    id: ids.map.get(element),
    name: name.length > 60 ? `${name.slice(0, 59)}…` : name,
    kind:
      element.getAttribute('role') ??
      (isTextInput ? 'text field' : element.localName === 'input' ? element.type : (kinds[element.localName] ?? element.localName)),
    isControl: element.matches('a[href], button, input, select, textarea, summary'),
    // Scripts focus containers such as a dialog, but nobody can press or type in them.
    isContainer: element.tabIndex < 0 && !element.matches('a[href], button, input, select, textarea, summary'),
    // The blinking caret shows where focus is.
    hasCaret: isTextInput || element.localName === 'textarea' || element.isContentEditable,
    // One stop here can take several Tab presses.
    hasParts:
      ['audio', 'video', 'iframe', 'object', 'embed'].includes(element.localName) ||
      (element.localName === 'input' && partInputs.includes(element.type)) ||
      (element.localName.includes('-') && !element.shadowRoot),
    isInPage: window === window.top && root === document,
  };
}

/** A short selector that matches only this element in its document or shadow root. */
export function selectorOf(element) {
  const root = element.getRootNode();
  const matchesOne = (selector) => root.querySelectorAll(selector).length === 1;
  const path = [];
  for (let node = element; node; node = node.parentElement) {
    const tag = CSS.escape(node.localName);
    const options = [
      node.id && `#${CSS.escape(node.id)}`,
      ...[...node.classList].map((name) => `${tag}.${CSS.escape(name)}`),
      node.hasAttribute('href') && `${tag}[href=${JSON.stringify(node.getAttribute('href'))}]`,
      node.hasAttribute('name') && `${tag}[name=${JSON.stringify(node.getAttribute('name'))}]`,
      tag,
    ].filter((option) => option && option.length < 80);
    const twins = [...(node.parentElement?.children ?? [])].filter((child) => child.localName === node.localName);
    const step = options.find((option) => matchesOne([option, ...path].join(' > ')));
    if (step) return [step, ...path].join(' > ');
    path.unshift(twins.length > 1 ? `${tag}:nth-of-type(${twins.indexOf(node) + 1})` : tag);
  }
  return path.join(' > ');
}

/** Resolves once the element has stopped moving, so smooth scrolling and sliding menus can finish. */
export async function waitUntilStill(element) {
  const position = () => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return [x, y, width, height].join();
  };
  const deadline = performance.now() + 1500;
  let last = position();
  let stillFrames = 0;
  while (stillFrames < 4 && performance.now() < deadline) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const now = position();
    stillFrames = now === last ? stillFrames + 1 : 0;
    last = now;
  }
}

/**
 * Says whether the element is on screen at all, and if so whether something lies on top of all of it.
 * For an iframe, `part` is the area to look at instead of the whole frame.
 */
export async function inspectPlace(element, part) {
  const entry = await new Promise((resolve) => {
    const observer = new IntersectionObserver(([first]) => {
      observer.disconnect();
      resolve(first);
    });
    observer.observe(element);
  });
  const visible = entry.intersectionRect;
  const left = Math.max(visible.left, part?.left ?? -Infinity);
  const top = Math.max(visible.top, part?.top ?? -Infinity);
  const right = Math.min(visible.right, part?.right ?? Infinity);
  const bottom = Math.min(visible.bottom, part?.bottom ?? Infinity);
  const area = { left, top, width: right - left, height: bottom - top };
  if (area.width < 1 || area.height < 1) return { onScreen: false, transparent: false, cover: null };

  const parentOf = (node) => node.assignedSlot ?? node.parentElement ?? node.getRootNode().host ?? null;
  let opacity = 1;
  for (let node = element; node; node = parentOf(node)) opacity *= Number(getComputedStyle(node).opacity);
  if (opacity < 0.05) return { onScreen: true, transparent: true, cover: null };

  const contains = (outer, inner) => {
    for (let node = inner; node; node = parentOf(node)) if (node === outer) return true;
    return false;
  };
  const isSeen = (node) => Number(getComputedStyle(node).opacity) >= 0.05;
  const topmostAt = (x, y) => {
    let hit = document.elementsFromPoint(x, y).find(isSeen);
    while (hit?.shadowRoot) {
      const inner = hit.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === hit) break;
      hit = inner;
    }
    return hit;
  };

  // An overlay that lets clicks through still hides what is under it.
  const clickable = new CSSStyleSheet();
  clickable.replaceSync('* { pointer-events: auto !important }');
  document.adoptedStyleSheets.push(clickable);
  const hits = [];
  const steps = 8;
  for (let row = 0; row <= steps; row++) {
    for (let column = 0; column <= steps; column++) {
      hits.push(
        topmostAt(
          area.left + 0.5 + ((area.width - 1) * column) / steps,
          area.top + 0.5 + ((area.height - 1) * row) / steps,
        ),
      );
    }
  }
  document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== clickable);
  if (hits.some((hit) => !hit || contains(element, hit) || contains(hit, element))) {
    return { onScreen: true, transparent: false, cover: null };
  }

  // Name the whole banner, not the paragraph inside it that happened to be hit.
  let cover = hits[Math.floor(hits.length / 2)];
  let pinned = null;
  for (let node = cover; node && !contains(node, element); node = parentOf(node)) {
    cover = node;
    if (['fixed', 'sticky'].includes(getComputedStyle(node).position)) pinned = node;
  }
  return { onScreen: true, transparent: false, cover: pinned ?? cover };
}

export function describeCover(cover) {
  const { top, bottom, left, right } = cover.getBoundingClientRect();
  const position = getComputedStyle(cover).position;
  return {
    position,
    isLarge: position === 'fixed' && (right - left) * (bottom - top) > (innerWidth * innerHeight) / 2,
    isDialog: cover.matches('dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]'),
    top,
    bottom,
    left,
    right,
    viewportHeight: innerHeight,
  };
}

/** The largest part around the element that is off screen or transparent as a whole, such as a closed menu. */
export async function findClosedPart(element) {
  const isHidden = (node) =>
    new Promise((resolve) => {
      const observer = new IntersectionObserver(([{ intersectionRect: { width, height } }]) => {
        observer.disconnect();
        resolve(width < 1 || height < 1 || Number(getComputedStyle(node).opacity) < 0.05);
      });
      observer.observe(node);
    });
  let part = element;
  while (part.parentElement !== document.body && (await isHidden(part.parentElement))) part = part.parentElement;
  return part;
}

/** The popup that holds all the elements. Many have no dialog role, so anything fixed that is not a header counts too. */
export function findPopup(elements) {
  const parentOf = (node) => node.assignedSlot ?? node.parentElement ?? node.getRootNode().host ?? null;
  const ancestorsOf = (element) => {
    const path = [];
    for (let node = element; node && node !== document.body; node = parentOf(node)) path.push(node);
    return path;
  };
  const isDialog = (node) => node.matches('dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]');
  const isFixed = (node) =>
    getComputedStyle(node).position === 'fixed' &&
    node.offsetWidth > 0 &&
    node.offsetHeight > 0 &&
    !node.matches('header, nav, [role="banner"], [role="navigation"]') &&
    !node.querySelector('header, nav, main');
  const [first, ...others] = elements.map(ancestorsOf);
  const shared = first.filter((node) => others.every((path) => path.includes(node)));
  return shared.findLast(isDialog) ?? shared.findLast(isFixed) ?? null;
}

/** An open dialog that makes the rest of the page unavailable. */
export function findModal() {
  const isOpen = (element) => element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  return [...document.querySelectorAll('dialog:modal, [aria-modal="true"]')].findLast(isOpen) ?? null;
}

/** True when there is something to use outside the popup. */
export function hasPageBehind(popup) {
  return [...document.querySelectorAll('a[href], button, input, select, textarea, summary')].some(
    (element) => !popup.contains(element) && element.checkVisibility({ visibilityProperty: true }),
  );
}

export function isGone(element) {
  if (!element.isConnected || !element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return true;
  const { top, left, right, bottom, width, height } = element.getBoundingClientRect();
  return width < 1 || height < 1 || bottom <= 0 || right <= 0 || top >= innerHeight || left >= innerWidth;
}

/** Buttons in the popup, also in open shadow roots. */
export function findButtons(popup) {
  const buttons = [];
  const search = (root) => {
    for (const element of root.querySelectorAll('*')) {
      if (element.matches('button, a, summary, [role="button"], input[type="button"], input[type="submit"]')) buttons.push(element);
      if (element.shadowRoot) search(element.shadowRoot);
    }
  };
  if (popup.shadowRoot) search(popup.shadowRoot);
  search(popup);
  return buttons.filter((button) => button.checkVisibility({ visibilityProperty: true }));
}

/** `role` is null for something that is not a plain button, such as a tab or a link to another page. */
export function describeButton(element) {
  const clean = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
  const href = element.getAttribute('href');
  const leadsAway = href !== null && !/^(#|javascript:|$)/.test(href);
  const isButton = element.matches('button, a, summary, [role="button"], input[type="button"], input[type="submit"]');
  const isOther = ['tab', 'switch', 'checkbox', 'menuitem'].includes(element.getAttribute('role'));
  const name =
    clean(element.getAttribute('aria-label')) ||
    clean(element.innerText) ||
    clean(element.value) ||
    clean(element.getAttribute('title')) ||
    clean(element.querySelector('img[alt]')?.alt);
  const closeInCode = /close|dismiss/i.test(`${element.id} ${element.getAttribute('class')}`);
  return { name: name.slice(0, 60), role: isButton && !isOther && !leadsAway ? 'button' : null, hint: closeInCode ? 'close' : '' };
}

/** Hides the popup and what dims the page behind it, and lets people into that page again. */
export function takeAway(popup) {
  const hide = (element) => element.style.setProperty('display', 'none', 'important');
  if (popup.localName === 'dialog') popup.close();
  hide(popup);
  for (let layer = 0; layer < 5; layer++) {
    let node = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    while (node && node !== document.body && getComputedStyle(node).position !== 'fixed') node = node.parentElement;
    if (!node || node === document.body || node.querySelector('a[href], button, input, main')) break;
    hide(node);
  }
  for (const element of document.querySelectorAll('[inert]')) element.inert = false;
  for (const element of [document.documentElement, document.body]) element.style.setProperty('overflow', 'visible', 'important');
}
