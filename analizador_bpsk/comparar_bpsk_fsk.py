"""Barrido BER 0–12 dB de BPSK y FSK con ``comparacion_bpsk_fsk.py`` (generado por GRC).

Ejecuta el flujograma sin ventana a velocidad máxima, lanza el barrido del
propio panel de comparación (cada punto hasta reunir 200 errores en las DOS
modulaciones, con ≥ 2·10⁵ bits, o 4·10⁶ bits) y guarda:

* ``resultados/comparacion_bpsk_fsk.csv`` y ``.json``: errores, bits, BER,
  IC 95 % de Wilson y BER teórica por modulación y Eb/N0;
* ``resultados/comparacion_bpsk_fsk.png``: la gráfica comparativa;
* ``capturas/comparacion_bpsk_fsk.png``: la ventana de GNU Radio al terminar.

    cd cubesat/analizador_bpsk
    ../../strand/bin/python comparar_bpsk_fsk.py
    ../../strand/bin/python comparar_bpsk_fsk.py --solo-grafica   # rehace el PNG desde el JSON
"""

from __future__ import annotations

import csv
import json
import time

import numpy as np

import parametros_analizador as cfg
from paneles_analizador import fijar_ebn0, wilson
from sesion_analizador import AQUI, Sesion

RESULTADOS = AQUI / "resultados"
CAPTURAS = AQUI / "capturas"


def _filas(paneles):
    import paneles_comparacion as pc

    filas = []
    for nombre, (medidor, _s, _c, teoria, _e) in pc.MODULACIONES.items():
        res = paneles.tb.__getattribute__(medidor).instantanea()["resultados"]
        for ebn0, (err, bits) in sorted(res.items()):
            lo, hi = wilson(err, bits)
            filas.append({
                "modulacion": nombre, "ebn0_db": ebn0, "errores": err, "bits": bits,
                "ber": err / bits if bits else None,
                "ic95_inf": lo, "ic95_sup": hi,
                "cota_3_n": (3.0 / bits) if bits and not err else None,
                "ber_teorica": float(teoria(ebn0)),
            })
    return filas


def _grafica(filas, ruta):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    import paneles_comparacion as pc

    fig, ax = plt.subplots(figsize=(8, 5.2), layout="constrained")
    x = np.linspace(0, 12, 241)
    colores = {"BPSK": "#1f77b4", "FSK": "#c2185b"}
    for nombre, (_m, _s, _c, teoria, etiqueta) in pc.MODULACIONES.items():
        c = colores[nombre]
        ax.semilogy(x, teoria(x), "--", color=c, lw=1.2, label=f"Teoría {etiqueta}")
        f = [r for r in filas if r["modulacion"] == nombre]
        con = [r for r in f if r["errores"]]
        ax.errorbar([r["ebn0_db"] for r in con], [r["ber"] for r in con],
                    yerr=[[r["ber"] - r["ic95_inf"] for r in con], [r["ic95_sup"] - r["ber"] for r in con]],
                    fmt="o", color=c, ms=5, capsize=2, label=f"{nombre} medida en GNU Radio (IC 95 %)")
        sin = [r for r in f if not r["errores"]]
        if sin:
            ax.semilogy([r["ebn0_db"] for r in sin], [r["cota_3_n"] for r in sin], "v", color=c,
                        mfc="none", ms=8, label=f"{nombre}: 0 errores, cota sup. 3/N")
    ax.semilogy(x, cfg.ber_teorica_fsk_coherente(x), ":", color=colores["FSK"], lw=1,
                alpha=0.7, label="Referencia: FSK coherente Q(√(Eb/N0))")
    req = {k: pc.ebn0_requerida(v[3]) for k, v in pc.MODULACIONES.items()}
    ax.axhline(1e-4, color="0.6", lw=0.7)
    for nombre, x_req in req.items():
        ax.plot([x_req], [1e-4], "x", color=colores[nombre], ms=9, mew=2, zorder=5)
    ax.text(3.6, 5e-5,
            f"Para BER = 10⁻⁴ (teoría):\nBPSK {req['BPSK']:.1f} dB · FSK {req['FSK']:.1f} dB\n"
            f"→ la BPSK coherente necesita {req['FSK'] - req['BPSK']:.1f} dB menos",
            ha="center", va="top", fontsize=8.5,
            bbox=dict(boxstyle="round", fc="white", ec="0.7"))
    ax.set_xlim(-0.3, 12.7)
    ax.set_ylim(1e-7, 0.6)
    ax.set_xlabel("Eb/N0 (dB)")
    ax.set_ylabel("BER")
    ax.set_title("BPSK coherente frente a FSK binaria no coherente · 9600 bit/s · AWGN\n"
                 "Medido en GNU Radio (comparacion_bpsk_fsk.grc), mismos bits y misma Eb/N0",
                 fontsize=10)
    ax.grid(True, which="both", alpha=0.3)
    ax.legend(fontsize=7.5, loc="lower left")
    ax.text(0.99, 0.98, "Modelo en banda base con reloj de símbolo ideal;\n"
            "no es una medición de STRaND-1", transform=ax.transAxes, ha="right", va="top",
            fontsize=7.5, color="0.35")
    fig.savefig(ruta, dpi=150)
    plt.close(fig)


def main() -> None:
    t0 = time.time()
    s = Sesion("comparacion_bpsk_fsk", velocidad_inicial=1e5, ebn0_inicial=0.0)
    tb = s.tb
    try:
        s.esperar(1.0)
        tb.panel_ber.reiniciar()
        tb.panel_ber.iniciar_barrido()
        if not s.esperar(hasta=lambda: not tb.panel_ber.barriendo, limite=1800):
            raise TimeoutError("el barrido no terminó en 30 min")
        print(f"[{time.time() - t0:5.1f} s] barrido terminado")
        fijar_ebn0(tb, 8.0)
        s.esperar(hasta=lambda: all(m.instantanea()["estado"] == "midiendo"
                                    and not m.instantanea()["descartando"]
                                    for m in (tb.medidor_bpsk, tb.medidor_fsk)), limite=120)
        s.esperar(2.0)
        s.refrescar_paneles()
        tb.etiqueta_anchos.actualizar()
        s.capturar(tb, CAPTURAS / "comparacion_bpsk_fsk.png")
        filas = _filas(tb.panel_ber)
        anchos = tb.etiqueta_anchos.ultima
        perdidas = {"BPSK": tb.medidor_bpsk.instantanea()["perdidas_sincronismo"],
                    "FSK": tb.medidor_fsk.instantanea()["perdidas_sincronismo"]}
    finally:
        s.cerrar()

    import paneles_comparacion as pc

    RESULTADOS.mkdir(exist_ok=True)
    with (RESULTADOS / "comparacion_bpsk_fsk.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(filas[0]))
        w.writeheader()
        w.writerows(filas)
    resumen = {
        "descripcion": "BER medida en GNU Radio (comparacion_bpsk_fsk.grc): BPSK coherente con RRC "
                       "alfa 0.35 frente a FSK binaria de fase continua h = 1 con detector de energía "
                       "no coherente; mismos bits, misma Eb/N0, reloj de símbolo ideal. Modelo en banda "
                       "base, no una medición de STRaND-1.",
        "tasa_bit": cfg.TASA_BIT, "sps": cfg.SPS, "alfa_rrc": cfg.ALFA,
        "indice_fsk": cfg.INDICE_FSK, "desviacion_fsk_hz": cfg.DESVIACION_FSK_HZ,
        "semilla": cfg.SEMILLA,
        "criterio_punto": {"errores": cfg.BARRIDO_ERRORES_OBJETIVO, "bits_min": cfg.BARRIDO_BITS_MIN,
                           "bits_max": cfg.BARRIDO_BITS_MAX},
        "ebn0_requerida_ber_1e-4_db": {k: pc.ebn0_requerida(v[3]) for k, v in pc.MODULACIONES.items()},
        "bw99_hz": anchos,
        "perdidas_sincronismo": perdidas,
        "puntos": filas,
    }
    (RESULTADOS / "comparacion_bpsk_fsk.json").write_text(
        json.dumps(resumen, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    _grafica(filas, RESULTADOS / "comparacion_bpsk_fsk.png")
    print(f"[{time.time() - t0:5.1f} s] resultados en {RESULTADOS} · pérdidas de sincronismo {perdidas}")
    for r in filas:
        cociente = r["ber"] / r["ber_teorica"] if r["errores"] else float("nan")
        print(f"{r['modulacion']:<5}{r['ebn0_db']:5.1f} dB  {r['errores']:>8} / {r['bits']:<9}"
              f" BER {r['ber']:.3e}  teoría {r['ber_teorica']:.3e}  cociente {cociente:.3f}")


def redibujar() -> None:
    """Rehace solo la gráfica a partir del JSON del último barrido."""
    datos = json.loads((RESULTADOS / "comparacion_bpsk_fsk.json").read_text(encoding="utf-8"))
    _grafica(datos["puntos"], RESULTADOS / "comparacion_bpsk_fsk.png")


if __name__ == "__main__":
    import sys

    redibujar() if "--solo-grafica" in sys.argv[1:] else main()
