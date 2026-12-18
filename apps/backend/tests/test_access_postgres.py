"""PostgreSQL-only transaction tests; enabled by TEST_POSTGRES_URL in CI."""
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session
from app.access import DecisionInput, RequestInput, decide, request_access
from pathlib import Path
from alembic import command
from alembic.config import Config
from app import db as db_module
from app.models import AccessRequest, Document, Grant, User, now


@pytest.fixture
def postgres(monkeypatch):
    url = os.environ.get("TEST_POSTGRES_URL")
    if not url:
        pytest.skip("TEST_POSTGRES_URL required: PostgreSQL concurrency is exercised in CI")
    admin = create_engine(url)
    schema = "ssdc_test_"+uuid4().hex
    with admin.begin() as connection:
        connection.execute(text(f'CREATE SCHEMA "{schema}"'))
    engine = create_engine(url,connect_args={"options":f"-csearch_path={schema}"})
    try:
        root = Path(__file__).resolve().parents[1]
        config = Config(str(root/"alembic.ini"))
        config.set_main_option("script_location", str(root/"migrations"))
        monkeypatch.setattr(db_module, "engine", engine)
        command.upgrade(config, "head")
        with Session(engine) as db:
            db.add_all([User(id=identifier,name="Fictional "+identifier,department="DANTIC",roles=roles,
                        clearance=4,compartments=["A"],clearance_expires=now()+timedelta(days=2),active=True)
                        for identifier,roles in [("owner",["reader","approver"]),("reader",["reader"])]])
            db.flush()
            doc = Document(title="Fictional race test",owner_id="owner",department="DANTIC",classification=2,compartments=["A"],status="released")
            db.add(doc);db.commit();document_id=doc.id
        yield engine, document_id
    finally:
        engine.dispose()
        with admin.begin() as connection:
            connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        admin.dispose()


def simultaneous(*operations):
    barrier = Barrier(len(operations))
    def invoke(operation):
        barrier.wait(timeout=20)
        try:
            operation()
            return 200
        except HTTPException as error:
            return error.status_code
    with ThreadPoolExecutor(max_workers=len(operations)) as workers:
        futures = [workers.submit(invoke,op) for op in operations]
        return sorted(f.result(timeout=30) for f in futures)


def test_postgres_simultaneous_requests_create_only_one_pending(postgres):
    engine, document_id = postgres
    def create():
        with Session(engine) as db:
            request_access(RequestInput(document_id=UUID(document_id),justification="Fictional concurrent access request"),db.get(User,"reader"),db)
    assert simultaneous(create,create) == [200,409]
    with Session(engine) as db:
        assert len(db.scalars(select(AccessRequest)).all()) == 1


def test_postgres_conflicting_decisions_have_one_winner(postgres):
    engine,document_id=postgres
    with Session(engine) as db:
        result=request_access(RequestInput(document_id=UUID(document_id),justification="Fictional request to test competing decisions"),db.get(User,"reader"),db)
        request_id=UUID(result["id"])
    def decision(approve):
        with Session(engine) as db:
            decide(request_id,DecisionInput(approve=approve,hours=4,reason="Fictional controlled decision"),db.get(User,"owner"),db)
    assert simultaneous(lambda:decision(True),lambda:decision(False)) == [200,409]
    with Session(engine) as db:
        item=db.get(AccessRequest,str(request_id))
        grant=db.get(Grant,(document_id,"reader"))
        assert item.status in ["approved","rejected"]
        assert (grant is not None) == (item.status=="approved")


def test_postgres_stale_revoke_cannot_cancel_a_concurrent_renewal(postgres):
    from app.access import revoke_request

    engine, document_id = postgres
    with Session(engine) as db:
        owner = db.get(User, "owner")
        reader = db.get(User, "reader")
        payload = RequestInput(document_id=UUID(document_id), justification="Fictional renewal review")
        old_id = UUID(request_access(payload, reader, db)["id"])
        decide(old_id, DecisionInput(approve=True, hours=1), owner, db)
        expired = now() - timedelta(minutes=1)
        db.get(AccessRequest, str(old_id)).granted_until = expired
        db.get(Grant, (document_id, "reader")).expires_at = expired
        db.commit()
        new_id = UUID(request_access(payload, reader, db)["id"])

    def revoke_old():
        with Session(engine) as db:
            revoke_request(old_id, db.get(User, "owner"), db)

    def approve_new():
        with Session(engine) as db:
            decide(new_id, DecisionInput(approve=True, hours=2), db.get(User, "owner"), db)

    assert simultaneous(revoke_old, approve_new) == [200, 409]
    with Session(engine) as db:
        assert db.get(Grant, (document_id, "reader")).request_id == str(new_id)
        assert db.get(AccessRequest, str(old_id)).revoked_at is None
        assert db.get(AccessRequest, str(new_id)).status == "approved"
