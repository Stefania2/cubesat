from datetime import timedelta

import pytest

from app.config import ajustes
from app.models import Acceso, EventoSeguridad, Sesion, Severidad, Usuario, ahora
from app.seguridad import hashear_contrasena, validar_politica, verificar_contrasena
from conftest import CONTRASENA, CSRF, entrar


def test_hash_scrypt_con_sal_y_verificacion():
    a, b = hashear_contrasena("Secreta123x"), hashear_contrasena("Secreta123x")
    assert a.startswith("scrypt$") and a != b          # sal distinta en cada hash
    assert verificar_contrasena("Secreta123x", a)
    assert not verificar_contrasena("secreta123x", a)
    assert not verificar_contrasena("x", "basura")


def test_politica_de_contrasenas():
    assert validar_politica("corta1A")
    assert validar_politica("todoenminuscula1")
    assert validar_politica("SinNumerosAqui")
    assert validar_politica("Valida-2026x") is None


@pytest.mark.parametrize("usuario,rol", [("admin", "ADMINISTRATOR"), ("operador", "SATELLITE_OPERATOR"),
                                         ("redteam", "RED_TEAM")])
def test_login_distingue_los_tres_perfiles(cliente, usuario, rol):
    r = entrar(cliente, usuario)
    assert r.status_code == 200
    assert r.json()["usuario"]["rol"] == rol
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie
    assert cliente.get("/api/auth/yo").json()["usuario"]["username"] == usuario


def test_token_no_se_guarda_en_claro(cliente, db):
    entrar(cliente, "operador")
    token = cliente.cookies.get(ajustes.cookie_nombre)
    s = db.query(Sesion).one()
    assert token and s.token_hash != token and len(s.token_hash) == 64


def test_fallo_no_revela_si_el_usuario_existe(cliente, db):
    a = entrar(cliente, "noexiste", "Loquesea123")
    b = entrar(cliente, "operador", "Incorrecta123")
    assert a.status_code == b.status_code == 401
    assert a.json() == b.json()
    motivos = {x.motivo for x in db.query(Acceso).all()}
    assert motivos == {"usuario_inexistente", "contrasena_incorrecta"}


def test_bloqueo_tras_intentos_fallidos(cliente, db):
    for _ in range(ajustes.max_intentos):
        assert entrar(cliente, "operador", "Incorrecta123").status_code == 401
    # Bloqueada: ni siquiera la contraseña correcta entra.
    assert entrar(cliente, "operador").status_code == 423
    db.expire_all()
    assert db.query(EventoSeguridad).filter_by(categoria="cuenta_bloqueada", severidad=Severidad.HIGH).count() == 1
    # Pasado el bloqueo, vuelve a entrar y el contador se reinicia.
    u = db.query(Usuario).filter_by(username="operador").one()
    u.bloqueado_hasta = ahora() - timedelta(seconds=1)
    db.commit()
    assert entrar(cliente, "operador").status_code == 200
    db.refresh(u)
    assert u.intentos_fallidos == 0


def test_logout_revoca_la_sesion(cliente, db):
    entrar(cliente, "operador")
    token = cliente.cookies.get(ajustes.cookie_nombre)
    assert cliente.post("/api/auth/logout", headers=CSRF).status_code == 204
    cliente.cookies.set(ajustes.cookie_nombre, token)       # reutilizar el token robado no sirve
    assert cliente.get("/api/auth/yo").status_code == 401


def test_csrf_exige_cabecera_en_peticiones_que_cambian_estado(cliente):
    entrar(cliente, "operador")
    assert cliente.post("/api/auth/logout").status_code == 403
    assert cliente.post("/api/auth/logout", headers=CSRF).status_code == 204


def test_sesion_caduca_por_inactividad(cliente, db):
    entrar(cliente, "operador")
    s = db.query(Sesion).one()
    s.ultima_actividad = ahora() - timedelta(minutes=ajustes.inactividad_minutos + 1)
    db.commit()
    assert cliente.get("/api/auth/yo").status_code == 401
    db.refresh(s)
    assert s.revocada and s.motivo_cierre == "inactividad"


def test_historial_propio_de_accesos(cliente):
    entrar(cliente, "operador", "Incorrecta123")
    entrar(cliente, "operador")
    h = cliente.get("/api/auth/mis-accesos").json()
    assert [x["exito"] for x in h] == [True, False]
