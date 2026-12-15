#!/usr/bin/env python3
# -*- coding: utf-8 -*-

#
# SPDX-License-Identifier: GPL-3.0
#
# GNU Radio Python Flow Graph
# Title: Analizador BPSK · CubeSat STRaND-1 (modelo de simulación)
# Author: Mayelin Stefania Aguilar Vasquez
# Description: Analizador de enlace BPSK en banda base (modelo comparativo inspirado en STRaND-1, no la forma de onda real: STRaND-1 transmite FSK 9600 AX.25). Espectro FFT (y medidas Welch) de la toma IQ, constelacion tras filtro adaptado y Symbol Sync, y BER medida frente a Eb/N0.
# GNU Radio version: 3.10.12.0

from PyQt5 import Qt
from gnuradio import qtgui
from PyQt5 import QtCore
from PyQt5.QtCore import QObject, pyqtSlot
from gnuradio import analog
from gnuradio import blocks
from gnuradio import channels
from gnuradio.filter import firdes
from gnuradio import digital
from gnuradio import filter
import analizador_bpsk_medidor_ber as medidor_ber  # embedded python block
import analizador_bpsk_sonda_simbolos as sonda_simbolos  # embedded python block
import analizador_bpsk_sonda_welch as sonda_welch  # embedded python block
import analizador_bpsk_telemetria as telemetria  # embedded python block
import numpy as np
import os
import sip
import sys
import threading
from gnuradio import gr
from gnuradio.filter import firdes
from gnuradio.fft import window
import sys
import signal
from argparse import ArgumentParser
from gnuradio.eng_arg import eng_float, intx
from gnuradio import eng_notation



def snipfcn_paneles(self):
    import paneles_analizador
    paneles_analizador.instalar(self)


def snippets_main_after_init(tb):
    snipfcn_paneles(tb)

class analizador_bpsk(gr.top_block, Qt.QWidget):

    def __init__(self, sps=8, semilla=2026, ebn0_inicial=10.0, velocidad_inicial=10.0, fuente_inicial=0):
        gr.top_block.__init__(self, "Analizador BPSK · CubeSat STRaND-1 (modelo de simulación)", catch_exceptions=True)
        Qt.QWidget.__init__(self)
        self.setWindowTitle("Analizador BPSK · CubeSat STRaND-1 (modelo de simulación)")
        qtgui.util.check_set_qss()
        try:
            self.setWindowIcon(Qt.QIcon.fromTheme('gnuradio-grc'))
        except BaseException as exc:
            print(f"Qt GUI: Could not set Icon: {str(exc)}", file=sys.stderr)
        self.top_scroll_layout = Qt.QVBoxLayout()
        self.setLayout(self.top_scroll_layout)
        self.top_scroll = Qt.QScrollArea()
        self.top_scroll.setFrameStyle(Qt.QFrame.NoFrame)
        self.top_scroll_layout.addWidget(self.top_scroll)
        self.top_scroll.setWidgetResizable(True)
        self.top_widget = Qt.QWidget()
        self.top_scroll.setWidget(self.top_widget)
        self.top_layout = Qt.QVBoxLayout(self.top_widget)
        self.top_grid_layout = Qt.QGridLayout()
        self.top_layout.addLayout(self.top_grid_layout)

        self.settings = Qt.QSettings("gnuradio/flowgraphs", "analizador_bpsk")

        try:
            geometry = self.settings.value("geometry")
            if geometry:
                self.restoreGeometry(geometry)
        except BaseException as exc:
            print(f"Qt GUI: Could not restore geometry: {str(exc)}", file=sys.stderr)
        self.flowgraph_started = threading.Event()

        ##################################################
        # Parameters
        ##################################################
        self.sps = sps
        self.semilla = semilla
        self.ebn0_inicial = ebn0_inicial
        self.velocidad_inicial = velocidad_inicial
        self.fuente_inicial = fuente_inicial

        ##################################################
        # Variables
        ##################################################
        self.tasa_bit = tasa_bit = 9600
        self.span = span = 11
        self.ebn0_db = ebn0_db = ebn0_inicial
        self.alfa = alfa = 0.35
        self.velocidad = velocidad = velocidad_inicial
        self.samp_rate = samp_rate = tasa_bit*sps
        self.rrc_taps = rrc_taps = (lambda h: (np.asarray(h) / np.sqrt(np.sum(np.square(h)))).tolist())(firdes.root_raised_cosine(1.0, sps, 1.0, alfa, span*sps + 1))
        self.retardo_fraccional = retardo_fraccional = 0.35
        self.retardo_entero = retardo_entero = 3
        self.noise_amp = noise_amp = 10.0**(-ebn0_db/20.0)
        self.ganancia_ted = ganancia_ted = 1.0
        self.fuente = fuente = fuente_inicial
        self.fft_ymin = fft_ymin = -70
        self.fft_ymax = fft_ymax = -10
        self.fft_tamano = fft_tamano = 1024
        self.epsilon_reloj = epsilon_reloj = 1.0
        self.constelacion = constelacion = digital.constellation_bpsk().base()
        self.bw_lazo = bw_lazo = 0.005

        ##################################################
        # Blocks
        ##################################################

        # Create the options list
        self._velocidad_options = [1.0, 10.0, 100.0, 100000.0]
        # Create the labels list
        self._velocidad_labels = ['1× (tiempo real)', '10×', '100×', 'máxima']
        # Create the combo box
        self._velocidad_tool_bar = Qt.QToolBar(self)
        self._velocidad_tool_bar.addWidget(Qt.QLabel("Velocidad" + ": "))
        self._velocidad_combo_box = Qt.QComboBox()
        self._velocidad_tool_bar.addWidget(self._velocidad_combo_box)
        for _label in self._velocidad_labels: self._velocidad_combo_box.addItem(_label)
        self._velocidad_callback = lambda i: Qt.QMetaObject.invokeMethod(self._velocidad_combo_box, "setCurrentIndex", Qt.Q_ARG("int", self._velocidad_options.index(i)))
        self._velocidad_callback(self.velocidad)
        self._velocidad_combo_box.currentIndexChanged.connect(
            lambda i: self.set_velocidad(self._velocidad_options[i]))
        # Create the radio buttons
        self.top_grid_layout.addWidget(self._velocidad_tool_bar, 0, 3, 1, 1)
        for r in range(0, 1):
            self.top_grid_layout.setRowStretch(r, 1)
        for c in range(3, 4):
            self.top_grid_layout.setColumnStretch(c, 1)
        # Create the options list
        self._fuente_options = [0, 1]
        # Create the labels list
        self._fuente_labels = ['PRBS', 'Telemetría']
        # Create the combo box
        self._fuente_tool_bar = Qt.QToolBar(self)
        self._fuente_tool_bar.addWidget(Qt.QLabel("Fuente" + ": "))
        self._fuente_combo_box = Qt.QComboBox()
        self._fuente_tool_bar.addWidget(self._fuente_combo_box)
        for _label in self._fuente_labels: self._fuente_combo_box.addItem(_label)
        self._fuente_callback = lambda i: Qt.QMetaObject.invokeMethod(self._fuente_combo_box, "setCurrentIndex", Qt.Q_ARG("int", self._fuente_options.index(i)))
        self._fuente_callback(self.fuente)
        self._fuente_combo_box.currentIndexChanged.connect(
            lambda i: self.set_fuente(self._fuente_options[i]))
        # Create the radio buttons
        self.top_grid_layout.addWidget(self._fuente_tool_bar, 0, 2, 1, 1)
        for r in range(0, 1):
            self.top_grid_layout.setRowStretch(r, 1)
        for c in range(2, 3):
            self.top_grid_layout.setColumnStretch(c, 1)
        self._ebn0_db_range = qtgui.Range(0.0, 12.0, 0.5, ebn0_inicial, 200)
        self._ebn0_db_win = qtgui.RangeWidget(self._ebn0_db_range, self.set_ebn0_db, "Eb/N0 (dB)", "counter_slider", float, QtCore.Qt.Horizontal)
        self.top_grid_layout.addWidget(self._ebn0_db_win, 0, 0, 1, 2)
        for r in range(0, 1):
            self.top_grid_layout.setRowStretch(r, 1)
        for c in range(0, 2):
            self.top_grid_layout.setColumnStretch(c, 1)
        self.throttle = blocks.throttle( gr.sizeof_char*1, (tasa_bit*velocidad), True, 0 if "auto" == "auto" else max( int(float(0.1) * (tasa_bit*velocidad)) if "auto" == "time" else int(0.1), 1) )
        self.telemetria = telemetria.blk(repetir=True)
        self.sonda_welch = sonda_welch.blk(n_muestras=32768, fs=samp_rate, nperseg=1024, solape=0.5)
        self.sonda_simbolos = sonda_simbolos.blk(n_simbolos=4096)
        self.sinc_simbolo = digital.symbol_sync_cc(
            digital.TED_GARDNER,
            sps,
            bw_lazo,
            1.0,
            ganancia_ted,
            1.5,
            1,
            constelacion,
            digital.IR_MMSE_8TAP,
            128,
            [])
        self.selector_fuente = blocks.selector(gr.sizeof_char*1,fuente,0)
        self.selector_fuente.set_enabled(True)
        self.ruido = analog.noise_source_c(analog.GR_GAUSSIAN, noise_amp, (semilla + 1))
        self.rrc_tx = filter.interp_fir_filter_ccf(sps, rrc_taps)
        self.rrc_tx.declare_sample_delay(0)
        self.rrc_rx = filter.fir_filter_ccf(1, rrc_taps)
        self.rrc_rx.declare_sample_delay(0)
        self.retardo_frac = filter.mmse_resampler_cc(retardo_fraccional, 1.0)
        self.retardo = blocks.delay(gr.sizeof_gr_complex*1, retardo_entero)
        self.prbs = analog.random_uniform_source_b(0, 2, semilla)
        self.medidor_ber = medidor_ber.blk(ebn0_db=ebn0_db, retardo_max=256, ventana_adq=4096, bloque=2048, descarte=131072, umbral_perdida=0.3)
        self.espectro_fft = qtgui.freq_sink_c(
            fft_tamano, #size
            window.WIN_HANN, #wintype
            0, #fc
            samp_rate, #bw
            "Espectro FFT · toma IQ", #name
            1,
            None # parent
        )
        self.espectro_fft.set_update_time(0.10)
        self.espectro_fft.set_y_axis(fft_ymin, fft_ymax)
        self.espectro_fft.set_y_label('Potencia', 'dB')
        self.espectro_fft.set_trigger_mode(qtgui.TRIG_MODE_FREE, 0.0, 0, "")
        self.espectro_fft.enable_autoscale(False)
        self.espectro_fft.enable_grid(True)
        self.espectro_fft.set_fft_average(0.1)
        self.espectro_fft.enable_axis_labels(True)
        self.espectro_fft.enable_control_panel(False)
        self.espectro_fft.set_fft_window_normalized(True)

        self.espectro_fft.disable_legend()


        labels = ["Toma IQ", '', '', '', '',
            '', '', '', '', '']
        widths = [1, 1, 1, 1, 1,
            1, 1, 1, 1, 1]
        colors = ["cyan", "red", "red", "red", "red",
            "red", "red", "red", "red", "red"]
        alphas = [1.0, 1.0, 1.0, 1.0, 1.0,
            1.0, 1.0, 1.0, 1.0, 1.0]

        for i in range(1):
            if len(labels[i]) == 0:
                self.espectro_fft.set_line_label(i, "Data {0}".format(i))
            else:
                self.espectro_fft.set_line_label(i, labels[i])
            self.espectro_fft.set_line_width(i, widths[i])
            self.espectro_fft.set_line_color(i, colors[i])
            self.espectro_fft.set_line_alpha(i, alphas[i])

        self._espectro_fft_win = sip.wrapinstance(self.espectro_fft.qwidget(), Qt.QWidget)
        self.top_grid_layout.addWidget(self._espectro_fft_win, 1, 0, 1, 2)
        for r in range(1, 2):
            self.top_grid_layout.setRowStretch(r, 1)
        for c in range(0, 2):
            self.top_grid_layout.setColumnStretch(c, 1)
        self.decisor = digital.constellation_decoder_cb(constelacion)
        self.constelacion_sink = qtgui.const_sink_c(
            1024, #size
            "Constelación BPSK", #name
            1, #number of inputs
            None # parent
        )
        self.constelacion_sink.set_update_time(0.10)
        self.constelacion_sink.set_y_axis((-1.5), 1.5)
        self.constelacion_sink.set_x_axis((-1.5), 1.5)
        self.constelacion_sink.set_trigger_mode(qtgui.TRIG_MODE_FREE, qtgui.TRIG_SLOPE_POS, 0.0, 0, "")
        self.constelacion_sink.enable_autoscale(False)
        self.constelacion_sink.enable_grid(True)
        self.constelacion_sink.enable_axis_labels(True)

        self.constelacion_sink.disable_legend()

        labels = ["Símbolos RX", '', '', '', '',
            '', '', '', '', '']
        widths = [1, 1, 1, 1, 1,
            1, 1, 1, 1, 1]
        colors = ["green", "red", "red", "red", "red",
            "red", "red", "red", "red", "red"]
        styles = [0, 0, 0, 0, 0,
            0, 0, 0, 0, 0]
        markers = [0, 0, 0, 0, 0,
            0, 0, 0, 0, 0]
        alphas = [0.8, 1.0, 1.0, 1.0, 1.0,
            1.0, 1.0, 1.0, 1.0, 1.0]

        for i in range(1):
            if len(labels[i]) == 0:
                self.constelacion_sink.set_line_label(i, "Data {0}".format(i))
            else:
                self.constelacion_sink.set_line_label(i, labels[i])
            self.constelacion_sink.set_line_width(i, widths[i])
            self.constelacion_sink.set_line_color(i, colors[i])
            self.constelacion_sink.set_line_style(i, styles[i])
            self.constelacion_sink.set_line_marker(i, markers[i])
            self.constelacion_sink.set_line_alpha(i, alphas[i])

        self._constelacion_sink_win = sip.wrapinstance(self.constelacion_sink.qwidget(), Qt.QWidget)
        self.top_grid_layout.addWidget(self._constelacion_sink_win, 1, 2, 1, 2)
        for r in range(1, 2):
            self.top_grid_layout.setRowStretch(r, 1)
        for c in range(2, 4):
            self.top_grid_layout.setColumnStretch(c, 1)
        self.canal = channels.channel_model(
            noise_voltage=0.0,
            frequency_offset=0.0,
            epsilon=epsilon_reloj,
            taps=[1.0],
            noise_seed=semilla,
            block_tags=False)
        self.bpsk_map = digital.chunks_to_symbols_bc([-1.0+0j, 1.0+0j], 1)
        self.awgn = blocks.add_vcc(1)


        ##################################################
        # Connections
        ##################################################
        self.connect((self.awgn, 0), (self.espectro_fft, 0))
        self.connect((self.awgn, 0), (self.rrc_rx, 0))
        self.connect((self.awgn, 0), (self.sonda_welch, 0))
        self.connect((self.bpsk_map, 0), (self.rrc_tx, 0))
        self.connect((self.canal, 0), (self.retardo, 0))
        self.connect((self.decisor, 0), (self.medidor_ber, 1))
        self.connect((self.prbs, 0), (self.selector_fuente, 0))
        self.connect((self.retardo, 0), (self.retardo_frac, 0))
        self.connect((self.retardo_frac, 0), (self.awgn, 0))
        self.connect((self.rrc_rx, 0), (self.sinc_simbolo, 0))
        self.connect((self.rrc_tx, 0), (self.canal, 0))
        self.connect((self.ruido, 0), (self.awgn, 1))
        self.connect((self.selector_fuente, 0), (self.throttle, 0))
        self.connect((self.sinc_simbolo, 0), (self.constelacion_sink, 0))
        self.connect((self.sinc_simbolo, 0), (self.decisor, 0))
        self.connect((self.sinc_simbolo, 0), (self.sonda_simbolos, 0))
        self.connect((self.telemetria, 0), (self.selector_fuente, 1))
        self.connect((self.throttle, 0), (self.bpsk_map, 0))
        self.connect((self.throttle, 0), (self.medidor_ber, 0))


    def closeEvent(self, event):
        self.settings = Qt.QSettings("gnuradio/flowgraphs", "analizador_bpsk")
        self.settings.setValue("geometry", self.saveGeometry())
        self.stop()
        self.wait()

        event.accept()

    def setStyleSheetFromFile(self, filename):
        try:
            if not os.path.exists(filename):
                filename = os.path.join(
                    gr.prefix(), "share", "gnuradio", "themes", filename)
            with open(filename) as ss:
                self.setStyleSheet(ss.read())
        except Exception as e:
            self.logger.error(f"setting stylesheet: {str(e)}")

    def get_sps(self):
        return self.sps

    def set_sps(self, sps):
        self.sps = sps
        self.set_samp_rate(self.tasa_bit*self.sps)
        self.set_rrc_taps((lambda h: (np.asarray(h) / np.sqrt(np.sum(np.square(h)))).tolist())(firdes.root_raised_cosine(1.0, self.sps, 1.0, self.alfa, self.span*self.sps + 1)))
        self.sinc_simbolo.set_sps(self.sps)

    def get_semilla(self):
        return self.semilla

    def set_semilla(self, semilla):
        self.semilla = semilla

    def get_ebn0_inicial(self):
        return self.ebn0_inicial

    def set_ebn0_inicial(self, ebn0_inicial):
        self.ebn0_inicial = ebn0_inicial
        self.set_ebn0_db(self.ebn0_inicial)

    def get_velocidad_inicial(self):
        return self.velocidad_inicial

    def set_velocidad_inicial(self, velocidad_inicial):
        self.velocidad_inicial = velocidad_inicial
        self.set_velocidad(self.velocidad_inicial)

    def get_fuente_inicial(self):
        return self.fuente_inicial

    def set_fuente_inicial(self, fuente_inicial):
        self.fuente_inicial = fuente_inicial
        self.set_fuente(self.fuente_inicial)

    def get_tasa_bit(self):
        return self.tasa_bit

    def set_tasa_bit(self, tasa_bit):
        self.tasa_bit = tasa_bit
        self.set_samp_rate(self.tasa_bit*self.sps)
        self.throttle.set_sample_rate((self.tasa_bit*self.velocidad))

    def get_span(self):
        return self.span

    def set_span(self, span):
        self.span = span
        self.set_rrc_taps((lambda h: (np.asarray(h) / np.sqrt(np.sum(np.square(h)))).tolist())(firdes.root_raised_cosine(1.0, self.sps, 1.0, self.alfa, self.span*self.sps + 1)))

    def get_ebn0_db(self):
        return self.ebn0_db

    def set_ebn0_db(self, ebn0_db):
        self.ebn0_db = ebn0_db
        self.set_noise_amp(10.0**(-self.ebn0_db/20.0))
        self.medidor_ber.ebn0_db = self.ebn0_db

    def get_alfa(self):
        return self.alfa

    def set_alfa(self, alfa):
        self.alfa = alfa
        self.set_rrc_taps((lambda h: (np.asarray(h) / np.sqrt(np.sum(np.square(h)))).tolist())(firdes.root_raised_cosine(1.0, self.sps, 1.0, self.alfa, self.span*self.sps + 1)))

    def get_velocidad(self):
        return self.velocidad

    def set_velocidad(self, velocidad):
        self.velocidad = velocidad
        self._velocidad_callback(self.velocidad)
        self.throttle.set_sample_rate((self.tasa_bit*self.velocidad))

    def get_samp_rate(self):
        return self.samp_rate

    def set_samp_rate(self, samp_rate):
        self.samp_rate = samp_rate
        self.sonda_welch.fs = self.samp_rate
        self.espectro_fft.set_frequency_range(0, self.samp_rate)

    def get_rrc_taps(self):
        return self.rrc_taps

    def set_rrc_taps(self, rrc_taps):
        self.rrc_taps = rrc_taps
        self.rrc_tx.set_taps(self.rrc_taps)
        self.rrc_rx.set_taps(self.rrc_taps)

    def get_retardo_fraccional(self):
        return self.retardo_fraccional

    def set_retardo_fraccional(self, retardo_fraccional):
        self.retardo_fraccional = retardo_fraccional

    def get_retardo_entero(self):
        return self.retardo_entero

    def set_retardo_entero(self, retardo_entero):
        self.retardo_entero = retardo_entero
        self.retardo.set_dly(int(self.retardo_entero))

    def get_noise_amp(self):
        return self.noise_amp

    def set_noise_amp(self, noise_amp):
        self.noise_amp = noise_amp
        self.ruido.set_amplitude(self.noise_amp)

    def get_ganancia_ted(self):
        return self.ganancia_ted

    def set_ganancia_ted(self, ganancia_ted):
        self.ganancia_ted = ganancia_ted
        self.sinc_simbolo.set_ted_gain(self.ganancia_ted)

    def get_fuente(self):
        return self.fuente

    def set_fuente(self, fuente):
        self.fuente = fuente
        self._fuente_callback(self.fuente)
        self.selector_fuente.set_input_index(self.fuente)

    def get_fft_ymin(self):
        return self.fft_ymin

    def set_fft_ymin(self, fft_ymin):
        self.fft_ymin = fft_ymin
        self.espectro_fft.set_y_axis(self.fft_ymin, self.fft_ymax)

    def get_fft_ymax(self):
        return self.fft_ymax

    def set_fft_ymax(self, fft_ymax):
        self.fft_ymax = fft_ymax
        self.espectro_fft.set_y_axis(self.fft_ymin, self.fft_ymax)

    def get_fft_tamano(self):
        return self.fft_tamano

    def set_fft_tamano(self, fft_tamano):
        self.fft_tamano = fft_tamano

    def get_epsilon_reloj(self):
        return self.epsilon_reloj

    def set_epsilon_reloj(self, epsilon_reloj):
        self.epsilon_reloj = epsilon_reloj
        self.canal.set_timing_offset(self.epsilon_reloj)

    def get_constelacion(self):
        return self.constelacion

    def set_constelacion(self, constelacion):
        self.constelacion = constelacion
        self.decisor.set_constellation(self.constelacion)

    def get_bw_lazo(self):
        return self.bw_lazo

    def set_bw_lazo(self, bw_lazo):
        self.bw_lazo = bw_lazo
        self.sinc_simbolo.set_loop_bandwidth(self.bw_lazo)



def argument_parser():
    description = 'Analizador de enlace BPSK en banda base (modelo comparativo inspirado en STRaND-1, no la forma de onda real: STRaND-1 transmite FSK 9600 AX.25). Espectro FFT (y medidas Welch) de la toma IQ, constelacion tras filtro adaptado y Symbol Sync, y BER medida frente a Eb/N0.'
    parser = ArgumentParser(description=description)
    parser.add_argument(
        "--sps", dest="sps", type=intx, default=8,
        help="Set Muestras por simbolo (supuesto) [default=%(default)r]")
    parser.add_argument(
        "--semilla", dest="semilla", type=intx, default=2026,
        help="Set Semilla (PRBS y ruido) [default=%(default)r]")
    parser.add_argument(
        "--ebn0-inicial", dest="ebn0_inicial", type=eng_float, default=eng_notation.num_to_str(float(10.0)),
        help="Set Eb/N0 inicial (dB) [default=%(default)r]")
    parser.add_argument(
        "--velocidad-inicial", dest="velocidad_inicial", type=eng_float, default=eng_notation.num_to_str(float(10.0)),
        help="Set Velocidad inicial (x tiempo real) [default=%(default)r]")
    parser.add_argument(
        "--fuente-inicial", dest="fuente_inicial", type=intx, default=0,
        help="Set Fuente inicial (0=PRBS, 1=telemetria) [default=%(default)r]")
    return parser


def main(top_block_cls=analizador_bpsk, options=None):
    if options is None:
        options = argument_parser().parse_args()

    qapp = Qt.QApplication(sys.argv)

    tb = top_block_cls(sps=options.sps, semilla=options.semilla, ebn0_inicial=options.ebn0_inicial, velocidad_inicial=options.velocidad_inicial, fuente_inicial=options.fuente_inicial)
    snippets_main_after_init(tb)
    tb.start()
    tb.flowgraph_started.set()

    tb.setStyleSheetFromFile("/usr/share/gnuradio/themes/dark.qss")
    tb.show()

    def sig_handler(sig=None, frame=None):
        tb.stop()
        tb.wait()

        Qt.QApplication.quit()

    signal.signal(signal.SIGINT, sig_handler)
    signal.signal(signal.SIGTERM, sig_handler)

    timer = Qt.QTimer()
    timer.start(500)
    timer.timeout.connect(lambda: None)

    qapp.exec_()

if __name__ == '__main__':
    main()
