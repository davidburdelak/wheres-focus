/** Joins problems that have one cause, so a single banner is one entry and not twenty. */
export function groupProblems(problems) {
  const groups = new Map();
  for (const problem of problems) {
    const cause = problem.cover?.selector ?? problem.cause ?? problem.selector;
    const key = [problem.popup, problem.rule, problem.certain, cause].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(problem);
  }
  return [...groups.values()].map((members) => ({ ...members[0], summary: summarize(members), members }));
}

export const BEHIND_DIALOG =
  'An open dialog keeps focus inside, so the page behind it was not checked. Close the dialog first and check again.';

/** One sentence about each popup that was open when the page was checked. */
export function describePopup({ name, stops, closedWith, button }) {
  const title = name ? `“${name}”` : 'A popup without a name';
  const checked = stops ? `was checked first (${stops} ${stops === 1 ? 'stop' : 'stops'})` : 'was open';
  const closed = {
    Escape: 'and closed with Escape',
    Enter: `and closed with the keyboard, using “${button}”`,
    click: `and closed with a mouse click on “${button}”. The same button did not close it with Enter, so check that`,
    removed: 'and then taken off the page, because nothing in it closed it. Check how people get out of it',
  }[closedWith];
  return `${title} ${checked} ${closed}.`;
}

export const nameOf = ({ name, kind }) => name || `unnamed ${kind}`;

function summarize(members) {
  const [first] = members;
  if (members.length === 1 || first.rule === 'trap') return first.message;
  const count = `${members.length} elements`;
  if (first.rule === 'hidden') return `${first.cover.selector} completely covers ${count} while they have focus.`;
  return {
    lost: `${count} throw focus away as soon as they get it, so they cannot be used with a keyboard.`,
    'off screen': `${count} take focus outside the visible page.`,
    'no size': `${count} take focus but take up no space on the screen.`,
    transparent: `${count} take focus while fully transparent.`,
    'no focus style': `${count} look exactly the same with and without focus.`,
    'moving page': `${count} show no change nearby, but the page keeps moving. Check them by eye.`,
  }[first.cause];
}
