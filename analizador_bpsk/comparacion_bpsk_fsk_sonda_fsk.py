"""Sonda IQ con densidad espectral de potencia por el método de Welch.

Sumidero complejo: guarda en un búfer circular las últimas ``n_muestras``
muestras IQ que salen del canal (señal + ruido) y, cuando la interfaz lo pide,
calcula la PSD de Welch sobre esa instantánea: segmentos de ``nperseg``
muestras con ventana de Hann, solape ``solape`` y promedio de los periodogramas.

No dibuja nada ni inventa valores: el panel lee ``psd_welch()``.
"""

import threading

import numpy as np
from gnuradio import gr


def psd_welch(x, fs, nperseg=1024, solape=0.5):
    """PSD bilateral de Welch (ventana Hann), escala de densidad [unidad²/Hz].

    Equivale a ``scipy.signal.welch(x, fs, window='hann', nperseg=nperseg,
    noverlap=int(nperseg*solape), detrend=False, return_onesided=False,
    scaling='density')`` con las frecuencias ya centradas en 0 (fftshift).
    """
    x = np.asarray(x, dtype=np.complex128)
    nperseg = int(min(nperseg, x.size))
    paso = max(1, nperseg - int(nperseg * solape))
    n_seg = 1 + (x.size - nperseg) // paso
    # Hann «periódica», la misma que usa scipy.signal.get_window('hann', n)
    w = 0.5 - 0.5 * np.cos(2.0 * np.pi * np.arange(nperseg) / nperseg)
    idx = np.arange(nperseg)[None, :] + paso * np.arange(n_seg)[:, None]
    espectros = np.fft.fft(x[idx] * w[None, :], axis=1)
    psd = np.mean(np.abs(espectros) ** 2, axis=0) / (fs * np.sum(w * w))
    f = np.fft.fftfreq(nperseg, d=1.0 / fs)
    return np.fft.fftshift(f), np.fft.fftshift(psd), n_seg


class blk(gr.sync_block):
    """Sonda IQ (Welch): búfer circular de la toma IQ del canal."""

    def __init__(self, n_muestras=32768, fs=76800.0, nperseg=1024, solape=0.5):
        gr.sync_block.__init__(self, name="Sonda IQ (Welch)",
                               in_sig=[np.complex64], out_sig=None)
        self.n_muestras = int(n_muestras)
        self.fs = float(fs)
        self.nperseg = int(nperseg)
        self.solape = float(solape)
        self._buf = np.zeros(self.n_muestras, dtype=np.complex64)
        self._pos = 0
        self._llenas = 0
        self._total = 0
        self._cerrojo = threading.Lock()

    def work(self, input_items, output_items):
        x = input_items[0]
        n = len(x)
        with self._cerrojo:
            if n >= self.n_muestras:
                self._buf[:] = x[-self.n_muestras:]
                self._pos = 0
            else:
                fin = self._pos + n
                if fin <= self.n_muestras:
                    self._buf[self._pos:fin] = x
                else:
                    corte = self.n_muestras - self._pos
                    self._buf[self._pos:] = x[:corte]
                    self._buf[:n - corte] = x[corte:]
                self._pos = fin % self.n_muestras
            self._llenas = min(self.n_muestras, self._llenas + n)
            self._total += n
        return n

    def instantanea(self):
        """Copia ordenada (más antigua → más reciente) de las muestras guardadas."""
        with self._cerrojo:
            if self._llenas < self.n_muestras:
                return self._buf[:self._llenas].copy(), self._total
            return np.concatenate((self._buf[self._pos:], self._buf[:self._pos])), self._total

    def psd_welch(self):
        """(f_Hz, psd, n_segmentos, muestras_totales) o None si aún no hay datos."""
        x, total = self.instantanea()
        if x.size < self.nperseg:
            return None
        f, psd, n_seg = psd_welch(x, self.fs, self.nperseg, self.solape)
        return f, psd, n_seg, total
