import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import http from "node:http";
import https from "node:https";
import {
  applyPageConfig,
  attachErrorCollector,
  startRelay,
  startViteDevServer,
} from "../scripts/test-harness.mjs";

function httpGet(url, { rejectUnauthorized = true } = {}) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith("https:") ? https : http;
    const request = client.get(url, { rejectUnauthorized }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        resolve({
          status: response.statusCode,
          headers: response.headers,
          body: Buffer.concat(chunks).toString("utf8"),
        });
      });
    });
    request.on("error", reject);
    request.setTimeout(10000, () => {
      request.destroy(new Error("request timed out"));
    });
  });
}

test("harness starts isolated Vite and relay servers on ephemeral ports", async () => {
  let vite;
  let relay;
  try {
    vite = await startViteDevServer();
    assert.ok(vite.port > 0);
    assert.notEqual(vite.port, 5173);
    assert.notEqual(vite.port, 4174);
    assert.notEqual(vite.port, 4175);
    assert.match(vite.baseUrl, /^http:\/\/127\.0\.0\.1:\d+\/$/);

    const page = await httpGet(vite.baseUrl);
    assert.equal(page.status, 200);
    assert.match(page.body, /<div id="app">/);

    relay = await startRelay({
      allowedOrigins: [vite.baseUrl.replace(/\/$/, "")],
    });
    assert.ok(relay.port > 0);
    assert.notEqual(relay.port, 4174);
    assert.notEqual(relay.port, 5173);
    assert.ok(relay.httpsPort > 0);
    assert.notEqual(relay.httpsPort, 4175);

    const health = await httpGet(`${relay.baseUrl}/health`);
    assert.equal(health.status, 200);
    assert.match(health.body, /ok/i);

    const secureHealth = await httpGet(`${relay.httpsBaseUrl}/health`, {
      rejectUnauthorized: false,
    });
    assert.equal(secureHealth.status, 200);

    const savedRelayPort = relay.port;
    const closeRelay = relay.close;
    await closeRelay();
    await closeRelay();
    relay = null;
    await assert.rejects(() => httpGet(`http://127.0.0.1:${savedRelayPort}/health`));

    await vite.close();
    await vite.close();
    vite = null;
  } finally {
    await relay?.close().catch(() => {});
    await vite?.close().catch(() => {});
  }
});

test("applyPageConfig injects relay ports before page scripts and preserves other config", async () => {
  let captured = null;
  const context = {
    addInitScript(script, arg) {
      captured = { script, arg };
      return Promise.resolve();
    },
  };
  globalThis.__TARMAC_CONFIG__ = { existing: true };
  try {
    await applyPageConfig(context, { relayPort: 4444, relayHttpsPort: 4445, ignored: undefined });
    assert.ok(captured);
    assert.deepEqual(captured.arg, { relayPort: 4444, relayHttpsPort: 4445 });
    captured.script(captured.arg);
    assert.deepEqual(globalThis.__TARMAC_CONFIG__, {
      existing: true,
      relayPort: 4444,
      relayHttpsPort: 4445,
    });
  } finally {
    delete globalThis.__TARMAC_CONFIG__;
  }
});

test("attachErrorCollector records unexpected failures and supports scoped allowances", () => {
  class FakePage extends EventEmitter {
    emitConsole(type, text) {
      this.emit("console", { type: () => type, text: () => text });
    }
    emitResponse(status, url, resourceType) {
      this.emit("response", {
        status: () => status,
        url: () => url,
        request: () => ({ resourceType: () => resourceType }),
      });
    }
    emitRequestFailed(method, url, errorText) {
      this.emit("requestfailed", {
        method: () => method,
        url: () => url,
        failure: () => ({ errorText }),
      });
    }
  }
  const page = new FakePage();
  const collector = attachErrorCollector(page);
  page.emit("pageerror", new Error("boom"));
  page.emitConsole("error", "console boom");
  page.emitConsole("warning", "ignored warning");
  page.emitRequestFailed("GET", "http://127.0.0.1:1/model.glb", "net::ERR_FAILED");
  page.emitResponse(500, "http://127.0.0.1:1/", "document");
  page.emitResponse(404, "http://127.0.0.1:1/image.png", "image");

  assert.equal(collector.entries.length, 4);
  assert.equal(collector.unexpected().length, 4);
  assert.throws(() => collector.assertClean(), /Unexpected browser errors \(4\)/);

  const scopedPage = new FakePage();
  const scopedCollector = attachErrorCollector(scopedPage, {
    allow: (entry) => entry.kind === "console" && /console boom/.test(entry.text),
  });
  scopedPage.emitConsole("error", "console boom");
  scopedPage.emit("pageerror", new Error("other"));
  assert.equal(scopedCollector.entries.length, 2);
  assert.equal(scopedCollector.unexpected().length, 1);
  assert.throws(() => scopedCollector.assertClean(), /pageerror: Error: other/);
});
