import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CDP_PORT = 9333;
const APP = "http://localhost:3001";
const EMAIL = "tradernotes.qa@edgepro.test";
const PASSWORD = "EdgePro12345";
const OUT = join(tmpdir(), "tn-shots");

class Cdp {
  constructor(url) {
    this.url = url;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.ws = null;
  }
  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(`${msg.error.message} (${entry.method})`));
        else entry.resolve(msg.result);
        return;
      }
      this.events.push(msg);
      if (msg.method === "Runtime.exceptionThrown") {
        console.log("PAGE EXCEPTION:", JSON.stringify(msg.params.exceptionDetails?.exception?.description ?? msg.params).slice(0, 500));
      }
      if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error") {
        console.log("PAGE LOG:", msg.params.entry.text.slice(0, 300));
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression, timeout = 20000) {
    const result = await Promise.race([
      this.send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
        userGesture: true,
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error(`evaluate timeout: ${expression.slice(0, 120)}`)), timeout)),
    ]);
    if (result.exceptionDetails) {
      throw new Error(`evaluate threw: ${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`);
    }
    return result.result?.value;
  }
  async waitFor(expression, { timeout = 30000, interval = 250 } = {}) {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      if (await this.evaluate(expression)) return true;
      await new Promise((r) => setTimeout(r, interval));
    }
    throw new Error(`waitFor timed out: ${expression.slice(0, 160)}`);
  }
  close() {
    this.ws?.close();
  }
}

async function screenshot(cdp, name) {
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
  const file = join(OUT, name);
  await writeFile(file, Buffer.from(data, "base64"));
  console.log("screenshot:", file);
}

const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
let target = list.find((item) => item.type === "page");
if (!target) {
  target = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?about:blank`, { method: "PUT" })).json();
}
console.log("target:", target.id, target.url);

const cdp = new Cdp(target.webSocketDebuggerUrl);
await cdp.connect();
await cdp.send("Page.enable");
await cdp.send("Runtime.enable");
await cdp.send("Network.enable");
await cdp.send("Log.enable");
await cdp.send("Emulation.setDeviceMetricsOverride", {
  width: 1440,
  height: 900,
  deviceScaleFactor: 1,
  mobile: false,
});
await mkdir(OUT, { recursive: true });

// Authenticate against the app, then plant the same cookies in the browser.
const signIn = await fetch(`${APP}/api/auth/sign-in/email`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: APP },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});
if (!signIn.ok) throw new Error(`sign-in failed: ${signIn.status} ${await signIn.text()}`);
const setCookies = signIn.headers.getSetCookie?.() ?? [];
console.log("sign-in cookies:", setCookies.length);
for (const cookie of setCookies) {
  const [pair] = cookie.split(";");
  const index = pair.indexOf("=");
  const name = pair.slice(0, index);
  const value = pair.slice(index + 1);
  const result = await cdp.send("Network.setCookie", {
    name,
    value,
    url: APP,
    path: "/",
    httpOnly: true,
    secure: name.startsWith("__Secure-"),
  });
  if (!result.success) console.log("cookie rejected:", name);
}

async function viewport(width, height) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
}

async function goto(path) {
  await cdp.send("Page.navigate", { url: APP + path });
  await cdp.waitFor(`document.readyState === 'complete'`);
  await new Promise((r) => setTimeout(r, 1200));
}

const summary = {};

// 1. Empty overview
await viewport(1440, 900);
await goto("/trader-notes");
summary.overviewEmpty = await cdp.evaluate(`({
  path: location.pathname,
  title: document.title,
  heading: document.querySelector('h1')?.textContent,
  emptyHeading: [...document.querySelectorAll('h3')].map(n => n.textContent).find(t => t?.includes('Create your first workspace')) ?? null,
  sidebar: !!document.querySelector('aside[aria-label="Trader Notes navigation"]'),
  header: !!document.querySelector('header'),
  overflow: document.documentElement.scrollWidth - window.innerWidth,
  bodyText: document.body.innerText.slice(0, 300)
})`);
await screenshot(cdp, "01-overview-empty-1440.png");

// 2. Create a workspace through the real dialog
await cdp.evaluate(`(() => {
  const button = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'New workspace');
  if (!button) throw new Error('New workspace button not found');
  button.click();
  return true;
})()`);
await cdp.waitFor(`!!document.querySelector('#workspace-name')`);
await cdp.evaluate(`(() => {
  const input = document.querySelector('#workspace-name');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'London Session Playbook');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const area = document.querySelector('#workspace-description');
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(area, 'Pre-market levels, liquidity sweeps and execution notes for the London open.');
  area.dispatchEvent(new Event('input', { bubbles: true }));
  return [input.value, area.value];
})()`);
await new Promise((r) => setTimeout(r, 250));
await screenshot(cdp, "02-create-dialog-1440.png");
await cdp.evaluate(`(() => {
  const dialog = document.querySelector('[role="dialog"]');
  const submit = [...dialog.querySelectorAll('button')].find(b => b.type === 'submit');
  submit.click();
  return true;
})()`);
await cdp.waitFor(`location.pathname.startsWith('/trader-notes/workspace/')`, { timeout: 30000 });
await new Promise((r) => setTimeout(r, 1200));
summary.workspaceCreated = await cdp.evaluate(`({
  path: location.pathname,
  heading: document.querySelector('h1')?.textContent,
  description: [...document.querySelectorAll('p')].map(p => p.textContent).find(t => t?.startsWith('Pre-market')) ?? null,
  pagesEmpty: [...document.querySelectorAll('h3')].some(h => h.textContent === 'No pages yet'),
  sidebarActive: document.querySelector('aside [aria-current="page"]')?.textContent?.trim() ?? null
})`);
await screenshot(cdp, "03-workspace-view-1440.png");

// 3. Reload to prove persistence
await cdp.send("Page.reload", { ignoreCache: true });
await cdp.waitFor(`document.readyState === 'complete'`);
await cdp.waitFor(`document.querySelector('h1')?.textContent?.includes('London Session Playbook')`, { timeout: 30000 });
await new Promise((r) => setTimeout(r, 800));
summary.afterReload = await cdp.evaluate(`({
  heading: document.querySelector('h1')?.textContent,
  descriptionPresent: document.body.innerText.includes('liquidity sweeps'),
  sidebarHasWorkspace: document.body.innerText.includes('London Session Playbook')
})`);

// 4. Duplicate name validation
await goto("/trader-notes");
await cdp.evaluate(`(() => {
  [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'New workspace').click();
  return true;
})()`);
await cdp.waitFor(`!!document.querySelector('#workspace-name')`);
await cdp.evaluate(`(() => {
  const input = document.querySelector('#workspace-name');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'london session playbook');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`);
await cdp.evaluate(`(() => {
  const dialog = document.querySelector('[role="dialog"]');
  [...dialog.querySelectorAll('button')].find(b => b.type === 'submit').click();
  return true;
})()`);
await cdp.waitFor(`document.body.innerText.includes('already have a workspace named')`, { timeout: 20000 });
summary.duplicateValidation = await cdp.evaluate(`({
  error: [...document.querySelectorAll('[role="alert"]')].map(n => n.textContent).find(t => t?.includes('already have')) ?? null,
  stillOnOverview: location.pathname === '/trader-notes'
})`);
await screenshot(cdp, "04-duplicate-error-1440.png");
await cdp.evaluate(`(() => { document.querySelector('[role="dialog"] [aria-label="Close dialog"]').click(); return true; })()`);
await new Promise((r) => setTimeout(r, 400));

// 5. Second workspace so the overview shows a card grid
await cdp.evaluate(`(() => {
  [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'New workspace').click();
  return true;
})()`);
await cdp.waitFor(`!!document.querySelector('#workspace-name')`);
await cdp.evaluate(`(() => {
  const input = document.querySelector('#workspace-name');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'New York Open Review');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const area = document.querySelector('#workspace-description');
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(area, 'Post-session review notes and lessons from the New York open.');
  area.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`);
await cdp.evaluate(`(() => {
  const dialog = document.querySelector('[role="dialog"]');
  [...dialog.querySelectorAll('button')].find(b => b.type === 'submit').click();
  return true;
})()`);
await cdp.waitFor(`location.pathname.startsWith('/trader-notes/workspace/')`);
await goto("/trader-notes");
summary.overviewWithCards = await cdp.evaluate(`({
  cards: [...document.querySelectorAll('a[href^="/trader-notes/workspace/"]')].filter(a => a.className.includes('tn-card')).map(a => ({
    name: a.querySelector('h3')?.textContent,
    description: a.querySelector('p')?.textContent,
    meta: a.querySelector('.mt-auto')?.textContent
  })),
  heading: document.querySelector('h1')?.textContent,
  overflow: document.documentElement.scrollWidth - window.innerWidth
})`);
await screenshot(cdp, "05-overview-cards-1440.png");

// 6. Search filter
await cdp.evaluate(`(() => {
  const input = document.querySelector('input[aria-label="Search workspaces"]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'London');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`);
await new Promise((r) => setTimeout(r, 400));
summary.search = await cdp.evaluate(`({
  cards: [...document.querySelectorAll('a[href^="/trader-notes/workspace/"]')].filter(a => a.className.includes('tn-card')).length,
  clearVisible: [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Clear search')
})`);
await cdp.evaluate(`(() => {
  const input = document.querySelector('input[aria-label="Search workspaces"]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`);

// 7. Collapsed sidebar
await cdp.evaluate(`(() => { document.querySelector('button[aria-label="Collapse sidebar"]').click(); return true; })()`);
await new Promise((r) => setTimeout(r, 500));
summary.collapsed = await cdp.evaluate(`({
  sidebarWidth: document.querySelector('aside[aria-label="Trader Notes navigation"]').getBoundingClientRect().width,
  expandVisible: !!document.querySelector('button[aria-label="Expand sidebar"]')
})`);
await screenshot(cdp, "06-overview-collapsed-1440.png");
await cdp.evaluate(`(() => { document.querySelector('button[aria-label="Expand sidebar"]').click(); return true; })()`);

// 8. Rename flow
const firstCardHref = await cdp.evaluate(`document.querySelector('a.tn-card')?.getAttribute('href')`);
await goto(firstCardHref);
await cdp.evaluate(`(() => { document.querySelector('button[aria-label="Rename workspace"]').click(); return true; })()`);
await cdp.waitFor(`!!document.querySelector('#workspace-title')`);
await cdp.evaluate(`(() => {
  const input = document.querySelector('#workspace-title');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'London Open Playbook');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`);
await cdp.evaluate(`(() => { document.querySelector('button[aria-label="Save workspace name"]').click(); return true; })()`);
await cdp.waitFor(`document.querySelector('h1')?.textContent?.includes('London Open Playbook')`, { timeout: 20000 });
await new Promise((r) => setTimeout(r, 1000));
summary.renamed = await cdp.evaluate(`({
  heading: document.querySelector('h1')?.textContent,
  sidebar: document.body.innerText.includes('London Open Playbook'),
  breadcrumb: document.querySelector('nav[aria-label="Breadcrumb"]')?.textContent
})`);
await screenshot(cdp, "07-workspace-renamed-1440.png");

// 9. Tablet layout
await viewport(1024, 768);
await goto("/trader-notes");
summary.tablet = await cdp.evaluate(`({
  width: window.innerWidth,
  overflow: document.documentElement.scrollWidth - window.innerWidth,
  sidebarVisible: (() => { const el = document.querySelector('aside[aria-label="Trader Notes navigation"]'); return el ? getComputedStyle(el).transform : null; })(),
  menuVisible: (() => { const el = document.querySelector('button[aria-label="Open navigation"]'); return el ? getComputedStyle(el).display : null; })(),
  cards: [...document.querySelectorAll('a[href^="/trader-notes/workspace/"]')].filter(a => a.className.includes('tn-card')).map(a => a.getBoundingClientRect().width)
})`);
await screenshot(cdp, "08-overview-tablet-1024.png");

// 10. Tablet drawer open
await cdp.evaluate(`(() => { document.querySelector('button[aria-label="Open navigation"]').click(); return true; })()`);
await new Promise((r) => setTimeout(r, 400));
summary.tabletDrawer = await cdp.evaluate(`({
  drawerVisible: document.querySelector('aside[aria-label="Trader Notes navigation"]')?.getBoundingClientRect().x === 0,
  backdrop: !!document.querySelector('button[aria-label="Close navigation"]')
})`);
await screenshot(cdp, "09-overview-tablet-drawer-1024.png");

// 11. Tablet workspace view
await goto(firstCardHref);
summary.tabletWorkspace = await cdp.evaluate(`({
  overflow: document.documentElement.scrollWidth - window.innerWidth,
  heading: document.querySelector('h1')?.textContent
})`);
await screenshot(cdp, "10-workspace-tablet-1024.png");

console.log("\nSUMMARY\n" + JSON.stringify(summary, null, 2));
cdp.close();
