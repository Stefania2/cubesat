#!/usr/bin/env python3
# -*- coding: utf-8 -*-

#
# SPDX-License-Identifier: GPL-3.0
#
# GNU Radio Python Flow Graph
# Title: Comparación BPSK frente a FSK · 9600 bit/s (modelo de simulación)
# Author: Mayelin Stefania Aguilar Vasquez
# Description: Comparacion BPSK coherente frente a FSK binaria no coherente a 9600 bit/s con los mismos bits y la misma Eb/N0 (modelo en banda base; STRaND-1 transmite FSK 9600 AX.25, pero su desviacion no esta documentada). Espectro transmitido y BER medida frente a Eb/N0.
# GNU Radio version: 3.10.12.0

from PyQt5 import Qt
from gnuradio import qtgui
from PyQt5 import QtCore
from PyQt5.QtCore import QObject, pyqtSlot
from gnuradio import analog
from gnuradio import blocks
from gnuradio import digital
from gnuradio import filter
from gnuradio.filter import firdes
import comparacion_bpsk_fsk_medidor_bpsk as medidor_bpsk  # embedded python block
import comparacion_bpsk_fsk_medidor_fsk as medidor_fsk  # embedded python block
import comparacion_bpsk_fsk_sonda_bpsk as sonda_bpsk  # embedded python block
import comparacion_bpsk_fsk_sonda_fsk as sonda_fsk  # embedded python block
import math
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
    import paneles_comparacion
    paneles_comparacion.instalar(self)


def snippets_main_after_init(tb):
    snipfcn_paneles(tb)

class comparacion_bpsk_fsk(gr.top_block, Qt.QWidget):

    def __init__(self, sps=8, semilla=2026, ebn0_inicial=8.0, velocidad_inicial=10.0):
        gr.top_block.__init__(self, "Comparación BPSK frente a FSK · 9600 bit/s (modelo de simulación)", catch_exceptions=True)
        Qt.QWidget.__init__(self)
        self.setWindowTitle("Comparación BPSK frente a FSK · 9600 bit/s (modelo de simulación)")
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

        self.settings = Qt.QSettings("gnuradio/flowgraphs", "comparacion_bpsk_fsk")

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

        ##################################################
        # Variables
        ##################################################
        self.tasa_bit = tasa_bit = 9600
        self.span = span = 11
        self.indice_fsk = indice_fsk = 1.0
        self.ebn0_db = ebn0_db = ebn0_inicial
        self.alfa = alfa = 0.35
        self.velocidad = velocidad = velocidad_inicial
        self.samp_rate = samp_rate = tasa_bit*sps
        self.rrc_taps = rrc_taps = (lambda h: (np.asarray(h) / np.sqrt(np.sum(np.square(h)))).tolist())(firdes.root_raised_cosine(1.0, sps, 1.0, alfa, span*sps + 1))
        self.noise_amp = noise_amp = 10.0**(-ebn0_db/20.0)
        self.desviacion_fsk = desviacion_fsk = indice_fsk*tasa_bit/2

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
        self.top_grid_layout.addWidget(self._velocidad_tool_bar, 0, 2, 1, 2)
        for r in range(0, 1):
            self.top_grid_layout.setRowStretch(r, 1)
        for c in range(2, 4):
            self.top_grid_layout.setColumnStretch(c, 1)
        self._ebn0_db_range = qtgui.Range(0.0, 12.0, 0.5, ebn0_inicial, 200)
        self._ebn0_db_win = qtgui.RangeWidget(self._ebn0_db_range, self.set_ebn0_db, "Eb/N0 (dB)", "counter_slider", float, QtCore.Qt.Horizontal)
        self.top_grid_layout.addWidget(self._ebn0_db_win, 0, 0, 1, 2)
        for r in range(0, 1):
            self.top_grid_layout.setRowStretch(r, 1)
        for c in range(0, 2):
            self.top_grid_layout.setColumnStretch(c, 1)
        self.throttle = blocks.throttle( gr.sizeof_char*1, (tasa_bit*velocidad), True, 0 if "auto" == "auto" else max( int(float(0.1) * (tasa_bit*velocidad)) if "auto" == "time" else int(0.1), 1) )
        self.sonda_fsk = sonda_fsk.blk(n_muestras=32768, fs=samp_rate, nperseg=1024, solape=0.5)
        self.sonda_bpsk = sonda_bpsk.blk(n_muestras=32768, fs=samp_rate, nperseg=1024, solape=0.5)
        self.ruido_fsk = analog.noise_source_c(analog.GR_GAUSSIAN, noise_amp, (semilla + 2))
        self.ruido_bpsk = analog.noise_source_c(analog.GR_GAUSSIAN, noise_amp, (semilla + 1))
        self.prbs = analog.random_uniform_source_b(0, 2, semilla)
        self.medidor_fsk = medidor_fsk.blk(ebn0_db=ebn0_db, retardo_max=256, ventana_adq=4096, bloque=2048, descarte=131072, umbral_perdida=0.42)
        self.medidor_bpsk = medidor_bpsk.blk(ebn0_db=ebn0_db, retardo_max=256, ventana_adq=4096, bloque=2048, descarte=131072, umbral_perdida=0.3)
        self.fsk_vco = analog.frequency_modulator_fc((2*math.pi*desviacion_fsk/samp_rate))
        self.fsk_tx = blocks.multiply_const_cc(1/math.sqrt(sps))
        self.fsk_resta = blocks.sub_ff(1)
        self.fsk_nrz = blocks.repeat(gr.sizeof_float*1, sps)
        self.fsk_mezcla_1 = blocks.rotator_cc((-2*math.pi*desviacion_fsk/samp_rate), False)
        self.fsk_mezcla_0 = blocks.rotator_cc((2*math.pi*desviacion_fsk/samp_rate), False)
        self.fsk_map = digital.chunks_to_symbols_bf([-1.0, 1.0], 1)
        self.fsk_integra_1 = blocks.integrate_cc(sps, 1)
        self.fsk_integra_0 = blocks.integrate_cc(sps, 1)
        self.fsk_energia_1 = blocks.complex_to_mag_squared(1)
        self.fsk_energia_0 = blocks.complex_to_mag_squared(1)
        self.fsk_decision = digital.binary_slicer_fb()
        self.espectro = qtgui.freq_sink_c(
            1024, #size
            window.WIN_HANN, #wintype
            0, #fc
            samp_rate, #bw
            "Espectro TX", #name
            2,
            None # parent
        )
        self.espectro.set_update_time(0.10)
        self.espectro.set_y_axis((-80), (-10))
        self.espectro.set_y_label('Potencia', 'dB')
        self.espectro.set_trigger_mode(qtgui.TRIG_MODE_FREE, 0.0, 0, "")
        self.espectro.enable_autoscale(False)
        self.espectro.enable_grid(True)
        self.espectro.set_fft_average(0.1)
        self.espectro.enable_axis_labels(True)
        self.espectro.enable_control_panel(False)
        self.espectro.set_fft_window_normalized(True)



        labels = ["BPSK", "FSK", '', '', '',
            '', '', '', '', '']
        widths = [1, 1, 1, 1, 1,
            1, 1, 1, 1, 1]
        colors = ["cyan", "magenta", "red", "red", "red",
            "red", "red", "red", "red", "red"]
        alphas = [1.0, 1.0, 1.0, 1.0, 1.0,
            1.0, 1.0, 1.0, 1.0, 1.0]

        for i in range(2):
            if len(labels[i]) == 0:
                self.espectro.set_line_label(i, "Data {0}".format(i))
            else:
                self.espectro.set_line_label(i, labels[i])
            self.espectro.set_line_width(i, widths[i])
            self.espectro.set_line_color(i, colors[i])
            self.espectro.set_line_alpha(i, alphas[i])

        self._espectro_win = sip.wrapinstance(self.espectro.qwidget(), Qt.QWidget)
        self.top_grid_layout.addWidget(self._espectro_win, 1, 0, 1, 2)
        for r in range(1, 2):
            self.top_grid_layout.setRowStretch(r, 1)
        for c in range(0, 2):
            self.top_grid_layout.setColumnStretch(c, 1)
        self.bpsk_tx = filter.interp_fir_filter_ccf(sps, rrc_taps)
        self.bpsk_tx.declare_sample_delay(0)
        self.bpsk_rx = filter.fir_filter_ccf(1, rrc_taps)
        self.bpsk_rx.declare_sample_delay(0)
        self.bpsk_real = blocks.complex_to_real(1)
        self.bpsk_muestreo = blocks.keep_one_in_n(gr.sizeof_gr_complex*1, sps)
        self.bpsk_map = digital.chunks_to_symbols_bc([-1.0+0j, 1.0+0j], 1)
        self.bpsk_decision = digital.binary_slicer_fb()
        self.bpsk_alinear = blocks.delay(gr.sizeof_gr_complex*1, (sps - 1))
        self.awgn_fsk = blocks.add_vcc(1)
        self.awgn_bpsk = blocks.add_vcc(1)


        ##################################################
        # Connections
        ##################################################
        self.connect((self.awgn_bpsk, 0), (self.bpsk_rx, 0))
        self.connect((self.awgn_fsk, 0), (self.fsk_mezcla_0, 0))
        self.connect((self.awgn_fsk, 0), (self.fsk_mezcla_1, 0))
        self.connect((self.bpsk_alinear, 0), (self.bpsk_muestreo, 0))
        self.connect((self.bpsk_decision, 0), (self.medidor_bpsk, 1))
        self.connect((self.bpsk_map, 0), (self.bpsk_tx, 0))
        self.connect((self.bpsk_muestreo, 0), (self.bpsk_real, 0))
        self.connect((self.bpsk_real, 0), (self.bpsk_decision, 0))
        self.connect((self.bpsk_rx, 0), (self.bpsk_alinear, 0))
        self.connect((self.bpsk_tx, 0), (self.awgn_bpsk, 0))
        self.connect((self.bpsk_tx, 0), (self.espectro, 0))
        self.connect((self.bpsk_tx, 0), (self.sonda_bpsk, 0))
        self.connect((self.fsk_decision, 0), (self.medidor_fsk, 1))
        self.connect((self.fsk_energia_0, 0), (self.fsk_resta, 1))
        self.connect((self.fsk_energia_1, 0), (self.fsk_resta, 0))
        self.connect((self.fsk_integra_0, 0), (self.fsk_energia_0, 0))
        self.connect((self.fsk_integra_1, 0), (self.fsk_energia_1, 0))
        self.connect((self.fsk_map, 0), (self.fsk_nrz, 0))
        self.connect((self.fsk_mezcla_0, 0), (self.fsk_integra_0, 0))
        self.connect((self.fsk_mezcla_1, 0), (self.fsk_integra_1, 0))
        self.connect((self.fsk_nrz, 0), (self.fsk_vco, 0))
        self.connect((self.fsk_resta, 0), (self.fsk_decision, 0))
        self.connect((self.fsk_tx, 0), (self.awgn_fsk, 0))
        self.connect((self.fsk_tx, 0), (self.espectro, 1))
        self.connect((self.fsk_tx, 0), (self.sonda_fsk, 0))
        self.connect((self.fsk_vco, 0), (self.fsk_tx, 0))
        self.connect((self.prbs, 0), (self.throttle, 0))
        self.connect((self.ruido_bpsk, 0), (self.awgn_bpsk, 1))
        self.connect((self.ruido_fsk, 0), (self.awgn_fsk, 1))
        self.connect((self.throttle, 0), (self.bpsk_map, 0))
        self.connect((self.throttle, 0), (self.fsk_map, 0))
        self.connect((self.throttle, 0), (self.medidor_bpsk, 0))
        self.connect((self.throttle, 0), (self.medidor_fsk, 0))


    def closeEvent(self, event):
        self.settings = Qt.QSettings("gnuradio/flowgraphs", "comparacion_bpsk_fsk")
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
        self.bpsk_alinear.set_dly(int((self.sps - 1)))
        self.bpsk_muestreo.set_n(self.sps)
        self.fsk_nrz.set_interpolation(self.sps)
        self.fsk_tx.set_k(1/math.sqrt(self.sps))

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

    def get_tasa_bit(self):
        return self.tasa_bit

    def set_tasa_bit(self, tasa_bit):
        self.tasa_bit = tasa_bit
        self.set_samp_rate(self.tasa_bit*self.sps)
        self.set_desviacion_fsk(self.indice_fsk*self.tasa_bit/2)
        self.throttle.set_sample_rate((self.tasa_bit*self.velocidad))

    def get_span(self):
        return self.span

    def set_span(self, span):
        self.span = span
        self.set_rrc_taps((lambda h: (np.asarray(h) / np.sqrt(np.sum(np.square(h)))).tolist())(firdes.root_raised_cosine(1.0, self.sps, 1.0, self.alfa, self.span*self.sps + 1)))

    def get_indice_fsk(self):
        return self.indice_fsk

    def set_indice_fsk(self, indice_fsk):
        self.indice_fsk = indice_fsk
        self.set_desviacion_fsk(self.indice_fsk*self.tasa_bit/2)

    def get_ebn0_db(self):
        return self.ebn0_db

    def set_ebn0_db(self, ebn0_db):
        self.ebn0_db = ebn0_db
        self.set_noise_amp(10.0**(-self.ebn0_db/20.0))
        self.medidor_bpsk.ebn0_db = self.ebn0_db
        self.medidor_fsk.ebn0_db = self.ebn0_db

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
        self.fsk_vco.set_sensitivity((2*math.pi*self.desviacion_fsk/self.samp_rate))
        self.fsk_mezcla_1.set_phase_inc((-2*math.pi*self.desviacion_fsk/self.samp_rate))
        self.fsk_mezcla_0.set_phase_inc((2*math.pi*self.desviacion_fsk/self.samp_rate))
        self.espectro.set_frequency_range(0, self.samp_rate)
        self.sonda_bpsk.fs = self.samp_rate
        self.sonda_fsk.fs = self.samp_rate

    def get_rrc_taps(self):
        return self.rrc_taps

    def set_rrc_taps(self, rrc_taps):
        self.rrc_taps = rrc_taps
        self.bpsk_tx.set_taps(self.rrc_taps)
        self.bpsk_rx.set_taps(self.rrc_taps)

    def get_noise_amp(self):
        return self.noise_amp

    def set_noise_amp(self, noise_amp):
        self.noise_amp = noise_amp
        self.ruido_bpsk.set_amplitude(self.noise_amp)
        self.ruido_fsk.set_amplitude(self.noise_amp)

    def get_desviacion_fsk(self):
        return self.desviacion_fsk

    def set_desviacion_fsk(self, desviacion_fsk):
        self.desviacion_fsk = desviacion_fsk
        self.fsk_vco.set_sensitivity((2*math.pi*self.desviacion_fsk/self.samp_rate))
        self.fsk_mezcla_1.set_phase_inc((-2*math.pi*self.desviacion_fsk/self.samp_rate))
        self.fsk_mezcla_0.set_phase_inc((2*math.pi*self.desviacion_fsk/self.samp_rate))



def argument_parser():
    description = 'Comparacion BPSK coherente frente a FSK binaria no coherente a 9600 bit/s con los mismos bits y la misma Eb/N0 (modelo en banda base; STRaND-1 transmite FSK 9600 AX.25, pero su desviacion no esta documentada). Espectro transmitido y BER medida frente a Eb/N0.'
    parser = ArgumentParser(description=description)
    parser.add_argument(
        "--sps", dest="sps", type=intx, default=8,
        help="Set Muestras por simbolo (supuesto) [default=%(default)r]")
    parser.add_argument(
        "--semilla", dest="semilla", type=intx, default=2026,
        help="Set Semilla (PRBS y ruido) [default=%(default)r]")
    parser.add_argument(
        "--ebn0-inicial", dest="ebn0_inicial", type=eng_float, default=eng_notation.num_to_str(float(8.0)),
        help="Set Eb/N0 inicial (dB) [default=%(default)r]")
    parser.add_argument(
        "--velocidad-inicial", dest="velocidad_inicial", type=eng_float, default=eng_notation.num_to_str(float(10.0)),
        help="Set Velocidad inicial (x tiempo real) [default=%(default)r]")
    return parser


def main(top_block_cls=comparacion_bpsk_fsk, options=None):
    if options is None:
        options = argument_parser().parse_args()

    qapp = Qt.QApplication(sys.argv)

    tb = top_block_cls(sps=options.sps, semilla=options.semilla, ebn0_inicial=options.ebn0_inicial, velocidad_inicial=options.velocidad_inicial)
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
