import { useEffect, useState } from "react";
import {
  ArrowDownWideNarrow,
  ArrowUpWideNarrow,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleSlash2,
  FileText,
  KeyRound,
  ListFilter,
  LockKeyhole,
  RotateCcw,
  ScrollText,
  Search,
} from "lucide-react";
import { playSound } from "../services/sounds";
import "./AuditJournal.css";

type AuditEvent = {
  id?: string;
  action: string;
  allowed: boolean;
  created_at: string;
};

type Props = { events: AuditEvent[]; demo: boolean; authorized: boolean };

export const auditActions: Record<string, string> = {
  "document.read": "Consultation de document",
  "document.upload": "Nouveau document déposé",
  "document.list": "Consultation du répertoire",
  "document.metadata": "Consultation des métadonnées",
  "document.integrity_failure": "Échec du contrôle d’intégrité",
  "document.scan_rejected": "Échec de l’analyse antivirus",
  "access.approved": "Demande d’accès approuvée",
  "access.request": "Demande d’accès créée",
  "access.rejected": "Demande d’accès refusée",
  "access.cancelled": "Demande d’accès annulée",
  "access.revoke": "Autorisation révoquée",
  "access.list": "Consultation des demandes",
  "access.decision": "Décision sur une demande d’accès",
  "access.cancel": "Annulation d’une demande d’accès",
  "audit.list": "Consultation du journal",
  "exercise.reset": "Exercice fictif réinitialisé",
};

const categories = {
  document: { title: "Documents", icon: FileText },
  access: { title: "Demandes et accès", icon: KeyRound },
  audit: { title: "Journal d’audit", icon: ScrollText },
  exercise: { title: "Exercices", icon: RotateCcw },
  other: { title: "Autres actions", icon: ListFilter },
};
type Category = keyof typeof categories;

function categoryOf(action: string): Category {
  const prefix = action.split(".")[0];
  return Object.hasOwn(categories, prefix) ? (prefix as Category) : "other";
}

const blockedActions: Record<string, string> = {
  "document.read": "Tentative de consultation de document",
  "document.upload": "Tentative de dépôt",
  "access.approved": "Tentative d’approbation",
  "access.request": "Tentative de demande d’accès",
  "access.revoke": "Tentative de révocation",
  "access.cancelled": "Tentative d’annulation",
  "access.rejected": "Tentative de refus",
};

function labelFor(event: AuditEvent) {
  if (!event.allowed && Object.hasOwn(blockedActions, event.action))
    return blockedActions[event.action];
  return Object.hasOwn(auditActions, event.action)
    ? auditActions[event.action]
    : "Autre événement";
}

function normalize(value: string) {
  return value
    .toLocaleLowerCase("fr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’'\s.-]+/g, " ")
    .trim();
}

const dayFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" });
const clockFormat = new Intl.DateTimeFormat("fr-FR", { timeStyle: "medium" });
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const pageSize = 10;

function dayKey(date: Date) {
  return Number.isFinite(date.getTime())
    ? [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0"),
      ].join("-")
    : "";
}

function periodStart(days: number) {
  const value = new Date();
  value.setDate(value.getDate() - days + 1);
  return dayKey(value);
}

const outcomes = [
  { key: "all", label: "Tous" },
  { key: "allowed", label: "Autorisés" },
  { key: "denied", label: "Bloqués" },
] as const;
type Outcome = (typeof outcomes)[number]["key"];

function countLabel(total: number) {
  return total === 1 ? "1 événement" : total + " événements";
}

export default function AuditJournal({ events, demo, authorized }: Props) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [period, setPeriod] = useState("all");
  const [outcome, setOutcome] = useState<Outcome>("all");
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [ascending, setAscending] = useState(false);
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!query.trim()) return;
    const timer = window.setTimeout(() => playSound("search"), 350);
    return () => window.clearTimeout(timer);
  }, [query]);

  if (!authorized) {
    return (
      <section
        className="panel audit-journal"
        aria-labelledby="audit-restricted"
      >
        <div className="aj-empty">
          <LockKeyhole size={28} aria-hidden="true" />
          <h2 id="audit-restricted">Accès réservé aux auditeurs</h2>
          <p>Votre compte ne permet pas de consulter le journal d’audit.</p>
        </div>
      </section>
    );
  }

  const custom = period === "custom";
  const start = custom
    ? from
    : period === "all"
      ? ""
      : periodStart(Number(period));
  const end = custom ? until : period === "all" ? "" : dayKey(new Date());
  const invalidRange = Boolean(start && end && start > end);
  const words = normalize(query).split(" ").filter(Boolean);
  const hasFilters = Boolean(
    query || category !== "all" || period !== "all" || outcome !== "all",
  );

  const matching = events
    .map((event, index) => {
      const date = new Date(event.created_at);
      const day = dayKey(date);
      const kind = categoryOf(event.action);
      const label = labelFor(event);
      const searchText = normalize(
        [
          label,
          categories[kind].title,
          event.action,
          day,
          day ? dayFormat.format(date) : "",
          day ? clockFormat.format(date) : "",
        ].join(" "),
      );
      return { event, date, day, kind, label, index, searchText };
    })
    .filter(
      ({ day, kind, searchText }) =>
        !invalidRange &&
        (category === "all" || kind === category) &&
        (!start || (day && day >= start)) &&
        (!end || (day && day <= end)) &&
        words.every((word) => searchText.includes(word)),
    );
  const totals = {
    all: matching.length,
    allowed: matching.filter(({ event }) => event.allowed).length,
    denied: matching.filter(({ event }) => !event.allowed).length,
  };
  const results = matching
    .filter(
      ({ event }) =>
        outcome === "all" || event.allowed === (outcome === "allowed"),
    )
    .sort((left, right) => {
      if (!left.day || !right.day)
        return Number(!left.day) - Number(!right.day);
      return (
        (left.date.getTime() - right.date.getTime()) * (ascending ? 1 : -1)
      );
    });
  const pages = Math.max(1, Math.ceil(results.length / pageSize));
  const current = Math.min(page, pages);
  const first = (current - 1) * pageSize;
  const visible = results.slice(first, first + pageSize);

  function clearFilters() {
    setQuery("");
    setCategory("all");
    setPeriod("all");
    setOutcome("all");
    setFrom("");
    setUntil("");
    setPage(1);
    playSound("filter");
  }

  function goToPage(next: number) {
    setPage(next);
    playSound("navigation");
    document.getElementById("audit-results")?.focus({ preventScroll: true });
    document
      .getElementById("audit-results")
      ?.scrollIntoView({ block: "start" });
  }

  return (
    <section className="panel audit-journal" aria-labelledby="audit-title">
      <div className="aj-heading">
        <span className="aj-seal" aria-hidden="true">
          <ScrollText size={23} />
        </span>
        <div>
          <h2 id="audit-title">Registre des événements</h2>
          <p>
            {demo
              ? "Événements fictifs de la démonstration."
              : "Les 200 événements les plus récents au maximum."}{" "}
            Horaires affichés dans le fuseau {zone}.
          </p>
        </div>
      </div>
      <div className="aj-controls">
        <label className="aj-search">
          Rechercher
          <span>
            <Search aria-hidden="true" size={16} />
            <input
              type="search"
              placeholder="Action, mot-clé ou date"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
          </span>
        </label>
        <label>
          Nature de l’action
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">Toutes les actions</option>
            {Object.entries(categories)
              .filter(([key]) =>
                events.some((event) => categoryOf(event.action) === key),
              )
              .map(([key, info]) => (
                <option key={key} value={key}>
                  {info.title}
                </option>
              ))}
          </select>
        </label>
        <label>
          Période
          <select
            value={period}
            onChange={(e) => {
              setPeriod(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">Toutes les dates</option>
            <option value="1">Aujourd’hui</option>
            <option value="7">7 derniers jours</option>
            <option value="30">30 derniers jours</option>
            <option value="custom">Dates personnalisées</option>
          </select>
        </label>
      </div>
      {custom && (
        <div className="aj-dates">
          <label>
            Du
            <input
              type="date"
              value={from}
              max={until || undefined}
              aria-invalid={invalidRange}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label>
            Au inclus
            <input
              type="date"
              value={until}
              min={from || undefined}
              aria-invalid={invalidRange}
              onChange={(e) => {
                setUntil(e.target.value);
                setPage(1);
              }}
            />
          </label>
        </div>
      )}
      {invalidRange && (
        <p className="aj-error" role="alert">
          Choisissez une date de fin égale ou postérieure à la date de début.
        </p>
      )}
      <div className="aj-options">
        <div
          className="aj-outcomes"
          role="group"
          aria-label="Résultat de l’opération"
        >
          {outcomes.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              className={"aj-outcome aj-" + key}
              aria-pressed={outcome === key}
              onClick={() => {
                setOutcome(key);
                setPage(1);
                playSound("filter");
              }}
            >
              {label}
              <span>{totals[key]}</span>
            </button>
          ))}
        </div>
        {hasFilters && (
          <button type="button" className="aj-reset" onClick={clearFilters}>
            <RotateCcw aria-hidden="true" size={14} />
            Effacer les filtres
          </button>
        )}
      </div>
      <div className="aj-result-bar" id="audit-results" tabIndex={-1}>
        <span aria-live="polite">
          {countLabel(results.length)}
          {results.length > pageSize &&
            " · " + (first + 1) + " à " + (first + visible.length)}
        </span>
        <button
          className="aj-sort"
          type="button"
          onClick={() => {
            setAscending(!ascending);
            setPage(1);
            playSound("filter");
          }}
          aria-label={
            ascending
              ? "Trier du plus récent au plus ancien"
              : "Trier du plus ancien au plus récent"
          }
        >
          {ascending ? (
            <ArrowUpWideNarrow size={15} aria-hidden="true" />
          ) : (
            <ArrowDownWideNarrow size={15} aria-hidden="true" />
          )}
          {ascending ? "Plus anciens d’abord" : "Plus récents d’abord"}
        </button>
      </div>
      {!visible.length && !invalidRange && (
        <div className="aj-empty">
          <ListFilter size={27} aria-hidden="true" />
          <h3>
            {events.length
              ? "Aucun événement ne correspond à ces critères"
              : "Aucun événement disponible"}
          </h3>
          <p>
            {events.length
              ? "Essayez une autre date ou effacez les filtres."
              : "Les prochaines opérations enregistrées apparaîtront ici."}
          </p>
        </div>
      )}
      {visible.map(({ event, date, day, kind, label, index }, row) => {
        const Icon = categories[kind].icon;
        const OutcomeIcon = event.allowed ? CheckCircle2 : CircleSlash2;
        return (
          <div
            className="aj-line"
            key={event.id || [event.action, event.created_at, index].join("-")}
          >
            {(row === 0 || visible[row - 1].day !== day) && (
              <h3 className="aj-day">
                <CalendarDays size={14} aria-hidden="true" />
                {day ? dayFormat.format(date) : "Date non renseignée"}
              </h3>
            )}
            <details
              onToggle={(e) => {
                if (e.currentTarget.open) playSound("viewerOpen");
              }}
            >
              <summary>
                <span className="aj-kind-icon">
                  <Icon size={18} aria-hidden="true" />
                </span>
                <span className="aj-label">
                  <strong>{label}</strong>
                  <small>{categories[kind].title}</small>
                </span>
                <time dateTime={day ? event.created_at : undefined}>
                  {day ? clockFormat.format(date) : "Heure inconnue"}
                </time>
                <span
                  className={
                    "aj-status " + (event.allowed ? "aj-success" : "aj-denied")
                  }
                >
                  <OutcomeIcon size={13} aria-hidden="true" />
                  {event.allowed ? "Autorisé" : "Bloqué"}
                </span>
                <ChevronDown
                  size={17}
                  aria-hidden="true"
                  className="aj-caret"
                />
              </summary>
              <div className="aj-detail">
                <dl>
                  <div>
                    <dt>Opération</dt>
                    <dd>
                      <code>{event.action}</code>
                    </dd>
                  </div>
                  <div>
                    <dt>Horodatage</dt>
                    <dd>
                      {day
                        ? dayFormat.format(date) +
                          " à " +
                          clockFormat.format(date)
                        : "Non renseigné"}
                    </dd>
                  </div>
                  <div>
                    <dt>Origine</dt>
                    <dd>
                      {demo ? "Exercice fictif" : "Journal de l’application"}
                    </dd>
                  </div>
                </dl>
                <p>
                  {event.allowed
                    ? event.action === "access.rejected"
                      ? "Le refus de la demande a bien été enregistré. Aucun accès n’a été accordé."
                      : "L’application a accepté cette opération."
                    : "L’opération a été bloquée. Le journal ne précise pas nécessairement le motif."}
                </p>
              </div>
            </details>
          </div>
        );
      })}
      {pages > 1 && (
        <nav aria-label="Pages du journal" className="aj-pages">
          <button
            type="button"
            disabled={current <= 1}
            onClick={() => goToPage(current - 1)}
          >
            <ChevronLeft size={15} aria-hidden="true" />
            Précédente
          </button>
          <span>
            Page {current} sur {pages}
          </span>
          <button
            type="button"
            disabled={current >= pages}
            onClick={() => goToPage(current + 1)}
          >
            Suivante
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </nav>
      )}
      <p className="aj-note">
        Le résultat indique si l’application a accepté l’opération. Un refus de
        demande peut donc être enregistré comme une opération autorisée.
        {!demo && " Ce journal ne constitue pas une archive immuable."}
      </p>
    </section>
  );
}
