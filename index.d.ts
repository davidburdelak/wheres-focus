import type { Page } from 'playwright';

export interface CheckOptions {
  /** Stop after this many elements. Default: 200. */
  maxStops?: number;
  /** Look for a CSS fix and test it on the page. Default: true. */
  tryFix?: boolean;
  /**
   * Check a popup that is in the way, close it, and check the page behind it.
   * Default: false for `checkPage`, true for `checkUrl`.
   */
  closePopups?: boolean;
  /** Called after each step. */
  onProgress?: (progress: Progress) => void;
}

export interface Progress {
  step: 'Tab' | 'Shift+Tab' | 'compare';
  /** True while the fix is being tested. */
  isRetest: boolean;
  number: number;
  /** Known only for "compare". */
  total?: number;
  /** Certain and uncertain problems so far. */
  found: number;
  name?: string;
  box?: Box | null;
  /** The window at that moment, as JPEG. */
  frame?: Buffer;
  isCovered?: boolean;
}

export interface UrlOptions extends CheckOptions {
  /** Default: 1280 by 800. */
  viewport?: { width: number; height: number };
  /** Milliseconds to wait after the page has loaded. Default: 1500. */
  wait?: number;
  /** Selectors to click before the check, for example a cookie button. */
  click?: string[];
  /** Stops the check and closes the browser. */
  signal?: AbortSignal;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Stop {
  number: number;
  name: string;
  kind: string;
  selector: string;
  /** Where the element was in the window while it had focus. */
  box: Box | null;
  /** The window at that moment, as JPEG. */
  frame?: Buffer;
}

export interface Problem {
  rule: 'hidden' | 'invisible' | 'lost' | 'trap';
  wcag: '2.4.11' | '2.4.7' | '2.1.1' | '2.1.2';
  title: string;
  message: string;
  advice?: string | null;
  /** False when a person has to decide. */
  certain: boolean;
  name: string;
  kind: string;
  selector: string;
  directions: ('Tab' | 'Shift+Tab')[];
  /** The name of the popup that was open. Missing when none was. */
  popup?: string;
  box: Box | null;
  frame: Buffer | null;
  /** What covers the element. Only for "hidden". */
  cover?: { selector: string; position: string; top: number; bottom: number; left: number; right: number };
  /** Only for "invisible" and "lost". */
  cause?: 'lost' | 'off screen' | 'no size' | 'transparent' | 'no focus style' | 'moving page';
  /** The closed menu or other part that the element is in. Only for "off screen" and "transparent". */
  closedPart?: string | null;
  /** The way out that worked, if any. Only for "trap". */
  exit?: 'Escape' | 'Tab' | 'Shift+Tab' | null;
}

export interface Popup {
  name: string;
  selector: string;
  /** Number of stops inside it. */
  stops: number;
  /** "removed" means that nothing in it closed it, so wheres-focus took it off the page. */
  closedWith: 'Escape' | 'Enter' | 'click' | 'removed';
  button: string | null;
}

export interface Fix {
  /** Empty when nothing helped. */
  css: string;
  /** Selectors of closed parts, such as menus, that have to be inert until they open. */
  closedParts: string[];
  /** Number of certain problems without and with the CSS. */
  before: number;
  after: number;
  remaining: Pick<Problem, 'rule' | 'selector'>[];
}

export interface Result {
  url: string;
  title: string;
  viewport: { width: number; height: number };
  stops: Stop[];
  /** "dialog" means that an open dialog kept focus inside, so the page behind it was not checked. */
  end: 'complete' | 'trapped' | 'dialog' | 'limit';
  problems: Problem[];
  /** Popups that were in the way, in the order they were closed. */
  popups: Popup[];
  fix: Fix | null;
}

/** Checks a page that is already open, in the state it is in. */
export function checkPage(page: Page, options?: CheckOptions): Promise<Result>;

/** Opens a page in Chromium and checks it. Accepts an address, with or without https://, or a local file. */
export function checkUrl(target: string, options?: UrlOptions): Promise<Result & { notLoaded: string[]; clicked: string[]; browser: string }>;

/** Returns the report as a single HTML file. */
export function createReport(result: Result): string;
