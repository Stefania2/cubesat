"""Configuración del satélite virtual: solo el administrador, validada, con efecto
físico real en el motor, auditada y reversible."""
from app.models import Entorno, EventoSeguridad
from app.simulacion.servicio import gestor
from conftest import CSRF, entrar

P = lambda c, url, **kw: c.post(url, headers=CSRF, **kw)  # noqa: E731
URL = "/api/sim/configuracion"


def _param(cfg: dict, clave: str) -> dict:
    return next(x for x in cfg["parametros"] if x["clave"] == clave)


def test_solo_el_admin_configura(cliente):
    entrar(cliente, "operador")
    cfg = cliente.get(URL).json()
    assert _param(cfg, "p_tx_dbm")["procedencia"] == "documentado"
    assert P(cliente, URL, json={"parametros": {"p_tx_dbm": 25}}).status_code == 403
    entrar(cliente, "redteam")
    assert P(cliente, URL + "?entorno=SANDBOX_RED", json={"parametros": {"p_tx_dbm": 25}}).status_code == 403


def test_validacion_de_rangos_y_claves(cliente):
    entrar(cliente, "admin")
    assert P(cliente, URL, json={"parametros": {"p_tx_dbm": 50}}).status_code == 422
    assert P(cliente, URL, json={"parametros": {"frecuencia_mhz": 145}}).status_code == 422     # dato de misión
    assert P(cliente, URL, json={"umbrales": {"EPS/Carga de batería": {"aviso": 10, "critico": 30}}}).status_code == 422
    assert P(cliente, URL, json={"umbrales": {"EPS/inventado": {"aviso": 1, "critico": 0}}}).status_code == 422
    # Una petición con un valor malo no aplica ninguno (todo o nada).
    assert P(cliente, URL, json={"parametros": {"p_tx_dbm": 25, "bateria_wh": 999}}).status_code == 422
    assert gestor[Entorno.OPERACIONES].motor.config == {}


def test_cambio_con_efecto_fisico_auditado_y_reversible(cliente, db):
    sim = gestor[Entorno.OPERACIONES]
    entrar(cliente, "admin")
    pb_antes = sim.motor.presupuesto(2000)["rssi_dbm"]
    r = P(cliente, URL, json={"parametros": {"p_tx_dbm": 24},
                              "umbrales": {"EPS/Carga de batería": {"aviso": 40, "critico": 20}}}).json()
    assert len(r["cambios"]) == 2
    p = _param(r, "p_tx_dbm")
    assert p["valor"] == 24 and p["procedencia"] == "configurado" and p["procedencia_base"] == "documentado"
    assert abs((pb_antes - sim.motor.presupuesto(2000)["rssi_dbm"]) - 6) < 1e-9     # 30 → 24 dBm
    assert next(u for u in r["umbrales"] if u["clave"] == "EPS/Carga de batería")["configurado"]
    ev = db.query(EventoSeguridad).filter_by(categoria="configuracion").one()
    assert "p_tx_dbm 30 → 24" in ev.descripcion and ev.actor_id is not None
    # El SOC lo cuenta como cambio de configuración.
    assert cliente.get("/api/soc/resumen").json()["cambios_configuracion"] >= 1
    # La tabla de procedencia muestra el valor vigente, rotulado como configurado.
    tab = {x["clave"]: x for x in cliente.get("/api/sim/parametros").json()["parametros"]}
    assert tab["p_tx_dbm"]["valor"] == 24 and tab["p_tx_dbm"]["procedencia"] == "configurado"
    assert tab["frecuencia_mhz"]["procedencia"] == "documentado"
    # Volver al valor base lo quita de la configuración; restaurar limpia el resto.
    P(cliente, URL, json={"parametros": {"p_tx_dbm": 30}})
    assert "p_tx_dbm" not in sim.motor.config
    r = P(cliente, URL, json={"restaurar": True}).json()
    assert r["cambios"] == ["restaurados 1 valores base"] and sim.umbrales == {}


def test_umbral_configurado_cambia_las_alertas(cliente):
    sim = gestor[Entorno.OPERACIONES]
    entrar(cliente, "admin")
    sim.motor.e.soc = 35.0                  # por encima del aviso base (30 %)
    sim.avanzar(1)
    assert "EPS/Carga de batería" not in sim.alertas_activas
    P(cliente, URL, json={"umbrales": {"EPS/Carga de batería": {"aviso": 50, "critico": 20}}})
    sim.avanzar(1)
    assert sim.alertas_activas["EPS/Carga de batería"]["nivel"] == "AVISO"


def test_soc_modo_seguro_configurable(cliente):
    sim = gestor[Entorno.OPERACIONES]
    entrar(cliente, "admin")
    P(cliente, URL, json={"parametros": {"soc_modo_seguro": 40}})
    sim.motor.e.soc, sim.motor.e.modo = 35.0, "NOMINAL"
    sim.avanzar(1)
    assert sim.motor.e.modo == "SAFE_MODE"


def test_restaurar_el_sandbox_vuelve_a_la_configuracion_base(cliente):
    sb = gestor[Entorno.SANDBOX_RED]
    entrar(cliente, "admin")
    P(cliente, URL + "?entorno=SANDBOX_RED", json={"parametros": {"elev_min_deg": 20},
                                                    "umbrales": {"OBC/Carga de CPU": {"aviso": 90, "critico": 99}}})
    assert sb.motor.config and sb.umbrales
    assert gestor[Entorno.OPERACIONES].motor.config == {}            # entornos separados
    P(cliente, "/api/red/restablecer")
    assert sb.motor.config == {} and sb.umbrales == {}
