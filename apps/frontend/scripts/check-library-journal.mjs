import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const screenshots = process.env.SSDC_SCREENSHOT_DIR;
const windowsChrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const executablePath =
  process.env.PLAYWRIGHT_CHROMIUM_PATH ||
  (process.platform === "win32" && existsSync(windowsChrome)
    ? windowsChrome
    : undefined);

let server, browser;
let base = process.env.SSDC_TEST_URL;
const button = (scope, name) =>
  scope.getByRole("button", { name, exact: true });

async function navigate(page, width, name) {
  if (width < 1024) await button(page, "Ouvrir le menu").click();
  await button(
    page.getByRole("navigation", { name: "Navigation principale" }),
    name,
  ).click();
  await page.getByRole("heading", { level: 1, name, exact: true }).waitFor();
}

async function checkLayout(page, section, width, name) {
  const geometry = await section.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return {
      left: bounds.left,
      right: bounds.right,
      width: innerWidth,
      pageOverflow: document.documentElement.scrollWidth - innerWidth,
      sectionOverflow: element.scrollWidth - element.clientWidth,
    };
  });
  assert.ok(
    geometry.pageOverflow <= 1 &&
      geometry.sectionOverflow <= 1 &&
      geometry.left >= -1 &&
      geometry.right <= geometry.width + 1,
    name + " at " + width + "px: " + JSON.stringify(geometry),
  );
  if (screenshots) {
    await mkdir(screenshots, { recursive: true });
    await section.evaluate((element) => {
      document.activeElement?.blur();
      window.scrollTo({
        top: element.getBoundingClientRect().top + window.scrollY - 100,
        behavior: "instant",
      });
    });
    await page.screenshot({
      path: path.join(screenshots, name + "-" + width + ".png"),
      animations: "disabled",
    });
  }
}

async function checkLibrary(page, width) {
  await navigate(page, width, "Documents");
  const library = page.getByRole("region", { name: "Répertoire documentaire" });
  const entry = library.getByRole("listitem");
  const titles = entry.getByRole("heading", { level: 3 });
  const query = library.getByRole("textbox", {
    name: "Rechercher un document",
  });
  const level = library.getByLabel("Filtrer par classification");
  const compartment = library.getByLabel("Filtrer par compartiment");
  await query.waitFor();
  const initial = await titles.allTextContents();
  assert.ok(initial.length > 5, "Expected the public document examples");
  await checkLayout(page, library, width, "library-list");

  await query.fill("continuite activites");
  assert.deepEqual(await titles.allTextContents(), [
    "Politique de continuité des activités",
  ]);
  await level.selectOption("2");
  await library.getByRole("heading", { name: "Aucun résultat" }).waitFor();
  await button(library, "Afficher tous les documents").click();
  assert.equal(await query.inputValue(), "");
  assert.equal(await level.inputValue(), "all");
  await compartment.selectOption("label:DANTIC");
  await level.selectOption("2");
  assert.equal(await entry.count(), 2);
  await query.fill("demo-006");
  assert.equal(await entry.count(), 1);
  assert.match(await titles.first().innerText(), /Inventaire des applications/);
  await button(library, "Réinitialiser").click();
  assert.equal(await compartment.inputValue(), "");
  assert.equal(await entry.count(), initial.length);

  const sort = library.getByLabel("Trier les documents");
  await sort.selectOption("title");
  assert.deepEqual(
    await titles.allTextContents(),
    [...initial].sort(
      new Intl.Collator("fr", { sensitivity: "base", numeric: true }).compare,
    ),
  );
  await sort.selectOption("recent");
  await button(library, "Vue cartes").click();
  assert.equal(
    await button(library, "Vue cartes").getAttribute("aria-pressed"),
    "true",
  );
  await checkLayout(page, library, width, "library-cards");
  await library.getByLabel("Documents par page").selectOption("5");
  assert.equal(await entry.count(), 5);
  assert.ok(await button(library, "Page précédente").isDisabled());
  await button(library, "Page suivante").click();
  assert.deepEqual(await titles.allTextContents(), initial.slice(5, 10));
  await button(library, "Vue liste").click();
  await button(library, "Page précédente").click();
  await button(library, "Consulter " + initial[0]).click();
  const viewer = page.getByRole("dialog");
  await viewer.getByText(initial[0], { exact: true }).first().waitFor();
  await checkLayout(page, viewer, width, "library-viewer");
  await page.keyboard.press("Escape");
  await viewer.waitFor({ state: "hidden" });
}

async function checkJournal(page, width) {
  await navigate(page, width, "Journal d’audit");
  const journal = page.getByRole("region", { name: "Registre des événements" });
  const search = journal.getByRole("searchbox");
  const details = journal.locator("details");
  const stamps = () =>
    details
      .locator("time")
      .evaluateAll((nodes) => nodes.map((node) => Date.parse(node.dateTime)));
  await search.waitFor();
  const initial = await stamps();
  assert.ok(initial.length >= 4 && initial.every(Number.isFinite));
  assert.deepEqual(
    initial,
    [...initial].sort((a, b) => b - a),
  );
  await button(journal, "Trier du plus ancien au plus récent").click();
  assert.deepEqual(
    await stamps(),
    [...initial].sort((a, b) => a - b),
  );
  await checkLayout(page, journal, width, "audit-register");

  await journal.getByRole("button", { name: /^Bloqués/ }).click();
  assert.ok((await details.count()) > 0);
  assert.equal(await details.getByText("Autorisé", { exact: true }).count(), 0);
  const denied = details
    .filter({ hasText: "Tentative de consultation de document" })
    .first();
  await denied.locator("summary").click();
  await denied.getByText("document.read", { exact: true }).waitFor();
  await denied.getByText("Exercice fictif", { exact: true }).waitFor();
  await checkLayout(page, journal, width, "audit-detail");
  await journal.getByLabel("Nature de l’action").selectOption("access");
  await journal
    .getByText("Aucun événement ne correspond à ces critères", { exact: true })
    .waitFor();
  await button(journal, "Effacer les filtres").click();
  await search.fill("demande approuvee");
  await journal
    .getByText("Demande d’accès approuvée", { exact: true })
    .first()
    .waitFor();
  await journal.getByLabel("Période").selectOption("custom");
  const from = journal.getByLabel("Du", { exact: true });
  const until = journal.getByLabel("Au inclus", { exact: true });
  const [stamp] = await stamps();
  const day = new Date(stamp).toISOString().slice(0, 10);
  await from.fill(day);
  await until.fill(day);
  assert.ok(
    (await details.count()) > 0,
    "The end of a custom interval is inclusive",
  );
  await until.fill("2000-01-01");
  await journal.getByRole("alert").waitFor();
  assert.equal(await details.count(), 0);
  await button(journal, "Effacer les filtres").click();
  assert.equal(await search.inputValue(), "");
  assert.equal(await details.count(), initial.length);
  await button(page, "Changer le thème").click();
  await page.locator('html[data-theme="dark"]').waitFor();
  await checkLayout(page, journal, width, "audit-dark");
}

try {
  if (!base) {
    const { preview } = await import("vite");
    server = await preview({
      root,
      preview: { host: "127.0.0.1", port: 5184, strictPort: false },
    });
    const address = server.httpServer.address();
    assert.ok(address && typeof address !== "string");
    base = new URL(server.config.base, "http://127.0.0.1:" + address.port).href;
  }
  browser = await chromium.launch({ headless: true, executablePath });
  for (const width of [320, 390, 768, 1440]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      locale: "fr-FR",
      timezoneId: "UTC",
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    try {
      const page = await context.newPage();
      const apiRequests = [];
      const pageErrors = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));
      await page.route("https://fonts.googleapis.com/**", (route) =>
        route.abort(),
      );
      await page.route("https://fonts.gstatic.com/**", (route) =>
        route.abort(),
      );
      await page.route("**/api/**", (route) => {
        apiRequests.push(route.request().url());
        return route.abort();
      });
      await page.goto(base, { waitUntil: "domcontentloaded" });
      await button(page, "Explorer la démonstration").click();
      await checkLibrary(page, width);
      await checkJournal(page, width);
      assert.deepEqual(
        apiRequests,
        [],
        "Public examples must never call the API",
      );
      assert.deepEqual(pageErrors, [], "Unexpected JavaScript error");
      console.log(
        width +
          "px · document search, grouping, sorting, pagination, viewer, audit details, dates and layout OK",
      );
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  if (server) {
    if (server.close) await server.close();
    else server.httpServer.close();
  }
}
