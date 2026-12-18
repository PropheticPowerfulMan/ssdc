import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { chromium } from "playwright";

// Use the exact build under test. Serve both releases from memory without
// changing dist, the GitHub Pages URL, or any installed browser profile.
const dist = path.resolve(import.meta.dirname, "../dist");
const manifest = JSON.parse(
  await readFile(path.join(dist, "app-version.json"), "utf8"),
);
const versionA = manifest.version;
assert.equal(manifest.app, "ssdc-rdc");
assert.match(versionA, /^[a-f0-9]{64}$/);
assert.ok(["/", "/ssdc/"].includes(manifest.scope), "Unexpected base URL");
const versionB = createHash("sha256")
  .update("exercise-" + versionA)
  .digest("hex");
const releaseFiles = new Map();
for (const file of ["index.html", "sw.js", "app-version.json"]) {
  const source = await readFile(path.join(dist, file), "utf8");
  assert.ok(
    source.includes(versionA),
    file + " does not include the release identifier",
  );
  releaseFiles.set(file, source);
}

let release = versionA;
let versionResponse = "valid";
let requestsEnabled = true;
const mime = {
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".pdf": "application/pdf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};
const server = createServer(async (req, res) => {
  try {
    if (!requestsEnabled) return res.destroy();
    const url = new URL(req.url, "http://127.0.0.1");
    if (req.method !== "GET" || !url.pathname.startsWith(manifest.scope))
      return res.writeHead(404).end();
    const name =
      decodeURIComponent(url.pathname.slice(manifest.scope.length)) ||
      "index.html";
    const file = path.resolve(dist, name);
    if (!file.startsWith(dist + path.sep) || name.includes("\\"))
      return res.writeHead(404).end();
    // Disabling HTTP caching ensures the offline assertion requires Cache Storage.
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Type",
      mime[path.extname(file)] || "application/octet-stream",
    );
    if (name === "app-version.json") {
      if (versionResponse === "unavailable") return res.writeHead(503).end();
      if (versionResponse === "invalid")
        return res.end(JSON.stringify({ ...manifest, version: "invalid" }));
    }
    const source = releaseFiles.get(name);
    res.end(
      source === undefined
        ? await readFile(file)
        : source.replaceAll(versionA, release),
    );
  } catch {
    res.writeHead(404).end();
  }
});

async function verifyController(page, expectedVersion) {
  await page.waitForFunction(
    () => navigator.serviceWorker.controller?.state === "activated",
  );
  const actual = await page.evaluate(async () => {
    const { port1, port2 } = new MessageChannel();
    try {
      return await new Promise((resolve, reject) => {
        const timer = window.setTimeout(
          () => reject(new Error("GET_VERSION timeout")),
          10000,
        );
        port1.onmessage = ({ data }) => {
          window.clearTimeout(timer);
          resolve(typeof data === "string" ? data : data?.version);
        };
        navigator.serviceWorker.controller.postMessage(
          { type: "GET_VERSION" },
          [port2],
        );
      });
    } finally {
      port1.close();
    }
  });
  assert.equal(
    actual,
    expectedVersion,
    "Active service worker must match the HTML release",
  );
}

const explorer = (page) =>
  page.getByRole("button", { name: "Explorer la démonstration" });
const mandatory = (page) =>
  page.getByRole("dialog", { name: "Mise à jour obligatoire" });
const manual = (page) =>
  page.getByRole("button", { name: "Vérifier les mises à jour" });
async function assertUsable(page, version) {
  await explorer(page).waitFor({ state: "visible" });
  assert.equal(
    await page.locator('meta[name="ssdc-version"]').getAttribute("content"),
    version,
  );
  assert.equal(
    await mandatory(page).isVisible(),
    false,
    "Login unexpectedly blocked",
  );
  await explorer(page).click({ trial: true, timeout: 8000 });
  await verifyController(page, version);
}

let browser;
let step = "launch";
const watchdog = setTimeout(() => {
  console.error("Release test timeout during " + step);
  process.exit(1);
}, 150000);
watchdog.unref();
try {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const base = "http://127.0.0.1:" + server.address().port + manifest.scope;
  const executablePath =
    process.env.PLAYWRIGHT_CHROMIUM_PATH ||
    (process.platform === "win32"
      ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
      : undefined);
  browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });
  const context = await browser.newContext({
    serviceWorkers: "allow",
    viewport: { width: 390, height: 844 },
  });
  await context.route("https://fonts.googleapis.com/**", (route) =>
    route.abort(),
  );
  await context.route("https://fonts.gstatic.com/**", (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  step = "load initial application and controller";
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await assertUsable(page, versionA);
  console.log(
    "Release A opens with a real service worker and an unblocked login.",
  );

  for (const mode of ["invalid", "unavailable"]) {
    step = "check " + mode;
    versionResponse = mode;
    const [response] = await Promise.all([
      page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
            manifest.scope + "app-version.json" &&
          response.status() === (mode === "unavailable" ? 503 : 200),
      ),
      manual(page).click(),
    ]);

    if (mode === "invalid")
      assert.equal((await response.json()).version, "invalid");
    // A 503 may have no body. Wait for the application to finish its check.
    await page
      .getByRole("status")
      .filter({ hasText: "Vérification indisponible" })
      .waitFor();
    await manual(page).click({ trial: true, timeout: 10000 });
    await assertUsable(page, versionA);
    console.log(
      "Update check (" + mode + ") keeps the existing release usable.",
    );
  }

  versionResponse = "valid";
  // A second tab with a draft must survive another tab activating the new worker.
  step = "prepare draft";
  const draft = await context.newPage();
  await draft.goto(base, { waitUntil: "domcontentloaded" });
  await explorer(draft).click();
  await draft
    .getByRole("button", { name: "Déposer un document", exact: true })
    .click();
  const title = draft.locator('input[name="title"]');
  await title.fill("Dossier de test");
  step = "update to release B";
  release = versionB;
  await manual(page).click();
  const dialog = mandatory(page);
  await dialog.waitFor({ state: "visible" });
  await page.keyboard.press("Escape");
  assert.equal(
    await dialog.isVisible(),
    true,
    "Escape must not dismiss a required update",
  );
  const install = dialog.getByRole("button", {
    name: "Mettre à jour maintenant",
  });
  await install.waitFor({ state: "visible" });
  await Promise.all([
    page.waitForEvent("domcontentloaded", { timeout: 60000 }),
    install.click({ timeout: 45000 }),
  ]);
  await assertUsable(page, versionB);
  step = "verify draft retention";
  await draft.evaluate(() => window.dispatchEvent(new Event("online")));
  const gate = mandatory(draft);
  await gate.waitFor();
  await draft.keyboard.press("Escape");
  const submit = gate.getByRole("button", { name: "Mettre à jour maintenant" });
  assert.ok(await submit.isDisabled());
  await gate.getByRole("button", { name: /Terminer ma saisie/ }).click();
  assert.equal(await title.inputValue(), "Dossier de test");
  await title.fill("Dossier modifié");
  await draft.getByRole("button", { name: /Revenir à la mise à jour/ }).click();
  assert.equal(await title.inputValue(), "Dossier modifié");
  assert.equal(
    await gate.getByRole("button", { name: /Terminer ma saisie/ }).count(),
    0,
  );
  await gate.getByRole("checkbox").check();
  assert.ok(await submit.isEnabled());
  await draft.close();
  console.log(
    "An unsent form survives activation by a second tab and requires confirmation.",
  );
  console.log(
    "Mandatory update activated release B and reloaded the matching HTML.",
  );

  // Simulate reopening after a deployment with an older accepted build.
  step = "reopen application";
  await page.evaluate(
    ([scope, version]) =>
      localStorage.setItem("ssdc:accepted-release:" + scope, version),
    [manifest.scope, versionA],
  );
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await mandatory(page)
    .getByRole("button", { name: "Mettre à jour maintenant" })
    .click();
  await mandatory(page).waitFor({ state: "hidden" });
  await assertUsable(page, versionB);
  console.log("Reopening after a deployment requires acceptance once.");
  // Re-open at the canonical URL. Disallow the server even for browser versions
  // whose offline emulation does not affect requests issued by the worker itself.
  step = "offline navigation";
  requestsEnabled = false;
  await context.setOffline(true);
  const offline = await context.newPage();
  await offline.goto(base, { waitUntil: "domcontentloaded" });
  await assertUsable(offline, versionB);
  await explorer(offline).click();
  await offline
    .getByRole("heading", { name: "Tableau de bord", exact: true })
    .waitFor();
  console.log(
    "The updated login and demonstration reopen offline on release B.",
  );
} finally {
  step = "close Chromium";
  await browser?.close();
  server.closeAllConnections();
  server.close();
}
