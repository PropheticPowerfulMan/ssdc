import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const supplied = process.env.SSDC_TEST_URL;
const base =
  supplied ||
  `http://127.0.0.1:5183/${process.env.GITHUB_ACTIONS ? "ssdc/" : ""}`;
let server, browser;
try {
  if (!supplied) {
    server = spawn(
      process.execPath,
      [
        path.join(root, "node_modules/vite/bin/vite.js"),
        "preview",
        "--host",
        "127.0.0.1",
        "--port",
        "5183",
        "--strictPort",
      ],
      { cwd: root, stdio: "pipe", windowsHide: true },
    );
    let serverLog = "";
    server.stdout.on("data", (chunk) => {
      serverLog += chunk.toString();
    });
    server.stderr.on("data", (chunk) => {
      serverLog += chunk.toString();
    });
    let failure;
    server.once("error", (error) => (failure = error));
    let ready = false;
    for (let attempt = 0; attempt < 250; attempt++) {
      if (failure) throw failure;
      if (server.exitCode !== null)
        throw new Error("Preview server stopped before readiness");
      try {
        if ((await fetch(base, { signal: AbortSignal.timeout(2000) })).ok) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assert.ok(ready, "Preview server did not become ready: " + serverLog);
  }
  const executablePath =
    process.env.PLAYWRIGHT_CHROMIUM_PATH ||
    (process.platform === "win32"
      ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
      : undefined);
  browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });
  for (const width of [320, 390, 768, 1440]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      serviceWorkers: "block",
    });
    const page = await context.newPage();
    const apiRequests = [];
    await page.route("https://fonts.googleapis.com/**", (r) => r.abort());
    await page.route("https://fonts.gstatic.com/**", (r) => r.abort());
    await page.route("**/api/**", (r) => {
      apiRequests.push(r.request().url());
      return r.abort();
    });
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await page
      .getByRole("button", { name: "Explorer la démonstration" })
      .click();
    const navigate = async (name) => {
      if (width < 1024)
        await page.getByRole("button", { name: /Ouvrir le menu/ }).click();
      await page
        .getByRole("navigation", { name: "Navigation principale" })
        .getByRole("button", { name, exact: true })
        .click();
    };
    await navigate("Demandes d’accès");
    await page
      .getByText("Exercice interactif sur données fictives", { exact: true })
      .waitFor();
    if (width <= 760) {
      const button = page.getByRole("button", {
        name: "Déposer un document",
        exact: true,
      });
      const bounds = await button.boundingBox();
      const icon = await button.locator("svg").boundingBox();
      assert.ok(
        Math.abs(bounds.x + bounds.width / 2 - icon.x - icon.width / 2) < 0.5,
        "Upload + is horizontally centered",
      );
      assert.ok(
        Math.abs(bounds.y + bounds.height / 2 - icon.y - icon.height / 2) < 0.5,
        "Upload + is vertically centered",
      );
    }
    const incoming = page
      .locator(".access-card")
      .filter({ hasText: "Lecteur fictif A" });
    await incoming
      .getByRole("button", { name: "Approuver", exact: true })
      .click();
    await incoming.getByLabel("Durée maximale").selectOption("4");
    await incoming
      .getByRole("button", { name: "Confirmer la simulation", exact: true })
      .click();
    await incoming.getByText("Accès actif", { exact: true }).waitFor();
    await incoming.getByRole("button", { name: "Révoquer l’accès" }).click();
    await incoming
      .getByRole("button", { name: "Confirmer la simulation", exact: true })
      .click();
    await incoming.getByText("Accès révoqué", { exact: true }).waitFor();
    await page
      .getByRole("button", { name: "Réinitialiser l’exercice" })
      .click();
    await incoming
      .getByRole("button", { name: "Refuser", exact: true })
      .click();
    await incoming
      .getByLabel(/Motif de décision/)
      .fill("Justification fictive insuffisante pour cette mission.");
    await incoming
      .getByRole("button", { name: "Confirmer la simulation", exact: true })
      .click();
    await incoming.getByText("Refusée", { exact: true }).waitFor();
    const own = page
      .locator(".access-card")
      .filter({ hasText: "Agent de démonstration" });
    await own.getByRole("button", { name: "Annuler ma demande" }).click();
    await own
      .getByRole("button", { name: "Confirmer la simulation", exact: true })
      .click();
    await own.getByText("Annulée", { exact: true }).waitFor();
    await page.getByLabel("Identifiant du document").selectOption("DEMO-004");
    await page
      .getByLabel("Justification du besoin d’en connaître")
      .fill("Exercice de consultation pour une mission entièrement fictive.");
    await page
      .getByRole("button", { name: "Transmettre la demande fictive" })
      .click();
    await page
      .locator(".access-card")
      .filter({ hasText: "DEMO-004" })
      .waitFor();
    await page.getByLabel("Identifiant du document").selectOption("DEMO-004");
    await page
      .getByLabel("Justification du besoin d’en connaître")
      .fill("Une seconde demande fictive ne doit pas créer de doublon.");
    await page
      .getByRole("button", { name: "Transmettre la demande fictive" })
      .click();
    await page
      .getByRole("alert")
      .filter({ hasText: "déjà en attente" })
      .waitFor();
    assert.equal(
      await page
        .locator(".access-card")
        .filter({ hasText: "DEMO-004" })
        .count(),
      1,
    );
    await page
      .getByRole("button", { name: "En attente", exact: false })
      .filter({ has: page.locator("b") })
      .click();
    assert.equal(await page.locator(".access-card").count(), 1);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
      `Horizontal overflow at ${width}`,
    );
    if (width === 1440) {
      const geometry = await page.evaluate(() => ({
        shell: document.querySelector(".shell").getBoundingClientRect().x,
        sidebar: document.querySelector(".sidebar").getBoundingClientRect()
          .right,
        margin: getComputedStyle(document.querySelector(".shell")).marginLeft,
        viewport: innerWidth,
        classes: document.querySelector(".app").className,
        scrollX,
      }));
      console.log("Desktop geometry:", JSON.stringify(geometry));
      await page.waitForFunction(
        () =>
          document.querySelector(".shell").getBoundingClientRect().x >=
          document.querySelector(".sidebar").getBoundingClientRect().right - 1,
      );
    }
    if (process.env.SSDC_SCREENSHOT_DIR) {
      await mkdir(process.env.SSDC_SCREENSHOT_DIR, { recursive: true });
      await page
        .getByRole("combobox", { name: "Statut", exact: true })
        .selectOption("all");
      await page.evaluate(() => {
        document.activeElement?.blur();
        window.scrollTo(0, 0);
      });
      const notificationClose = page.getByRole("button", {
        name: "Fermer la notification",
      });
      if (await notificationClose.isVisible()) await notificationClose.click();
      await page.screenshot({
        path: path.join(process.env.SSDC_SCREENSHOT_DIR, `access-${width}.png`),
        fullPage: false,
        animations: "disabled",
      });
    }
    await page.getByRole("button", { name: "Changer le thème" }).click();
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    if (process.env.SSDC_SCREENSHOT_DIR && width === 1440) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: path.join(
          process.env.SSDC_SCREENSHOT_DIR,
          "access-dark-desktop.png",
        ),
        fullPage: false,
        animations: "disabled",
      });
    }
    await navigate("Journal d’audit");
    await page
      .getByText("Autorisation révoquée", { exact: true })
      .first()
      .waitFor();
    await page
      .getByText("Demande d’accès annulée", { exact: true })
      .first()
      .waitFor();
    assert.deepEqual(
      apiRequests,
      [],
      "Public exercise must never call the API",
    );
    await context.close();
    console.log(
      `${width}px: request, duplicate, approval, refusal, cancellation, revocation, filters, audit and responsive layout OK`,
    );
  }
} finally {
  await browser?.close();
  server?.kill();
}
