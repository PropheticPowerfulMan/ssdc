import os
os.environ["DATABASE_URL"] = "sqlite://"

import base64
from datetime import timedelta
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
from app.main import app
from app.db import Base, database
from app.identity import current_user
from app.models import User, now
from app.config import settings


@pytest.fixture
def setup(tmp_path, monkeypatch):
    engine=create_engine("sqlite://",connect_args={"check_same_thread":False},poolclass=StaticPool)
    Base.metadata.create_all(engine)
    db=Session(engine)
    user=User(id="alice", name="Fictional Alice", department="DANTIC", roles=["reader","uploader","approver"], clearance=4, compartments=["A"], clearance_expires=now()+timedelta(days=1),active=True)
    bob=User(id="bob",name="Fictional Bob",department="DANTIC",roles=["reader"],clearance=4,compartments=["A"],clearance_expires=now()+timedelta(days=1),active=True)
    db.add_all([user,bob]);db.commit()
    app.dependency_overrides[database]=lambda:db
    app.dependency_overrides[current_user]=lambda:user
    monkeypatch.setattr(settings(),"storage_path",str(tmp_path))
    monkeypatch.setattr(settings(),"development_kek",base64.b64encode(os.urandom(32)).decode())
    client=TestClient(app)
    yield client,db,user,bob
    app.dependency_overrides.clear()
    db.close();engine.dispose()
