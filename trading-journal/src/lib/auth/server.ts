import { createNeonAuth } from "@neondatabase/auth/next/server";

type NeonAuthInstance = ReturnType<typeof createNeonAuth>;

let cachedInstance: NeonAuthInstance | null = null;
let cachedBaseUrl: string | null = null;

export function getAuth(): NeonAuthInstance {
  const baseUrl = process.env.NEON_AUTH_BASE_URL;
  const cookieSecret = process.env.NEON_AUTH_COOKIE_SECRET;
  if (!cookieSecret) {
    throw new Error("NEON_AUTH_COOKIE_SECRET must be configured on the server.");
  }
  if (!baseUrl) {
    throw new Error("NEON_AUTH_BASE_URL must be configured on the server.");
  }

  // If already initialized with a real baseUrl that hasn't changed, reuse it.
  if (cachedInstance && cachedBaseUrl && cachedBaseUrl === baseUrl) {
    return cachedInstance;
  }

  cachedBaseUrl = baseUrl;
  cachedInstance = createNeonAuth({
    baseUrl,
    cookies: {
      secret: cookieSecret,
    },
  });
  return cachedInstance;
}

// Lazy proxy forwarding every property/method access to getAuth() at call-time.
export const auth: NeonAuthInstance = new Proxy({} as NeonAuthInstance, {
  get(_target, prop) {
    const instance = getAuth();
    const value = (instance as Record<string | symbol, unknown>)[prop];
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
