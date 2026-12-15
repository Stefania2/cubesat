"""Paneles Qt del analizador BPSK: medidas del espectro, BER y estado de la constelación.

Los instala el bloque *Python Snippet* del ``.grc`` (sección «Main - After
Init») con ``paneles_analizador.instalar(self)``. El espectro FFT y la
constelación son bloques nativos del ``.grc`` (*QT GUI Frequency Sink* y *QT GUI
Constellation Sink*), uno al lado del otro; debajo de cada uno va una etiqueta
con lo que se mide sobre esos mismos datos. Cada panel **solo lee** de los
bloques del flujograma — ``sonda_welch``, ``sonda_simbolos`` y ``medidor_ber`` —
mediante un ``QTimer`` en el hilo de la interfaz; no genera datos propios.

Distribución (rejilla de 4 columnas de la ventana de GRC)::

    fila 0   [ Eb/N0 ─────────────── ] [ Fuente ] [ Velocidad ]
    fila 1   [ Espectro FFT (sink Qt) ] [ Constelación (sink Qt) ]
    fila 2   [ medidas Welch          ] [ estadísticas símbolos  ]
    fila 3   [ BER frente a Eb/N0 ────────────────────────────── ]
"""

from __future__ import annotations

import math

import numpy as np
from matplotlib.backends.backend_qtagg import FigureCanvasQTAgg
from matplotlib.figure import Figure
from PyQt5 import Qt, QtCore

import parametros_analizador as cfg

# ─── Estética común ────────────────────────────────────────────────────────
FONDO = "#0d1117"
PANEL = "#111820"
REJILLA = "#26303b"
TEXTO = "#c9d1d9"
TENUE = "#7d8590"
CIAN = "#39c5cf"        # espectro
AMBAR = "#f0b429"       # BER medida
BLANCO = "#e6edf3"      # curva teórica
VERDE = "#3fb950"

ESTILO_ETIQUETA = (f"QLabel {{ background: {PANEL}; color: {TEXTO}; "
                   "font-family: monospace; font-size: 11px; padding: 6px; "
                   f"border: 1px solid {REJILLA}; }}")


def _ejes_oscuros(ax, titulo):
    ax.set_facecolor(PANEL)
    ax.set_title(titulo, color=TEXTO, fontsize=10, loc="left", pad=8)
    ax.tick_params(colors=TENUE, labelsize=8)
    for lado in ax.spines.values():
        lado.set_color(REJILLA)
    ax.grid(True, color=REJILLA, linewidth=0.6, which="major")
    ax.xaxis.label.set_color(TEXTO)
    ax.yaxis.label.set_color(TEXTO)


def wilson(errores: int, bits: int, z: float = 1.96) -> tuple[float, float]:
    """Intervalo de Wilson (95 %) para una proporción."""
    if bits <= 0:
        return 0.0, 1.0
    p = errores / bits
    den = 1 + z * z / bits
    centro = (p + z * z / (2 * bits)) / den
    medio = z * math.sqrt(p * (1 - p) / bits + z * z / (4 * bits * bits)) / den
    return max(0.0, centro - medio), min(1.0, centro + medio)


BW_MIN_DB = 9.0     # banda − piso mínima para estimar el BW 99 %


def medir_espectro(f_hz, psd, tasa_simbolo=cfg.TASA_SIMBOLO, alfa=cfg.ALFA):
    """Piso de ruido, nivel en banda y ancho de banda ocupado (99 %) desde la PSD.

    * piso: media de la PSD fuera de la banda de la señal, |f| > 1.5·(1+α)·Rs/2;
    * en banda: media de la PSD en la parte plana del RRC, |f| < (1−α)·Rs/2.
      Ahí la densidad es (S + N0), así que en banda − piso ≈ 10·log10(1 + Eb/N0);
      se usa la media y no el máximo, que está sesgado hacia arriba por el ruido;
    * BW 99 %: sobre PSD − piso (sin recortar, para que el ruido residual se
      cancele en promedio), la banda que contiene del 0.5 % al 99.5 % de la
      potencia de la señal (ITU-R SM.328). Con la banda a menos de
      ``BW_MIN_DB`` sobre el piso el residuo del ruido pesa más que las colas
      del 1 % (a 2 dB salía 72 kHz y a 8 dB, con 6 dB de umbral, hasta 23.8 kHz
      en vez de ~11 kHz) y se devuelve NaN.
    """
    f_hz = np.asarray(f_hz)
    psd = np.asarray(psd)
    fuera = np.abs(f_hz) > 1.5 * (1 + alfa) * tasa_simbolo / 2
    piso = float(np.mean(psd[fuera])) if fuera.any() else float("nan")
    plana = np.abs(f_hz) < (1 - alfa) * tasa_simbolo / 2
    en_banda = float(np.mean(psd[plana]))
    acum = np.cumsum(psd - piso)
    if not acum[-1] > 0 or en_banda < piso * 10 ** (BW_MIN_DB / 10):
        return piso, en_banda, float("nan")
    acum /= acum[-1]
    i_lo = int(np.argmax(acum >= 0.005))
    i_hi = int(np.argmax(acum >= 0.995))
    return piso, en_banda, float(f_hz[i_hi] - f_hz[i_lo])


def fijar_ebn0(tb, ebn0):
    """Cambia Eb/N0 moviendo el deslizador de GRC, para que la interfaz no quede
    desfasada; el deslizador llama a ``tb.set_ebn0_db``, que actualiza la
    amplitud del ruido y el medidor de BER (callbacks generados por GRC)."""
    ebn0 = float(ebn0)
    control = getattr(getattr(tb, "_ebn0_db_win", None), "d_widget", None)
    if control is not None and hasattr(control, "setValue"):
        control.setValue(ebn0)
    if tb.ebn0_db != ebn0:          # sin deslizador (o valor ya puesto): directo
        tb.set_ebn0_db(ebn0)


class EtiquetaEspectro(Qt.QLabel):
    """Medidas de Welch sobre la misma toma IQ que dibuja el sink FFT."""

    def __init__(self, sonda, fs, periodo_ms=500, parent=None):
        super().__init__(parent)
        self.sonda = sonda
        self.fs = float(fs)
        self.setStyleSheet(ESTILO_ETIQUETA)
        self.setText("Espectro: esperando muestras…")
        self.temporizador = QtCore.QTimer(self)
        self.temporizador.timeout.connect(self.actualizar)
        self.temporizador.start(periodo_ms)

    def actualizar(self):
        res = self.sonda.psd_welch()
        if res is None:
            return
        f, psd, n_seg, total = res
        piso, banda, bw99 = medir_espectro(f, psd)
        piso_db, banda_db = 10 * math.log10(piso), 10 * math.log10(banda)
        bw = (f"{bw99 / 1e3:.1f} kHz" if bw99 == bw99 else f"n/d (< {BW_MIN_DB:g} dB)")
        self.setText(
            f"Toma IQ del canal (tras AWGN) · FFT Hann {self.sonda.nperseg} puntos · "
            f"Δf = {self.fs / self.sonda.nperseg:.0f} Hz\n"
            f"Welch ({n_seg} seg.): banda − piso {banda_db - piso_db:.1f} dB "
            f"(teoría 10·log10(1+Eb/N0)) · BW 99 %: {bw}\n"
            f"Piso {piso_db:.1f} dB/Hz · en banda {banda_db:.1f} dB/Hz")
        self.ultima = {"piso_db": piso_db, "en_banda_db": banda_db, "bw99_hz": bw99,
                       "segmentos": n_seg, "muestras_totales": total}


class PanelEspectro(Qt.QWidget):
    """Gráfica de la PSD de Welch de la toma IQ del canal.

    No va en la ventana (allí está el sink FFT nativo); la usa
    ``capturar_paneles.py`` para guardar la PSD promediada como figura."""

    def __init__(self, sonda, fs, rango_khz=cfg.RANGO_ESPECTRO_KHZ, periodo_ms=300, parent=None):
        super().__init__(parent)
        self.sonda = sonda
        self.fs = float(fs)
        self.rango_khz = min(float(rango_khz), self.fs / 2e3)
        self.figura = Figure(figsize=(6, 3.6), facecolor=FONDO, layout="constrained")
        self.lienzo = FigureCanvasQTAgg(self.figura)
        self.ax = self.figura.add_subplot(111)
        _ejes_oscuros(self.ax, "Espectro de potencia · FFT Welch · toma IQ del canal")
        self.ax.set_xlabel("Frecuencia (kHz)")
        self.ax.set_ylabel("PSD (dB/Hz)")
        self.ax.set_xlim(-self.rango_khz, self.rango_khz)
        (self.linea,) = self.ax.plot([], [], color=CIAN, linewidth=1.0)
        self.linea_piso = self.ax.axhline(np.nan, color=TENUE, linestyle="--", linewidth=0.8)
        self.ax.axvline(0.0, color=REJILLA, linewidth=0.8)
        self.texto = self.ax.text(0.99, 0.97, "", transform=self.ax.transAxes, ha="right",
                                  va="top", color=TEXTO, fontsize=8, family="monospace")
        self._ylim = None
        capa = Qt.QVBoxLayout(self)
        capa.setContentsMargins(0, 0, 0, 0)
        capa.addWidget(self.lienzo)
        self.temporizador = QtCore.QTimer(self)
        self.temporizador.timeout.connect(self.actualizar)
        self.temporizador.start(periodo_ms)

    def actualizar(self):
        res = self.sonda.psd_welch()
        if res is None:
            return
        f, psd, n_seg, total = res
        psd_db = 10 * np.log10(np.maximum(psd, 1e-30))
        self.linea.set_data(f / 1e3, psd_db)
        piso, banda, bw99 = medir_espectro(f, psd)
        piso_db, banda_db = 10 * math.log10(piso), 10 * math.log10(banda)
        pico_db = float(np.max(psd_db))
        self.linea_piso.set_ydata([piso_db, piso_db])
        # Escala vertical con histéresis para que no «baile» cuadro a cuadro.
        lo, hi = piso_db - 8, pico_db + 6
        if self._ylim is None or lo < self._ylim[0] - 1 or lo > self._ylim[0] + 4 \
                or hi > self._ylim[1] or hi < self._ylim[1] - 5:
            self._ylim = (lo, hi)
            self.ax.set_ylim(*self._ylim)
        self.texto.set_text(
            f"banda − piso {banda_db - piso_db:5.1f} dB\n"
            + (f"BW 99 %      {bw99 / 1e3:5.1f} kHz\n" if bw99 == bw99 else
               f"BW 99 %      n/d (< {BW_MIN_DB:g} dB)\n")
            + f"Hann · N={self.sonda.nperseg} · {n_seg} seg.\n"
            f"Δf = {self.fs / self.sonda.nperseg:.0f} Hz")
        self.ultima = {"piso_db": piso_db, "en_banda_db": banda_db, "bw99_hz": bw99,
                       "segmentos": n_seg, "muestras_totales": total}
        self.lienzo.draw_idle()


class EtiquetaConstelacion(Qt.QLabel):
    """Estadísticas medidas sobre los mismos símbolos que dibuja el sink Qt."""

    def __init__(self, sonda, periodo_ms=500, parent=None):
        super().__init__(parent)
        self.sonda = sonda
        self.setStyleSheet(ESTILO_ETIQUETA)
        self.setText("Constelación: esperando símbolos…")
        self.temporizador = QtCore.QTimer(self)
        self.temporizador.timeout.connect(self.actualizar)
        self.temporizador.start(periodo_ms)

    def actualizar(self):
        e = self.sonda.estadisticas()
        if e is None:
            return
        fmt = lambda v: "—" if v is None else f"{v:+.3f}"
        fmts = lambda v: "—" if v is None else f"{v:.3f}"
        self.setText(
            f"Tras filtro adaptado RRC + Symbol Sync (Gardner) · {e['n']} símbolos · "
            f"umbral I = 0\n"
            f"Centro grupo «0»: {fmt(e['media_neg'])}   grupo «1»: {fmt(e['media_pos'])}   "
            f"σ_I: {fmts(e['sigma_i_neg'])} / {fmts(e['sigma_i_pos'])}   σ_Q: {fmts(e['sigma_q'])}\n"
            f"Eb/N0 estimada desde la constelación (A²/2σ_Q²): "
            f"{'—' if e['ebn0_estimada_db'] is None else format(e['ebn0_estimada_db'], '.1f')} dB")
        self.ultima = e


class PanelBER(Qt.QWidget):
    """Panel 3 — BER medida frente a Eb/N0, con barrido automático."""

    def __init__(self, tb, periodo_ms=500, parent=None):
        super().__init__(parent)
        self.tb = tb
        self.medidor = tb.medidor_ber
        self.figura = Figure(figsize=(11, 3.4), facecolor=FONDO, layout="constrained")
        self.lienzo = FigureCanvasQTAgg(self.figura)
        self.ax = self.figura.add_subplot(111)
        _ejes_oscuros(self.ax, "BER medida frente a Eb/N0 · comparación bit a bit TX/RX alineados")
        self.ax.set_xlabel("Eb/N0 (dB)")
        self.ax.set_ylabel("BER")
        self.ax.set_yscale("log")
        self.ax.set_xlim(-0.5, 12.5)
        self.ax.set_ylim(1e-8, 0.5)
        self.ax.grid(True, which="minor", color=REJILLA, linewidth=0.3, alpha=0.5)
        x = np.linspace(0, 12, 241)
        self.ax.plot(x, cfg.ber_teorica(x), color=BLANCO, linestyle="--", linewidth=1.0,
                     label="Teoría BPSK coherente AWGN: Q(√(2Eb/N0))")
        self.puntos = self.ax.errorbar([], [], yerr=[[], []], fmt="o", color=AMBAR, ms=5,
                                       ecolor=AMBAR, elinewidth=0.8, capsize=2,
                                       label="Medida (IC 95 % Wilson)")
        (self.cotas,) = self.ax.plot([], [], "v", color=AMBAR, mfc="none", ms=7,
                                     label="0 errores: cota sup. 95 % (3/N)")
        (self.actual,) = self.ax.plot([], [], "o", ms=13, mfc="none", mec=VERDE, mew=1.5,
                                      label="Eb/N0 actual")
        ley = self.ax.legend(loc="lower left", fontsize=8, facecolor=PANEL, edgecolor=REJILLA)
        for t in ley.get_texts():
            t.set_color(TEXTO)
        self.texto = self.ax.text(0.99, 0.97, "", transform=self.ax.transAxes, ha="right",
                                  va="top", color=TEXTO, fontsize=8, family="monospace")

        self.boton_barrido = Qt.QPushButton("Barrido 0–12 dB")
        self.boton_detener = Qt.QPushButton("Detener barrido")
        self.boton_reiniciar = Qt.QPushButton("Borrar resultados")
        self.estado = Qt.QLabel("")
        self.estado.setStyleSheet(f"color: {TENUE};")
        self.boton_barrido.clicked.connect(self.iniciar_barrido)
        self.boton_detener.clicked.connect(self.detener_barrido)
        self.boton_reiniciar.clicked.connect(self.medidor.reiniciar)
        barra = Qt.QHBoxLayout()
        for w in (self.boton_barrido, self.boton_detener, self.boton_reiniciar):
            barra.addWidget(w)
        barra.addWidget(self.estado, 1)
        capa = Qt.QVBoxLayout(self)
        capa.setContentsMargins(0, 0, 0, 0)
        capa.addWidget(self.lienzo)
        capa.addLayout(barra)

        self._barrido = None          # lista de Eb/N0 pendientes, o None
        self.temporizador = QtCore.QTimer(self)
        self.temporizador.timeout.connect(self.actualizar)
        self.temporizador.start(periodo_ms)

    # ── barrido automático ────────────────────────────────────────────────
    def iniciar_barrido(self, puntos=None):
        self._barrido = list(cfg.BARRIDO_EBN0_DB if not puntos else puntos)
        self._fijar(self._barrido.pop(0))

    def detener_barrido(self):
        self._barrido = None

    def _fijar(self, ebn0):
        fijar_ebn0(self.tb, ebn0)

    @staticmethod
    def punto_completo(err, bits):
        if bits >= cfg.BARRIDO_BITS_MAX:
            return True
        return bits >= cfg.BARRIDO_BITS_MIN and err >= cfg.BARRIDO_ERRORES_OBJETIVO

    @property
    def barriendo(self):
        return self._barrido is not None

    # ── refresco ──────────────────────────────────────────────────────────
    def actualizar(self):
        s = self.medidor.instantanea()
        res = s["resultados"]
        xs, ys, lo, hi, xc, yc = [], [], [], [], [], []
        for ebn0, (err, bits) in res.items():
            if bits == 0:
                continue
            if err > 0:
                p = err / bits
                a, b = wilson(err, bits)
                xs.append(ebn0); ys.append(p); lo.append(p - a); hi.append(b - p)
            else:
                xc.append(ebn0); yc.append(3.0 / bits)
        self.puntos.remove()
        self.puntos = self.ax.errorbar(xs, ys, yerr=[lo, hi], fmt="o", color=AMBAR, ms=5,
                                       ecolor=AMBAR, elinewidth=0.8, capsize=2)
        self.cotas.set_data(xc, yc)
        ber_act = s["ber"] if s["ber"] else (3.0 / s["bits"] if s["bits"] else None)
        self.actual.set_data([s["ebn0_db"]] if ber_act else [], [ber_act] if ber_act else [])
        teo = float(cfg.ber_teorica(s["ebn0_db"]))
        if s["estado"] != "midiendo":
            estado = "adquiriendo sincronismo de bits…"
        elif s["descartando"]:
            estado = f"descartando transitorio ({s['descartando']} bits)"
        else:
            estado = f"alineado, retardo D = {s['retardo']} bits"
        ber_txt = "—" if s["ber"] is None else f"{s['ber']:.3e}"
        if s["bits"] and not s["errores"]:
            ber_txt = f"0 (< {3.0 / s['bits']:.1e})"
        self.texto.set_text(
            f"Eb/N0 actual     {s['ebn0_db']:5.1f} dB\n"
            f"BER medida       {ber_txt}\n"
            f"BER teórica      {teo:.3e}\n"
            f"errores / bits   {s['errores']} / {s['bits']}\n"
            f"pérdidas sinc.   {s['perdidas_sincronismo']}\n"
            f"{estado}")
        if self._barrido is not None and s["estado"] == "midiendo" and not s["descartando"] \
                and self.punto_completo(s["errores"], s["bits"]):
            if self._barrido:
                self._fijar(self._barrido.pop(0))
            else:
                self._barrido = None
        self.estado.setText(
            f"Barrido en curso — quedan {len(self._barrido)} puntos (use velocidad «máxima»)"
            if self._barrido is not None else
            f"Fuente: {'telemetría STRaND-1' if self.tb.fuente == cfg.FUENTE_TELEMETRIA else 'PRBS'}"
            "  ·  modelo BPSK comparativo en banda base — no es una captura real de STRaND-1")
        self.ultima = s
        self.lienzo.draw_idle()


def instalar(tb):
    """Añade los paneles a la rejilla de la ventana generada por GRC."""
    tb.panel_espectro = EtiquetaEspectro(tb.sonda_welch, tb.samp_rate)
    tb.etiqueta_constelacion = EtiquetaConstelacion(tb.sonda_simbolos)
    tb.panel_ber = PanelBER(tb)
    rejilla = tb.top_grid_layout
    # Fila 1 (la ponen los bloques del .grc): espectro FFT | constelación.
    rejilla.addWidget(tb.panel_espectro, 2, 0, 1, 2)
    rejilla.addWidget(tb.etiqueta_constelacion, 2, 2, 1, 2)
    rejilla.addWidget(tb.panel_ber, 3, 0, 1, 4)
    for fila, peso in ((0, 0), (1, 6), (2, 0), (3, 5)):
        rejilla.setRowStretch(fila, peso)
    for col in range(4):
        rejilla.setColumnStretch(col, 1)
    # El fondo oscuro de la ventana y de los sinks lo pone el tema dark.qss de
    # GNU Radio (opción «QSS Theme» del bloque Options). Aquí solo se reducen sus
    # rótulos de 18 px — con dos sinks lado a lado no caben en la ventana — y se
    # pinta el espectro en cian (el tema fuerza verde en la primera curva).
    for nombre, color in (("_espectro_fft_win", CIAN), ("_constelacion_sink_win", None)):
        w = getattr(tb, nombre, None)
        if w is None:
            continue
        w.setStyleSheet(
            "QwtPlot { padding: 4px; font-size: 13px; } "
            "DisplayPlot { qproperty-axes_label_font_size: 12; "
            + (f"qproperty-line_color1: {color}; " if color else "") + "}")
        w.setMinimumSize(320, 260)
    tb.panel_ber.setMinimumSize(480, 240)
    return tb
