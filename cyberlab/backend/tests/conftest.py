import os
import sys
from pathlib import Path

# Base en memoria y sin cuentas de demostración: cada prueba crea las suyas.
os.environ["LAB_DATABASE_URL"] = "sqlite://"
os.environ["LAB_SEMBRAR_DEMO"] = "false"
os.environ["LAB_SIMULACION_ACTIVA"] = "false"
import tempfile
os.environ["LAB_ARCHIVO_CLAVE_INTEGRIDAD"] = str(Path(tempfile.mkdtemp()) / "clave")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest
from fastapi.testclient import TestClient

from app.db import Base, SesionDB, motor
from app.main import app
from app.models import Rol, Usuario
from app.seguridad import hashear_contrasena

CONTRASENA = "Clave-Prueba-2026"
CSRF = {"X-Lab-Solicitud": "1"}


@pytest.fixture()
def db():
    Base.metadata.drop_all(motor)
    Base.metadata.create_all(motor)
    with SesionDB() as s:
        for u, rol in (("admin", Rol.ADMINISTRATOR), ("operador", Rol.SATELLITE_OPERATOR), ("redteam", Rol.RED_TEAM)):
            s.add(Usuario(username=u, nombre=u, rol=rol, hash_contrasena=hashear_contrasena(CONTRASENA)))
        s.commit()
        yield s


@pytest.fixture()
def cliente(db):
    from app import sandbox
    sandbox.INCURSIONES.clear()
    with TestClient(app) as c:
        yield c


def entrar(c, usuario, contrasena=CONTRASENA):
    return c.post("/api/auth/login", json={"username": usuario, "contrasena": contrasena})
