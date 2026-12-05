const base = "http://localhost:3001";
const email = "tradernotes.qa@edgepro.test";
const password = "EdgePro12345";

const res = await fetch(`${base}/api/auth/sign-in/email`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: base },
  body: JSON.stringify({ email, password }),
});
const cookies = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]);
const cookie = cookies.join("; ");
console.log("sign-in", res.status, "cookies", cookies.map((c) => c.split("=")[0]));
if (!res.ok) console.log(await res.text());

for (const path of ["/trader-notes", "/trader-notes/workspace/007894f5-2311-4839-9034-9b42820adb53"]) {
  const page = await fetch(base + path, { headers: { cookie }, redirect: "manual" });
  const html = await page.text();
  console.log(`\n${path} -> ${page.status} location=${page.headers.get("location")}`);
  console.log("title:", (html.match(/<title>(.*?)<\/title>/) ?? [])[1]);
  for (const needle of ["Workspaces", "New workspace", "Trader Notes", "Create your first workspace", "No pages yet", "Workspace not found", "Workspace could"]) {
    if (html.includes(needle)) console.log("  contains:", needle);
  }
  console.log("  length:", html.length);
}
