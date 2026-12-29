import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkUrl } from '../src/index.js';

export const pagePath = (name) => fileURLToPath(new URL(`pages/${name}.html`, import.meta.url));

export const check = (name, options) => checkUrl(pathToFileURL(pagePath(name)).href, { wait: 100, ...options });

/** Each problem as one short line, such as "2.4.11 Pay". Those to check by hand start with "?". */
export const list = ({ problems }) =>
  problems.map(({ certain, wcag, name }) => `${certain ? '' : '? '}${wcag} ${name}`).sort();
