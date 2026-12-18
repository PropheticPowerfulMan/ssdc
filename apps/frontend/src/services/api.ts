import Keycloak from "keycloak-js";
export const demo = import.meta.env.VITE_DEMO_MODE !== "false";
export const identity = new Keycloak({
  url: import.meta.env.VITE_KEYCLOAK_URL || "http://localhost:8080",
  realm: "ssdc",
  clientId: "ssdc-web",
});
let initialization: Promise<boolean> | undefined;
export function initializeIdentity() {
  initialization ??= identity.init({
    pkceMethod: "S256",
    checkLoginIframe: false,
  });
  return initialization;
}
export async function connect() {
  const authenticated = await initializeIdentity();
  if (!authenticated)
    await identity.login({ acr: { essential: true, values: ["2"] } });
  return authenticated;
}
let writes = 0;
export function pendingWrites() {
  return writes;
}
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const write = (init.method ?? "GET").toUpperCase() !== "GET";
  if (write) writes++;
  try {
    return await request<T>(path, init);
  } finally {
    if (write) writes--;
  }
}
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (demo) throw new Error("Action réservée au serveur institutionnel.");
  await identity.updateToken(30);
  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer " + identity.token);
  const response = await fetch(
    (import.meta.env.VITE_API_URL || "") + "/api/v1" + path,
    {
      ...init,
      headers,
    },
  );
  if (!response.ok) {
    let message =
      response.status === 401
        ? "Session expirée : reconnectez-vous."
        : "Opération refusée ou service indisponible.";
    if (response.status === 409 || response.status === 422) {
      const body = await response.json().catch(() => null);
      message =
        typeof body?.detail === "string"
          ? body.detail.slice(0, 400)
          : "Vérifiez les champs saisis et leur longueur.";
    }
    throw new Error(message);
  }
  return response.json();
}
export async function content(id: string) {
  await identity.updateToken(30);
  const r = await fetch(
    (import.meta.env.VITE_API_URL || "") +
      "/api/v1/documents/" +
      id +
      "/content",
    { headers: { Authorization: "Bearer " + identity.token } },
  );
  if (!r.ok) throw new Error("Consultation refusée.");
  return r.blob();
}
