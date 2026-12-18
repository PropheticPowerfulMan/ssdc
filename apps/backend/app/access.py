"""Nominative access lifecycle. All writes lock the document first.

The document lock serializes competing requests, decisions and revocations for
one resource under PostgreSQL. SQLite is used only for sequential unit tests.
"""
from datetime import timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.audit import audit, require
from app.db import database
from app.identity import current_user
from app.models import AccessRequest, Document, Grant, User, now
from app.policy import can_approve, can_read, eligible, future

router = APIRouter(prefix="/api/v1")


def utc(value):
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value


def available(doc):
    return doc is not None and doc.status == "released" and (doc.expires_at is None or future(doc.expires_at))


def locked_document(db, document_id):
    return db.scalar(select(Document).where(Document.id == str(document_id)).with_for_update())


class RequestInput(BaseModel):
    document_id: UUID
    justification: str = Field(min_length=20, max_length=2000)

    @field_validator("justification", mode="before")
    @classmethod
    def strip_justification(cls, value):
        return value.strip() if isinstance(value, str) else value


class DecisionInput(BaseModel):
    approve: bool
    hours: int = Field(default=24, ge=1, le=720)
    reason: str = Field(default="", max_length=1000)

    @field_validator("reason", mode="before")
    @classmethod
    def strip_reason(cls, value):
        return value.strip() if isinstance(value, str) else value


@router.post("/access-requests", status_code=201)
def request_access(body: RequestInput, user: User = Depends(current_user), db: Session = Depends(database)):
    doc = locked_document(db, body.document_id)
    require(db, user, available(doc) and eligible(user, doc) and "reader" in user.roles,
            "access.request", str(body.document_id))
    pending = db.scalar(select(AccessRequest).where(AccessRequest.document_id == doc.id,
                        AccessRequest.user_id == user.id, AccessRequest.status == "pending"))
    if pending:
        raise HTTPException(409, "Une demande est déjà en attente pour ce document.")
    if can_read(user, doc, db.get(Grant, (doc.id, user.id))):
        raise HTTPException(409, "Vous disposez déjà d’un accès actif à ce document.")
    request = AccessRequest(document_id=doc.id, user_id=user.id, justification=body.justification)
    db.add(request)
    audit(db, user, "access.request", doc.id)
    return {"id": request.id, "status": request.status}


def current_grant(request, grant):
    return bool(
        request.status == "approved" and grant is not None
        and grant.request_id == request.id and request.revoked_at is None
        and grant.user_id == request.user_id and grant.document_id == request.document_id
    )


def serialize_request(db, user, request, doc):
    approver = can_approve(user, doc, request.user_id)
    target = db.get(User, request.user_id)
    grant = db.get(Grant, (doc.id, request.user_id))
    linked = current_grant(request, grant)
    deadline = request.granted_until or (grant.expires_at if linked else None)
    state = request.status
    if state == "approved":
        if deadline is not None and not future(deadline):
            state = "expired"
        elif not linked:
            # A legacy approval without a known deadline is historical.
            # The presence of a newer permission says nothing about that decision.
            state = "approved"
        elif not future(grant.expires_at):
            state = "expired"
        elif target is None or not can_read(target, doc, grant):
            state = "suspended"
        else:
            state = "active"
    return {
        "id": request.id, "document_id": doc.id, "user_id": request.user_id,
        "document_title": doc.title if approver or can_read(user, doc, db.get(Grant, (doc.id, user.id))) else None,
        "requester_name": target.name if target else None,
        "justification": request.justification, "status": request.status,
        "access_state": state, "created_at": request.created_at,
        "decided_at": request.decided_at, "decision_reason": request.decision_reason,
        "grant_expires_at": deadline, "revoked_at": request.revoked_at,
        "can_decide": request.status == "pending" and approver,
        "can_cancel": request.status == "pending" and request.user_id == user.id,
        "can_revoke": approver and linked and state in {"active", "suspended"},
    }


@router.get("/access-requests")
def requests(user: User = Depends(current_user), db: Session = Depends(database)):
    query = (select(AccessRequest, Document).join(Document, Document.id == AccessRequest.document_id)
             .where(or_(AccessRequest.user_id == user.id, Document.owner_id == user.id))
             .order_by(AccessRequest.created_at.desc().nullslast(), AccessRequest.id.desc()))
    result = [serialize_request(db, user, request, doc) for request, doc in db.execute(query)
              if request.user_id == user.id or can_approve(user, doc, request.user_id)]
    audit(db, user, "access.list")
    return result


def locked_request(db, request_id):
    candidate = db.get(AccessRequest, str(request_id))
    doc = locked_document(db, candidate.document_id) if candidate else None
    # Refresh after taking the document lock: another transaction may have decided.
    request = db.scalar(select(AccessRequest).where(AccessRequest.id == str(request_id))
                        .execution_options(populate_existing=True)) if candidate else None
    return request, doc


@router.post("/access-requests/{request_id}/decision")
def decide(request_id: UUID, body: DecisionInput, user: User = Depends(current_user), db: Session = Depends(database)):
    request, doc = locked_request(db, request_id)
    require(db, user, request is not None and can_approve(user, doc, request.user_id),
            "access.decision", str(request_id))
    if request.status != "pending":
        raise HTTPException(409, "Demande déjà traitée")
    target = db.get(User, request.user_id)
    if body.approve and (target is None or "reader" not in target.roles or not eligible(target, doc)):
        raise HTTPException(409, "Habilitation du demandeur invalide")
    if not body.approve and len(body.reason) < 10:
        raise HTTPException(422, "Un motif de refus d’au moins 10 caractères est requis.")
    grant = db.get(Grant, (doc.id, request.user_id)) if body.approve else None
    if grant is not None and future(grant.expires_at):
        # Imported or pre-0002 duplicate requests must not replace a live decision.
        raise HTTPException(409, "Une autorisation existe déjà pour ce bénéficiaire.")
    request.status = "approved" if body.approve else "rejected"
    request.decided_by, request.decided_at = user.id, now()
    request.decision_reason = body.reason or None
    if body.approve:
        deadline = min(now() + timedelta(hours=body.hours), utc(target.clearance_expires))
        if doc.expires_at is not None:
            deadline = min(deadline, utc(doc.expires_at))
        request.granted_until = deadline
        if grant is None:
            grant = Grant(document_id=doc.id, user_id=request.user_id)
            db.add(grant)
        grant.expires_at = deadline
        grant.request_id = request.id
    audit(db, user, "access." + request.status, doc.id)
    return {"status": request.status, "grant_expires_at": request.granted_until}


@router.post("/access-requests/{request_id}/cancel")
def cancel(request_id: UUID, user: User = Depends(current_user), db: Session = Depends(database)):
    request, _ = locked_request(db, request_id)
    require(db, user, request is not None and request.user_id == user.id, "access.cancel", str(request_id))
    if request.status != "pending":
        raise HTTPException(409, "Seule une demande en attente peut être annulée.")
    request.status = "cancelled"
    request.decided_at, request.decided_by = now(), user.id
    audit(db, user, "access.cancelled", request.document_id)
    return {"status": request.status}


def revoke_current(db, user, doc, grant, request):
    if grant is None or not future(grant.expires_at):
        raise HTTPException(409, "Cette autorisation est absente ou expirée.")
    if request is not None and (
        not current_grant(request, grant)
        or (request.granted_until is not None and not future(request.granted_until))
    ):
        raise HTTPException(409, "Cette demande ne correspond plus au droit actuel. Actualisez le registre.")
    revoked_at = now()
    if request is not None:
        request.status = "revoked"
        request.revoked_at = revoked_at
    db.delete(grant)
    audit(db, user, "access.revoke", doc.id)
    return {"status": "revoked", "revoked_at": revoked_at}


@router.post("/access-requests/{request_id}/revoke")
def revoke_request(request_id: UUID, user: User = Depends(current_user), db: Session = Depends(database)):
    request, doc = locked_request(db, request_id)
    require(db, user, request is not None and can_approve(user, doc, request.user_id),
            "access.revoke", str(request_id))
    grant = db.get(Grant, (doc.id, request.user_id), populate_existing=True)
    return revoke_current(db, user, doc, grant, request)


@router.post("/documents/{document_id}/revoke/{subject}")
def revoke(document_id: UUID, subject: str, user: User = Depends(current_user), db: Session = Depends(database)):
    """Compatibility route for first-time or direct grants, never for renewals."""
    doc = locked_document(db, document_id)
    require(db, user, doc is not None and can_approve(user, doc, subject), "access.revoke", str(document_id))
    grant = db.get(Grant, (doc.id, subject), populate_existing=True)
    decisions = db.scalars(select(AccessRequest).where(
        AccessRequest.document_id == doc.id, AccessRequest.user_id == subject,
        AccessRequest.status.in_(("approved", "revoked"))
    ).limit(2)).all()
    if len(decisions) > 1:
        raise HTTPException(409, "Plusieurs autorisations existent dans l’historique. Précisez la demande à révoquer.")
    request = decisions[0] if decisions else None
    return revoke_current(db, user, doc, grant, request)
