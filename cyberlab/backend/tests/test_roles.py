from app.models import EventoSeguridad, Sesion
from conftest import CSRF, entrar


def test_solo_el_administrador_entra_a_la_administracion(cliente, db):
    for usuario in ("operador", "redteam"):
        entrar(cliente, usuario)
        assert cliente.get("/api/admin/usuarios").status_code == 403
    assert db.query(EventoSeguridad).filter_by(categoria="acceso_denegado").count() == 2
    entrar(cliente, "admin")
    assert {u["username"] for u in cliente.get("/api/admin/usuarios").json()} == {"admin", "operador", "redteam"}


def test_sin_sesion_es_401(cliente):
    assert cliente.get("/api/admin/usuarios").status_code == 401


def test_admin_crea_usuario_con_politica(cliente):
    entrar(cliente, "admin")
    debil = {"username": "nuevo", "nombre": "Nuevo", "rol": "SATELLITE_OPERATOR", "contrasena": "debil"}
    assert cliente.post("/api/admin/usuarios", json=debil, headers=CSRF).status_code == 422
    ok = {**debil, "contrasena": "Fuerte-Clave-1"}
    assert cliente.post("/api/admin/usuarios", json=ok, headers=CSRF).status_code == 201
    assert cliente.post("/api/admin/usuarios", json=ok, headers=CSRF).status_code == 409
    c2 = cliente.__class__(cliente.app)
    assert entrar(c2, "nuevo", "Fuerte-Clave-1").json()["usuario"]["rol"] == "SATELLITE_OPERATOR"


def test_desactivar_cierra_sus_sesiones(cliente, db):
    from fastapi.testclient import TestClient
    op = TestClient(cliente.app)
    entrar(op, "operador")
    entrar(cliente, "admin")
    oid = next(u["id"] for u in cliente.get("/api/admin/usuarios").json() if u["username"] == "operador")
    assert cliente.patch(f"/api/admin/usuarios/{oid}", json={"activo": False}, headers=CSRF).status_code == 200
    assert op.get("/api/auth/yo").status_code == 401
    assert entrar(op, "operador").status_code == 401


def test_admin_no_puede_degradarse_a_si_mismo(cliente):
    r = entrar(cliente, "admin")
    aid = r.json()["usuario"]["id"]
    assert cliente.patch(f"/api/admin/usuarios/{aid}", json={"rol": "RED_TEAM"}, headers=CSRF).status_code == 400


def test_revocar_sesion_ajena(cliente, db):
    from fastapi.testclient import TestClient
    rt = TestClient(cliente.app)
    entrar(rt, "redteam")
    entrar(cliente, "admin")
    sesion_rt = next(s for s in cliente.get("/api/admin/sesiones").json() if s["username"] == "redteam")
    assert cliente.post(f"/api/admin/sesiones/{sesion_rt['id']}/revocar", headers=CSRF).json()["revocada"]
    assert rt.get("/api/auth/yo").status_code == 401


def test_registros_de_accesos_y_eventos(cliente):
    entrar(cliente, "operador", "Incorrecta123")
    entrar(cliente, "admin")
    acc = cliente.get("/api/admin/accesos?solo_fallidos=true").json()
    assert len(acc) == 1 and acc[0]["username_intentado"] == "operador"
    cats = {e["categoria"] for e in cliente.get("/api/admin/eventos").json()}
    assert {"login_fallido", "login"} <= cats
