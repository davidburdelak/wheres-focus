import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { checkUrl } from './index.js';
import { createReport } from './report.js';

/** Starts the panel and shows it in the default browser. */
export async function openPanel() {
  const { url } = await startPanel();
  const [command, ...args] =
    { win32: ['cmd', '/c', 'start', '', url], darwin: ['open', url] }[process.platform] ?? ['xdg-open', url];
  spawn(command, args, { stdio: 'ignore', detached: true })
    .on('error', () => {}) // The address is printed in the terminal too.
    .unref();
  return url;
}

/** Listens on this computer only. */
export async function startPanel() {
  let report = null;

  const server = createServer(async (request, response) => {
    // Other websites open in the browser must not be able to use the panel.
    if (request.headers.host !== `127.0.0.1:${server.address().port}`) return response.writeHead(403).end();
    const route = `${request.method} ${request.url}`;

    if (route === 'GET /') {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      return response.end(await readFile(new URL('panel.html', import.meta.url)));
    }
    if (route === 'GET /report' && report) {
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      return response.end(report);
    }
    // A website cannot send this type to another address without permission.
    if (route === 'POST /check' && request.headers['content-type'] === 'application/json') {
      report = (await streamCheck(request, response)) ?? report;
      return undefined;
    }
    return response.writeHead(404).end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

/** Sends one line of JSON for each step. Closing the connection stops the check. */
async function streamCheck(request, response) {
  const chunks = await request.toArray();
  const { target, viewport, click } = JSON.parse(Buffer.concat(chunks));
  const controller = new AbortController();
  response.on('close', () => controller.abort());
  const send = (message) => response.write(`${JSON.stringify(message)}\n`);
  response.setHeader('Content-Type', 'application/x-ndjson');

  let report = null;
  try {
    const result = await checkUrl(target, {
      viewport,
      click: click ? [click] : [],
      signal: controller.signal,
      onProgress: ({ frame, ...progress }) => send({ ...progress, frame: frame?.toString('base64') }),
    });
    report = createReport(result);
    send({ step: 'done', found: result.problems.filter((problem) => problem.certain).length });
  } catch (error) {
    if (!controller.signal.aborted) send({ step: 'failed', message: error.message.split('\n')[0] });
  }
  response.end();
  return report;
}
