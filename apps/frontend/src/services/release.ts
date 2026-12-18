const base = import.meta.env.BASE_URL;
export const current =
  document.querySelector<HTMLMetaElement>('meta[name="ssdc-version"]')
    ?.content || "";
const key = "ssdc:accepted-release:" + base;
const valid = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
let registration: Promise<ServiceWorkerRegistration | undefined> | undefined;
let checking: Promise<string> | undefined;
let target = "";
let lastCheck = 0;
let activating = false;
const listeners = new Set<() => void>();
function announce(version: string) {
  if (target === version) return;
  target = version;
  listeners.forEach((listener) => listener());
}
export const getTarget = () => target;
export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function accepted() {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function accept(version: string) {
  try {
    localStorage.setItem(key, version);
  } catch {
    /* Navigation privÃ©e */
  }
}

async function serverVersion() {
  const url = new URL(base + "app-version.json", location.origin);
  url.searchParams.set("t", String(Date.now()));
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    });
    if (!response.ok) return "";
    const data = await response.json();
    return data?.app === "ssdc-rdc" &&
      data.scope === base &&
      valid(data.version)
      ? data.version
      : "";
  } catch {
    return "";
  } finally {
    clearTimeout(timeout);
  }
}

function workerVersion(worker?: ServiceWorker | null): Promise<string> {
  if (!worker) return Promise.resolve("");
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const finish = (version: string) => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(version);
    };
    const timer = setTimeout(() => finish(""), 1500);
    channel.port1.onmessage = ({ data }) => finish(valid(data) ? data : "");
    try {
      worker.postMessage({ type: "GET_VERSION" }, [channel.port2]);
    } catch {
      finish("");
    }
  });
}
// Pre-versioned SSDC builds used a 16-character shell key. Only recognize
// a controller and cache in this application's exact scope.
async function upgradingLegacyShell() {
  if (!navigator.serviceWorker?.controller || !("caches" in window))
    return false;
  const controller = new URL(navigator.serviceWorker.controller.scriptURL);
  if (
    controller.origin !== location.origin ||
    controller.pathname !== base + "sw.js"
  )
    return false;
  const prefix = "ssdc-shell-" + base + "-";
  try {
    return (await caches.keys()).some(
      (name) =>
        name.startsWith(prefix) &&
        /^[a-f0-9]{16}$/.test(name.slice(prefix.length)),
    );
  } catch {
    return false;
  }
}
function connectWorker() {
  if (!("serviceWorker" in navigator)) return;
  registration ??= navigator.serviceWorker
    .register(base + "sw.js", { scope: base, updateViaCache: "none" })
    .then((reg) => {
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!activating) void checkRelease(true);
      });
      return reg;
    })
    .catch(() => {
      registration = undefined;
      return undefined;
    });
  return registration;
}
async function check() {
  lastCheck = Date.now();
  const [online, reg] = await Promise.all([serverVersion(), connectWorker()]);
  if (!activating) {
    if (online && online !== current) {
      announce(online);
      if (reg?.active && !reg.installing) void reg.update().catch(() => {});
    } else if (!online) {
      const ready = await workerVersion(reg?.waiting);
      if (ready && ready !== current) announce(ready);
    } else if (target && target !== current) {
      // A cancelled deployment should not strand an older client.
      announce(accepted() === current ? "" : current);
    }
  }
  if (target) return "Mise Ã  jour obligatoire";
  if (!online)
    return "VÃ©rification indisponible. RÃ©essayez une fois en ligne.";
  return !reg
    ? "Version Ã  jour. Mode hors connexion indisponible."
    : "Votre application est Ã  jour.";
}
export async function checkRelease(force = false) {
  if (!valid(current))
    return "VÃ©rification disponible sur la version publiÃ©e.";
  if (!force && Date.now() - lastCheck < 5000) return "";
  checking ??= check().finally(() => {
    checking = undefined;
  });
  return checking;
}

export function startReleases() {
  if (!valid(current)) return;
  const previous = accepted();
  const url = new URL(location.href);
  const requested = url.searchParams.get("ssdc-update");
  if (valid(requested)) {
    url.searchParams.delete("ssdc-update");
    history.replaceState(history.state, "", url);
  }
  if (requested === current) accept(current);
  else if (!valid(previous)) {
    void upgradingLegacyShell().then((legacy) => {
      if (legacy && !target) announce(current);
      else if (!legacy && !accepted()) accept(current);
    });
  } else if (previous !== current) announce(current);
  if (valid(requested) && requested !== current) announce(requested);
  const refresh = () => {
    if (!document.hidden) void checkRelease();
  };
  window.addEventListener("online", () => void checkRelease(true));
  window.addEventListener("pageshow", refresh);
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);
  window.setInterval(refresh, 60000);
  void checkRelease(true);
}

async function waitForWorker(reg: ServiceWorkerRegistration, version: string) {
  const end = Date.now() + 20000;
  let activated: ServiceWorker | null = null;
  if (
    !reg.installing &&
    (await workerVersion(reg.waiting)) !== version &&
    (await workerVersion(reg.active)) !== version
  ) {
    await reg.update();
  }
  while (Date.now() < end) {
    const waiting = reg.waiting;
    if (
      waiting &&
      waiting !== activated &&
      (await workerVersion(waiting)) === version
    ) {
      activated = waiting;
      waiting.postMessage({ type: "ACTIVATE_UPDATE" });
    }
    if (
      reg.active?.state === "activated" &&
      (await workerVersion(reg.active)) === version
    )
      return;
    if (!reg.installing && !reg.waiting && reg.active?.state !== "activating")
      break;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error("Version indisponible");
}

export async function applyRelease() {
  const version = target;
  if (!valid(version) || activating) return;
  activating = true;
  try {
    const reg = await connectWorker();
    if (reg) await waitForWorker(reg, version);
    else if ((await serverVersion()) !== version)
      throw new Error("Version indisponible");
    if (version === current) {
      accept(current);
      announce("");
      activating = false;
      return;
    }
    if (!navigator.onLine && reg) {
      if (location.search) throw new Error("Connexion requise");
      accept(version);
      location.reload();
      return;
    }
    // User action only. Never loop if a proxy still serves old HTML.
    const url = new URL(location.href);
    url.searchParams.set("ssdc-update", version);
    location.replace(url.href);
  } catch (error) {
    activating = false;
    void checkRelease(true);
    throw error;
  }
}
