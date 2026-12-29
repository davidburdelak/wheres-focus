import { BEHIND_DIALOG, describePopup, groupProblems, nameOf } from './group.js';

const escape = (text) =>
  String(text).replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const toImage = (jpeg) => `data:image/jpeg;base64,${jpeg.toString('base64')}`;
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

/** Returns a single HTML file with everything inside it. */
export function createReport(result) {
  const { url, title, viewport, browser, stops, end, problems, fix, map, notLoaded = [], clicked = [], popups = [] } = result;
  const groups = groupProblems(problems);
  const certain = problems.filter((problem) => problem.certain);
  const headline = certain.length
    ? `Keyboard users get lost in ${plural(certain.length, 'place', 'places')}`
    : end === 'dialog'
      ? 'Only the open dialog was checked'
      : 'No keyboard problems found here';
  const badSelectors = new Set(certain.map((problem) => problem.selector));

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(headline)}, ${escape(title || url)}</title>
<style>${STYLES}</style>
</head>
<body>
<header>
<h1>${headline}</h1>
<p><a href="${escape(url)}">${escape(title || url)}</a></p>
<dl>
<div><dt>Stops with Tab</dt><dd>${stops.length}${end === 'limit' ? ', stopped at the limit' : end === 'trapped' ? ', then stuck' : end === 'dialog' ? ', all in a dialog' : ''}</dd></div>
<div><dt>Window</dt><dd>${viewport.width} by ${viewport.height}</dd></div>
<div><dt>Browser</dt><dd>${escape(browser ?? 'Chromium')}</dd></div>
<div><dt>Checked</dt><dd>${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC</dd></div>
${clicked.length ? `<div><dt>Clicked first</dt><dd>${escape(clicked.join(', '))}</dd></div>\n` : ''}</dl>
${notLoaded.length ? `<p class="warning">Styles, scripts or fonts that did not load: ${notLoaded.length}. The page may look different to visitors, so check the results by hand.</p>` : ''}
${end === 'dialog' ? `<p class="warning">${BEHIND_DIALOG}</p>` : ''}
${popups.map((popup) => `<p class="popup">${escape(describePopup(popup))}</p>`).join('\n')}
</header>
<main>
${fix ? fixSection(fix) : ''}
${groups.length ? `<section aria-labelledby="problems"><h2 id="problems">What goes wrong</h2>${groups.map((group) => problemEntry(group, viewport)).join('')}</section>` : ''}
${stops.some((stop) => stop.frame) ? replaySection(stops, viewport, badSelectors) : ''}
${map ? mapSection(map, stops, badSelectors) : ''}
<section aria-labelledby="limits">
<h2 id="limits">What this does not tell you</h2>
<p>wheres-focus checks parts of four WCAG 2.2 rules: 2.1.1, 2.1.2, 2.4.7 and 2.4.11. It does not open menus or dialogs, press arrow keys, or judge whether a focus ring is strong enough or the order makes sense. A page without problems here can still be hard to use, so try it with a keyboard yourself.</p>
</section>
</main>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

function fixSection({ css, closedParts, before, after, remaining }) {
  if (after >= before) {
    return `<section aria-labelledby="fix"><h2 id="fix">No simple fix</h2><p>wheres-focus changed the page and checked it again, but it did not help.</p></section>`;
  }
  const amount = after === 0 ? (before === 1 ? 'it' : 'all of them') : `${before - after} of ${before}`;
  const rest = remaining.length
    ? `<p>Still broken after this:</p><ul>${remaining.map(({ selector }) => `<li><code>${escape(selector)}</code></li>`).join('')}</ul>`
    : '';
  return `<section aria-labelledby="fix">
<h2 id="fix">${css && !closedParts.length ? 'This CSS' : 'This'} fixes ${amount}</h2>
<p>wheres-focus made this change in its own copy of the page and walked through again. Problems before: <strong>${before}</strong>. After: <strong>${after}</strong>. Tested on this page at this window size only.</p>
${css ? codeBlock('CSS', css.replace(/([{;]) /g, '$1\n  ').replace(/\n {2}}/g, '\n}')) : ''}
${
  closedParts.length
    ? `<p>${closedParts.length === 1 ? 'This part is' : 'These parts are'} closed, but Tab still goes in. Make ${closedParts.length === 1 ? 'it' : 'them'} inert until opened. wheres-focus tested the closed state only, so check that opening still works.</p>
${codeBlock('JavaScript', closedParts.map(describeInert).join('\n\n'))}`
    : ''
}
${rest}
</section>`;
}

function describeInert(selector, index) {
  const name = `part${index ? index + 1 : ''}`;
  return `const ${name} = document.querySelector(${JSON.stringify(selector)});
${name}.inert = true; // on page load and each time it closes
${name}.inert = false; // each time it opens`;
}

const codeBlock = (language, code) => `<pre tabindex="0" aria-label="${language}"><code>${escape(code)}</code></pre>
<p><button type="button" data-copy>Copy ${language}</button> <span role="status"></span></p>`;

function problemEntry(group, viewport) {
  const names = group.members.map((member) => `<li>${escape(nameOf(member))} <code>${escape(member.selector)}</code></li>`).join('');
  const picture = group.frame
    ? `<figure>${screen(group.frame, group.box, viewport, `The page while ${nameOf(group)} has focus`, 'bad')}<figcaption>${group.rule === 'hidden' ? `“${escape(nameOf(group))}” has focus. The cover is faded in this picture. On the page it hides everything inside the dashed line.` : `The page while “${escape(nameOf(group))}” has focus.`}</figcaption></figure>`
    : '';
  return `<article>
<div>
<h3>${escape(group.title)}${group.certain ? '' : ' (check by hand)'}</h3>
<p>${escape(group.summary)}</p>
${group.popup === undefined ? '' : `<p>While ${group.popup ? `“${escape(group.popup)}”` : 'a popup'} is open.</p>`}
${group.advice ? `<p>${escape(group.advice)}</p>` : ''}
<p><a href="${UNDERSTANDING[group.rule]}">WCAG ${group.wcag}</a>, found with ${group.directions.join(' and ')}</p>
${group.members.length > 6 ? `<details><summary>Show all ${group.members.length}</summary><ul>${names}</ul></details>` : `<ul>${names}</ul>`}
</div>
${picture}
</article>`;
}

function replaySection(stops, viewport, badSelectors) {
  const frames = stops
    .filter((stop) => stop.frame)
    .map(
      (stop, index) =>
        `<li${index ? ' hidden' : ''}>${screen(stop.frame, stop.box, viewport, `Stop ${stop.number}, ${nameOf(stop)}`, badSelectors.has(stop.selector) ? 'bad' : 'good')}<p><strong>${stop.number}</strong> ${escape(nameOf(stop))} <code>${escape(stop.selector)}</code></p></li>`,
    )
    .join('');
  return `<section aria-labelledby="replay" class="replay">
<h2 id="replay">Walk through it yourself</h2>
<p>What the screen shows after each press of Tab. The frame marks where focus is. It is dashed where this report found a problem.</p>
<div class="controls"><button type="button" data-step="-1">Previous</button><button type="button" data-step="1">Next</button><label>Stop <input type="range" min="1" max="${stops.length}" value="1"></label><output>1 of ${stops.length}</output></div>
<ol>${frames}</ol>
</section>`;
}

function mapSection({ width, height, points, image }, stops, badSelectors) {
  const isBad = ({ number }) => badSelectors.has(stops[number - 1].selector);
  // At the left edge of the element, so the number does not hide its text.
  const center = ({ x, y, height: h }) => [Math.min(Math.max(x - 10, 14), width - 14), Math.max(y + h / 2, 14)];
  const line = points.map((point) => center(point).map(Math.round).join()).join(' ');
  const dots = points
    .map((point) => {
      const [x, y] = center(point);
      return `<circle cx="${x}" cy="${y}" r="13" class="${isBad(point) ? 'bad' : 'good'}"/><text x="${x}" y="${y + 4.5}">${point.number}</text>`;
    })
    .join('');
  return `<section aria-labelledby="map">
<h2 id="map">The whole path</h2>
<p>Every stop of Tab, in order. White circles with a red number are the places that go wrong.</p>
<svg viewBox="0 0 ${width} ${height}" style="max-width:${width}px" role="img" aria-label="The page with ${points.length} numbered stops joined by a line"><image href="${toImage(image)}" width="${width}" height="${height}"/><polyline points="${line}"/>${dots}</svg>
</section>`;
}

function screen(jpeg, box, viewport, alt, state) {
  const percent = (value, total) => `${((100 * value) / total).toFixed(2)}%`;
  const mark = box
    ? `<span class="mark ${state}" style="left:${percent(box.x, viewport.width)};top:${percent(box.y, viewport.height)};width:${percent(box.width, viewport.width)};height:${percent(box.height, viewport.height)}"></span>`
    : '';
  // As large as in the browser at most, and never taller than the window of the person who reads this.
  const size = `max-width:min(${viewport.width}px,${((75 * viewport.width) / viewport.height).toFixed(1)}vh)`;
  return `<div class="screen" style="${size}"><img src="${toImage(jpeg)}" width="${viewport.width}" height="${viewport.height}" alt="${escape(alt)}">${mark}</div>`;
}

const UNDERSTANDING = {
  hidden: 'https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html',
  invisible: 'https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html',
  lost: 'https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html',
  trap: 'https://www.w3.org/WAI/WCAG22/Understanding/no-keyboard-trap.html',
};

const STYLES = `
:root { --ink: #14213d; --paper: #fff; --rule: #14213d; --good: #0b4fb3; --bad: #b3002d; color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0; color: var(--ink); background: var(--paper); font: 1.0625rem/1.55 Verdana, "DejaVu Sans", Geneva, sans-serif; }
header, main { max-width: 72rem; margin: 0 auto; padding: 0 1.5rem; }
header { padding-top: 3.5rem; }
h1 { max-width: 20ch; margin: 0 0 .75rem; font-size: clamp(1.9rem, 5vw, 3.1rem); line-height: 1.12; letter-spacing: -.02em; }
h2 { margin: 0 0 .75rem; font-size: 1.5rem; line-height: 1.25; }
h3 { margin: 0 0 .5rem; font-size: 1.125rem; }
p { max-width: 65ch; margin: 0 0 .9rem; }
a { color: var(--good); text-underline-offset: .2em; overflow-wrap: anywhere; }
code { font: .9em/1.5 Consolas, Menlo, "DejaVu Sans Mono", monospace; overflow-wrap: anywhere; }
dl { display: flex; flex-wrap: wrap; gap: .5rem 2.5rem; margin: 1.5rem 0 0; }
header .warning { margin-top: 1.5rem; font-weight: 700; }
header .popup { margin-top: 1.5rem; }
dt { font-size: .85rem; }
dd { margin: 0; font-weight: 700; }
section { margin-top: 3rem; padding-top: 1.5rem; border-top: 2px solid var(--rule); }
section:last-child { padding-bottom: 4rem; }
pre { max-width: 46rem; margin: 0 0 1rem; padding: 1rem; overflow-x: auto; border: 1px solid var(--rule); }
button { padding: .55rem 1.1rem; font: inherit; color: var(--paper); background: var(--ink); border: 2px solid var(--ink); cursor: pointer; }
:focus-visible { outline: 3px solid var(--good); outline-offset: 3px; }
article { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: 2rem; padding: 1.5rem 0; }
article + article { border-top: 1px solid #b8bfcc; }
ul { margin: 0; padding-left: 1.2rem; }
li { margin-bottom: .35rem; }
li code { display: block; }
summary { padding: .25rem 0; cursor: pointer; }
figure { margin: 0; }
figcaption { margin-top: .5rem; font-size: .9rem; }
.screen { position: relative; overflow: hidden; border: 1px solid var(--rule); }
.screen img { display: block; width: 100%; height: auto; }
.mark { position: absolute; outline: 3px solid var(--good); outline-offset: 3px; box-shadow: 0 0 0 3px #fff; }
.mark.bad { outline: 3px dashed var(--bad); box-shadow: 0 0 0 7px #fff; }
.replay ol { margin: 0; padding: 0; list-style: none; }
.replay li p { margin-top: .75rem; }
.controls { display: flex; flex-wrap: wrap; align-items: center; gap: .75rem 1rem; margin-bottom: 1rem; }
.controls label { display: flex; align-items: center; gap: .75rem; }
.controls input { width: min(20rem, 50vw); accent-color: var(--good); }
svg { display: block; width: 100%; height: auto; border: 1px solid var(--rule); }
polyline { fill: none; stroke: var(--good); stroke-width: 3; }
circle.good { fill: var(--good); stroke: #fff; stroke-width: 2; }
circle.bad { fill: #fff; stroke: var(--bad); stroke-width: 3; }
svg text { fill: #fff; font-size: 13px; font-weight: 700; text-anchor: middle; }
circle.bad + text { fill: var(--bad); }
@media (max-width: 48rem) { article { grid-template-columns: minmax(0, 1fr); } }
`;

const SCRIPT = `
for (const button of document.querySelectorAll('[data-copy]')) {
  const code = button.parentElement.previousElementSibling;
  const status = button.nextElementSibling;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code.textContent);
      status.textContent = 'Copied';
    } catch {
      getSelection().selectAllChildren(code);
      status.textContent = 'Selected. Press Ctrl+C or Cmd+C.';
    }
  });
}
const replay = document.querySelector('.replay');
if (replay) {
  const range = replay.querySelector('input');
  const frames = replay.querySelectorAll('li');
  const show = () => {
    frames.forEach((frame, index) => { frame.hidden = index !== range.value - 1; });
    replay.querySelector('output').textContent = range.value + ' of ' + frames.length;
  };
  range.addEventListener('input', show);
  for (const button of replay.querySelectorAll('[data-step]')) {
    button.addEventListener('click', () => { range.value = Number(range.value) + Number(button.dataset.step); show(); });
  }
}
`;
