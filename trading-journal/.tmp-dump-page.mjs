const base = "http://localhost:3001";
const email = "tradernotes.qa@edgepro.test";
const password = "EdgePro12345";
const res = await fetch(`${base}/api/auth/sign-in/email`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: base },
  body: JSON.stringify({ email, password }),
});
const cookie = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
const page = await fetch(`${base}/trader-notes`, { headers: { cookie } });
const html = await page.text();
const fs = await import("node:fs/promises");
const os = await import("node:os");
const path = await import("node:path");
const target = path.join(os.tmpdir(), "tn-page.html");
await fs.writeFile(target, html);
console.log("saved", target, html.length);
for (const needle of ["Create your first workspace", "Loading Trader Notes", "Workspaces", "error", "Trader Notes", "tn-scope", "New workspace"]) {
  console.log(needle, "=>", html.split(needle).length - 1);
}
console.log("tail:", html.slice(-1200));
