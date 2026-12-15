"""Validación técnica del analizador BPSK de GNU Radio (``analizador_bpsk/``).

Cubre los puntos de validación obligatoria del encargo:

* el ``.grc`` y ``parametros_analizador.py`` dicen lo mismo, y el ``.py``
  generado está al día con el ``.grc``;
* la PSD de Welch es la de ``scipy.signal.welch`` y sale de la toma IQ real;
* el ruido del *Noise Source* tiene la varianza que supone la calibración Eb/N0;
* el medidor compara bits **alineados**, cuenta exactamente los errores
  inyectados y se resincroniza tras un deslizamiento;
* con el flujograma real en marcha: la constelación (tomada tras el filtro
  adaptado y el Symbol Sync) se agrupa en ±1, se dispersa al bajar Eb/N0, la
  BER baja al subir Eb/N0 y coincide con Q(√(2Eb/N0)), y el espectro tiene la
  forma y el nivel esperados.
"""

from __future__ import annotations

import importlib.util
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
GRC = DIR / "analizador_bpsk.grc"
if str(DIR) not in sys.path:
    sys.path.insert(0, str(DIR))

import parametros_analizador as cfg  # noqa: E402


def _modulo(nombre: str):
    spec = importlib.util.spec_from_file_location(nombre, DIR / f"{nombre}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture(scope="module")
def grc():
    datos = yaml.safe_load(GRC.read_text(encoding="utf-8"))
    return {b["name"]: b for b in datos["blocks"]}, datos


# ─── El .grc, el archivo de configuración y el código generado ─────────────

def test_grc_coincide_con_parametros(grc):
    bloques, _ = grc
    v = lambda n: bloques[n]["parameters"]["value"]
    p = lambda n, k: bloques[n]["parameters"][k]
    assert float(v("tasa_bit")) == cfg.TASA_BIT == 9600
    assert int(v("sps")) == cfg.SPS
    assert float(v("alfa")) == cfg.ALFA
    assert int(v("span")) == cfg.SPAN
    assert int(v("semilla")) == cfg.SEMILLA
    assert float(v("ebn0_inicial")) == cfg.EBN0_DB
    assert float(v("velocidad_inicial")) == cfg.VELOCIDAD_INICIAL
    assert int(v("retardo_entero")) == cfg.RETARDO_ENTERO
    assert float(v("retardo_fraccional")) == cfg.RETARDO_FRACCIONAL
    assert float(v("epsilon_reloj")) == cfg.EPSILON_RELOJ
    assert float(v("bw_lazo")) == cfg.BW_LAZO_TED
    assert float(v("ganancia_ted")) == cfg.GANANCIA_TED
    assert eval(p("bpsk_map", "symbol_table")) == cfg.TABLA_BPSK
    assert float(p("ebn0_db", "start")) == cfg.EBN0_MIN_DB
    assert float(p("ebn0_db", "stop")) == cfg.EBN0_MAX_DB
    assert float(p("ebn0_db", "step")) == cfg.EBN0_PASO_DB
    opciones = [float(p("velocidad", f"option{i}")) for i in range(int(p("velocidad", "num_opts")))]
    assert opciones == cfg.VELOCIDADES
    # Espectro FFT (sink nativo) a la izquierda de la constelación, misma fila.
    assert int(v("fft_tamano")) == cfg.FFT_TAMANO
    assert p("espectro_fft", "fftsize") == "fft_tamano"
    assert p("espectro_fft", "wintype") == cfg.FFT_VENTANA
    assert float(p("espectro_fft", "average")) == cfg.FFT_PROMEDIO
    assert (float(v("fft_ymin")), float(v("fft_ymax"))) == (cfg.FFT_YMIN_DB, cfg.FFT_YMAX_DB)
    assert p("espectro_fft", "bw") == "samp_rate"
    assert p("espectro_fft", "gui_hint") == "1, 0, 1, 2"
    assert p("constelacion_sink", "gui_hint") == "1, 2, 1, 2"
    conexiones = [tuple(c) for c in grc[1]["connections"]]
    assert ("awgn", "0", "espectro_fft", "0") in conexiones
    assert ("awgn", "0", "sonda_welch", "0") in conexiones
    assert int(p("sonda_welch", "nperseg")) == cfg.WELCH_NPERSEG
    assert float(p("sonda_welch", "solape")) == cfg.WELCH_SOLAPE
    assert int(p("sonda_welch", "n_muestras")) == cfg.WELCH_MUESTRAS
    for k, c in (("retardo_max", cfg.BER_RETARDO_MAX), ("ventana_adq", cfg.BER_VENTANA_ADQ),
                 ("bloque", cfg.BER_BLOQUE), ("descarte", cfg.BER_DESCARTE),
                 ("umbral_perdida", cfg.BER_UMBRAL_PERDIDA)):
        assert float(p("medidor_ber", k)) == c, k
    # AWGN = Noise Source + Add; el Channel Model no añade ruido (ver parametros_analizador).
    assert float(p("canal", "noise_voltage")) == 0.0
    assert p("ruido", "amp") == "noise_amp"
    assert v("noise_amp") == "10.0**(-ebn0_db/20.0)"


def test_taps_rrc_del_grc_energia_unitaria(grc):
    bloques, _ = grc
    from gnuradio.filter import firdes

    ns = {"np": np, "firdes": firdes, "sps": cfg.SPS, "alfa": cfg.ALFA, "span": cfg.SPAN}
    taps = np.array(eval(bloques["rrc_taps"]["parameters"]["value"], ns))
    assert np.allclose(taps, cfg.taps_rrc())
    assert taps.size == cfg.SPAN * cfg.SPS + 1 == 89
    assert np.sum(taps ** 2) == pytest.approx(1.0)
    assert np.max(np.convolve(taps, taps)) == pytest.approx(1.0)   # símbolos en ±1


def test_tension_ruido():
    assert cfg.tension_ruido(0.0) == 1.0
    assert cfg.tension_ruido(10.0) == pytest.approx(1 / math.sqrt(10))
    assert float(cfg.ber_teorica(8.0)) == pytest.approx(1.909e-4, rel=1e-3)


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
    generados = sorted(p.name for p in tmp_path.glob("analizador_bpsk*.py"))
    assert generados == sorted(p.name for p in DIR.glob("analizador_bpsk*.py"))
    for nombre in generados:
        assert _normalizar_generado((tmp_path / nombre).read_text()) == \
            _normalizar_generado((DIR / nombre).read_text()), \
            f"{nombre} desactualizado: regenerar con «grcc -o . analizador_bpsk.grc»"


def test_telemetria_igual_a_la_cadena_del_proyecto():
    bits = np.array(cfg.cargar_bits_telemetria(), dtype=np.uint8)
    assert bits.size == cfg.N_BITS_TELEMETRIA
    assert set(np.unique(bits)) <= {0, 1}


# ─── Bloques embebidos, aislados ──────────────────────────────────────────

def test_welch_igual_a_scipy():
    signal = pytest.importorskip("scipy.signal")
    sw = _modulo("analizador_bpsk_sonda_welch")
    rng = np.random.default_rng(1)
    x = (rng.normal(size=20000) + 1j * rng.normal(size=20000)) * np.exp(2j * np.pi * 0.1 * np.arange(20000))
    f, psd, n_seg = sw.psd_welch(x, 76800.0, 1024, 0.5)
    f_s, psd_s = signal.welch(x, 76800.0, window="hann", nperseg=1024, noverlap=512,
                              detrend=False, return_onesided=False, scaling="density")
    assert np.allclose(f, np.fft.fftshift(f_s))
    assert np.allclose(psd, np.fft.fftshift(psd_s), rtol=1e-9)
    assert n_seg == 1 + (20000 - 1024) // 512


def test_sonda_welch_bufer_circular():
    sw = _modulo("analizador_bpsk_sonda_welch")
    from gnuradio import blocks

    x = (np.arange(10000) + 0j).astype(np.complex64)
    tb = gr.top_block()
    sonda = sw.blk(n_muestras=4096, fs=1.0, nperseg=256)
    tb.connect(blocks.vector_source_c(x.tolist(), False), sonda)
    tb.run()
    datos, total = sonda.instantanea()
    assert total == 10000
    assert np.array_equal(datos, x[-4096:])        # las últimas, en orden


def test_noise_source_varianza_total_amp2():
    """La calibración Eb/N0 supone varianza compleja total = amp² (N0)."""
    from gnuradio import analog, blocks

    tb = gr.top_block()
    amp = cfg.tension_ruido(6.0)
    src = analog.noise_source_c(analog.GR_GAUSSIAN, amp, 7)
    sink = blocks.vector_sink_c()
    tb.connect(src, blocks.head(gr.sizeof_gr_complex, 400_000), sink)
    tb.run()
    x = np.array(sink.data())
    assert np.var(x) == pytest.approx(amp ** 2, rel=0.01)
    assert np.var(x.real) == pytest.approx(amp ** 2 / 2, rel=0.01)


def _medir_con_medidor(ref, rx, **kw):
    mb = _modulo("analizador_bpsk_medidor_ber")
    from gnuradio import blocks

    n = min(ref.size, rx.size)
    tb = gr.top_block()
    med = mb.blk(**{"descarte": 0, **kw})
    tb.connect(blocks.vector_source_b(ref[:n].tolist(), False), (med, 0))
    tb.connect(blocks.vector_source_b(rx[:n].tolist(), False), (med, 1))
    tb.run()
    return med.instantanea()


def test_medidor_alinea_y_cuenta_errores_exactos():
    rng = np.random.default_rng(3)
    ref = rng.integers(0, 2, 60_000, dtype=np.uint8)
    D = 17
    rx = np.concatenate((np.zeros(D, np.uint8), ref[:-D]))
    pos_err = np.sort(rng.choice(np.arange(5000, 59_000), 150, replace=False))
    rx[pos_err] ^= 1
    s = _medir_con_medidor(ref, rx, ebn0_db=5.0, ventana_adq=4096, bloque=2048)
    assert s["retardo"] == D
    # se mide desde el fin de la ventana de adquisición, en bloques completos,
    # y el último bloque sano queda pendiente (se suma al confirmar el siguiente)
    fin = 4096 + 2048 * ((60_000 - 4096) // 2048 - 1)
    esperados = int(np.count_nonzero((pos_err >= 4096) & (pos_err < fin)))
    assert s["bits"] == fin - 4096
    assert s["errores"] == esperados
    assert s["perdidas_sincronismo"] == 0


def test_medidor_se_resincroniza_tras_deslizamiento():
    rng = np.random.default_rng(4)
    ref = rng.integers(0, 2, 80_000, dtype=np.uint8)
    D = 12
    rx = np.concatenate((np.zeros(D, np.uint8), ref[:-D]))
    rx = np.delete(rx, 30_000)                     # el lazo «se come» un símbolo
    s = _medir_con_medidor(ref, rx, ebn0_db=5.0)
    assert s["perdidas_sincronismo"] == 1
    assert s["retardo"] == D - 1
    assert s["errores"] == 0                       # el bloque roto no se cuenta


def test_medidor_cambio_de_ebn0_descarta_y_separa():
    mb = _modulo("analizador_bpsk_medidor_ber")
    med = mb.blk(ebn0_db=4.0, descarte=1000)
    assert med.instantanea()["descartando"] == 1000
    med.ebn0_db = 6.0                              # así lo cambia el callback de GRC
    s = med.instantanea()
    assert s["ebn0_db"] == 6.0 and s["descartando"] == 1000 and s["bits"] == 0


# ─── El flujograma real, en marcha (sin pantalla) ─────────────────────────

@pytest.fixture(scope="module")
def sesion():
    pytest.importorskip("PyQt5")
    pytest.importorskip("matplotlib.backends.backend_qtagg")
    import os

    os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
    from sesion_analizador import Sesion

    s = Sesion(velocidad_inicial=1e5, ebn0_inicial=10.0)
    yield s
    s.cerrar()


def _medir(s, ebn0, bits):
    s.fijar_ebn0(ebn0)
    m = s.tb.medidor_ber
    ok = s.esperar(hasta=lambda: (lambda d: d["estado"] == "midiendo" and not d["descartando"]
                                  and d["ebn0_db"] == ebn0 and d["bits"] >= bits)(m.instantanea()),
                   limite=180)
    assert ok, m.instantanea()
    s.refrescar_paneles()
    return (m.instantanea(), s.tb.sonda_simbolos.estadisticas(), s.tb.panel_espectro.ultima)


def test_flujograma_constelacion_espectro_y_ber(sesion):
    alto, est_alto, esp_alto = _medir(sesion, 10.0, 300_000)
    bajo, est_bajo, esp_bajo = _medir(sesion, 2.0, 300_000)
    medio, est_medio, _ = _medir(sesion, 6.0, 1_000_000)

    # Constelación: dos grupos en ±1, más dispersos con menos Eb/N0.
    for e in (est_alto, est_bajo, est_medio):
        assert e["media_neg"] == pytest.approx(-1.0, abs=0.06)
        assert e["media_pos"] == pytest.approx(+1.0, abs=0.06)
    assert est_bajo["sigma_q"] > 2 * est_alto["sigma_q"]
    # σ de cada componente tras el filtro adaptado = sqrt(N0/2)
    assert est_alto["sigma_q"] == pytest.approx(math.sqrt(10 ** -1.0 / 2), rel=0.08)
    assert est_alto["ebn0_estimada_db"] == pytest.approx(10.0, abs=0.5)
    assert est_bajo["ebn0_estimada_db"] == pytest.approx(2.0, abs=0.5)

    # BER: baja al subir Eb/N0 y coincide con la teoría.
    assert bajo["ber"] > medio["ber"] > (alto["ber"] or 0.0)
    for s in (bajo, medio):
        teo = float(cfg.ber_teorica(s["ebn0_db"]))
        assert s["ber"] / teo == pytest.approx(1.0, abs=0.08), s
    assert alto["perdidas_sincronismo"] == bajo["perdidas_sincronismo"] == 0

    # Espectro: banda − piso = 10·log10(1 + Eb/N0) y BW 99 % ≈ (1+α)·Rs.
    for esp, ebn0 in ((esp_alto, 10.0), (esp_bajo, 2.0)):
        esperado = 10 * math.log10(1 + 10 ** (ebn0 / 10))
        assert esp["en_banda_db"] - esp["piso_db"] == pytest.approx(esperado, abs=0.7)
    assert 9_000 < esp_alto["bw99_hz"] < (1 + cfg.ALFA) * cfg.TASA_SIMBOLO
    assert math.isnan(esp_bajo["bw99_hz"])          # no se informa con SNR bajo


def test_flujograma_con_telemetria_real(sesion):
    sesion.tb.set_fuente(cfg.FUENTE_TELEMETRIA)
    try:
        s, est, _ = _medir(sesion, 8.0, 200_000)
        assert s["estado"] == "midiendo"
        assert s["ber"] is not None and s["ber"] < 1e-2
        assert est["media_pos"] == pytest.approx(1.0, abs=0.06)
    finally:
        sesion.tb.set_fuente(cfg.FUENTE_PRBS)
