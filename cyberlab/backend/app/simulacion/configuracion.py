"""Configuración del satélite virtual por el administrador.

Cada satélite (operaciones y sandbox) lleva sus propios valores cambiados
encima de los valores base de `parametros.py`. Un valor cambiado deja de ser
«documentado» o «supuesto»: pasa a ser «configurado», y la interfaz lo rotula
así para no mezclarlo con los datos de STRaND-1.

Solo se exponen parámetros de ingeniería del modelo; frecuencia, tasa de bits y
órbita son datos de la misión y no se tocan.
"""
from .parametros import P, UMBRALES

CONFIGURADO = "configurado"

# clave → (mínimo, máximo). Rangos razonables para un CubeSat 3U.
RANGOS: dict[str, tuple[float, float]] = {
    "p_tx_dbm": (20.0, 33.0),
    "g_rx_dbi": (0.0, 25.0),
    "perdidas_fijas_db": (0.0, 15.0),
    "elev_min_deg": (0.0, 30.0),
    "bateria_wh": (5.0, 40.0),
    "solar_max_w": (1.0, 12.0),
    "consumo_base_w": (1.0, 5.0),
    "consumo_tx_w": (0.5, 5.0),
    "soc_modo_seguro": (5.0, 40.0),
}


def _clave_umbral(sub: str, var: str) -> str:
    return f"{sub}/{var}"


def umbrales_vigentes(sim) -> list[tuple]:
    """UMBRALES con los cambios del administrador aplicados."""
    out = []
    for sub, var, ruta, op, aviso, critico, unidad in UMBRALES:
        a, c = sim.umbrales.get(_clave_umbral(sub, var), (aviso, critico))
        out.append((sub, var, ruta, op, a, c, unidad))
    return out


def estado(sim) -> dict:
    cfg = sim.motor.config
    return {
        "entorno": sim.entorno.value,
        "parametros": [{"clave": k, "descripcion": P[k].descripcion, "unidad": P[k].unidad, "base": P[k].valor,
                        "procedencia_base": P[k].procedencia, "valor": cfg.get(k, P[k].valor),
                        "procedencia": CONFIGURADO if k in cfg else P[k].procedencia, "min": lo, "max": hi}
                       for k, (lo, hi) in RANGOS.items()],
        "umbrales": [{"clave": _clave_umbral(sub, var), "subsistema": sub, "variable": var, "comparacion": op,
                      "unidad": unidad, "aviso_base": aviso, "critico_base": critico,
                      "aviso": sim.umbrales.get(_clave_umbral(sub, var), (aviso, critico))[0],
                      "critico": sim.umbrales.get(_clave_umbral(sub, var), (aviso, critico))[1],
                      "configurado": _clave_umbral(sub, var) in sim.umbrales}
                     for sub, var, _, op, aviso, critico, unidad in UMBRALES],
    }


def aplicar(sim, parametros: dict[str, float], umbrales: dict[str, tuple[float, float]]) -> list[str]:
    """Valida todo antes de aplicar nada. Devuelve la lista de cambios en texto."""
    for k, x in parametros.items():
        if k not in RANGOS:
            raise ValueError(f"«{k}» no es configurable.")
        lo, hi = RANGOS[k]
        if not lo <= x <= hi:
            raise ValueError(f"{k} debe estar entre {lo:g} y {hi:g} {P[k].unidad}.".strip())
    base_umbrales = {_clave_umbral(s, v): (op, a, c) for s, v, _, op, a, c, _u in UMBRALES}
    for k, (a, c) in umbrales.items():
        if k not in base_umbrales:
            raise ValueError(f"Umbral desconocido: «{k}».")
        op = base_umbrales[k][0]
        # El crítico tiene que estar más allá del aviso en el sentido de la comparación.
        if (op == "<" and c > a) or (op == ">" and c < a):
            raise ValueError(f"En «{k}» el nivel crítico debe estar más allá del aviso.")

    cambios = []
    for k, x in parametros.items():
        antes = sim.motor.p(k)
        if x == P[k].valor:
            sim.motor.config.pop(k, None)
        else:
            sim.motor.config[k] = x
        if x != antes:
            cambios.append(f"{k} {antes:g} → {x:g} {P[k].unidad}".rstrip())
    for k, (a, c) in umbrales.items():
        op, a0, c0 = base_umbrales[k]
        antes = sim.umbrales.get(k, (a0, c0))
        if (a, c) == (a0, c0):
            sim.umbrales.pop(k, None)
        else:
            sim.umbrales[k] = (a, c)
        if (a, c) != antes:
            cambios.append(f"umbral {k} {antes[0]:g}/{antes[1]:g} → {a:g}/{c:g}")
    return cambios


def restaurar(sim) -> int:
    """Vuelve a los valores base. Devuelve cuántos valores estaban cambiados."""
    n = len(sim.motor.config) + len(sim.umbrales)
    sim.motor.config.clear()
    sim.umbrales.clear()
    return n
