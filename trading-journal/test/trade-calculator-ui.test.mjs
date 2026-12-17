import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const { window } = dom;

for (const key of [
  "window",
  "document",
  "HTMLElement",
  "HTMLInputElement",
  "HTMLSelectElement",
  "HTMLButtonElement",
  "HTMLAnchorElement",
  "HTMLTextAreaElement",
  "Element",
  "Node",
  "Event",
  "MouseEvent",
  "KeyboardEvent",
  "InputEvent",
  "FocusEvent",
  "CustomEvent",
  "getComputedStyle",
  "getSelection",
  "MutationObserver",
]) {
  if (key in window) {
    Object.defineProperty(globalThis, key, { value: window[key], configurable: true, writable: true });
  }
}
Object.defineProperty(globalThis, "navigator", { value: window.navigator, configurable: true });
globalThis.window = window;
globalThis.document = window.document;
globalThis.requestAnimationFrame = (callback) => setTimeout(() => callback(Date.now()), 0);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
globalThis.DOMException = window.DOMException ?? globalThis.DOMException;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { tsImport } = await import("tsx/esm/api");
const {
  act,
  createElement,
  createRoot,
  TradeCalculator,
  ActiveAccountContext,
} = await tsImport(
  new URL("../test-support/calculator-ui-harness.ts", import.meta.url).href,
  import.meta.url,
);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const flush = async (ms = 0) => {
  await act(async () => {
    await wait(ms);
  });
};

function makeAccount(overrides = {}) {
  return {
    id: "account-a",
    userId: "user-1",
    name: "Test Account",
    accountType: "demo",
    startingBalance: 10_000,
    currentBalance: 10_000,
    currency: "USD",
    brokerName: "Test Broker",
    accountNumber: "TEST-1",
    status: "active",
    isDefault: true,
    notes: null,
    maxDailyLossPercent: 5,
    maxDrawdownPercent: 10,
    profitTargetPercent: 10,
    riskPerTradePercent: 1,
    maxTradesPerDay: 5,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    tradeSubmissionVersion: 0,
    metrics: {
      netPnl: 0,
      netPnlPercent: 0,
      winRate: 0,
      totalTrades: 0,
      winningTrades: 0,
      losingTrades: 0,
      dailyLossUsedPercent: 0,
      dailyLossRemaining: 500,
      drawdownUsedPercent: 0,
      drawdownRemaining: 1000,
      profitTargetProgressPercent: 0,
      profitTargetRemaining: 1000,
    },
    ...overrides,
  };
}

const riskRule = {
  id: "rule-risk",
  ruleName: "Risk per trade",
  condition: "risk_per_trade",
  comparisonOperator: ">",
  thresholdValue: 1,
  isActive: true,
  consequence: "BLOCK",
  classification: "hard",
};

function createFetchMock(accounts, options = {}) {
  const calls = [];
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const parsed = new URL(url, "http://localhost/");
    calls.push({ url, pathname: parsed.pathname, search: parsed.search, init });
    if (init.signal?.aborted) {
      throw new window.DOMException("Aborted", "AbortError");
    }
    const json = (body, status = 200) => new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });

    if (parsed.pathname === "/api/calculator/context") {
      const accountId = parsed.searchParams.get("accountId");
      const account = accountById.get(accountId);
      if (!account) return json({ error: { code: "ACCOUNT_NOT_FOUND", message: "Account not found." } }, 404);
      return json({
        accountId,
        account,
        ruleStatus: {
          activeRuleSet: { id: "rules-1", name: options.ruleSetName ?? "Test Rule Set", rules: [riskRule] },
          totalActiveRules: 1,
          isLocked: false,
          isCooldown: false,
        },
        openExposure: { totalRiskAmount: 0, unverifiedCount: 0 },
        serverTime: new Date().toISOString(),
      });
    }

    if (parsed.pathname === "/api/fx/rate") {
      return json({
        status: "VALID",
        rate: options.fxRate ?? 1,
        source: "test-provider",
        timestamp: new Date().toISOString(),
        reason: null,
      });
    }

    if (parsed.pathname === "/api/instruments/search") {
      const query = (parsed.searchParams.get("q") ?? "").toUpperCase();
      const instruments = [
        { symbol: "AAPL", name: "Apple Inc.", type: "Equity", exchange: "NASDAQ" },
        { symbol: "EURUSD", name: "Euro / US Dollar", type: "Forex", exchange: "FX" },
        { symbol: "NQ", name: "E-mini NASDAQ-100", type: "Futures", exchange: "CME" },
        { symbol: "BTCUSD", name: "Bitcoin / US Dollar", type: "Crypto", exchange: "CRYPTO" },
      ].filter((item) => item.symbol.includes(query) || query === "");
      return json({ instruments });
    }

    if (parsed.pathname === "/api/calculator/preview") {
      const evaluation = options.preview ?? {
        verdict: "ACCEPT",
        triggeredRules: [],
        passedRules: [{ ruleName: "Risk per trade" }],
        messages: [],
        ruleSetName: options.ruleSetName ?? "Test Rule Set",
        isGlobalScope: false,
        accountLocked: false,
        accountCooldown: false,
      };
      return json({ evaluation, conversion: null });
    }

    return json({ error: { message: `Unexpected request: ${url}` } }, 404);
  };
  return calls;
}

async function renderCalculator(accounts) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const activeAccount = accounts.find((account) => account.isDefault) ?? accounts[0] ?? null;
  const value = {
    accounts,
    activeAccount,
    setActiveAccount: () => {},
    isSwitching: false,
    refreshAccounts: () => {},
  };
  await act(async () => {
    root.render(
      createElement(
        ActiveAccountContext.Provider,
        { value },
        createElement(TradeCalculator),
      ),
    );
  });
  const trigger = () => container.querySelector('button[aria-haspopup="dialog"]');
  const dialog = () => container.querySelector('[role="dialog"]');
  const open = async () => {
    await act(async () => {
      trigger().click();
    });
    await flush(25);
  };
  const cleanup = async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  };
  return { container, trigger, dialog, open, cleanup };
}

function setNativeValue(element, value) {
  const prototype = element instanceof window.HTMLSelectElement
    ? window.HTMLSelectElement.prototype
    : element instanceof window.HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value").set;
  setter.call(element, value);
  const event = element instanceof window.HTMLSelectElement
    ? new window.Event("change", { bubbles: true })
    : new window.Event("input", { bubbles: true });
  element.dispatchEvent(event);
}

async function typeInto(container, selector, value) {
  const element = container.querySelector(selector);
  assert.ok(element, `Missing element ${selector}`);
  await act(async () => {
    setNativeValue(element, value);
  });
}

async function selectInstrument(container, symbol) {
  const input = container.querySelector("#calculator-instrument");
  assert.ok(input, "Missing instrument input");
  await act(async () => {
    setNativeValue(input, symbol);
  });
  await act(async () => {
    input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
}

async function fillTrade(container, { entry, stop, target, risk = "1" }) {
  await typeInto(container, "#calculator-entry", entry);
  await typeInto(container, "#calculator-stop", stop);
  await typeInto(container, "#calculator-target", target);
  await typeInto(container, "#calculator-risk", risk);
}

test("authenticated header variants mount the persistent Calculator trigger", () => {
  const shell = readFileSync(new URL("../src/components/dashboard/dashboard-shell.tsx", import.meta.url), "utf8");
  const notesHeader = readFileSync(new URL("../src/components/trader-notes/trader-notes-header.tsx", import.meta.url), "utf8");
  assert.match(shell, /import \{ TradeCalculator \} from "@\/components\/calculator\/trade-calculator"/);
  assert.match(shell, /<TradeCalculator\s*\/>/);
  assert.match(notesHeader, /import \{ TradeCalculator \} from "@\/components\/calculator\/trade-calculator"/);
  assert.match(notesHeader, /<TradeCalculator\s*\/>/);
});

test("the Calculator trigger is present, labelled and exposes dropdown ARIA", async () => {
  const accounts = [makeAccount()];
  createFetchMock(accounts);
  const view = await renderCalculator(accounts);
  try {
    const trigger = view.trigger();
    assert.ok(trigger);
    assert.match(trigger.textContent, /Calculator/);
    assert.equal(trigger.getAttribute("aria-haspopup"), "dialog");
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assert.equal(trigger.getAttribute("title"), "Trade Calculator");
    assert.equal(view.dialog(), null);
  } finally {
    await view.cleanup();
  }
});

test("dropdown opens, loads context and closes with the close button, Escape and outside click", async () => {
  const accounts = [makeAccount()];
  createFetchMock(accounts);
  const view = await renderCalculator(accounts);
  try {
    await view.open();
    const dialog = view.dialog();
    assert.ok(dialog);
    assert.equal(dialog.getAttribute("aria-label"), "Trade calculator");
    assert.match(dialog.textContent, /Trade Calculator/);
    assert.match(dialog.textContent, /Trading account/);
    assert.equal(view.trigger().getAttribute("aria-expanded"), "true");

    await act(async () => {
      dialog.querySelector('button[aria-label="Close calculator"]').click();
    });
    assert.equal(view.dialog(), null);
    assert.equal(view.trigger().getAttribute("aria-expanded"), "false");

    await view.open();
    const stop = view.container.querySelector("#calculator-stop");
    await act(async () => {
      stop.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.equal(view.dialog(), null);
    assert.equal(document.activeElement, view.trigger());

    await view.open();
    await act(async () => {
      document.body.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true }));
    });
    assert.equal(view.dialog(), null);
  } finally {
    await view.cleanup();
  }
});

test("keyboard behavior opens with ArrowDown, focuses inside the panel and traps Tab", async () => {
  const accounts = [makeAccount()];
  createFetchMock(accounts);
  const view = await renderCalculator(accounts);
  try {
    const trigger = view.trigger();
    trigger.focus();
    await act(async () => {
      trigger.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    await flush(25);
    assert.ok(view.dialog());
    assert.equal(document.activeElement.id, "calculator-account");

    const focusable = Array.from(
      view.container.querySelectorAll(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
      ),
    );
    const last = focusable[focusable.length - 1];
    assert.ok(last);
    last.focus();
    await act(async () => {
      last.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    });
    assert.equal(document.activeElement, trigger);
  } finally {
    await view.cleanup();
  }
});

test("calculator trigger and panel use responsive visibility and sizing classes", async () => {
  const accounts = [makeAccount()];
  createFetchMock(accounts);
  const view = await renderCalculator(accounts);
  try {
    const trigger = view.trigger();
    const labels = Array.from(trigger.querySelectorAll("span"));
    assert.ok(labels.some((label) => label.textContent === "Calculator" && /hidden sm:inline/.test(label.className)));
    assert.match(trigger.textContent, /Calculator/);
    await view.open();
    const dialog = view.dialog();
    assert.match(dialog.className, /fixed inset-x-2 top-\[4\.5rem\]/);
    assert.match(dialog.className, /max-h-\[calc\(100dvh-5\.5rem\)\]/);
    assert.match(dialog.className, /sm:absolute sm:inset-auto sm:right-0/);
    assert.match(dialog.className, /sm:w-\[min\(calc\(100vw-2rem\),560px\)\]/);
    assert.match(dialog.className, /sm:max-h-\[min\(86vh,820px\)\]/);
  } finally {
    await view.cleanup();
  }
});

test("calculator panel uses readable typography and collapsible secondary sections", async () => {
  const accounts = [makeAccount()];
  createFetchMock(accounts);
  const view = await renderCalculator(accounts);
  try {
    await view.open();
    await flush(5);
    const dialog = view.dialog();
    const heading = dialog.querySelector("h2");
    assert.ok(heading);
    assert.match(heading.className, /text-\[19px\]/);
    assert.match(heading.textContent, /Trade Calculator/);

    const accountSelect = dialog.querySelector("#calculator-account");
    const entryInput = dialog.querySelector("#calculator-entry");
    assert.match(accountSelect.className, /h-11/);
    assert.match(entryInput.className, /h-11/);
    assert.match(entryInput.className, /text-\[15px\]/);

    const costDetails = Array.from(dialog.querySelectorAll("details")).find((node) =>
      node.querySelector("summary")?.textContent?.includes("Cost assumptions"),
    );
    assert.ok(costDetails, "Expected a Cost assumptions disclosure");
    assert.equal(costDetails.hasAttribute("open"), false);

    const tinyText = Array.from(dialog.querySelectorAll('[class*="text-["]')).filter((node) => {
      const match = node.className.match(/text-\[(\d+)px\]/);
      return Boolean(match && Number(match[1]) < 12);
    });
    assert.deepEqual(
      tinyText.map((node) => node.textContent),
      [],
      "Calculator text should not drop below 12px",
    );
  } finally {
    await view.cleanup();
  }
});

test("input updates recalculate position size and monetary risk", async () => {
  const accounts = [makeAccount()];
  createFetchMock(accounts);
  const view = await renderCalculator(accounts);
  try {
    await view.open();
    await selectInstrument(view.container, "AAPL");
    await fillTrade(view.container, { entry: "100", stop: "99", target: "102", risk: "1" });
    await flush(5);
    const results = view.container.querySelector('[aria-label="Position sizing results"]');
    assert.ok(results, "Expected position sizing results");
    assert.match(results.textContent, /Allowed position size/);
    assert.match(results.textContent, /100/);
    assert.match(results.textContent, /Actual risk\s*Verified by engine\s*\$100\.00/);

    await typeInto(view.container, "#calculator-stop", "98");
    await flush(5);
    const updated = view.container.querySelector('[aria-label="Position sizing results"]');
    assert.ok(updated);
    assert.match(updated.textContent, /50/);
    assert.match(updated.textContent, /\$100\.00/);
    assert.match(updated.textContent, /shares/);
  } finally {
    await view.cleanup();
  }
});

test("switching the trading account reloads context, conversion and position size", async () => {
  const accountA = makeAccount({ id: "account-a", name: "USD Account", currency: "USD", currentBalance: 10_000, startingBalance: 10_000 });
  const accountB = makeAccount({
    id: "account-b",
    name: "EUR Account",
    currency: "EUR",
    currentBalance: 20_000,
    startingBalance: 20_000,
    isDefault: false,
  });
  const calls = createFetchMock([accountA, accountB]);
  const view = await renderCalculator([accountA, accountB]);
  try {
    await view.open();
    await selectInstrument(view.container, "AAPL");
    await fillTrade(view.container, { entry: "100", stop: "99", target: "102", risk: "1" });
    await flush(5);
    assert.match(view.container.querySelector('[aria-label="Position sizing results"]').textContent, /100/);

    const accountSelect = view.container.querySelector("#calculator-account");
    await act(async () => {
      setNativeValue(accountSelect, "account-b");
    });
    await flush(800);

    assert.ok(calls.some((call) => call.pathname === "/api/calculator/context" && call.search.includes("accountId=account-b")));
    assert.ok(calls.some((call) => call.pathname === "/api/fx/rate" && call.search.includes("from=USD") && call.search.includes("to=EUR")));
    assert.equal(view.container.querySelector("#calculator-risk").value, "1");
    const results = view.container.querySelector('[aria-label="Position sizing results"]');
    assert.ok(results);
    assert.match(view.container.querySelector("#calculator-account").selectedOptions[0].textContent, /EUR/);
    assert.match(results.textContent, /200/);
    assert.match(results.textContent, /€200\.00/);
  } finally {
    await view.cleanup();
  }
});

test("invalid directional input shows a useful validation message instead of a result", async () => {
  const accounts = [makeAccount()];
  const calls = createFetchMock(accounts);
  const view = await renderCalculator(accounts);
  try {
    await view.open();
    await selectInstrument(view.container, "AAPL");
    await fillTrade(view.container, { entry: "100", stop: "101", target: "102", risk: "1" });
    await flush(5);

    const messages = view.container.querySelector('[aria-label="Validation messages"]');
    assert.ok(messages);
    assert.match(messages.textContent, /stop loss/i);
    assert.match(messages.textContent, /must be below entry/i);
    assert.equal(view.container.querySelector("#calculator-stop").getAttribute("aria-invalid"), "true");
    assert.equal(view.container.querySelector('[aria-label="Position sizing results"]'), null);
    assert.equal(calls.some((call) => call.pathname === "/api/calculator/preview"), false);
  } finally {
    await view.cleanup();
  }
});

test("governance preview shows the authoritative verdict, reasons and limiting rules", async () => {
  const accounts = [makeAccount()];
  const calls = createFetchMock(accounts, {
    ruleSetName: "Server Governance Set",
    preview: {
      verdict: "BLOCK",
      triggeredRules: [
        {
          ruleId: "rule-rr",
          ruleName: "Minimum reward-to-risk",
          message: "Risk-to-reward must be at least 2.",
          consequence: "BLOCK",
          classification: "hard",
          metric: "min_rr",
          actualValue: 1,
          threshold: 2,
          operator: "<",
        },
      ],
      passedRules: [{ ruleName: "Risk per trade" }],
      messages: ["Trade blocked by server rules."],
      ruleSetName: "Server Governance Set",
      isGlobalScope: true,
      accountLocked: false,
      accountCooldown: false,
    },
  });
  const view = await renderCalculator(accounts);
  try {
    await view.open();
    await selectInstrument(view.container, "AAPL");
    await fillTrade(view.container, { entry: "100", stop: "99", target: "102", risk: "1" });
    await flush(500);

    assert.ok(calls.some((call) => call.pathname === "/api/calculator/preview" && call.init.method === "POST"));
    const governance = view.container.querySelector('[aria-label="Governance"]');
    assert.ok(governance);
    assert.match(governance.textContent, /BLOCK/);
    assert.match(governance.textContent, /Server Governance Set/);
    assert.match(governance.textContent, /Minimum reward-to-risk/);
    assert.match(governance.textContent, /Risk-to-reward must be at least 2\./);
    assert.match(governance.textContent, /min_rr · < · 2/);
    assert.match(governance.textContent, /consequence: BLOCK/);
    assert.match(governance.textContent, /Trade blocked by server rules\./);
    assert.ok(governance.querySelector('[aria-label="Triggered rules"]'));

    const previewCall = calls.find((call) => call.pathname === "/api/calculator/preview");
    const body = JSON.parse(previewCall.init.body);
    assert.equal(body.accountId, "account-a");
    assert.equal(body.tradeIntent.symbol, "AAPL");
    assert.equal(body.tradeIntent.side, "long");
    assert.ok(body.tradeIntent.quantity > 0);
  } finally {
    await view.cleanup();
  }
});
