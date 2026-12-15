"""Validación de la comparación BPSK/FSK en GNU Radio (``analizador_bpsk/comparacion_bpsk_fsk.grc``).

* el ``.grc`` y ``parametros_analizador.py`` dicen lo mismo y el ``.py``
  generado está al día;
* las dos ramas reciben los mismos bits y la misma Eb/N0 (misma amplitud de
  ruido, Eb = 1 en ambas);
* con el flujograma real en marcha, la BER medida de cada modulación coincide
  con su teoría — BPSK coherente Q(√(2Eb/N0)) y FSK no coherente
  ½·exp(−Eb/2N0) — y la FSK ocupa más ancho de banda que la BPSK.
"""

from __future__ import annotations

import math
import re
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest

gr = pytest.importorskip("gnuradio.gr", reason="requiere GNU Radio (venv strand)")
yaml = pytest.importorskip("yaml")

DIR = Path(__file__).resolve().parent.parent / "analizador_bpsk"
GRC = DIR / "comparacion_bpsk_fsk.grc"
if str(DIR) not in sys.path:
    sys.path.insert(0, str(DIR))

import parametros_analizador as cfg  # noqa: E402


@pytest.fixture(scope="module")
def grc():
    datos = yaml.safe_load(GRC.read_text(encoding="utf-8"))
    return {b["name"]: b for b in datos["blocks"]}, [tuple(c) for c in datos["connections"]]


def test_grc_coincide_con_parametros(grc):
    bloques, conexiones = grc
    v = lambda n: bloques[n]["parameters"]["value"]
    p = lambda n, k: bloques[n]["parameters"][k]
    assert float(v("tasa_bit")) == cfg.TASA_BIT
    assert int(v("sps")) == cfg.SPS
    assert float(v("alfa")) == cfg.ALFA
    assert int(v("span")) == cfg.SPAN
    assert int(v("semilla")) == cfg.SEMILLA
    assert float(v("indice_fsk")) == cfg.INDICE_FSK
    assert eval(v("desviacion_fsk"), {"indice_fsk": cfg.INDICE_FSK, "tasa_bit": cfg.TASA_BIT}) \
        == cfg.DESVIACION_FSK_HZ
    assert eval(p("bpsk_map", "symbol_table")) == cfg.TABLA_BPSK
    # Misma Eb/N0 en las dos ramas: mismo ruido, Eb = 1 en ambas.
    assert v("noise_amp") == "10.0**(-ebn0_db/20.0)"
    assert p("ruido_bpsk", "amp") == p("ruido_fsk", "amp") == "noise_amp"
    assert p("ruido_bpsk", "seed") != p("ruido_fsk", "seed")
    assert p("fsk_tx", "const") == "1/math.sqrt(sps)"
    assert float(p("medidor_bpsk", "umbral_perdida")) == cfg.BER_UMBRAL_PERDIDA
    assert float(p("medidor_fsk", "umbral_perdida")) == cfg.BER_UMBRAL_PERDIDA_FSK
    # El umbral de pérdida debe quedar por encima de la peor BER teórica del barrido (0 dB).
    assert cfg.BER_UMBRAL_PERDIDA_FSK > float(cfg.ber_teorica_fsk_no_coherente(0.0)) + 0.05
    # Los mismos bits a las dos modulaciones y a los dos medidores.
    for destino in ("bpsk_map", "fsk_map", "medidor_bpsk", "medidor_fsk"):
        assert ("throttle", "0", destino, "0") in conexiones
    assert ("bpsk_decision", "0", "medidor_bpsk", "1") in conexiones
    assert ("fsk_decision", "0", "medidor_fsk", "1") in conexiones
    # Espectro de las dos señales transmitidas, lado a lado con la BER.
    assert ("bpsk_tx", "0", "espectro", "0") in conexiones
    assert ("fsk_tx", "0", "espectro", "1") in conexiones
    assert p("espectro", "gui_hint") == "1, 0, 1, 2"


def _normalizar_generado(texto: str) -> list[str]:
    """Código generado sin depender del orden de emisión.

    ``grcc`` y el editor de GRC generan lo mismo pero en distinto orden: los
    argumentos de ``__init__``/``top_block_cls(...)`` y los bloques de
    parámetros, *setters* y ``add_argument``. Se ordenan los argumentos de esas
    dos líneas y luego todas las líneas, así que la comparación detecta
    cualquier cambio de contenido pero no un reordenamiento.
    """
    def ordenar_args(m):
        return m.group(1) + ", ".join(sorted(a.strip() for a in m.group(2).split(","))) + m.group(3)

    lineas = []
    for linea in texto.splitlines():
        linea = re.sub(r"(def __init__\(self, )(.*)(\):)$", ordenar_args, linea)
        linea = re.sub(r"(top_block_cls\()(.*)(\))$", ordenar_args, linea)
        lineas.append(linea)
    return sorted(lineas)


@pytest.mark.skipif(shutil.which("grcc") is None, reason="grcc no disponible")
def test_codigo_generado_al_dia(tmp_path):
    shutil.copy(GRC, tmp_path / GRC.name)
    r = subprocess.run(["grcc", "-o", str(tmp_path), str(tmp_path / GRC.name)],
                       capture_output=True, text=True, timeout=120)
    assert r.returncode == 0, r.stdout + r.stderr
    generados = sorted(p.name for p in tmp_path.glob("comparacion_bpsk_fsk*.py"))
    assert generados == sorted(p.name for p in DIR.glob("comparacion_bpsk_fsk*.py"))
    for nombre in generados:
        assert _normalizar_generado((tmp_path / nombre).read_text()) == \
            _normalizar_generado((DIR / nombre).read_text()), \
            f"{nombre} desactualizado: regenerar con «grcc -o . comparacion_bpsk_fsk.grc»"


def test_teorias_y_ebn0_requerida():
    import paneles_comparacion as pc

    e = 10 ** (8 / 10)
    assert cfg.ber_teorica_fsk_no_coherente(8.0) == pytest.approx(0.5 * math.exp(-e / 2))
    assert cfg.ber_teorica_fsk_coherente(8.0) == pytest.approx(0.5 * math.erfc(math.sqrt(e / 2)))
    req_bpsk = pc.ebn0_requerida(cfg.ber_teorica)
    req_fsk = pc.ebn0_requerida(cfg.ber_teorica_fsk_no_coherente)
    assert req_bpsk == pytest.approx(8.40, abs=0.01)
    assert req_fsk == pytest.approx(12.32, abs=0.01)


def test_ancho_99():
    import paneles_comparacion as pc

    f = np.linspace(-10, 10, 2001)
    psd = np.where(np.abs(f) <= 2, 1.0, 0.0)
    assert pc.ancho_99(f, psd) == pytest.approx(4 * 0.99, abs=0.02)


# ─── El flujograma real, en marcha (sin pantalla) ─────────────────────────

@pytest.fixture(scope="module")
def sesion():
    pytest.importorskip("PyQt5")
    pytest.importorskip("matplotlib.backends.backend_qtagg")
    import os

    os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
    from sesion_analizador import Sesion

    s = Sesion("comparacion_bpsk_fsk", velocidad_inicial=1e5, ebn0_inicial=6.0)
    yield s
    s.cerrar()


def _medir(s, ebn0, bits):
    s.fijar_ebn0(ebn0)
    medidores = {"BPSK": s.tb.medidor_bpsk, "FSK": s.tb.medidor_fsk}
    listo = lambda d: (d["estado"] == "midiendo" and not d["descartando"]
                       and d["ebn0_db"] == ebn0 and d["bits"] >= bits)
    ok = s.esperar(hasta=lambda: all(listo(m.instantanea()) for m in medidores.values()), limite=240)
    assert ok, {k: m.instantanea() for k, m in medidores.items()}
    return {k: m.instantanea() for k, m in medidores.items()}


def _dentro(d, teoria, holgura=1.15):
    """BER medida compatible con la teoría: dentro de ``holgura`` y del IC de Poisson (4σ)."""
    p = d["errores"] / d["bits"]
    sigma = math.sqrt(teoria / d["bits"])
    return abs(p - teoria) <= max((holgura - 1) * teoria, 4 * sigma), (p, teoria)


def test_flujograma_ber_bpsk_y_fsk_frente_a_teoria(sesion):
    bajo = _medir(sesion, 4.0, 400_000)
    alto = _medir(sesion, 8.0, 1_500_000)
    for d, ebn0 in ((bajo, 4.0), (alto, 8.0)):
        ok, info = _dentro(d["BPSK"], float(cfg.ber_teorica(ebn0)))
        assert ok, ("BPSK", ebn0, info)
        ok, info = _dentro(d["FSK"], float(cfg.ber_teorica_fsk_no_coherente(ebn0)))
        assert ok, ("FSK", ebn0, info)
        assert d["BPSK"]["perdidas_sincronismo"] == d["FSK"]["perdidas_sincronismo"] == 0
        # Con la misma Eb/N0, la BPSK coherente es mucho mejor que la FSK no coherente.
        assert d["BPSK"]["ber"] < d["FSK"]["ber"] / 5
    # Retardos estructurales: RRC·RRC = span símbolos en BPSK; la FSK decide en el mismo símbolo.
    assert alto["BPSK"]["retardo"] == cfg.SPAN
    assert alto["FSK"]["retardo"] == 0


def test_flujograma_ancho_de_banda(sesion):
    sesion.esperar(1.0)
    sesion.tb.etiqueta_anchos.actualizar()
    a = sesion.tb.etiqueta_anchos.ultima
    # BPSK con RRC: el 99 % cae dentro de (1+α)·Rb = 12.96 kHz.
    assert 10e3 < a["bw99_bpsk_hz"] < (1 + cfg.ALFA) * cfg.TASA_BIT
    # FSK h = 1 con pulsos rectangulares: bastante más ancha.
    assert a["bw99_fsk_hz"] > 1.6 * a["bw99_bpsk_hz"]
