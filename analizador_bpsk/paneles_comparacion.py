"""Paneles Qt de ``comparacion_bpsk_fsk.grc``: BER de BPSK y FSK frente a Eb/N0.

Los instala el *Python Snippet* del ``.grc`` con
``paneles_comparacion.instalar(self)``. Solo leen de los bloques del flujograma
(``medidor_bpsk``, ``medidor_fsk``, ``sonda_bpsk``, ``sonda_fsk``); no generan
datos propios.

Distribución (rejilla de 4 columnas)::

    fila 0   [ Eb/N0 ──────────────── ] [ Velocidad              ]
    fila 1   [ Espectro TX (sink FFT) ] [ BER BPSK y FSK vs Eb/N0 ]
    fila 2   [ anchos de banda 99 %   ] [ barrido / borrar        ]
"""

from __future__ import annotations

import numpy as np
from matplotlib.backends.backend_qtagg import FigureCanvasQTAgg
from matplotlib.figure import Figure
from PyQt5 import Qt, QtCore
from scipy.optimize import brentq

import parametros_analizador as cfg
from paneles_analizador import (ESTILO_ETIQUETA, FONDO, PANEL, REJILLA, TENUE, TEXTO,
                                PanelBER, _ejes_oscuros, fijar_ebn0, wilson)

CIAN = "#39c5cf"        # BPSK
MAGENTA = "#e05ad6"     # FSK

MODULACIONES = {
    # nombre: (atributo del medidor, atributo de la sonda, color, teoría, etiqueta teoría)
    "BPSK": ("medidor_bpsk", "sonda_bpsk", CIAN, cfg.ber_teorica,
             "BPSK coherente: Q(√(2Eb/N0))"),
    "FSK": ("medidor_fsk", "sonda_fsk", MAGENTA, cfg.ber_teorica_fsk_no_coherente,
            "FSK no coherente (h = 1): ½·exp(−Eb/2N0)"),
}


def ebn0_requerida(teoria, ber_objetivo=1e-4):
    """Eb/N0 (dB) a la que la curva teórica alcanza ``ber_objetivo``."""
    return brentq(lambda x: float(teoria(x)) - ber_objetivo, -5.0, 25.0)


def ancho_99(f_hz, psd):
    """Ancho de banda ocupado (99 %, ITU-R SM.328) de una PSD sin ruido."""
    acum = np.cumsum(np.asarray(psd))
    if not acum[-1] > 0:
        return float("nan")
    acum = acum / acum[-1]
    return float(f_hz[int(np.argmax(acum >= 0.995))] - f_hz[int(np.argmax(acum >= 0.005))])


class EtiquetaAnchos(Qt.QLabel):
    """Ancho de banda 99 % de cada señal transmitida (Welch sobre las sondas)."""

    def __init__(self, tb, periodo_ms=1000, parent=None):
        super().__init__(parent)
        self.tb = tb
        self.setStyleSheet(ESTILO_ETIQUETA)
        self.setText("Espectro: esperando muestras…")
        self.temporizador = QtCore.QTimer(self)
        self.temporizador.timeout.connect(self.actualizar)
        self.temporizador.start(periodo_ms)

    def actualizar(self):
        anchos = {}
        for nombre, (_, sonda, *_resto) in MODULACIONES.items():
            res = getattr(self.tb, sonda).psd_welch()
            if res is None:
                return
            f, psd, _n, _t = res
            anchos[nombre] = ancho_99(f, psd)
        rb = cfg.TASA_BIT / 1e3
        self.setText(
            "Señales transmitidas (sin ruido), misma potencia media · FFT Hann 1024 puntos\n"
            f"BW 99 %:  BPSK {anchos['BPSK'] / 1e3:.1f} kHz   ·   FSK {anchos['FSK'] / 1e3:.1f} kHz"
            f"   (Rb = {rb:g} kbit/s)\n"
            f"BPSK: lóbulo RRC (1+α)·Rb = {(1 + cfg.ALFA) * rb:.2f} kHz · "
            f"FSK: tonos a ±{cfg.DESVIACION_FSK_HZ / 1e3:g} kHz, pulsos rectangulares")
        self.ultima = {f"bw99_{k.lower()}_hz": v for k, v in anchos.items()}


class PanelComparacion(Qt.QWidget):
    """BER medida de BPSK y FSK con sus curvas teóricas, y barrido 0–12 dB."""

    def __init__(self, tb, periodo_ms=500, parent=None):
        super().__init__(parent)
        self.tb = tb
        self.medidores = {k: getattr(tb, v[0]) for k, v in MODULACIONES.items()}
        self.figura = Figure(figsize=(6, 3.6), facecolor=FONDO, layout="constrained")
        self.lienzo = FigureCanvasQTAgg(self.figura)
        self.ax = self.figura.add_subplot(111)
        _ejes_oscuros(self.ax, "BER medida frente a Eb/N0 · mismos bits, misma Eb/N0")
        self.ax.set_xlabel("Eb/N0 (dB)")
        self.ax.set_ylabel("BER")
        self.ax.set_yscale("log")
        self.ax.set_xlim(-0.5, 12.5)
        self.ax.set_ylim(1e-7, 0.6)
        self.ax.grid(True, which="minor", color=REJILLA, linewidth=0.3, alpha=0.5)
        x = np.linspace(0, 12, 241)
        self.puntos, self.cotas = {}, {}
        for nombre, (_, _, color, teoria, etiqueta) in MODULACIONES.items():
            self.ax.plot(x, teoria(x), color=color, linestyle="--", linewidth=1.0,
                         alpha=0.8, label=f"Teoría {etiqueta}")
            self.puntos[nombre] = self.ax.errorbar([], [], yerr=[[], []], fmt="o", color=color, ms=5)
            (self.cotas[nombre],) = self.ax.plot([], [], "v", color=color, mfc="none", ms=7)
        self.ax.plot(x, cfg.ber_teorica_fsk_coherente(x), color=MAGENTA, linestyle=":",
                     linewidth=0.9, alpha=0.6, label="Referencia: FSK coherente Q(√(Eb/N0))")
        self.ax.plot([], [], "o", color=TEXTO, ms=5, label="Medida (IC 95 % Wilson)")
        self.ax.plot([], [], "v", color=TEXTO, mfc="none", ms=7, label="0 errores: cota 3/N")
        self.linea_actual = self.ax.axvline(np.nan, color=TENUE, linewidth=0.8, linestyle="-")
        ley = self.ax.legend(loc="lower left", fontsize=7, facecolor=PANEL, edgecolor=REJILLA)
        for t in ley.get_texts():
            t.set_color(TEXTO)
        self.texto = Qt.QLabel("")
        self.texto.setStyleSheet(ESTILO_ETIQUETA)
        self.requerida = {k: ebn0_requerida(v[3]) for k, v in MODULACIONES.items()}

        self.boton_barrido = Qt.QPushButton("Barrido 0–12 dB")
        self.boton_detener = Qt.QPushButton("Detener")
        self.boton_reiniciar = Qt.QPushButton("Borrar")
        self.estado = Qt.QLabel("")
        self.estado.setStyleSheet(f"color: {TENUE};")
        self.boton_barrido.clicked.connect(lambda: self.iniciar_barrido())
        self.boton_detener.clicked.connect(self.detener_barrido)
        self.boton_reiniciar.clicked.connect(self.reiniciar)
        barra = Qt.QHBoxLayout()
        for w in (self.boton_barrido, self.boton_detener, self.boton_reiniciar):
            barra.addWidget(w)
        barra.addWidget(self.estado, 1)
        capa = Qt.QVBoxLayout(self)
        capa.setContentsMargins(0, 0, 0, 0)
        capa.addWidget(self.lienzo, 1)
        capa.addWidget(self.texto)
        capa.addLayout(barra)

        self._barrido = None
        self.temporizador = QtCore.QTimer(self)
        self.temporizador.timeout.connect(self.actualizar)
        self.temporizador.start(periodo_ms)

    # ── barrido ───────────────────────────────────────────────────────────
    def iniciar_barrido(self, puntos=None):
        self._barrido = list(cfg.BARRIDO_EBN0_DB if not puntos else puntos)
        fijar_ebn0(self.tb, self._barrido.pop(0))

    def detener_barrido(self):
        self._barrido = None

    def reiniciar(self):
        for m in self.medidores.values():
            m.reiniciar()

    @property
    def barriendo(self):
        return self._barrido is not None

    # ── refresco ──────────────────────────────────────────────────────────
    def actualizar(self):
        inst = {k: m.instantanea() for k, m in self.medidores.items()}
        for nombre, s in inst.items():
            color = MODULACIONES[nombre][2]
            xs, ys, lo, hi, xc, yc = [], [], [], [], [], []
            for ebn0, (err, bits) in s["resultados"].items():
                if bits == 0:
                    continue
                if err > 0:
                    p = err / bits
                    a, b = wilson(err, bits)
                    xs.append(ebn0); ys.append(p); lo.append(p - a); hi.append(b - p)
                else:
                    xc.append(ebn0); yc.append(3.0 / bits)
            self.puntos[nombre].remove()
            self.puntos[nombre] = self.ax.errorbar(xs, ys, yerr=[lo, hi], fmt="o", color=color,
                                                   ms=5, ecolor=color, elinewidth=0.8, capsize=2)
            self.cotas[nombre].set_data(xc, yc)
        ebn0 = inst["BPSK"]["ebn0_db"]
        self.linea_actual.set_xdata([ebn0, ebn0])

        def fila(nombre):
            s = inst[nombre]
            teo = float(MODULACIONES[nombre][3](ebn0))
            if s["estado"] != "midiendo" or s["descartando"]:
                med = "midiendo…"
            elif s["bits"] and not s["errores"]:
                med = f"< {3.0 / s['bits']:.1e}"
            else:
                med = "—" if s["ber"] is None else f"{s['ber']:.2e}"
            return f"{nombre:<6}{med:>12}{teo:>12.2e}{s['errores']:>11} / {s['bits']}"

        brecha = self.requerida["FSK"] - self.requerida["BPSK"]
        self.texto.setText(
            f"Eb/N0 = {ebn0:.1f} dB    medida      teoría     errores / bits\n"
            f"{fila('BPSK')}\n{fila('FSK')}\n"
            f"Para BER 1e-4: BPSK {self.requerida['BPSK']:.1f} dB · FSK {self.requerida['FSK']:.1f} dB"
            f" (Δ {brecha:.1f} dB)")
        if self._barrido is not None and all(
                s["estado"] == "midiendo" and not s["descartando"]
                and PanelBER.punto_completo(s["errores"], s["bits"]) for s in inst.values()):
            if self._barrido:
                fijar_ebn0(self.tb, self._barrido.pop(0))
            else:
                self._barrido = None
        self.estado.setText(
            f"Barrido: quedan {len(self._barrido)} puntos (velocidad «máxima»)"
            if self._barrido is not None else
            "Modelo en banda base, reloj de símbolo ideal — no es una captura de STRaND-1")
        self.ultima = inst
        self.lienzo.draw_idle()


def instalar(tb):
    tb.panel_ber = PanelComparacion(tb)
    tb.etiqueta_anchos = EtiquetaAnchos(tb)
    rejilla = tb.top_grid_layout
    rejilla.addWidget(tb.panel_ber, 1, 2, 2, 2)
    rejilla.addWidget(tb.etiqueta_anchos, 2, 0, 1, 2)
    for fila, peso in ((0, 0), (1, 1), (2, 0)):
        rejilla.setRowStretch(fila, peso)
    for col in range(4):
        rejilla.setColumnStretch(col, 1)
    # Tema dark.qss: rótulos más pequeños y colores propios (el tema fuerza verde
    # en las tres primeras curvas, y aquí BPSK y FSK deben distinguirse).
    w = getattr(tb, "_espectro_win", None)
    if w is not None:
        w.setStyleSheet(
            "QwtPlot { padding: 4px; font-size: 13px; } "
            f"DisplayPlot {{ qproperty-axes_label_font_size: 12; "
            f"qproperty-line_color1: {CIAN}; qproperty-line_color2: {MAGENTA}; }}")
        w.setMinimumSize(320, 260)
    tb.panel_ber.setMinimumSize(420, 300)
    return tb
