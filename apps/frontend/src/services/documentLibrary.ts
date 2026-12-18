import { levels, type Document } from "../demo";

export type LibraryOrder = "recent" | "oldest" | "title" | "level";
export type LibraryCriteria = {
  query: string;
  classification: string;
  compartment: string;
  order: LibraryOrder;
};

export const defaultCriteria: LibraryCriteria = {
  query: "",
  classification: "all",
  compartment: "",
  order: "recent",
};

const collator = new Intl.Collator("fr", {
  sensitivity: "base",
  numeric: true,
});

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("fr")
    .replaceAll("œ", "oe")
    .replaceAll("’", "'");
}

export function compartmentOptions(documents: readonly Document[]) {
  const labels = new Set(documents.flatMap((doc) => doc.compartments));
  return [...labels].sort(collator.compare);
}

// Only search metadata already returned to this viewer by the server.
export function selectDocuments(
  documents: readonly Document[],
  criteria: LibraryCriteria,
) {
  const terms = normalize(criteria.query).trim().split(/\s+/).filter(Boolean);
  const filtered = documents.filter((doc) => {
    if (
      criteria.classification !== "all" &&
      String(doc.classification) !== criteria.classification
    )
      return false;
    if (criteria.compartment === "general" && doc.compartments.length > 0)
      return false;
    if (
      criteria.compartment.startsWith("label:") &&
      !doc.compartments.includes(criteria.compartment.slice(6))
    )
      return false;
    if (!terms.length) return true;
    const searchable = normalize(
      [doc.title, doc.id, levels[doc.classification], ...doc.compartments].join(
        " ",
      ),
    );
    return terms.every((term) => searchable.includes(term));
  });

  return filtered.sort((a, b) => {
    const newestFirst = Date.parse(b.created_at) - Date.parse(a.created_at);
    let difference = newestFirst;
    switch (criteria.order) {
      case "title":
        difference = collator.compare(a.title, b.title);
        break;
      case "oldest":
        difference = -newestFirst;
        break;
      case "level":
        difference = b.classification - a.classification || newestFirst;
        break;
    }
    return (
      difference ||
      collator.compare(a.title, b.title) ||
      a.id.localeCompare(b.id)
    );
  });
}
