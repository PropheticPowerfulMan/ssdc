import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownWideNarrow,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  FolderSearch,
  LayoutGrid,
  List,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { levels, type Document } from "../demo";
import { playSound } from "../services/sounds";
import {
  compartmentOptions,
  defaultCriteria,
  selectDocuments,
  type LibraryCriteria,
  type LibraryOrder,
} from "../services/documentLibrary";
import "./DocumentLibrary.css";

type Props = {
  documents: readonly Document[];
  onOpen: (document: Document) => void;
};
const date = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export default function DocumentLibrary({ documents, onOpen }: Props) {
  const [criteria, setCriteria] = useState(defaultCriteria);
  const [layout, setLayout] = useState<"list" | "cards">("list");
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const search = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLHeadingElement>(null);
  const labels = useMemo(() => compartmentOptions(documents), [documents]);
  const general = documents.some((doc) => doc.compartments.length === 0);
  const visible = useMemo(
    () => selectDocuments(documents, criteria),
    [documents, criteria],
  );
  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  const page = Math.min(pageIndex, pages - 1);
  const first = page * pageSize;
  const shown = visible.slice(first, first + pageSize);
  const isFiltered = Boolean(
    criteria.query || criteria.classification !== "all" || criteria.compartment,
  );

  useEffect(() => {
    if (!criteria.query.trim()) return;
    const timer = window.setTimeout(() => playSound("search"), 350);
    return () => window.clearTimeout(timer);
  }, [criteria.query]);

  function change(patch: Partial<LibraryCriteria>) {
    setCriteria((old) => ({ ...old, ...patch }));
    setPageIndex(0);
  }
  function reset() {
    change(defaultCriteria);
    search.current?.focus();
  }
  function goTo(index: number) {
    setPageIndex(index);
    results.current?.focus({ preventScroll: true });
    results.current?.scrollIntoView({ block: "start" });
  }

  return (
    <section className="panel doc-library" aria-label="Répertoire documentaire">
      <div className="doc-library-controls">
        <div className="doc-library-query">
          <Search size={18} aria-hidden="true" />
          <input
            ref={search}
            aria-label="Rechercher un document"
            placeholder="Titre, référence ou compartiment…"
            value={criteria.query}
            autoComplete="off"
            onChange={(e) => change({ query: e.target.value })}
          />
          {criteria.query && (
            <button
              aria-label="Effacer la recherche"
              type="button"
              data-sound="close"
              onClick={() => {
                change({ query: "" });
                search.current?.focus();
              }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
        <label>
          <span>Classification</span>
          <select
            aria-label="Filtrer par classification"
            value={criteria.classification}
            onChange={(e) => change({ classification: e.target.value })}
          >
            <option value="all">Tous les niveaux</option>
            {levels.map((label, i) => (
              <option key={label} value={i}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Compartiment</span>
          <select
            aria-label="Filtrer par compartiment"
            value={criteria.compartment}
            onChange={(e) => change({ compartment: e.target.value })}
          >
            <option value="">Tous les compartiments</option>
            {general && <option value="general">Sans compartiment</option>}
            {labels.map((label) => (
              <option key={label} value={"label:" + label}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="doc-library-tools">
        <div className="doc-library-count">
          <h2 ref={results} tabIndex={-1} aria-live="polite" aria-atomic="true">
            {visible.length} document{visible.length === 1 ? "" : "s"}
            {isFiltered && <small> sur {documents.length}</small>}
          </h2>
          {isFiltered && (
            <button
              type="button"
              className="doc-library-reset"
              onClick={reset}
              data-sound="filter"
            >
              <RotateCcw size={14} aria-hidden="true" />
              Réinitialiser
            </button>
          )}
        </div>
        <div className="doc-library-view">
          <label>
            <ArrowDownWideNarrow size={16} aria-hidden="true" />
            <select
              aria-label="Trier les documents"
              value={criteria.order}
              onChange={(e) =>
                change({ order: e.target.value as LibraryOrder })
              }
            >
              <option value="recent">Plus récents</option>
              <option value="oldest">Plus anciens</option>
              <option value="title">Titre de A à Z</option>
              <option value="level">Niveau décroissant</option>
            </select>
          </label>
          <div role="group" aria-label="Affichage des documents">
            <button
              type="button"
              data-sound="navigation"
              aria-label="Vue liste"
              title="Vue liste"
              aria-pressed={layout === "list"}
              onClick={() => setLayout("list")}
            >
              <List size={17} aria-hidden="true" />
            </button>
            <button
              type="button"
              data-sound="navigation"
              aria-label="Vue cartes"
              title="Vue cartes"
              aria-pressed={layout === "cards"}
              onClick={() => setLayout("cards")}
            >
              <LayoutGrid size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
      {visible.length ? (
        <>
          <ul
            className={"doc-library-results doc-library-" + layout}
            aria-label="Documents accessibles"
          >
            {shown.map((doc) => (
              <li key={doc.id}>
                <div className="doc-library-file">
                  <span className="doc-library-icon">
                    <FileText size={20} aria-hidden="true" />
                  </span>
                  <div>
                    <h3>
                      <button
                        type="button"
                        className="doc-library-title"
                        onClick={() => onOpen(doc)}
                      >
                        {doc.title}
                      </button>
                    </h3>
                    <p>{doc.compartments.join(" · ") || "Sans compartiment"}</p>
                  </div>
                </div>
                <span className={"badge level-" + doc.classification}>
                  <i />
                  {levels[doc.classification]}
                </span>
                <time dateTime={doc.created_at} title="Date de dépôt">
                  {date.format(new Date(doc.created_at))}
                </time>
                <button
                  type="button"
                  className="doc-library-open"
                  aria-label={"Consulter " + doc.title}
                  onClick={() => onOpen(doc)}
                >
                  <Eye size={17} aria-hidden="true" />
                  <span>Consulter</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="doc-library-pages">
            <label>
              Par page
              <select
                aria-label="Documents par page"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPageIndex(0);
                }}
              >
                {[5, 10, 25, 50].map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <button
                type="button"
                aria-label="Page précédente"
                disabled={page === 0}
                onClick={() => goTo(page - 1)}
                data-sound="navigation"
              >
                <ChevronLeft size={17} aria-hidden="true" />
              </button>
              <span aria-live="polite">
                Page {page + 1} sur {pages}
              </span>
              <button
                type="button"
                aria-label="Page suivante"
                disabled={page === pages - 1}
                onClick={() => goTo(page + 1)}
                data-sound="navigation"
              >
                <ChevronRight size={17} aria-hidden="true" />
              </button>
            </div>
          </div>
        </>
      ) : (
        <div className="doc-library-empty">
          <FolderSearch size={32} aria-hidden="true" />
          <h3>
            {documents.length ? "Aucun résultat" : "Aucun document accessible"}
          </h3>
          <p>
            {documents.length
              ? "Modifiez votre recherche ou retirez un filtre."
              : "Les documents pour lesquels vous disposez d’une autorisation apparaîtront ici."}
          </p>
          {isFiltered && (
            <button
              type="button"
              className="primary"
              data-sound="filter"
              onClick={reset}
            >
              Afficher tous les documents
            </button>
          )}
        </div>
      )}
    </section>
  );
}
