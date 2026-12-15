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
