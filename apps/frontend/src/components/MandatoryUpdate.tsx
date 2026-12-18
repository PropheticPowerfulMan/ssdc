import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowDownToLine, RefreshCw } from "lucide-react";
import { pendingWrites } from "../services/api";
import { playSound } from "../services/sounds";
import {
  current,
  applyRelease,
  checkRelease,
  getTarget,
  subscribe,
} from "../services/release";

export function CheckUpdates() {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="check-release">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const result = await checkRelease(true);
            setMessage(getTarget() ? "" : result);
          } finally {
            setBusy(false);
          }
        }}
      >
        <RefreshCw size={14} />
        {busy ? "Vérification…" : "Vérifier les mises à jour"}
      </button>
      {message && <p role="status">{message}</p>}
    </div>
  );
}

function editedForm() {
  return Array.from(document.forms).find((form) =>
    Array.from(form.elements).some((el) => {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
        return el.type === "checkbox"
          ? (el as HTMLInputElement).checked
          : !!el.value;
      if (el instanceof HTMLSelectElement) return el.selectedIndex > 0;
      return false;
    }),
  );
}
export default function MandatoryUpdate() {
  const target = useSyncExternalStore(subscribe, getTarget);
  return target ? <ReleaseDialog version={target} /> : null;
}
function ReleaseDialog({ version }: { version: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [waiting, setWaiting] = useState(false);
  const [message, setMessage] = useState("");
  const [writing, setWriting] = useState(!!pendingWrites());
  const [editing, setEditing] = useState(false);
  const [granted, setGranted] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [form, setForm] = useState(editedForm);
  const reload = version !== current;
  const dirty = !!form && reload;
  useEffect(() => {
    const dialog = ref.current!;
    if (editing) {
      form?.querySelector<HTMLElement>("input, textarea, select")?.focus();
      const stop = window.setTimeout(() => setEditing(false), 120000);
      return () => clearTimeout(stop);
    }
    dialog.showModal();
    return () => dialog.close();
  }, [editing]);
  useEffect(() => {
    const id = window.setInterval(() => {
      setWriting(!!pendingWrites());
      const next = editedForm();
      setForm(next);
      if (editing && (!form?.isConnected || (!next && !pendingWrites())))
        setEditing(false);
    }, 300);
    return () => clearInterval(id);
  }, [editing, form]);
  async function update() {
    if (pendingWrites() || (dirty && !discard)) return;
    playSound("update");
    setWaiting(true);
    setMessage("");
    try {
      await applyRelease();
    } catch {
      setWaiting(false);
      setMessage(
        "Installation interrompue. Vérifiez la connexion, puis réessayez.",
      );
    }
  }
  return (
    <>
      {editing && (
        <button className="release-resume" onClick={() => setEditing(false)}>
          <RefreshCw size={16} />
          Revenir à la mise à jour
        </button>
      )}
      <dialog
        className="release-dialog"
        ref={ref}
        aria-labelledby="release-title"
        aria-describedby="release-description"
        onCancel={(e) => e.preventDefault()}
      >
        <img
          width="78"
          height="78"
          alt=""
          src={import.meta.env.BASE_URL + "assets/embleme-rdc.jpeg"}
        />
        <div className="release-eyebrow">SSDC · RDC</div>
        <h2 id="release-title">Mise à jour obligatoire</h2>
        <p id="release-description">
          {reload
            ? "Une nouvelle version de SSDC est disponible. Mettez à jour l’application pour continuer. La page sera rechargée."
            : "La nouvelle version de SSDC est prête. Confirmez sa mise en service sur cet appareil pour continuer."}
        </p>
        <div className="release-number">
          Version {version.slice(0, 8).toUpperCase()}
        </div>
        {writing ? (
          <p role="status">
            Une opération est en cours. Attendez sa fin avant de continuer.
          </p>
        ) : (
          dirty && (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={discard}
                  onChange={(e) => setDiscard(e.target.checked)}
                />
                J’accepte de perdre la saisie non envoyée lors du rechargement.
              </label>
              {!granted && (
                <button
                  className="finish-entry"
                  onClick={() => {
                    setDiscard(false);
                    setGranted(true);
                    setEditing(true);
                  }}
                >
                  Terminer ma saisie (2 min)
                </button>
              )}
            </>
          )
        )}
        <button
          className="primary"
          disabled={waiting || writing || (dirty && !discard)}
          onClick={update}
        >
          {waiting ? <RefreshCw size={18} /> : <ArrowDownToLine size={18} />}
          {waiting ? "Installation en cours…" : "Mettre à jour maintenant"}
        </button>
        {message && (
          <p className="release-error" role="alert">
            {message}
          </p>
        )}
      </dialog>
    </>
  );
}
