# Where's focus?

**Finds where keyboard users lose focus on your page, and tries the CSS fix on the live page before it suggests one.**

![The same shop page twice, with focus moving one Tab press at a time. On the left, focus disappears under the cookie bar on several products. On the right, with the suggested CSS, it stays visible.](docs/before-after.gif)

```sh
npx github:davidburdelak/wheres-focus
```

This opens a panel in your browser. Enter an address, watch wheres-focus walk through the page, and read the report. Everything runs on your computer.

![The wheres-focus panel during a check. It shows the shop page with a dashed line where focus is hidden under the cookie bar, next to a list of the elements reached so far.](docs/panel.png)

On Windows you can also download this repository and double-click `start.bat`.

Or stay in the terminal:

```sh
npx github:davidburdelak/wheres-focus https://example.com
```

```
FAIL   div.cookies completely covers 4 elements while they have focus.
       WCAG 2.4.11, Tab
       Antigua, Add Cerrado to cart, Add Tarrazú to cart, Add Gayo to cart

FAIL   header completely covers 4 elements while they have focus.
       WCAG 2.4.11, Shift+Tab
       Add Sidamo to cart, Yirgacheffe, Huila, Kochere

FAIL   “Cart” (link) has focus, but the screen looks exactly the same with and without focus.
       WCAG 2.4.7, Tab

Tested fix: problems go from 9 to 0.

html { scroll-padding-top: 100px; scroll-padding-bottom: 102px; }
a.quiet:focus-visible { outline: 2px solid #fff !important; box-shadow: 0 0 0 4px #000 !important; }
```

That is the real output for [the page in the picture](test/pages/shop.html). It also saves `wheres-focus.html`, one file you can send to someone: what is broken, a picture of each problem, and a player that steps through the page one Tab at a time.

## What it checks

| | Reported when | WCAG 2.2 |
| --- | --- | --- |
| Covered focus | a sticky header, cookie bar or anything else hides the whole focused element | [2.4.11](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) (AA) |
| Invisible focus | nothing on the screen changes when the element gets focus, or it is off screen or transparent | [2.4.7](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html) (AA) |
| Lost focus | a link, button or field throws focus away as soon as it gets it | [2.1.1](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) (A) |
| Keyboard trap | Tab, Shift+Tab and Escape all fail to get out | [2.1.2](https://www.w3.org/WAI/WCAG22/Understanding/no-keyboard-trap.html) (A) |

The rule about covered focus is new in WCAG 2.2, which the European standard EN 301 549 has used since version 4.1.1 (September 2026).

## Why you can trust a FAIL

Guessing from CSS gives false alarms, so wheres-focus looks at the pixels.

- **Covered:** it makes the focused element transparent. If the screen does not change at all, no part of the element was showing.
- **Invisible:** it compares the screen with and without focus. Any change you could see counts as visible, even on a parent card or a label.
- **Not sure:** when a page keeps moving or a dialog may have its own close button, you get `CHECK` instead of `FAIL`. Those do not fail the command.
- **The fix:** it changes the page it has open and walks through all of it again. Changes that did not help are dropped, and what is still broken is listed.

## Popups

Cookie windows, newsletters, tours and age checks keep people from the page, so wheres-focus checks them the way a keyboard user meets them. It walks through the popup first, then closes it and checks the page behind.

It tries Escape, then the popup's own buttons with Enter, starting with those that decline or close. It knows those words in 16 European languages. If nothing works, it takes the popup off the page and says so in the report. This also covers popups in frames and open shadow DOM, several in a row, and ones that open a moment later.

Small bars that leave the page usable stay open, because covering focus is exactly what they do wrong.

## Fixes

Fixes come from measurements: a header 92 px high gives a `scroll-padding-top` of 92 px plus room for the focus ring.

| Problem | Fix that is tried |
| --- | --- |
| A sticky or fixed bar covers focus | `scroll-padding` on the page |
| No visible focus | a two-color ring that shows on light and dark backgrounds |
| Tab goes into a closed menu | `inert` on the whole menu while it is closed |

On the 76 example pages of the W3C's [ARIA Authoring Practices Guide](https://github.com/w3c/aria-practices), up to 60 stops on each, version 0.1.0 reported nothing.

## Options

| | |
| --- | --- |
| `-o, --output <file>` | where to save the report, `wheres-focus.html` by default |
| `--viewport <WxH>` | window size, `1280x800` by default |
| `--zoom` | test at 400% zoom, where sticky bars hide the most |
| `--click <selector>` | click something first, such as the button that opens a menu. Can be repeated |
| `--wait <ms>` | time to wait after the page has loaded, `1500` by default |
| `--max-stops <n>` | stop after this many elements, `200` by default |
| `--no-fix` | do not look for a fix, which takes about half the time |
| `--json` | print the result as JSON |

Exit code `0` means no problems, `1` means problems, `2` means the page could not be checked.

wheres-focus needs Node 20.17 or later and uses the Chrome on your computer or Playwright's Chromium (`npx playwright install chromium`). It accepts local files and addresses such as `localhost:3000` too.

## In Playwright tests

```sh
npm install --save-dev github:davidburdelak/wheres-focus
```

```js
import { test, expect } from '@playwright/test';
import { checkPage } from 'wheres-focus';

test('focus is always visible', async ({ page }) => {
  await page.goto('/checkout');
  await page.getByRole('button', { name: 'Accept cookies' }).click();
  const { problems } = await checkPage(page);
  expect(problems.filter((problem) => problem.certain).map((problem) => problem.message)).toEqual([]);
});
```

`checkPage` works on the page as it is, so you can sign in or open a menu first. Use a Chromium project, and give long pages a higher test timeout.

## What it does not do

- It does not make a page accessible. It checks parts of four rules, and passing them is not WCAG conformance.
- It does not report buttons that Tab never reaches, such as a `div` with a click handler. It checks the elements that do get focus.
- It does not press arrow keys or open menus and dialogs by itself. Open them first if you want them checked.
- It does not judge whether a focus ring is strong enough. Any visible change passes.
- The fix is tested on one page at one window size. Closed menus are tested closed, not while opening. For traps, lost focus, frames and shadow DOM you get the problem without a fix.
- While it checks, focus really moves, so scripts that react to focus will run.

For everything that can be read from the HTML, use [axe-core](https://github.com/dequelabs/axe-core) next to it. On the shop page above, axe-core 4.14 reports one thing, content outside landmarks, and none of the nine focus problems.

## Similar tools

- [A11y Pulse audits](https://github.com/A11y-Pulse/audits) cover many more WCAG rules by using the page. Source-available, not open source.
- [Tab trail](https://github.com/matjazkorosec/tab-trail) is a bookmarklet with a wide set of keyboard checks for the page you are looking at.
- [playwright-a11y-interactions](https://github.com/rydncn/playwright-a11y-interactions) measures the contrast of hover and focus states in Playwright tests.
- [saci](https://github.com/guireboko/saci) stores the Tab order as a text snapshot, so a pull request shows when it changes.
- [Tabwalk](https://github.com/Artemy-And/tabwalk) is a self-hosted monitor that crawls whole sites on a schedule and includes keyboard checks.
- [keyboard-trap-finder](https://github.com/danigonlinea/keyboard-trap-finder) is a browser extension that also reports controls with `tabindex="-1"` and jumps in the Tab order.
- [VKAT](https://github.com/yavyukta/vkat) is a Python tool that also checks skip links and compares two runs to show what got fixed.
- [FocusPath](https://github.com/damianociarla/focuspath) draws the Tab path and finds missing names.

wheres-focus does less than some of them. It is for proving that focus gets lost and handing over a fix that has been tried.

## Contributing

Found a false alarm? Please open an issue with the smallest HTML that shows it. Those matter most.

```sh
npm install
npx playwright install chromium
npm test
```

## License

[MIT](LICENSE). Made by [David Burdelak](https://davidburdelak.pl).
