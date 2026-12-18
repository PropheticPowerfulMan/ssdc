import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock3, RefreshCw, ShieldCheck, X } from "lucide-react";
import { api, demo } from "../services/api";
import { documents } from "../demo";
import {
  accessLabels,
  createDemoRequests,
  type AccessRequest,
} from "../services/access";
import { playSound, type Sound } from "../services/sounds";

type Props = {
  items: AccessRequest[];
  onChange: (items: AccessRequest[]) => void;
  onNotify: (message: string, sound?: Sound) => void;
  onAudit: (action: string) => void;
};
function timestamp(value: string | null) {
  return value ? new Date(value).toLocaleString("fr-FR") : "Non renseignée";
}
function stateOf(item: AccessRequest, time: number) {
  return item.access_state === "active" &&
    item.grant_expires_at &&
    new Date(item.grant_expires_at).getTime() <= time
    ? "expired"
    : item.access_state;
}

export default function AccessRequests({
  items,
  onChange,
  onNotify,
  onAudit,
}: Props) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [time, setTime] = useState(Date.now());
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const clock = window.setInterval(() => setTime(Date.now()), 30000);
    return () => {
      mounted.current = false;
      window.clearInterval(clock);
    };
  }, []);
  async function run(work: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setWorking(true);
    setError("");
    try {
      await work();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Opération indisponible.";
      if (mounted.current) setError(message);
      onNotify(message, "error");
    } finally {
      inFlight.current = false;
      if (mounted.current) setWorking(false);
    }
  }
  async function reload() {
    if (!demo) onChange(await api<AccessRequest[]>("/access-requests"));
    setTime(Date.now());
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const id = String(data.get("document_id"));
    const justification = String(data.get("justification")).trim();
    if (justification.length < 20) {
      setError("Précisez votre besoin en au moins 20 caractères.");
      return;
    }
    await run(async () => {
      playSound("requestStart");
      if (demo) {
        if (
          items.some(
            (r) =>
              r.user_id === "demo-owner" &&
              r.document_id === id &&
              r.status === "pending",
          )
        )
          throw new Error("Une demande est déjà en attente pour ce document.");
        onChange([
          {
            id: crypto.randomUUID(),
            document_id: id,
            document_title: null,
            user_id: "demo-owner",
            requester_name: "Agent de démonstration",
            justification,
            status: "pending",
            access_state: "pending",
            created_at: new Date().toISOString(),
            decided_at: null,
            decision_reason: null,
            grant_expires_at: null,
            revoked_at: null,
            can_decide: false,
            can_cancel: true,
            can_revoke: false,
          },
          ...items,
        ]);
        onAudit("access.request");
      } else {
        await api("/access-requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ document_id: id, justification }),
        });
        await reload();
        onAudit("access.request");
      }
      form.reset();
      setFilter("all");
      setQuery("");
      onNotify(
        demo
          ? "Demande fictive créée pour cet exercice."
          : "Demande enregistrée.",
        "requestSuccess",
      );
    });
  }
  async function act(
    item: AccessRequest,
    kind: "approve" | "reject" | "cancel" | "revoke",
    hours = 24,
    reason = "",
  ) {
    return run(async () => {
      if (demo) {
        const status = {
          approve: "approved",
          reject: "rejected",
          cancel: "cancelled",
          revoke: "revoked",
        }[kind];
        onChange(
          items.map((r) =>
            r.id === item.id
              ? {
                  ...r,
                  status,
                  access_state: kind === "approve" ? "active" : status,
                  decided_at:
                    kind === "revoke" ? r.decided_at : new Date().toISOString(),
                  decision_reason:
                    kind === "revoke" ? r.decision_reason : reason || null,
                  grant_expires_at:
                    kind === "approve"
                      ? new Date(Date.now() + hours * 3600000).toISOString()
                      : r.grant_expires_at,
                  can_decide: false,
                  can_cancel: false,
                  revoked_at:
                    kind === "revoke" ? new Date().toISOString() : r.revoked_at,
                  can_revoke: kind === "approve",
                }
              : r,
          ),
        );
        onAudit(kind === "revoke" ? "access.revoke" : "access." + status);
      } else {
        const path =
          kind === "revoke"
            ? `/access-requests/${encodeURIComponent(item.id)}/revoke`
            : `/access-requests/${encodeURIComponent(item.id)}/${kind === "cancel" ? "cancel" : "decision"}`;
        await api(path, {
          method: "POST",
          ...(kind === "approve" || kind === "reject"
            ? {
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  approve: kind === "approve",
                  hours,
                  reason,
                }),
              }
            : {}),
        });
        await reload();
        onAudit(
          kind === "revoke"
            ? "access.revoke"
            : "access." +
                {
                  approve: "approved",
                  reject: "rejected",
                  cancel: "cancelled",
                }[kind],
        );
      }
      onNotify(
        {
          approve: "Autorisation accordée.",
          reject: "Demande refusée.",
          cancel: "Demande annulée.",
          revoke: "Autorisation révoquée.",
        }[kind] + (demo ? " Simulation uniquement." : ""),
        (
          {
            approve: "approve",
            reject: "reject",
            cancel: "requestCancel",
            revoke: "accessRevoke",
          } as const
        )[kind],
      );
    });
  }
  const filtered = items.filter((item) => {
    const state = stateOf(item, time);
    return (
      (filter === "all" || state === filter) &&
      `${item.document_title || ""} ${item.document_id} ${item.requester_name || ""} ${item.justification}`
        .toLocaleLowerCase("fr")
        .includes(query.toLocaleLowerCase("fr"))
    );
  });
  return (
    <section
      className="access-workspace"
      aria-label="Gestion des demandes d’accès"
      aria-busy={working}
    >
      {demo && (
        <div className="access-demo">
          <ShieldCheck size={24} />
          <div>
            <b>Exercice interactif sur données fictives</b>
            <p>
              Testez une approbation, un refus, une annulation et une
              révocation. Les actions restent en mémoire dans cet onglet ; aucun
              droit réel n’est modifié. Ne saisissez aucune information
              sensible.
            </p>
          </div>
          <button
            disabled={working}
            onClick={() => {
              onChange(createDemoRequests());
              setFilter("all");
              setQuery("");
              setError("");
              onAudit("exercise.reset");
              onNotify("Exercice réinitialisé.", "exerciseReset");
            }}
          >
            Réinitialiser l’exercice
          </button>
        </div>
      )}
      <div className="access-metrics">
        {[
          { state: "pending", label: "En attente", icon: Clock3 },
          { state: "active", label: "Accès actifs", icon: CheckCircle2 },
          { state: "rejected", label: "Refusées", icon: X },
        ].map((metric) => (
          <button
            key={metric.state}
            className={filter === metric.state ? "selected" : ""}
            aria-pressed={filter === metric.state}
            onClick={() => {
              setFilter(filter === metric.state ? "all" : metric.state);
              playSound("filter");
            }}
          >
            <metric.icon size={20} />
            <span>
              {metric.label}
              <b>
                {items.filter((r) => stateOf(r, time) === metric.state).length}
              </b>
            </span>
          </button>
        ))}
      </div>
      <details className="panel access-create" open>
        <summary>Nouvelle demande d’accès nominatif</summary>
        <p>
          {demo
            ? "Choisissez un document fictif pour simuler votre propre demande. Les demandes d’autres lecteurs sont déjà préparées ci-dessous."
            : "Utilisez l’UUID communiqué par le propriétaire. Aucun répertoire de documents non autorisés n’est exposé."}
        </p>
        <form onSubmit={submit}>
          <label>
            Identifiant du document
            {demo ? (
              <select name="document_id" required>
                {documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.id} · {d.title}
                  </option>
                ))}
              </select>
            ) : (
              <input
                name="document_id"
                required
                pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
                placeholder="UUID communiqué par le propriétaire"
              />
            )}
          </label>
          <label>
            Justification du besoin d’en connaître
            <textarea
              name="justification"
              required
              minLength={20}
              maxLength={2000}
              rows={3}
              placeholder={
                demo
                  ? "Décrivez un besoin fictif pour cet exercice…"
                  : "Décrivez la mission et le besoin d’accès…"
              }
            />
          </label>
          <button className="primary" disabled={working}>
            Transmettre la demande{demo ? " fictive" : ""}
          </button>
        </form>
      </details>
      {error && (
        <div className="access-error" role="alert">
          {error}
        </div>
      )}
      <section
        className="panel access-register"
        aria-label="Registre des demandes"
      >
        <div className="access-register-title">
          <div>
            <h2>Suivi des demandes</h2>
            <p>
              {filtered.length} demande(s) affichée(s) · les actions disponibles
              dépendent de vos droits.
            </p>
          </div>
          <button
            className="access-secondary"
            disabled={working}
            onClick={() =>
              void run(async () => {
                await reload();
                onNotify("Demandes actualisées.");
              })
            }
          >
            <RefreshCw size={16} />
            Actualiser
          </button>
        </div>
        <div className="access-filters">
          <label>
            Rechercher
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Document, demandeur, justification…"
            />
          </label>
          <label>
            Statut
            <select
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                playSound("filter");
              }}
            >
              <option value="all">Tous les statuts</option>
              {Object.entries(accessLabels)

                .map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <div className="access-results" aria-live="polite">
          {filtered.length === 0 ? (
            <p className="empty">Aucune demande ne correspond à ce filtre.</p>
          ) : (
            filtered.map((item) => (
              <RequestCard
                key={item.id}
                item={item}
                state={stateOf(item, time)}
                working={working}
                onAct={act}
              />
            ))
          )}
        </div>
      </section>
    </section>
  );
}

function RequestCard({
  item,
  state,
  working,
  onAct,
}: {
  item: AccessRequest;
  state: string;
  working: boolean;
  onAct: (
    item: AccessRequest,
    kind: "approve" | "reject" | "cancel" | "revoke",
    hours?: number,
    reason?: string,
  ) => Promise<void>;
}) {
  const [confirm, setConfirm] = useState<
    "approve" | "reject" | "cancel" | "revoke" | null
  >(null);
  const [hours, setHours] = useState(24);
  const [reason, setReason] = useState("");
  useEffect(() => {
    setConfirm(null);
  }, [item.status]);
  return (
    <article className="access-card">
      <div className="access-card-title">
        <div>
          <h3>
            {item.document_title || "Document identifié par son propriétaire"}
          </h3>
          <code>{item.document_id}</code>
        </div>
        <span className={"access-status access-status-" + state}>
          {accessLabels[state] || state}
        </span>
      </div>
      <dl>
        <div>
          <dt>Demandeur</dt>
          <dd>{item.requester_name || item.user_id}</dd>
        </div>
        <div>
          <dt>Créée le</dt>
          <dd>{timestamp(item.created_at)}</dd>
        </div>
        {item.decided_at && (
          <div>
            <dt>Traitée le</dt>
            <dd>{timestamp(item.decided_at)}</dd>
          </div>
        )}
        {item.revoked_at && (
          <div>
            <dt>Accès révoqué le</dt>
            <dd>{timestamp(item.revoked_at)}</dd>
          </div>
        )}
        {item.grant_expires_at && (
          <div>
            <dt>Échéance de l’autorisation</dt>
            <dd>{timestamp(item.grant_expires_at)}</dd>
          </div>
        )}
      </dl>
      <p className="access-justification">{item.justification}</p>
      {item.decision_reason && (
        <p className="access-reason">
          <b>Motif de décision : </b>
          {item.decision_reason}
        </p>
      )}
      <div className="access-actions">
        {item.can_decide && (
          <>
            <button
              disabled={working}
              className="primary"
              onClick={() => {
                setConfirm("approve");
                playSound("notification");
              }}
            >
              Approuver
            </button>
            <button
              disabled={working}
              className="access-secondary"
              onClick={() => {
                setConfirm("reject");
                playSound("notification");
              }}
            >
              Refuser
            </button>
          </>
        )}
        {item.can_cancel && (
          <button
            disabled={working}
            className="access-secondary"
            onClick={() => setConfirm("cancel")}
          >
            Annuler ma demande
          </button>
        )}
        {item.can_revoke && state !== "expired" && (
          <button
            disabled={working}
            className="access-secondary access-danger"
            onClick={() => setConfirm("revoke")}
          >
            Révoquer l’accès
          </button>
        )}
      </div>
      {confirm && (
        <form
          className="access-confirm"
          onSubmit={async (e) => {
            e.preventDefault();
            await onAct(item, confirm, hours, reason.trim());
          }}
        >
          <b>
            {
              {
                approve: "Confirmer l’autorisation",
                reject: "Motiver le refus",
                cancel: "Annuler cette demande en attente ?",
                revoke: "Retirer immédiatement le droit de consultation ?",
              }[confirm]
            }
          </b>
          {confirm === "approve" && (
            <>
              <label>
                Durée maximale
                <select
                  value={hours}
                  onChange={(e) => setHours(Number(e.target.value))}
                >
                  {[1, 4, 8, 24, 72, 168, 720].map((h) => (
                    <option key={h} value={h}>
                      {h} heure{h > 1 ? "s" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <p>
                L’échéance est plafonnée côté serveur par l’expiration de
                l’habilitation et du document.
              </p>
            </>
          )}
          {(confirm === "approve" || confirm === "reject") && (
            <label>
              Motif de décision{" "}
              {confirm === "reject"
                ? "(obligatoire, 10 caractères minimum)"
                : "(facultatif)"}
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required={confirm === "reject"}
                minLength={confirm === "reject" ? 10 : undefined}
                maxLength={1000}
                rows={2}
              />
            </label>
          )}
          {confirm === "revoke" && (
            <p>
              La révocation empêche les prochaines lectures serveur. Une copie
              déjà téléchargée ne peut pas être effacée à distance.
            </p>
          )}
          <div className="access-actions">
            <button
              className="primary"
              disabled={
                working || (confirm === "reject" && reason.trim().length < 10)
              }
            >
              Confirmer {demo ? "la simulation" : ""}
            </button>
            <button
              type="button"
              className="access-secondary"
              disabled={working}
              onClick={() => setConfirm(null)}
            >
              Retour
            </button>
          </div>
        </form>
      )}
    </article>
  );
}
