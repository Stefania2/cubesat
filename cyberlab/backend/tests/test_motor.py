"""Física del motor: debe ser plausible y coherente con los parámetros documentados."""
from datetime import datetime, timezone

import pytest

from app.simulacion.motor import Motor
from app.simulacion.parametros import P, DOCUMENTADO, DEDUCIDO, SUPUESTO

T0 = datetime(2026, 12, 10, 12, tzinfo=timezone.utc)


@pytest.fixture(scope="module")
def un_dia():
    m = Motor(T0)
    return m, [m.paso(10) for _ in range(8640)]


def test_periodo_coincide_con_el_tle():
    m = Motor(T0)
    assert m.periodo_s / 60 == pytest.approx(1440 / 14.37191275, abs=0.01)   # 100,2 min


def test_eclipse_y_contactos_plausibles(un_dia):
    _, s = un_dia
    eclipse = sum(x["orbita"]["eclipse"] for x in s) / len(s)
    assert 0.25 < eclipse < 0.40                     # LEO a 775 km: ~1/3 de la órbita en sombra
    pases = sum(1 for a, b in zip(s, s[1:]) if b["enlace"]["contacto"] and not a["enlace"]["contacto"])
    assert 8 <= pases <= 40
    assert all(-90 <= x["orbita"]["lat"] <= 90 and -180 <= x["orbita"]["lon"] <= 180 for x in s)
    assert max(abs(x["orbita"]["lat"]) for x in s) == pytest.approx(180 - 98.3951, abs=1.0)


def test_enlace_coherente_con_el_presupuesto(un_dia):
    _, s = un_dia
    con = [x["enlace"] for x in s if x["enlace"]["ebn0_db"] is not None]
    assert con
    # Distancia de 775 km (cenit) a ~2900 km (5° de elevación): Eb/N0 en un rango estrecho y positivo.
    assert 12 < min(e["ebn0_db"] for e in con) < max(e["ebn0_db"] for e in con) < 32
    assert all(e["frecuencia_mhz"] == 437.568 for e in con)
    sin = [x["enlace"] for x in s if not x["enlace"]["contacto"]]
    assert all(e["rssi_dbm"] is None and e["downlink"] == "SIN ENLACE" for e in sin)


def test_mas_distancia_peor_enlace():
    m = Motor(T0)
    cerca, lejos = m.presupuesto(800), m.presupuesto(2800)
    assert cerca["ebn0_db"] - lejos["ebn0_db"] == pytest.approx(20 * 0.5440680, abs=0.01)   # 20·log10(3,5)
    assert lejos["ber"] > cerca["ber"]


def test_interferencia_degrada_el_enlace():
    m = Motor(T0)
    limpio = m.presupuesto(1500)
    m.e.interferencia_db = 15
    sucio = m.presupuesto(1500)
    assert sucio["ebn0_db"] == pytest.approx(limpio["ebn0_db"] - 15)
    assert sucio["ber"] > limpio["ber"] and sucio["per"] > limpio["per"]


def test_bateria_y_temperaturas_acotadas(un_dia):
    _, s = un_dia
    soc = [x["eps"]["soc"] for x in s]
    assert 0 <= min(soc) and max(soc) <= 100 and min(soc) > 40
    paneles = [x["termico"]["panel_pos"] for x in s]
    assert min(paneles) < -30 and max(paneles) > 30   # ciclo térmico día/noche


def test_comando_espera_al_contacto_y_se_ejecuta():
    m = Motor(T0)
    while m.ultimo["enlace"]["contacto"]:
        m.paso(10)
    m.encolar("TX_DISABLE", "prueba", 1)
    m.paso(10)
    assert m.cola and not m.registro                  # sin contacto: sigue en cola
    for _ in range(20000):
        m.paso(10)
        if m.registro:
            break
    assert m.registro[0]["resultado"].startswith("ACK")
    assert m.ultimo["enlace"]["tx_activo"] is False


def test_determinista_con_semilla():
    a, b = Motor(T0, semilla=1), Motor(T0, semilla=1)
    for _ in range(50):
        sa, sb = a.paso(10), b.paso(10)
    assert sa == sb


def test_cada_parametro_tiene_procedencia_y_fuente():
    for k, p in P.items():
        assert p.procedencia in (DOCUMENTADO, DEDUCIDO, SUPUESTO), k
        assert p.fuente, k
    assert P["frecuencia_mhz"].procedencia == DOCUMENTADO
    assert P["bateria_wh"].procedencia == SUPUESTO
