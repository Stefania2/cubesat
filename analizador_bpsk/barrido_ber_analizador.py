"""Barrido de BER frente a Eb/N0 con el flujograma de GRC, sin intervención.

Arranca ``analizador_bpsk.py`` (el mismo que abre GRC) a velocidad máxima y,
para cada Eb/N0 de ``--ebn0`` (0…12 dB por defecto), mueve el deslizador,
espera a que el medidor descarte el transitorio y acumula bits hasta reunir
``--errores`` errores (con al menos ``--bits-min`` bits) o llegar a
``--bits-max``. Escribe en ``resultados/``:

* ``ber_analizador_<fuente>.csv`` — Eb/N0, errores, bits, BER, IC 95 % de
  Wilson, BER teórica y cociente medida/teoría;
* ``ber_analizador_<fuente>.json`` — lo mismo más la configuración usada;
* ``ber_analizador_<fuente>.png`` — la curva.

    cd cubesat/analizador_bpsk
    ../../strand/bin/python barrido_ber_analizador.py                 # PRBS
    ../../strand/bin/python barrido_ber_analizador.py --fuente telemetria
"""

from __future__ import annotations

import argparse
import csv
import json
import time
from datetime import datetime, timezone

import numpy as np

from sesion_analizador import AQUI, Sesion

RESULTADOS = AQUI / "resultados"


def medir_punto(s: Sesion, ebn0: float, errores_obj: int, bits_min: int, bits_max: int,
                limite: float = 900.0) -> tuple[int, int, int]:
    m = s.tb.medidor_ber
    clave = round(float(ebn0), 2)
    s.fijar_ebn0(ebn0)

    def listo():
        d = m.instantanea()
        if d["estado"] != "midiendo" or d["descartando"] or d["ebn0_db"] != float(ebn0):
            return False
        err, bits = d["resultados"].get(clave, (0, 0))
        return bits >= bits_max or (bits >= bits_min and err >= errores_obj)

    if not s.esperar(hasta=listo, limite=limite):
        raise TimeoutError(f"Eb/N0 = {ebn0} dB: sin completar en {limite} s ({m.instantanea()})")
    d = m.instantanea()
    err, bits = d["resultados"][clave]
    return err, bits, d["perdidas_sincronismo"]


def main() -> None:
    import paneles_analizador as pa
    import parametros_analizador as cfg

    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--fuente", choices=["prbs", "telemetria"], default="prbs")
    ap.add_argument("--ebn0", type=float, nargs="+", default=cfg.BARRIDO_EBN0_DB)
    ap.add_argument("--errores", type=int, default=cfg.BARRIDO_ERRORES_OBJETIVO)
    ap.add_argument("--bits-min", type=int, default=cfg.BARRIDO_BITS_MIN)
    ap.add_argument("--bits-max", type=int, default=10_000_000)
    ap.add_argument("--semilla", type=int, default=cfg.SEMILLA)
    args = ap.parse_args()

    fuente = cfg.FUENTE_TELEMETRIA if args.fuente == "telemetria" else cfg.FUENTE_PRBS
    t0 = time.time()
    s = Sesion(velocidad_inicial=1e5, ebn0_inicial=float(args.ebn0[0]),
               fuente_inicial=fuente, semilla=args.semilla)
    filas = []
    try:
        s.esperar(hasta=lambda: s.tb.medidor_ber.instantanea()["estado"] == "midiendo", limite=60)
        s.tb.medidor_ber.reiniciar()
        for ebn0 in args.ebn0:
            err, bits, perdidas = medir_punto(s, ebn0, args.errores, args.bits_min, args.bits_max)
            teo = float(cfg.ber_teorica(ebn0))
            lo, hi = pa.wilson(err, bits)
            ber = err / bits
            filas.append({
                "ebn0_db": ebn0, "errores": err, "bits": bits, "ber": ber,
                "ic95_inf": lo, "ic95_sup": hi if err else 3.0 / bits,
                "ber_teorica": teo, "cociente_medida_teoria": ber / teo if teo else None,
                "teoria_dentro_ic95": bool(lo <= teo <= (hi if err else 3.0 / bits)),
                "perdidas_sincronismo_acumuladas": perdidas,
            })
            print(f"[{time.time() - t0:6.1f} s] Eb/N0 {ebn0:5.1f} dB  BER {ber:.3e}  "
                  f"teoría {teo:.3e}  ({err} errores / {bits} bits)")
    finally:
        s.cerrar()

    RESULTADOS.mkdir(exist_ok=True)
    base = RESULTADOS / f"ber_analizador_{args.fuente}"
    with base.with_suffix(".csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(filas[0]))
        w.writeheader()
        w.writerows(filas)
    meta = {
        "generado_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "flujograma": "analizador_bpsk.grc (analizador_bpsk.py generado por grcc)",
        "fuente_bits": args.fuente,
        "advertencia": "Modelo BPSK comparativo en banda base. STRaND-1 transmite FSK 9600 "
                       "AX.25; esto no es una captura de una transmision real.",
        "criterio_parada": {"errores": args.errores, "bits_min": args.bits_min,
                            "bits_max": args.bits_max},
        "semilla": args.semilla,
        "parametros": {k: {"valor": p.valor, "unidad": p.unidad, "procedencia": p.procedencia,
                           "fuente": p.fuente} for k, p in cfg.PARAMETROS.items()},
        "duracion_s": round(time.time() - t0, 1),
        "puntos": filas,
    }
    base.with_suffix(".json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n",
                                         encoding="utf-8")
    _grafica(filas, base.with_suffix(".png"), args.fuente, cfg)
    print(f"Resultados en {base}.{{csv,json,png}}")


def _grafica(filas, ruta, fuente, cfg):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    fig, ax = plt.subplots(figsize=(8, 5), layout="constrained")
    x = np.linspace(0, 12, 241)
    ax.semilogy(x, cfg.ber_teorica(x), "k--", lw=1, label="Teoría BPSK coherente AWGN: Q(√(2Eb/N0))")
    con = [f for f in filas if f["errores"]]
    sin = [f for f in filas if not f["errores"]]
    if con:
        ax.errorbar([f["ebn0_db"] for f in con], [f["ber"] for f in con],
                    yerr=[[f["ber"] - f["ic95_inf"] for f in con],
                          [f["ic95_sup"] - f["ber"] for f in con]],
                    fmt="o", color="#d9822b", capsize=3, label="Medida en GNU Radio (IC 95 % Wilson)")
    if sin:
        ax.plot([f["ebn0_db"] for f in sin], [f["ic95_sup"] for f in sin], "v", mfc="none",
                color="#d9822b", ms=8, label="0 errores: cota superior 95 % (3/N)")
    ax.set_xlabel("Eb/N0 (dB)")
    ax.set_ylabel("BER")
    ax.set_ylim(1e-8, 0.5)
    ax.grid(True, which="both", alpha=0.3)
    ax.set_title(f"Analizador BPSK (GNU Radio) — BER medida, fuente: {fuente}\n"
                 "modelo comparativo en banda base, no la forma de onda FSK de STRaND-1",
                 fontsize=10)
    ax.legend(fontsize=8, loc="lower left")
    fig.savefig(ruta, dpi=130)
    plt.close(fig)


if __name__ == "__main__":
    main()
