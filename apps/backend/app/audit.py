from fastapi import HTTPException
from app.models import AuditEvent


def audit(db, user, action, resource=None, allowed=True):
    db.add(AuditEvent(actor=user.id, action=action, resource=resource, allowed=allowed))
    db.commit()


def require(db, user, allowed, action, resource=None):
    if not allowed:
        audit(db, user, action, resource, False)
        raise HTTPException(404, "Ressource indisponible")


