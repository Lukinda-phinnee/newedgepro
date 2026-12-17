export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const [dns, net] = await Promise.all([import("node:dns"), import("node:net")]);
    dns.setDefaultResultOrder("ipv4first");
    net.setDefaultAutoSelectFamily?.(false);
  }
}
