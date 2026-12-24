import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createControllerServer } from "./controller-server.mjs";

/**
 * Start a self-contained Vite dev server on an ephemeral loopback port.
 * configFile:false bypasses vite.config.js and its 4174/4175 relay plugin so
 * browser suites never collide with a developer's running dev server.
 */
export async function startViteDevServer({
  root = process.cwd(),
  host = "127.0.0.1",
  port = 0,
  logLevel = "error",
} = {}) {
  const { createServer } = await import("vite");
  const server = await createServer({
    root,
    configFile: false,
    logLevel,
    server: {
      host,
      port,
      strictPort: false,
    },
  });
  await server.listen();
  const address = server.httpServer?.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    await server.close();
  }
  return {
    server,
    port: actualPort,
    host,
    baseUrl: `http://${host}:${actualPort}/`,
    close,
  };
}

/**
 * Start the phone-controller relay on ephemeral HTTP/HTTPS ports with a
 * throwaway TLS cache directory. Reads the real bound ports from the servers
 * rather than trusting configured port numbers.
 */
export async function startRelay({
  root = process.cwd(),
  host = "127.0.0.1",
  allowedOrigins,
  lan = "127.0.0.1",
  token,
  logger = null,
  rateLimit,
  maxRooms,
  maxPadsPerRoom,
} = {}) {
  const tempDir = await mkdtemp(join(tmpdir(), "tarmac-relay-"));
  const tlsCache = join(tempDir, "controller-tls.json");
  const relay = createControllerServer({
    port: 0,
    httpsPort: 0,
    host,
    root,
    logger,
    tlsCache,
    ...(allowedOrigins ? { allowedOrigins } : {}),
    lan,
    ...(token ? { token } : {}),
    ...(rateLimit ? { rateLimit } : {}),
    ...(maxRooms ? { maxRooms } : {}),
    ...(maxPadsPerRoom ? { maxPadsPerRoom } : {}),
  });
  await relay.listen();
  const httpAddress = relay.server?.address();
  const secureAddress = relay.secureServer?.address();
  const actualPort = typeof httpAddress === "object" && httpAddress ? httpAddress.port : 0;
  const actualHttpsPort =
    typeof secureAddress === "object" && secureAddress ? secureAddress.port : null;
  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    try {
      await relay.close();
    } finally {
      await removeTempDir(tempDir);
    }
  }
  return {
    relay,
    port: actualPort,
    httpsPort: actualHttpsPort,
    secure: actualHttpsPort !== null,
    host,
    baseUrl: `http://${host}:${actualPort}`,
    httpsBaseUrl: actualHttpsPort ? `https://${host}:${actualHttpsPort}` : null,
    close,
  };
}

/**
 * Install test-only runtime config before any page script runs. The game
 * reads window.__TARMAC_CONFIG__ alongside its production defaults.
 */
export async function applyPageConfig(context, config = {}) {
  const clean = {};
  for (const [key, value] of Object.entries(config)) {
    if (value !== undefined && value !== null) clean[key] = value;
  }
  if (typeof context?.addInitScript !== "function") {
    throw new Error("applyPageConfig requires a browser context with addInitScript");
  }
  await context.addInitScript((injected) => {
    const root = globalThis;
    const current =
      root.__TARMAC_CONFIG__ && typeof root.__TARMAC_CONFIG__ === "object"
        ? root.__TARMAC_CONFIG__
        : {};
    root.__TARMAC_CONFIG__ = { ...current, ...injected };
  }, clean);
}

/**
 * Collect unexpected browser failures for a page. `allow` is an optional
 * predicate reserved for scoped negative scenarios in relay tests.
 */
export function attachErrorCollector(page, { allow } = {}) {
  const entries = [];
  const record = (entry) => {
    entries.push(entry);
  };
  page.on("pageerror", (error) => {
    record({
      kind: "pageerror",
      text: error?.stack ?? error?.message ?? String(error),
    });
  });
  page.on("console", (message) => {
    if (message?.type?.() === "error") {
      record({ kind: "console", text: message.text?.() ?? "" });
    }
  });
  page.on("requestfailed", (request) => {
    const url = request?.url?.() ?? "";
    const method = request?.method?.() ?? "GET";
    const reason = request?.failure?.()?.errorText ?? "";
    record({
      kind: "requestfailed",
      url,
      text: `${method} ${url} ${reason}`.trim(),
    });
  });
  page.on("response", (response) => {
    const status = response?.status?.() ?? 0;
    if (status < 400) return;
    const request = response.request?.();
    const resourceType = request?.resourceType?.() ?? "";
    if (resourceType !== "document") return;
    const url = response.url?.() ?? "";
    record({ kind: "response", url, text: `${status} ${url}` });
  });

  const unexpected = () => {
    if (typeof allow !== "function") return entries.slice();
    return entries.filter((entry) => {
      try {
        return !allow(entry);
      } catch {
        return true;
      }
    });
  };

  const assertClean = () => {
    const bad = unexpected();
    if (bad.length === 0) return;
    throw new Error(
      `Unexpected browser errors (${bad.length}):\n${bad
        .map((entry) => `${entry.kind}: ${entry.text}`)
        .join("\n")}`
    );
  };

  return { entries, errors: entries, unexpected, assertClean };
}

export async function removeTempDir(dir) {
  if (!dir) return;
  await rm(dir, { recursive: true, force: true }).catch(() => {});
}
