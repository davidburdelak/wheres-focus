#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { checkUrl, createReport } from '../src/index.js';
import { openPanel } from '../src/panel.js';
import { BEHIND_DIALOG, describePopup, groupProblems, nameOf } from '../src/group.js';

const HELP = `Usage: wheres-focus                          open the panel in your browser
       wheres-focus <url or file> [options]  check a page from the terminal

Presses Tab through the page in a real browser, reports where keyboard users
get lost, and tests a CSS fix on the same page.

  -o, --output <file>    where to save the report (default: wheres-focus.html)
      --viewport <WxH>   window size (default: 1280x800)
      --zoom             test at 400% zoom, which is a window of 320x256
      --click <selector> click this first, for example a cookie button (can repeat)
      --wait <ms>        wait after the page has loaded (default: 1500)
      --max-stops <n>    stop after this many elements (default: 200)
      --no-fix           do not look for a fix
      --json             print the result as JSON and save no report
      --version
      --help

Exit code: 0 no problems, 1 problems found, 2 the page could not be checked.`;

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    allowNegative: true,
    options: {
      output: { type: 'string', short: 'o', default: 'wheres-focus.html' },
      viewport: { type: 'string', default: '1280x800' },
      zoom: { type: 'boolean' },
      click: { type: 'string', multiple: true, default: [] },
      wait: { type: 'string', default: '1500' },
      'max-stops': { type: 'string', default: '200' },
      fix: { type: 'boolean', default: true },
      json: { type: 'boolean' },
      version: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.version) {
    console.log(JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version);
  } else if (values.help) {
    console.log(HELP);
  } else if (!process.argv.slice(2).length) {
    const url = await openPanel();
    console.log(`wheres-focus is running at ${url}\nPress Ctrl+C to stop it.`);
  } else if (positionals.length !== 1) {
    console.log(HELP);
    process.exitCode = 2;
  } else {
    process.exitCode = await run(positionals[0], values);
  }
} catch (error) {
  console.error(`wheres-focus: ${error.message}`);
  process.exitCode = 2;
}

async function run(target, values) {
  const [width, height] = (values.zoom ? '320x256' : values.viewport).split('x').map(Number);
  const maxStops = Number(values['max-stops']);
  const wait = Number(values.wait);
  if (!(width > 0 && height > 0)) throw new Error('--viewport must look like 1280x800');
  if (!(maxStops > 0)) throw new Error('--max-stops must be a number above 0');
  if (!(wait >= 0)) throw new Error('--wait must be a number of milliseconds');

  const result = await checkUrl(target, {
    viewport: { width, height },
    click: values.click,
    tryFix: values.fix,
    maxStops,
    wait,
  });
  const failed = result.problems.some((problem) => problem.certain);
  if (values.json) {
    const withoutImages = (name, value) => (['frame', 'map'].includes(name) ? undefined : value);
    console.log(JSON.stringify(result, withoutImages, 2));
  } else {
    await writeFile(values.output, createReport(result));
    print(result, values.output);
  }
  return failed ? 1 : 0;
}

function print({ url, stops, end, problems, popups, fix, notLoaded }, output) {
  console.log(`\n${url}\n${stops.length} stops with Tab\n`);
  for (const popup of popups) console.log(`${describePopup(popup)}\n`);
  for (const group of groupProblems(problems)) {
    console.log(`${group.certain ? 'FAIL ' : 'CHECK'}  ${group.summary}${group.popup === undefined ? '' : ' A popup was open.'}`);
    console.log(`       WCAG ${group.wcag}, ${group.directions.join(' and ')}`);
    if (group.members.length > 1) {
      const names = group.members.slice(0, 5).map(nameOf).join(', ');
      const more = group.members.length - 5;
      console.log(`       ${names}${more > 0 ? ` and ${more} more` : ''}`);
    }
    if (group.advice) console.log(`       ${group.advice}`);
    console.log();
  }
  if (!problems.length && end !== 'dialog') console.log('No problems found in what this tool checks. It does not replace a manual test.\n');
  if (notLoaded.length) {
    console.log(`Styles, scripts or fonts that did not load: ${notLoaded.length}. The page may look different to visitors.\n`);
  }
  if (end === 'dialog') console.log(`${BEHIND_DIALOG} In the terminal, use --click with one of its buttons.\n`);
  if (end === 'limit') console.log('Stopped at the limit. Use --max-stops to go further.\n');
  if (fix) {
    const works = fix.after < fix.before;
    console.log(works ? `Tested fix: problems go from ${fix.before} to ${fix.after}.\n` : 'A fix was tried and did not help.\n');
    if (fix.css) console.log(`${fix.css}\n`);
    for (const selector of fix.closedParts) console.log(`Set the inert attribute on ${selector} while it is closed.\n`);
  }
  console.log(`Report: ${output}`);
}
