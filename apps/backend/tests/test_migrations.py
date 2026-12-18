from pathlib import Path
from alembic import command
from alembic.config import Config
from sqlalchemy import MetaData, create_engine, inspect
from app import db as db_module


def test_migration_preserves_legacy_request_and_supports_rollback(tmp_path, monkeypatch):
    root = Path(__file__).resolve().parents[1]
    engine = create_engine("sqlite:///"+str(tmp_path/"migration.sqlite"))
    monkeypatch.setattr(db_module, "engine", engine)
    config = Config(str(root/"alembic.ini"))
    config.set_main_option("script_location", str(root/"migrations"))
    command.upgrade(config, "0001")
    tables = MetaData()
    tables.reflect(engine)
    from datetime import datetime, timezone
    date = datetime.now(timezone.utc)
    with engine.begin() as connection:
        connection.execute(tables.tables["users"].insert(),dict(id="legacy-user",name="Fictional legacy user",department="DANTIC",roles=["reader"],clearance=0,compartments=[],clearance_expires=date,active=True))
        connection.execute(tables.tables["documents"].insert(),dict(id="legacy-doc",title="Fictional legacy document",owner_id="legacy-user",department="DANTIC",classification=0,compartments=[],status="released",created_at=date,legal_hold=False))
        connection.execute(tables.tables["access_requests"].insert(),dict(id="legacy-request",document_id="legacy-doc",user_id="legacy-user",justification="Legacy fictional request",status="pending"))
    command.upgrade(config, "head")
    columns = {c["name"] for c in inspect(engine).get_columns("access_requests")}
    assert {"created_at", "decision_reason", "granted_until"} <= columns
    from sqlalchemy import text
    with engine.connect() as connection:
        row = connection.execute(text("SELECT status, created_at, decision_reason FROM access_requests WHERE id='legacy-request'")).one()
        assert tuple(row) == ("pending", None, None)
    command.downgrade(config, "0001")
    assert "granted_until" not in {c["name"] for c in inspect(engine).get_columns("access_requests")}
    command.upgrade(config,"head")
    engine.dispose()


def test_history_migration_links_only_supported_decisions(tmp_path, monkeypatch):
    from datetime import datetime, timedelta, timezone
    from sqlalchemy import text

    root = Path(__file__).resolve().parents[1]
    engine = create_engine("sqlite:///" + str(tmp_path / "history.sqlite"))
    monkeypatch.setattr(db_module, "engine", engine)
    config = Config(str(root / "alembic.ini"))
    config.set_main_option("script_location", str(root / "migrations"))
    command.upgrade(config, "0002")
    tables = MetaData()
    tables.reflect(engine)
    date = datetime.now(timezone.utc)
    deadline = date + timedelta(hours=4)
    with engine.begin() as connection:
        for subject in ("owner", "reader", "ambiguous", "other"):
            connection.execute(tables.tables["users"].insert(), dict(
                id=subject, name=subject, department="DANTIC", roles=["reader"],
                clearance=2, compartments=[], clearance_expires=deadline, active=True))
        connection.execute(tables.tables["documents"].insert(), dict(
            id="doc", title="Fictional history example", owner_id="owner", department="DANTIC",
            classification=1, compartments=[], status="released", created_at=date, legal_hold=False))
        for subject in ("owner", "reader", "ambiguous", "other"):
            connection.execute(tables.tables["document_permissions"].insert(),
                               dict(document_id="doc", user_id=subject, expires_at=deadline))
        for rid, subject, decision_date, known_deadline in (
            ("old", "reader", date - timedelta(days=1), None),
            ("recent", "reader", date, None),
            ("tie1", "ambiguous", date, None), ("tie2", "ambiguous", date, None),
            ("owner-approval", "owner", date, None),
            ("mismatched", "other", date, date + timedelta(hours=1)),
        ):
            connection.execute(tables.tables["access_requests"].insert(), dict(
                id=rid, document_id="doc", user_id=subject, justification="Fictional mission",
                status="approved", decided_at=decision_date, granted_until=known_deadline))
    command.upgrade(config, "head")
    with engine.connect() as connection:
        permissions = dict(connection.execute(text("SELECT user_id, request_id FROM document_permissions")).all())
        assert permissions == {"reader": "recent", "ambiguous": None, "owner": None, "other": None}
        rows = connection.execute(text(
            "SELECT id, granted_until, revoked_at FROM access_requests ORDER BY id"
        )).all()
        assert {rid for rid, expiry, _ in rows if expiry} == {"recent", "mismatched"}
        assert all(revoked is None for _, _, revoked in rows)
        assert connection.execute(text(
            "SELECT COUNT(*) FROM access_requests r JOIN document_permissions g "
            "ON g.request_id = r.id WHERE g.expires_at = r.granted_until"
        )).scalar() == 1
    command.downgrade(config, "0002")
    with engine.connect() as connection:
        assert connection.execute(text("SELECT COUNT(*) FROM document_permissions")).scalar() == 4
        assert connection.execute(text("SELECT COUNT(*) FROM access_requests")).scalar() == 6
    command.upgrade(config, "head")
    engine.dispose()
