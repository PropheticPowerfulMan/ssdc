import { Download, FileText } from "lucide-react";

export default function ProjectDownloads() {
  return (
    <section className="project-downloads" aria-label="Documents à télécharger">
      <div className="project-downloads-heading">
        <FileText size={20} aria-hidden="true" />
        <div>
          <h2>Documents à télécharger</h2>
        </div>
      </div>
      <div className="project-downloads-links">
        <a
          href={
            import.meta.env.BASE_URL + "manual/Manuel_utilisateur_SSDC-RDC.pdf"
          }
          aria-label="Télécharger le manuel utilisateur (PDF, 35 pages)"
          download="Manuel_utilisateur_SSDC-RDC.pdf"
          data-sound="download"
        >
          <Download size={19} aria-hidden="true" />
          <span>
            <strong>Manuel utilisateur</strong>
            <small>PDF · 35 pages</small>
          </span>
        </a>
        <a
          href={
            import.meta.env.BASE_URL +
            "presentation/Presentation_projet_SSDC-RDC.pdf"
          }
          aria-label="Télécharger la présentation du projet (PDF, 25 pages)"
          download="Presentation_projet_SSDC-RDC.pdf"
          data-sound="download"
        >
          <Download size={19} aria-hidden="true" />
          <span>
            <strong>Présentation du projet</strong>
            <small>PDF · 25 pages</small>
          </span>
        </a>
      </div>
    </section>
  );
}
