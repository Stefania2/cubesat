from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.models import AlertaOperacional, ComandoSimulado, Entorno, EventoSeguridad, MuestraTelemetria
from app.simulacion.motor import Motor
from app.simulacion.servicio import gestor
from conftest import CSRF, entrar


@pytest.fixture()
def sim(db):
    return gestor.crear(Entorno.OPERACIONES, Motor(datetime(2026, 12, 10, 12, tzinfo=timezone.utc)))


def test_estado_solo_para_operacion(cliente, sim):
    entrar(cliente, "redteam")
    assert cliente.get("/api/sim/estado").status_code == 403
    entrar(cliente, "operador")
    e = cliente.get("/api/sim/estado").json()
    assert {"orbita", "enlace", "eps", "obc", "adcs", "termico", "traza"} <= e.keys()
    assert e["entorno"] == "OPERACIONES"


def test_historial_se_guarda(cliente, sim, db):
    for _ in range(10):
        sim.avanzar(20)
    assert db.query(MuestraTelemetria).count() == 2
    entrar(cliente, "operador")
    assert len(cliente.get("/api/sim/historial?minutos=5").json()) == 2


def test_alerta_se_abre_y_se_cierra(cliente, sim, db):
    sim.motor.e.cpu = 100.0
    sim.motor.e.modo = "SAFE_MODE"          # objetivo bajo: la CPU vuelve sola a la normalidad
    sim.avanzar(0.1)                        # paso corto: la CPU sigue por encima del umbral crítico
    a = db.query(AlertaOperacional).filter_by(subsistema="OBC").one()
    assert a.activa and a.nivel == "CRITICO"
    assert db.query(EventoSeguridad).filter_by(categoria="alerta_critica").count() == 1
    for _ in range(40):
        sim.avanzar(20)
    db.expire_all()
    assert all(not x.activa for x in db.query(AlertaOperacional).filter_by(subsistema="OBC"))


def test_comando_autorizado_y_rechazado(cliente, sim, db):
    entrar(cliente, "operador")
    r = cliente.post("/api/sim/comandos", json={"comando": "ping"}, headers=CSRF)
    assert r.status_code == 202 and r.json()["estado"] == "EN_COLA"
    malo = cliente.post("/api/sim/comandos", json={"comando": "rm -rf /; DUMP_KEYS"}, headers=CSRF)
    assert malo.status_code == 422
    assert db.query(EventoSeguridad).filter_by(categoria="comando_rechazado").count() == 1
    # Avanza hasta que haya contacto y se ejecute.
    for _ in range(3000):
        sim.avanzar(10)
        db.expire_all()
        if db.query(ComandoSimulado).filter_by(comando="PING").one().estado != "EN_COLA":
            break
    c = db.query(ComandoSimulado).filter_by(comando="PING").one()
    assert c.estado == "EJECUTADO" and c.resultado == "ACK PONG"
    entrar(cliente, "redteam")
    assert cliente.post("/api/sim/comandos", json={"comando": "PING"}, headers=CSRF).status_code == 403


def test_control_solo_admin(cliente, sim):
    entrar(cliente, "operador")
    assert cliente.post("/api/sim/control", json={"factor": 60}, headers=CSRF).status_code == 403
    entrar(cliente, "admin")
    assert cliente.post("/api/sim/control", json={"factor": 60, "pausada": True}, headers=CSRF).json() == \
        {"factor": 60, "pausada": True}


def test_websocket_exige_sesion_y_rol(cliente, sim):
    from starlette.websockets import WebSocketDisconnect
    with pytest.raises(WebSocketDisconnect):
        with TestClient(cliente.app).websocket_connect("/ws/telemetria") as ws:
            ws.receive_json()
    entrar(cliente, "redteam")
    with pytest.raises(WebSocketDisconnect):
        with cliente.websocket_connect("/ws/telemetria") as ws:
            ws.receive_json()
    entrar(cliente, "operador")
    with pytest.raises(WebSocketDisconnect):
        with cliente.websocket_connect("/ws/telemetria", headers={"origin": "https://malicioso.example"}) as ws:
            ws.receive_json()
    with cliente.websocket_connect("/ws/telemetria") as ws:
        assert ws.receive_json()["tipo"] == "historial"
        assert ws.receive_json()["tipo"] == "muestra"
