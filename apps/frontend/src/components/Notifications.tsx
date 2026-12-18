import { useEffect, useRef } from "react";
import { ChevronRight, Clock3, X } from "lucide-react";
import type { AccessRequest } from "../services/access";
import { auditActions } from "./AuditJournal";

type Props = {
  pending: AccessRequest[];
  events: { action: string; allowed: boolean; created_at: string }[];
  onClose: () => void;
  onNavigate: (name: string) => void;
};
export default function Notifications({
  pending,
  events,
  onClose,
  onNavigate,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const decisions = pending.filter((r) => r.can_decide).length;
  function go(page: string) {
    onClose();
    onNavigate(page);
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby="inbox-title"
      className="modal inbox"
      onCancel={onClose}
    >
      <div className="modal-top">
        <span className="eyebrow">SSDC · Suivi de session</span>
        <button
          aria-label="Fermer les notifications"
          data-sound="close"
          className="icon-button"
          onClick={onClose}
        >
          <X size={19} />
        </button>
      </div>
      <h2 id="inbox-title">Centre de notifications</h2>
      <button
        className="inbox-link"
        data-sound="navigation"
        onClick={() => go("Demandes d’accès")}
      >
        <Clock3 size={22} />
        <span>
          <b>Demandes en attente · {pending.length}</b>
          <small>
            {decisions
              ? "À traiter par vos soins · " + decisions
              : "Aucune décision attendue de votre part"}
          </small>
        </span>
        <ChevronRight size={16} />
      </button>
      {events.length > 0 && (
        <>
          <h3>Dernières activités visibles</h3>
          <ol>
            {events.slice(0, 4).map((event, index) => (
              <li key={index}>
                <span>
                  {auditActions[event.action] || event.action}
                  {!event.allowed && " · Refusé"}
                </span>
                <time dateTime={event.created_at}>
                  {new Date(event.created_at).toLocaleString("fr-FR", {
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
              </li>
            ))}
          </ol>
          <button
            className="primary"
            data-sound="navigation"
            onClick={() => go("Journal d’audit")}
          >
            Ouvrir le journal <ChevronRight size={16} />
          </button>
        </>
      )}
    </dialog>
  );
}
