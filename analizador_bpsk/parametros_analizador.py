"""Parámetros del analizador BPSK (GNU Radio) — STRaND-1.

Archivo de configuración único del flujograma ``analizador_bpsk.grc``: el
``.grc`` lo importa (bloque *Import*: ``import parametros_analizador as cfg``)
y lee de aquí cada valor; los scripts auxiliares y las pruebas hacen lo mismo.

Procedencia
-----------
Igual que ``parametros_enlace.py`` en la raíz del repositorio, cada parámetro
declara de dónde sale. Solo la **tasa de bit** (9600 bit/s) está documentada
para STRaND-1. Todo lo demás es una **elección del modelo de simulación**:

* La modulación documentada del enlace descendente de STRaND-1 es **FSK 9600,
  AX.25/HDLC, NRZI** (AMSAT-UK, SatNOGS DB). La BPSK coherente de este
  analizador es un *modelo comparativo de banda base*, no la forma de onda del
  satélite, y nada de lo que muestra es una captura de una transmisión real.
* El canal AWGN, el filtro RRC (α = 0.35), el sobremuestreo y los lazos de
  sincronización son supuestos de diseño del modelo.

Normalización (por qué Eb/N0 se traduce así en ruido)
------------------------------------------------------
Los coeficientes RRC se normalizan a **energía unitaria** (Σh² = 1). Con
símbolos ±1, cada símbolo transmitido tiene energía Es = Σ|x|² = 1 y, al ser
BPSK (1 bit/símbolo), Eb = Es = 1. El bloque *Noise Source* (gaussiano,
complejo) de amplitud ``a`` añade ruido de varianza total ``a²`` por muestra
(comprobado en ``tests/test_analizador_bpsk.py``), que en estas unidades es la
densidad N0. Por tanto::

    a = sqrt(N0) = sqrt(Eb / (Eb/N0)) = 10 ** (-EbN0_dB / 20)

independiente del sobremuestreo, porque Eb ya se mide sumando las ``sps``
muestras del símbolo. El filtro adaptado (también de energía unitaria) deja la
cascada TX·RX con pico 1, así que los símbolos recuperados caen en ±1 y el ruido
en cada componente tiene varianza N0/2: BER = Q(sqrt(2·Eb/N0)).

En potencia por muestra, SNR_muestra = Eb/N0 − 10·log10(sps). En el espectro,
en la parte plana de la banda del RRC (pulso de energía unitaria) la densidad
de la señal vale Es (= Eb) y la del ruido N0, así que **la banda se eleva
10·log10(1 + Eb/N0) dB sobre el piso**: a 10 dB, unos 10.4 dB.

El ``.grc`` y este archivo
--------------------------
GNU Radio Companion evalúa los ``import`` del flujograma en su propio proceso,
sin la carpeta del ``.grc`` en ``sys.path``, así que el ``.grc`` no puede leer
este módulo al editarse. Por eso los valores están también como bloques
*Parameter*/*Variable* del ``.grc`` (editables en GRC y como argumentos de línea
de órdenes del ``.py`` generado) y ``tests/test_analizador_bpsk.py`` exige que
coincidan con los de aquí. Cambie un valor en los dos sitios.

Ruido: *Noise Source* + *Add*, no el ruido del *Channel Model*
-------------------------------------------------------------
El *Channel Model* de GNU Radio genera su ruido con ``fastnoise_source``, que
sortea muestras de una reserva fija. Midiendo 4·10⁶ bits a 8 dB con cinco
semillas, su BER/teoría varió entre 0.91 y 1.19 (χ² ≈ 49 con 4 g.l., muy por
encima de la dispersión de Poisson), mientras que con *Noise Source*
(gaussiano, sin reserva) quedó entre 0.99 y 1.02. El canal AWGN es por eso
*Noise Source* + *Add*; el *Channel Model* sigue en la cadena con ruido 0 para
la deriva de reloj (``epsilon``), el desvío de frecuencia y el multitrayecto,
todos neutros por defecto.
"""

from __future__ import annotations

import csv
import math
from dataclasses import dataclass
from pathlib import Path

import numpy as np

DOCUMENTADO = "documentado"
SUPUESTO = "supuesto del modelo"

RAIZ_REPO = Path(__file__).resolve().parent.parent
CSV_TELEMETRIA = RAIZ_REPO / "frames_STRAND1.csv"
BITS_TELEMETRIA = RAIZ_REPO / "frames_STRAND1_bits.bin"   # copia regenerable, opcional
N_BITS_TELEMETRIA = 18_776                                 # 100 tramas → 2347 bytes


@dataclass(frozen=True)
class Parametro:
    valor: float
    unidad: str
    procedencia: str
    fuente: str


PARAMETROS: dict[str, Parametro] = {
    "tasa_bit": Parametro(9600.0, "bit/s", DOCUMENTADO,
        "AMSAT-UK y SatNOGS DB (transmisor «UHF 9k6 FSK TLM» de NORAD 39090)"),
    "sps": Parametro(8, "muestras/símbolo", SUPUESTO,
        "sobremuestreo del modelo; el mismo de cadena_strand1_awgn.grc (76.8 kmuestras/s)"),
    "alfa_rrc": Parametro(0.35, "—", SUPUESTO, "roll-off del modelo avanzado del proyecto"),
    "span_rrc": Parametro(11, "símbolos", SUPUESTO,
        "longitud del RRC: 11·sps+1 = 89 coeficientes, como en cadena_strand1_awgn.grc"),
    "ebn0_db": Parametro(10.0, "dB", SUPUESTO, "valor inicial del deslizador (rango 0–12 dB)"),
    "semilla": Parametro(2026, "—", SUPUESTO, "semilla del ruido y de la secuencia de prueba"),
    "retardo_entero": Parametro(3, "muestras", SUPUESTO,
        "retardo de propagación simulado (parte entera); obliga al sincronizador a buscar el instante"),
    "retardo_fraccional": Parametro(0.35, "muestras", SUPUESTO,
        "parte fraccional del retardo; la misma TIMING_OFFSET_SAMPLES del modelo avanzado"),
    "epsilon_reloj": Parametro(1.0, "—", SUPUESTO,
        "razón de reloj TX/RX del Channel Model (1.0 = sin deriva)"),
    "bw_lazo_ted": Parametro(0.005, "—", SUPUESTO,
        "ancho de banda normalizado del lazo de temporización (Gardner). Con 0.005 "
        "y 0.001 la BER medida a 8 dB coincide con la teoría (cociente 0.99); con "
        "0.045 (valor por defecto de GRC) el jitter de temporización la eleva un 14 % "
        "a 4 dB y un 20 % a 8 dB"),
    "ganancia_ted": Parametro(1.0, "—", SUPUESTO,
        "ganancia esperada del detector de Gardner (valor por defecto de GNU Radio)"),
    # Comparación BPSK/FSK (comparacion_bpsk_fsk.grc).
    "indice_fsk": Parametro(1.0, "—", SUPUESTO,
        "índice de modulación h = 2·Δf/Rb de la FSK binaria del modelo. STRaND-1 documenta "
        "«FSK 9600» pero no su desviación; h = 1 (tonos a ±4.8 kHz) hace los tonos ortogonales "
        "para el detector de energía no coherente, cuya BER exacta es ½·exp(−Eb/2N0)"),
}

# ─── Valores sueltos que usa el .grc ───────────────────────────────────────

TASA_BIT = PARAMETROS["tasa_bit"].valor
TASA_SIMBOLO = TASA_BIT                     # BPSK: 1 bit/símbolo
SPS = int(PARAMETROS["sps"].valor)
TASA_MUESTREO = TASA_SIMBOLO * SPS          # 76 800 muestras/s con sps = 8
ALFA = PARAMETROS["alfa_rrc"].valor
SPAN = int(PARAMETROS["span_rrc"].valor)
EBN0_DB = PARAMETROS["ebn0_db"].valor
EBN0_MIN_DB, EBN0_MAX_DB, EBN0_PASO_DB = 0.0, 12.0, 0.5
SEMILLA = int(PARAMETROS["semilla"].valor)
RETARDO_ENTERO = int(PARAMETROS["retardo_entero"].valor)
RETARDO_FRACCIONAL = PARAMETROS["retardo_fraccional"].valor
EPSILON_RELOJ = PARAMETROS["epsilon_reloj"].valor
BW_LAZO_TED = PARAMETROS["bw_lazo_ted"].valor
GANANCIA_TED = PARAMETROS["ganancia_ted"].valor

# Mapeo BPSK pedido: bit 0 → −1, bit 1 → +1 (tabla del Chunks to Symbols).
TABLA_BPSK = [-1.0 + 0j, 1.0 + 0j]

# Espectro FFT en vivo (bloque QT GUI Frequency Sink, a la izquierda de la constelación).
FFT_TAMANO = 1024             # puntos de la FFT: resolución fs/1024 = 75 Hz, como Welch
FFT_VENTANA = "window.WIN_HANN"
FFT_PROMEDIO = 0.1            # promedio exponencial del sink (opciones de GRC: 1, 0.2, 0.1, 0.05)
FFT_YMIN_DB, FFT_YMAX_DB = -70.0, -10.0   # piso ≈ −42 dB a 10 dB y ≈ −32 dB a 0 dB

# Medidas del espectro (Welch) bajo el sink FFT.
WELCH_NPERSEG = 1024          # resolución fs/1024 = 75 Hz con fs = 76.8 kHz
WELCH_SOLAPE = 0.5
WELCH_MUESTRAS = 32_768       # ~61 segmentos promediados
RANGO_ESPECTRO_KHZ = 40.0     # se recorta a ±fs/2 (±38.4 kHz con sps = 8)

# Barrido automático (panel BER y barrido_ber_analizador.py).
BARRIDO_EBN0_DB = [float(x) for x in range(0, 13)]
BARRIDO_ERRORES_OBJETIVO = 200      # se para al reunir estos errores…
BARRIDO_BITS_MIN = 200_000          # …tras al menos estos bits…
BARRIDO_BITS_MAX = 4_000_000        # …o al llegar a este tope

# Medidor de BER.
BER_RETARDO_MAX = 256         # bits; el retardo estructural real es ~12
BER_VENTANA_ADQ = 4096
BER_BLOQUE = 2048
BER_DESCARTE = 131_072        # bits ignorados tras cambiar Eb/N0: más que los ~38 000
                              # que caben en los búferes entre el ruido y el medidor
BER_UMBRAL_PERDIDA = 0.3      # bloque con BER mayor ⇒ pérdida de sincronismo
BER_UMBRAL_PERDIDA_FSK = 0.42 # la FSK no coherente llega a BER 0.30 a 0 dB: con 0.3 se
                              # descartaban bloques sanos (BER/teoría 0.96). Un bloque
                              # desalineado da 0.5 ± 0.011 con 2048 bits, muy por encima

# Velocidad del simulador frente a tiempo real (el Throttle va a 9600·v bit/s).
VELOCIDADES = [1.0, 10.0, 100.0, 1e5]
ETIQUETAS_VELOCIDAD = ["1× (tiempo real)", "10×", "100×", "máxima"]
VELOCIDAD_INICIAL = 10.0

FUENTE_PRBS, FUENTE_TELEMETRIA = 0, 1

# Comparación BPSK/FSK: FSK binaria de fase continua, pulsos rectangulares.
INDICE_FSK = PARAMETROS["indice_fsk"].valor
DESVIACION_FSK_HZ = INDICE_FSK * TASA_BIT / 2        # ±4800 Hz con h = 1


def taps_rrc(sps: int = SPS, alfa: float = ALFA, span: int = SPAN) -> list[float]:
    """Coeficientes RRC de energía unitaria (Σh² = 1), ``span·sps + 1`` taps."""
    from gnuradio.filter import firdes  # import local: las pruebas puras no lo necesitan

    h = np.asarray(firdes.root_raised_cosine(1.0, float(sps), 1.0, alfa, span * sps + 1))
    return (h / math.sqrt(float(np.sum(h * h)))).tolist()


def tension_ruido(ebn0_db: float) -> float:
    """Amplitud del *Noise Source* (= sqrt(N0)) para un Eb/N0 dado (ver docstring)."""
    return 10.0 ** (-float(ebn0_db) / 20.0)


def ber_teorica(ebn0_db):
    """BPSK coherente sobre AWGN: Pb = Q(sqrt(2·Eb/N0)) = ½·erfc(sqrt(Eb/N0))."""
    from scipy.special import erfc

    return 0.5 * erfc(np.sqrt(10.0 ** (np.asarray(ebn0_db, float) / 10.0)))


def ber_teorica_fsk_no_coherente(ebn0_db):
    """FSK binaria ortogonal con detector de energía no coherente: ½·exp(−Eb/2N0)."""
    return 0.5 * np.exp(-10.0 ** (np.asarray(ebn0_db, float) / 10.0) / 2.0)


def ber_teorica_fsk_coherente(ebn0_db):
    """FSK binaria ortogonal coherente (referencia): Q(sqrt(Eb/N0)) = ½·erfc(sqrt(Eb/2N0))."""
    from scipy.special import erfc

    return 0.5 * erfc(np.sqrt(10.0 ** (np.asarray(ebn0_db, float) / 10.0) / 2.0))


def cargar_bits_telemetria() -> list[int]:
    """Bits de las 100 tramas reales de ``frames_STRAND1.csv`` (versionado).

    Mismo orden que ``decodificar_frames_STRAND1.py`` + ``generar_iq_bpsk_desde_bin.py``
    (tramas concatenadas, ``np.unpackbits``, MSB primero), pero leído
    directamente del CSV para no depender de los ``.bin`` regenerables. Si el
    ``.bin`` existe se exige que coincida.
    """
    with CSV_TELEMETRIA.open(newline="", encoding="utf-8") as f:
        crudo = b"".join(bytes.fromhex(fila["frame"]) for fila in csv.DictReader(f)
                         if fila.get("frame"))
    bits = np.unpackbits(np.frombuffer(crudo, dtype=np.uint8))
    if bits.size != N_BITS_TELEMETRIA:
        raise ValueError(f"{CSV_TELEMETRIA.name}: {bits.size} bits, se esperaban {N_BITS_TELEMETRIA}")
    if BITS_TELEMETRIA.exists():
        copia = np.fromfile(BITS_TELEMETRIA, dtype=np.uint8)
        if not np.array_equal(copia, bits):
            raise ValueError(f"{BITS_TELEMETRIA.name} no coincide con {CSV_TELEMETRIA.name}")
    return bits.astype(int).tolist()
