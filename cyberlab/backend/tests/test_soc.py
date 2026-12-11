"""Red Team ataca, Blue Team detecta, investiga, responde y restaura."""
from fastapi.testclient import TestClient

from app import sandbox
from app.models import ConjuntoCientifico, CuentaVirtual, Entorno, Exfiltracion, Incidente
from app.simulacion.servicio import gestor
from conftest import CSRF, entrar

P = lambda c, url, **kw: c.post(url, headers=CSRF, **kw)  # noqa: E731


def _rojo(cliente):
    rt = TestClient(cliente.app)
    entrar(rt, "redteam")
    return rt


def test_soc_solo_blue_team(cliente):
    entrar(cliente, "redteam")
    assert cliente.get("/api/soc/resumen").status_code == 403
    entrar(cliente, "operador")
    r = cliente.get("/api/soc/resumen").json()
    assert {"incidentes_activos", "por_severidad", "accesos_fallidos", "exfiltracion_bytes"} <= r.keys()


def test_ciclo_completo_de_un_incidente(cliente, db):
    rt = _rojo(cliente)
    P(rt, "/api/red/acceso/diccionario", json={"usuario": "gs-mant"})
    assert rt.get("/api/red/estado").json()["incursion"]
    entrar(cliente, "operador")
    inc = next(i for i in cliente.get("/api/soc/incidentes").json() if i["escenario"] == "acceso")
    assert inc["estado"] == "DETECTADO" and inc["actor"] == "redteam"
    # Investigar: la nota lo pasa a INVESTIGANDO y la evidencia muestra la incursión.
    P(cliente, f"/api/soc/incidentes/{inc['id']}/nota", json={"texto": "Acceso con contraseña de diccionario"})
    det = cliente.get(f"/api/soc/incidentes/{inc['id']}").json()
    assert det["estado"] == "INVESTIGANDO" and det["evidencia"]["incursion_activa"]["cuenta"] == "gs-mant"
    assert any(e["categoria"] == "login_virtual_fallido" for e in det["eventos"])
    # Responder: cerrar la sesión del intruso y revocar la credencial débil.
    P(cliente, "/api/soc/respuesta", json={"accion": "cerrar_incursion", "incidente_id": inc["id"]})
    P(cliente, "/api/soc/respuesta", json={"accion": "revocar_credencial", "incidente_id": inc["id"], "objetivo": "gs-mant"})
    assert rt.get("/api/red/estado").json()["incursion"] is None
    r = P(rt, "/api/red/acceso/intento", json={"usuario": "gs-mant", "contrasena": "strand2013"}).json()
    assert r["resultado"] == "RECHAZADO" and r["motivo"] == "credencial revocada"
    db.expire_all()
    assert db.get(Incidente, inc["id"]).estado == "CONTENIDO"
    # Cerrar e informar.
    P(cliente, f"/api/soc/incidentes/{inc['id']}/estado", json={"estado": "RESUELTO", "nota": "Credencial rotada"})
    md = cliente.get(f"/api/soc/incidentes/{inc['id']}/informe").text
    assert "# Informe de incidente" in md and "Revocar una cuenta virtual" in md and "RESUELTO" in md
    m = {x["escenario"]: x for x in cliente.get("/api/soc/marcador").json()}["acceso"]
    assert m["detectados"] == 1 and m["resueltos"] == 1 and m["mttd_s"] is not None and m["mttr_s"] is not None


def test_respuestas_restauran_el_sandbox(cliente, db):
    sim = gestor[Entorno.SANDBOX_RED]
    rt = _rojo(cliente)
    P(rt, "/api/red/telemetria/manipular", json={"grupo": "eps", "campo": "voltaje", "valor": 5})
    P(rt, "/api/red/interferencia", json={"nivel_db": 30})
    P(rt, "/api/red/integridad/alterar", json={"codigo": "SDC-GLD-003", "tipo": "insertar"})
    P(rt, "/api/red/acceso/intento", json={"usuario": "gs-mant", "contrasena": "strand2013"})
    P(rt, "/api/red/exfiltracion", json={"codigo": "SDC-GLD-002"})
    sim.avanzar(10)
    assert sim.publicado["eps"]["voltaje"] == 5

    entrar(cliente, "operador")
    for accion in ("purgar_manipulacion", "mitigar_interferencia", "bloquear_exfiltracion"):
        assert P(cliente, "/api/soc/respuesta", json={"accion": accion}).status_code == 200
    ver = P(cliente, "/api/soc/respuesta", json={"accion": "verificar_integridad"}).json()["resultados"]
    assert {v["codigo"]: v["resultado"] for v in ver}["SDC-GLD-003"] == "ALTERADO"
    assert P(cliente, "/api/soc/respuesta", json={"accion": "restaurar_conjunto", "objetivo": "SDC-GLD-003"}).json()["verificacion"] == "INTEGRO"
    assert P(cliente, "/api/soc/respuesta", json={"accion": "restaurar_satelite"}).status_code == 200
    m = sim.avanzar(10)
    assert "manipulacion" not in m and sim.interferencia["nivel_db"] == 0 and m["eps"]["voltaje"] > 6
    db.expire_all()
    assert db.query(Exfiltracion).one().estado == "BLOQUEADA"
    # Los originales nunca se tocaron.
    assert db.query(ConjuntoCientifico).filter_by(entorno=Entorno.OPERACIONES, codigo="SDC-GLD-003").one().contenido["features"][-1]["properties"].get("tipo") != "falso"


def test_bloquear_usuario_solo_admin(cliente, db):
    rt = _rojo(cliente)
    P(rt, "/api/red/consola", json={"linea": "PING; rm -rf /"})
    entrar(cliente, "operador")
    iid = cliente.get("/api/soc/incidentes").json()[0]["id"]
    assert P(cliente, "/api/soc/respuesta", json={"accion": "bloquear_usuario", "incidente_id": iid}).status_code == 403
    entrar(cliente, "admin")
    r = P(cliente, "/api/soc/respuesta", json={"accion": "bloquear_usuario", "incidente_id": iid}).json()
    assert r["usuario"] == "redteam" and r["sesiones_cerradas"] >= 1
    assert rt.get("/api/red/estado").status_code == 401


def test_eventos_filtrados_e_informe_global(cliente):
    rt = _rojo(cliente)
    P(rt, "/api/red/consola", json={"linea": "DUMP_MEMORY"})
    entrar(cliente, "operador")
    altos = cliente.get("/api/soc/eventos?severidad_min=HIGH").json()
    assert altos and all(e["severidad"] in ("HIGH", "CRITICAL") for e in altos)
    assert all(e["entorno"] == "SANDBOX_RED" for e in cliente.get("/api/soc/eventos?entorno=SANDBOX_RED").json())
    md = cliente.get("/api/soc/informe").text
    assert "Red Team frente a Blue Team" in md and "Command Injection" in md
    assert P(cliente, "/api/soc/respuesta", json={"accion": "formatear_todo"}).status_code == 422


def test_respuesta_general_contiene_los_incidentes_del_escenario(cliente, db):
    rt = _rojo(cliente)
    P(rt, "/api/red/telemetria/manipular", json={"grupo": "eps", "campo": "voltaje", "valor": 5})
    gestor[Entorno.SANDBOX_RED].avanzar(10)
    P(rt, "/api/red/consola", json={"linea": "PING; reboot"})
    entrar(cliente, "operador")
    r = P(cliente, "/api/soc/respuesta", json={"accion": "purgar_manipulacion"}).json()
    db.expire_all()
    tel = db.query(Incidente).filter_by(escenario="telemetria").one()
    assert r["incidentes_contenidos"] == [tel.id] and tel.estado == "CONTENIDO"
    assert db.query(Incidente).filter_by(escenario="inyeccion").one().estado == "DETECTADO"   # otro escenario: intacto
    m = {x["escenario"]: x for x in cliente.get("/api/soc/marcador").json()}
    assert m["inyeccion"]["ataques"] == 1 and m["telemetria"]["contenidos"] == 1


def test_monitor_de_integridad_atribuye_al_autor(cliente, db):
    from app import sandbox as sb
    rt = _rojo(cliente)
    P(rt, "/api/red/integridad/alterar", json={"codigo": "SDC-GLD-001", "tipo": "metadatos"})
    sim = gestor[Entorno.SANDBOX_RED]
    sim.pasos = 29
    sim.avanzar(1)   # paso 30: revisa el monitor
    inc = db.query(Incidente).filter_by(escenario="integridad").one()
    assert inc.actor_id is not None and "Monitor" in inc.titulo
