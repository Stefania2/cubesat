"""Capturas de los tres paneles del analizador, tomadas del flujograma en marcha.

Ejecuta ``analizador_bpsk.py`` (el generado por GRC) a velocidad máxima y:

1. a Eb/N0 = 10 dB captura espectro (sink FFT, sus medidas y la PSD de Welch)
   y constelación;
2. a Eb/N0 = 2 dB los vuelve a capturar (más dispersión, más errores);
3. lanza el barrido automático 0–12 dB del panel BER, vuelve a 8 dB (punto de
   referencia) y captura el panel BER y la ventana completa.

Guarda los PNG en ``capturas/`` y, en ``capturas/mediciones_capturas.json``,
los números que se ven en cada captura (piso, pico, BW 99 %, estadísticas de la
constelación, BER), para que la validación no dependa de mirar imágenes.

    cd cubesat/analizador_bpsk
    ../../strand/bin/python capturar_paneles.py
"""

from __future__ import annotations

import json
import math
import time
from pathlib import Path

from paneles_analizador import PanelEspectro
from sesion_analizador import AQUI, Sesion

CAPTURAS = AQUI / "capturas"


def _sin_nan(x):
    """NaN (p. ej. BW 99 % no estimable) → null, para que el JSON sea estándar."""
    if isinstance(x, dict):
        return {k: _sin_nan(v) for k, v in x.items()}
    return None if isinstance(x, float) and math.isnan(x) else x


def _medidas(s: Sesion) -> dict:
    tb = s.tb
    return _sin_nan({
        "ebn0_db": tb.ebn0_db,
        "espectro": getattr(tb.panel_espectro, "ultima", None),
        "constelacion": getattr(tb.etiqueta_constelacion, "ultima", None),
        "ber": {k: v for k, v in tb.panel_ber.ultima.items() if k != "resultados"},
    })


def _esperar_bits(s: Sesion, bits: int, limite: float = 300.0):
    m = s.tb.medidor_ber
    ok = s.esperar(hasta=lambda: (lambda d: d["estado"] == "midiendo" and not d["descartando"]
                                  and d["bits"] >= bits)(m.instantanea()), limite=limite)
    if not ok:
        raise TimeoutError(f"el medidor no reunió {bits} bits en {limite} s: {m.instantanea()}")


def main() -> None:
    t0 = time.time()
    s = Sesion(velocidad_inicial=1e5, ebn0_inicial=10.0)
    tb = s.tb
    medidas = {}
    # La PSD de Welch ya no va en la ventana (allí está el sink FFT); se dibuja
    # aparte, sobre la misma sonda, solo para guardarla como figura.
    welch = PanelEspectro(tb.sonda_welch, tb.samp_rate, periodo_ms=10**9)
    welch.resize(750, 450)
    try:
        for ebn0 in (10.0, 2.0):
            s.fijar_ebn0(ebn0)
            _esperar_bits(s, 300_000)
            s.refrescar_paneles()
            etiqueta = f"{ebn0:g}dB"
            welch.actualizar()
            s.capturar(tb._espectro_fft_win, CAPTURAS / f"espectro_fft_{etiqueta}.png")
            s.capturar(tb.panel_espectro, CAPTURAS / f"espectro_medidas_{etiqueta}.png")
            s.capturar(welch, CAPTURAS / f"espectro_welch_{etiqueta}.png")
            s.capturar(tb._constelacion_sink_win, CAPTURAS / f"constelacion_{etiqueta}.png")
            s.capturar(tb.etiqueta_constelacion, CAPTURAS / f"constelacion_estadisticas_{etiqueta}.png")
            medidas[etiqueta] = _medidas(s)
            print(f"[{time.time() - t0:5.1f} s] capturas a {ebn0:g} dB")

        tb.medidor_ber.reiniciar()
        tb.panel_ber.iniciar_barrido()
        if not s.esperar(hasta=lambda: not tb.panel_ber.barriendo, limite=1200):
            raise TimeoutError("el barrido no terminó en 20 min")
        print(f"[{time.time() - t0:5.1f} s] barrido terminado")
        s.fijar_ebn0(8.0)
        _esperar_bits(s, 0)
        s.refrescar_paneles()
        s.capturar(tb.panel_ber, CAPTURAS / "ber_vs_ebn0.png")
        s.capturar(tb, CAPTURAS / "analizador_completo.png")
        medidas["8dB_final"] = _medidas(s)
        medidas["barrido"] = {f"{k:g}": {"errores": e, "bits": b}
                              for k, (e, b) in tb.medidor_ber.instantanea()["resultados"].items()}
        (CAPTURAS / "mediciones_capturas.json").write_text(
            json.dumps(medidas, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"[{time.time() - t0:5.1f} s] capturas en {CAPTURAS}")
    finally:
        s.cerrar()


if __name__ == "__main__":
    main()
