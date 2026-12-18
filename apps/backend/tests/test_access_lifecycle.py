from datetime import timedelta, timezone
import pytest
from sqlalchemy import select
from app.main import app
from app.identity import current_user
from app.models import AccessRequest, Document, Grant, User, now


def document(db, alice, **overrides):
    values = dict(title="Fictional controlled document", owner_id=alice.id,
                  department="DANTIC", classification=3, compartments=["A"], status="released")
    values.update(overrides)
    doc = Document(**values)
    db.add(doc)
    db.commit()
    return doc


def as_user(user):
    app.dependency_overrides[current_user] = lambda: user


def request(client, user, doc):
    as_user(user)
    response = client.post("/api/v1/access-requests", json={"document_id": doc.id,
                           "justification": "Fictional mission requiring controlled consultation"})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def decision(client, request_id, **body):
    return client.post(f"/api/v1/access-requests/{request_id}/decision", json=body)


def test_duplicates_existing_access_and_blank_justifications(setup):
    client, db, alice, bob = setup
    doc = document(db, alice)
    request(client, bob, doc)
    duplicate = client.post("/api/v1/access-requests", json={"document_id": doc.id,
                            "justification": "Another fictional mission for the same document"})
    assert duplicate.status_code == 409
    assert len(db.scalars(select(AccessRequest)).all()) == 1
    assert client.post("/api/v1/access-requests", json={"document_id": doc.id,
                       "justification": " " * 25}).status_code == 422
    other = document(db, alice)
    db.add(Grant(document_id=other.id, user_id=bob.id, expires_at=now()+timedelta(hours=1)))
    db.commit()
    assert client.post("/api/v1/access-requests", json={"document_id": other.id,
                       "justification": "Fictional mission for an already readable document"}).status_code == 409


def test_cancel_ownership_and_new_request_after_cancellation(setup):
    client, db, alice, bob = setup
    doc = document(db, alice)
    rid = request(client, bob, doc)
    as_user(alice)
    assert client.post(f"/api/v1/access-requests/{rid}/cancel").status_code == 404
    as_user(bob)
    assert client.get("/api/v1/access-requests").json()[0]["can_cancel"] is True
    assert client.post(f"/api/v1/access-requests/{rid}/cancel").status_code == 200
    assert client.post(f"/api/v1/access-requests/{rid}/cancel").status_code == 409
    as_user(alice)
    assert decision(client, rid, approve=True).status_code == 409
    assert request(client, bob, doc) != rid


def test_rejection_requires_reason_and_preserves_it(setup):
    client, db, alice, bob = setup
    rid = request(client, bob, document(db, alice))
    as_user(alice)
    assert decision(client, rid, approve=False, reason=" ").status_code == 422
    assert db.get(AccessRequest, rid).status == "pending"
    assert decision(client, rid, approve=False, reason="  Mission fictive insuffisamment justifiée.  ").status_code == 200
    as_user(bob)
    item = client.get("/api/v1/access-requests").json()[0]
    assert item["status"] == "rejected" and item["access_state"] == "rejected"
    assert item["decision_reason"] == "Mission fictive insuffisamment justifiée."
    assert item["decided_at"] and item["created_at"]
    assert not item["can_cancel"] and not item["can_decide"]
    assert client.post(f"/api/v1/access-requests/{rid}/cancel").status_code == 409


def test_grant_deadline_is_bounded_and_revoke_blocks_reads(setup):
    client, db, alice, bob = setup
    deadline = now()+timedelta(minutes=30)
    doc = document(db, alice, expires_at=deadline)
    rid = request(client, bob, doc)
    as_user(alice)
    assert decision(client, rid, approve=True, hours=720, reason="Fictional review authorised").status_code == 200
    grant = db.get(Grant, (doc.id, bob.id))
    assert grant.expires_at.replace(tzinfo=timezone.utc) == deadline
    item = client.get("/api/v1/access-requests").json()[0]
    assert item["can_revoke"] and item["access_state"] == "active"
    as_user(bob)
    assert client.get(f"/api/v1/documents/{doc.id}").status_code == 200
    assert client.post(f"/api/v1/documents/{doc.id}/revoke/{bob.id}").status_code == 404
    as_user(alice)
    assert client.post(f"/api/v1/documents/{doc.id}/revoke/{bob.id}").status_code == 200
    as_user(bob)
    assert client.get(f"/api/v1/documents/{doc.id}").status_code == 404
    item = client.get("/api/v1/access-requests").json()[0]
    assert item["status"] == "revoked" and item["access_state"] == "revoked"
    assert item["decision_reason"] == "Fictional review authorised"
    request(client, bob, doc)


def test_grant_is_bounded_by_clearance_and_reports_expiration(setup):
    client, db, alice, bob = setup
    bob.clearance_expires = now()+timedelta(minutes=10)
    db.commit()
    doc = document(db, alice)
    rid = request(client, bob, doc)
    as_user(alice)
    assert decision(client, rid, approve=True, hours=24).status_code == 200
    assert db.get(Grant,(doc.id,bob.id)).expires_at == bob.clearance_expires
    db.get(Grant,(doc.id,bob.id)).expires_at = now()-timedelta(seconds=1)
    db.get(AccessRequest,rid).granted_until = now()-timedelta(seconds=1)
    db.commit()
    as_user(bob)
    assert client.get("/api/v1/access-requests").json()[0]["access_state"] == "expired"
    assert client.get(f"/api/v1/documents/{doc.id}").status_code == 404


def test_no_title_leak_or_decision_by_requester_and_unrelated_user(setup):
    client, db, alice, bob = setup
    doc = document(db, alice)
    rid = request(client, bob, doc)
    item = client.get("/api/v1/access-requests").json()[0]
    assert item["document_title"] is None and not item["can_decide"] and not item["can_revoke"]
    assert decision(client, rid, approve=True).status_code == 404
    third = User(id="mallory",name="Fictional third user",department="DANTIC",roles=["reader","approver"],
                 clearance=4,compartments=["A"],clearance_expires=now()+timedelta(days=1),active=True)
    db.add(third);db.commit();as_user(third)
    assert client.get("/api/v1/access-requests").json() == []
    assert decision(client, rid, approve=True).status_code == 404
    assert client.post(f"/api/v1/access-requests/{rid}/cancel").status_code == 404
    as_user(alice)
    assert client.get("/api/v1/access-requests").json()[0]["can_decide"]


@pytest.mark.parametrize("change", ["expired_doc", "lost_reader", "expired_clearance", "inactive"])
def test_changed_eligibility_prevents_approval(setup, change):
    client, db, alice, bob = setup
    doc = document(db, alice)
    rid = request(client, bob, doc)
    if change == "expired_doc": doc.expires_at = now()-timedelta(seconds=1)
    elif change == "lost_reader": bob.roles = []
    elif change == "inactive": bob.active = False
    else: bob.clearance_expires = now()-timedelta(seconds=1)
    db.commit();as_user(alice)
    response = decision(client,rid,approve=True)
    assert response.status_code == (404 if change == "expired_doc" else 409)
    assert db.get(Grant,(doc.id,bob.id)) is None
    assert db.get(AccessRequest,rid).status == "pending"


def test_expired_document_cannot_be_requested(setup):
    client, db, alice, bob = setup
    doc = document(db,alice,expires_at=now()-timedelta(seconds=1))
    as_user(bob)
    assert client.post("/api/v1/access-requests",json={"document_id":doc.id,"justification":"Fictional mission for an expired resource"}).status_code == 404

def request_by_id(client, request_id):
    return next(row for row in client.get("/api/v1/access-requests").json() if row["id"] == request_id)


def approve_request(client, owner, reader, doc):
    request_id = request(client, reader, doc)
    as_user(owner)
    assert decision(client, request_id, approve=True, hours=1).status_code == 200
    return request_id


def test_expiration_renewal_and_stale_revocation_are_isolated(setup):
    client, db, alice, bob = setup
    doc = document(db, alice)
    first = approve_request(client, alice, bob, doc)
    expired = now() - timedelta(minutes=10)
    db.get(Grant, (doc.id, bob.id)).expires_at = expired
    db.get(AccessRequest, first).granted_until = expired
    db.commit()
    assert client.post(f"/api/v1/access-requests/{first}/revoke").status_code == 409

    second = approve_request(client, alice, bob, doc)
    historical = request_by_id(client, first)
    current = request_by_id(client, second)
    assert historical["access_state"] == "expired" and not historical["can_revoke"]
    assert historical["grant_expires_at"] != current["grant_expires_at"]
    assert current["can_revoke"] and current["access_state"] == "active"
    assert client.post(f"/api/v1/access-requests/{first}/revoke").status_code == 409
    assert client.post(f"/api/v1/documents/{doc.id}/revoke/{bob.id}").status_code == 409
    as_user(bob)
    assert client.get(f"/api/v1/documents/{doc.id}").status_code == 200
    assert client.post(f"/api/v1/access-requests/{second}/revoke").status_code == 404
    as_user(alice)
    response = client.post(f"/api/v1/access-requests/{second}/revoke")
    assert response.status_code == 200 and response.json()["revoked_at"]
    assert client.post(f"/api/v1/access-requests/{second}/revoke").status_code == 409
    assert request_by_id(client, first) == historical
    revoked = request_by_id(client, second)
    assert revoked["revoked_at"] and revoked["access_state"] == "revoked" and not revoked["can_revoke"]
    assert revoked["decided_at"] == current["decided_at"]
    assert revoked["grant_expires_at"] == current["grant_expires_at"]
    as_user(bob)
    assert client.get(f"/api/v1/documents/{doc.id}").status_code == 404
    assert request_by_id(client, second)["revoked_at"] == revoked["revoked_at"]
    third = approve_request(client, alice, bob, doc)
    assert client.post(f"/api/v1/access-requests/{second}/revoke").status_code == 409
    assert request_by_id(client, third)["can_revoke"]
    assert request_by_id(client, second) == revoked


def test_non_approved_rows_and_unlinked_legacy_decisions_never_borrow_deadlines(setup):
    client, db, alice, bob = setup
    doc = document(db, alice)
    cancelled = request(client, bob, doc)
    assert client.post(f"/api/v1/access-requests/{cancelled}/cancel").status_code == 200
    rejected = request(client, bob, doc)
    as_user(alice)
    assert decision(client, rejected, approve=False, reason="No documented business need").status_code == 200
    legacy = AccessRequest(document_id=doc.id, user_id=bob.id, status="approved",
                           justification="Fictional approval with no retained deadline")
    db.add(legacy)
    db.commit()
    current = approve_request(client, alice, bob, doc)
    assert request_by_id(client, current)["access_state"] == "active"
    for request_id, state in [(cancelled, "cancelled"), (rejected, "rejected"), (legacy.id, "approved")]:
        row = request_by_id(client, request_id)
        assert row["access_state"] == state and not row["can_revoke"]
        assert row["grant_expires_at"] is None and row["revoked_at"] is None
        assert client.post(f"/api/v1/access-requests/{request_id}/revoke").status_code == 409
    assert db.get(Grant, (doc.id, bob.id)).request_id == current


def test_old_pending_duplicate_cannot_replace_active_permission(setup):
    client, db, alice, bob = setup
    doc = document(db, alice)
    current = approve_request(client, alice, bob, doc)
    duplicate = AccessRequest(document_id=doc.id, user_id=bob.id, status="pending",
                              justification="Historical duplicate pending request")
    db.add(duplicate)
    db.commit()
    assert decision(client, duplicate.id, approve=True, hours=720).status_code == 409
    assert db.get(Grant, (doc.id, bob.id)).request_id == current
    assert db.get(AccessRequest, duplicate.id).status == "pending"


def test_suspended_grant_can_still_be_revoked_by_owner(setup):
    client, db, alice, bob = setup
    doc = document(db, alice)
    request_id = approve_request(client, alice, bob, doc)
    bob.active = False
    db.commit()
    row = request_by_id(client, request_id)
    assert row["access_state"] == "suspended" and row["can_revoke"]
    assert client.post(f"/api/v1/access-requests/{request_id}/revoke").status_code == 200
    assert db.get(Grant, (doc.id, bob.id)) is None
