export type AccessRequest = {
  id: string;
  document_id: string;
  document_title: string | null;
  user_id: string;
  requester_name: string | null;
  justification: string;
  status: string;
  access_state: string;
  created_at: string | null;
  decided_at: string | null;
  decision_reason: string | null;
  grant_expires_at: string | null;
  revoked_at: string | null;
  can_decide: boolean;
  can_cancel: boolean;
  can_revoke: boolean;
};
export const accessLabels: Record<string, string> = {
  pending: "En attente",
  active: "Accès actif",
  approved: "Approbation passée",
  rejected: "Refusée",
  cancelled: "Annulée",
  revoked: "Accès révoqué",
  expired: "Accès expiré",
  suspended: "Accès suspendu",
};
export function createDemoRequests(): AccessRequest[] {
  const date = new Date().toISOString();
  const base = {
    created_at: date,
    decided_at: null,
    decision_reason: null,
    grant_expires_at: null,
    revoked_at: null,
    can_decide: false,
    can_cancel: false,
    can_revoke: false,
  };
  return [
    {
      ...base,
      id: "exercise-incoming",
      document_id: "DEMO-001",
      document_title: "Plan de modernisation des services numériques",
      user_id: "demo-reader",
      requester_name: "Lecteur fictif A",
      justification:
        "Exercice : consultation pour préparer une revue technique fictive.",
      status: "pending",
      access_state: "pending",
      can_decide: true,
    },
    {
      ...base,
      id: "exercise-own",
      document_id: "DEMO-002",
      document_title: null,
      user_id: "demo-owner",
      requester_name: "Agent de démonstration",
      justification:
        "Exercice : accès demandé pour une réunion de gouvernance fictive.",
      status: "pending",
      access_state: "pending",
      can_cancel: true,
    },
    {
      ...base,
      id: "exercise-active",
      document_id: "DEMO-003",
      document_title: "Politique de continuité des activités",
      user_id: "demo-reader-b",
      requester_name: "Lecteur fictif B",
      justification: "Exercice : revue fictive des procédures de continuité.",
      status: "approved",
      access_state: "active",
      decided_at: date,
      grant_expires_at: new Date(Date.now() + 6 * 3600000).toISOString(),
      can_revoke: true,
    },
  ];
}
