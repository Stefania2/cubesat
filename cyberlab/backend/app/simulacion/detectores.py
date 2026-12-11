"""Detectores de coherencia física sobre la telemetría PUBLICADA.

No saben si alguien manipuló los datos: comprueban que lo que se publica sea
físicamente posible y coherente entre sí, como haría un analista. Cada regla
devuelve una anomalía con su escenario, para que el servicio abra incidentes.
"""
import math

from ..models import Severidad
from .motor import Motor


def _voltaje_esperado(soc: float) -> float:
    return 6.0 + 2.4 * (soc / 100) ** 0.8


def _dif_ang(a: float, b: float) -> float:
    return abs((a - b + 180) % 360 - 180)


def detectar(prev: dict | None, pub: dict, motor: Motor, dt: float) -> dict[str, dict]:
    """Devuelve {clave: anomalía} con las anomalías presentes en esta muestra."""
    out: dict[str, dict] = {}
    eps, ter, enl, adcs = pub["eps"], pub["termico"], pub["enlace"], pub["adcs"]

    esperado = _voltaje_esperado(eps["soc"])
    if abs(eps["voltaje"] - esperado) > 0.25:
        out["eps_coherencia"] = {
            "escenario": "telemetria", "severidad": Severidad.HIGH,
            "titulo": f"Voltaje de batería incoherente con su carga ({eps['voltaje']:.2f} V con {eps['soc']:.0f} %; se esperan {esperado:.2f} V)"}

    if prev and dt > 0:
        for campo, nombre in (("interna", "interna"), ("bateria", "de batería")):
            tasa = abs(ter[campo] - prev["termico"][campo]) / dt
            if tasa > 0.05:
                out[f"termico_{campo}"] = {
                    "escenario": "telemetria", "severidad": Severidad.HIGH,
                    "titulo": f"Salto de temperatura {nombre} físicamente imposible ({tasa:.2f} °C/s)"}
        salto = max(_dif_ang(adcs[k], prev["adcs"][k]) for k in ("roll", "pitch", "yaw"))
        posible = max(adcs["w_total"], prev["adcs"]["w_total"]) * dt * 1.5 + 5
        if salto > posible:
            out["adcs_salto"] = {
                "escenario": "telemetria", "severidad": Severidad.HIGH,
                "titulo": f"Salto de orientación de {salto:.0f}° imposible para |ω| = {adcs['w_total']:.2f} °/s"}

    visible = any(s["visible"] for s in pub["estaciones"])
    if enl["downlink"] == "ADQUIRIDO" and not visible:
        out["enlace_geometria"] = {"escenario": "telemetria", "severidad": Severidad.HIGH,
                                   "titulo": "Se informa enlace de bajada sin ninguna estación en vista"}
    elif visible and enl["tx_activo"] and pub["obc"]["estado"] != "REBOOTING" and enl["downlink"] == "SIN ENLACE":
        out["enlace_geometria"] = {"escenario": "telemetria", "severidad": Severidad.MEDIUM,
                                   "titulo": "Se informa pérdida de enlace con una estación en vista"}

    # Interferencia: Eb/N0 medido muy por debajo de lo que permite la geometría.
    if enl["ebn0_db"] is not None and enl["distancia_km"]:
        limpio = motor.presupuesto(enl["distancia_km"], con_interferencia=False)["ebn0_db"]
        deficit = limpio - enl["ebn0_db"]
        if deficit > 6:
            out["rf_interferencia"] = {
                "escenario": "interferencia",
                "severidad": Severidad.CRITICAL if deficit > 20 else Severidad.HIGH,
                "titulo": f"Degradación del enlace sin causa geométrica: Eb/N0 {deficit:.1f} dB por debajo de lo esperado (posible interferencia)"}
    return out


def magnitud(x) -> float:
    return x if isinstance(x, (int, float)) and math.isfinite(x) else 0.0
