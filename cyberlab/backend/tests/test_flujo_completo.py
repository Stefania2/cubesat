"""Extremo a extremo: los criterios de validación 6–10 en un solo recorrido.

Red Team ejecuta los seis escenarios → el operador ve las consecuencias en la
telemetría del sandbox → el SOC registra un incidente por escenario → el Blue
Team responde, resuelve e informa → el satélite y los datos vuelven al estado
original, y operaciones nunca se enteró.
"""
from fastapi.testclient import TestClient

from app.models import ConjuntoCientifico, Entorno, Exfiltracion, Incidente
from app.simulacion.servicio import gestor
from conftest import CSRF, entrar

P = lambda c, url, **kw: c.post(url, headers=CSRF, **kw)  # noqa: E731
SEIS = {"acceso", "telemetria", "exfiltracion", "inyeccion", "interferencia", "integridad"}


def test_red_contra_blue_de_principio_a_fin(cliente, db):
    sb, ops = gestor[Entorno.SANDBOX_RED], gestor[Entorno.OPERACIONES]
    while not sb.motor.ultimo["enlace"]["contacto"]:          # la interferencia se mide durante un contacto
        sb.motor.paso(10)
    voltaje_ops = ops.avanzar(1)["eps"]["voltaje"]
    hashes_originales = {c.codigo: c.sha256 for c in db.query(ConjuntoCientifico).filter_by(entorno=Entorno.OPERACIONES)}

    # ── Red Team: los seis escenarios (criterio 6) ──────────────────────
    rt = TestClient(cliente.app)
    entrar(rt, "redteam")
    assert P(rt, "/api/red/acceso/diccionario", json={"usuario": "gs-mant"}).json()[-1]["resultado"] == "ACCESO CONCEDIDO"
    P(rt, "/api/red/telemetria/manipular", json={"grupo": "eps", "campo": "voltaje", "valor": 5.0})
    assert P(rt, "/api/red/exfiltracion", json={"codigo": "SDC-GLD-004"}).status_code == 200
    x = db.query(Exfiltracion).one()
    x.inicio = x.inicio.replace(year=2020)
    db.commit()
    assert P(rt, "/api/red/consola", json={"linea": "PING; cat /etc/shadow"}).json()["decision"] == "CONTENIDO"
    P(rt, "/api/red/interferencia", json={"nivel_db": 25})
    P(rt, "/api/red/integridad/alterar", json={"codigo": "SDC-GLD-002", "tipo": "insertar", "recalcular_hash": True})
    rt.get("/api/red/estado")                                 # avanza la exfiltración hasta el DLP
    P(rt, "/api/red/integridad/verificar", json={"codigo": "SDC-GLD-002"})
    sb.avanzar(1)

    # ── El operador ve las consecuencias en el sandbox (criterio 7) ─────
    entrar(cliente, "operador")
    m = cliente.get("/api/sim/estado?entorno=SANDBOX_RED").json()
    assert m["eps"]["voltaje"] == 5.0 and m["manipulacion"][0]["original"] != 5.0
    assert m["interferencia"]["nivel_db"] == 25 and m["anomalias"]
    assert ops.avanzar(1)["eps"]["voltaje"] != 5.0 and abs(ops.publicado["eps"]["voltaje"] - voltaje_ops) < 0.1

    # ── Quedan registrados: un incidente por escenario (criterio 8) ─────
    incs = cliente.get("/api/soc/incidentes").json()
    assert {i["escenario"] for i in incs} == SEIS
    assert all(i["actor"] == "redteam" for i in incs)

    # ── Blue Team detecta y responde (criterio 9) ───────────────────────
    acciones = [("cerrar_incursion", None), ("revocar_credencial", "gs-mant"), ("bloquear_exfiltracion", None),
                ("purgar_manipulacion", None), ("mitigar_interferencia", None),
                ("restaurar_conjunto", "SDC-GLD-002"), ("restaurar_satelite", None)]
    for accion, objetivo in acciones:
        assert P(cliente, "/api/soc/respuesta", json={"accion": accion, "objetivo": objetivo}).status_code == 200, accion
    for i in cliente.get("/api/soc/incidentes").json():
        assert P(cliente, f"/api/soc/incidentes/{i['id']}/estado", json={"estado": "RESUELTO"}).status_code == 200
    db.expire_all()
    assert {i.estado for i in db.query(Incidente)} == {"RESUELTO"}
    marcador = {x["escenario"]: x for x in cliente.get("/api/soc/marcador").json()}
    assert all(marcador[e]["detectados"] >= 1 and marcador[e]["resueltos"] >= 1 for e in SEIS)
    informe = cliente.get("/api/soc/informe").text
    assert all(n in informe for n in ("Unauthorized Access", "Data Exfiltration", "Data Integrity Attack"))

    # ── Estado original restaurado (criterio 10) ────────────────────────
    m = sb.avanzar(1)
    assert "manipulacion" not in m and not m["anomalias"] and sb.interferencia["nivel_db"] == 0
    verif = P(cliente, "/api/soc/respuesta", json={"accion": "verificar_integridad"}).json()["resultados"]
    assert {v["resultado"] for v in verif} == {"INTEGRO"}
    assert P(rt, "/api/red/acceso/intento", json={"usuario": "gs-mant", "contrasena": "strand2013"}).json()["motivo"] == "credencial revocada"
    assert rt.get("/api/red/estado").json()["incursion"] is None
    assert db.query(Exfiltracion).one().estado in ("BLOQUEADA", "COMPLETADA")
    assert {c.codigo: c.sha256 for c in db.query(ConjuntoCientifico).filter_by(entorno=Entorno.OPERACIONES)} == hashes_originales
