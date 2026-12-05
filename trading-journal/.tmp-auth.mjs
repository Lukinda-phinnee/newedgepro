const base = "http://localhost:3001";
const email = process.env.TN_EMAIL || "tradernotes.qa@edgepro.test";
const password = process.env.TN_PASSWORD || "EdgePro12345";

function cookieHeader(setCookies) {
  return setCookies.map((c) => c.split(";")[0]).join("; ");
}

async function attempt(label, path, body) {
  const res = await fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: base },
    body: JSON.stringify(body),
    redirect: "manual",
  });
  const text = await res.text();
  const setCookies = res.headers.getSetCookie?.() ?? [];
  console.log(`\n[${label}] status=${res.status}`);
  console.log("body:", text.slice(0, 600));
  console.log("set-cookie:", setCookies.map((c) => c.split(";")[0]));
  return { res, text, setCookies };
}

const signUp = await attempt("sign-up", "/api/auth/sign-up/email", { email, password, name: "QA Trader" });

let cookies = signUp.setCookies;
if (cookies.length === 0) {
  const signIn = await attempt("sign-in", "/api/auth/sign-in/email", { email, password });
  cookies = signIn.setCookies;
}

if (cookies.length) {
  const cookie = cookieHeader(cookies);
  const page = await fetch(base + "/trader-notes", { headers: { cookie }, redirect: "manual" });
  console.log("\n[/trader-notes] status=", page.status, "location=", page.headers.get("location"));
  console.log("title:", ((await page.text()).match(/<title>(.*?)<\/title>/) || [])[1]);
  const fs = await import("node:fs/promises");
  await fs.writeFile(new URL("./.tmp-cookies.json", import.meta.url), JSON.stringify({ email, password, cookie }, null, 2));
  console.log("cookies saved");
}
