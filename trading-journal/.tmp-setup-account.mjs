const base = "http://localhost:3001";
const email = "tradernotes.qa@edgepro.test";
const password = "EdgePro12345";

const signIn = await fetch(`${base}/api/auth/sign-in/email`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: base },
  body: JSON.stringify({ email, password }),
});
const cookie = (signIn.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
console.log("sign-in:", signIn.status);

const accounts = await fetch(`${base}/api/accounts`, { headers: { cookie } });
const accountData = await accounts.json();
console.log("accounts:", accounts.status, Array.isArray(accountData.accounts) ? accountData.accounts.length : accountData);

if (!accountData.accounts?.length) {
  const created = await fetch(`${base}/api/accounts`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie, Origin: base },
    body: JSON.stringify({
      accountType: "demo",
      name: "QA Evaluation Account",
      startingBalance: 25000,
      currency: "USD",
      maxDailyLossPercent: 2,
      maxDrawdownPercent: 5,
      profitTargetPercent: 8,
      maxTradesPerDay: 4,
      riskPerTradePercent: 1,
    }),
  });
  console.log("create account:", created.status, (await created.text()).slice(0, 300));
}

for (const path of ["/trader-notes"]) {
  const page = await fetch(base + path, { headers: { cookie }, redirect: "manual" });
  const html = await page.text();
  console.log(`\n${path} -> ${page.status} location=${page.headers.get("location")} length=${html.length}`);
  for (const needle of ["Create your first workspace", "Workspaces", "New workspace", "All workspaces", "Loading Trader Notes", "onboarding"]) {
    console.log("  ", needle, "=>", html.split(needle).length - 1);
  }
  const fs = await import("node:fs/promises");
  const os = await import("node:os");
  const pathMod = await import("node:path");
  const target = pathMod.join(os.tmpdir(), "tn-page.html");
  await fs.writeFile(target, html);
  console.log("saved", target);
}
