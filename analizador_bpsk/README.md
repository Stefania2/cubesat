# Analizador de enlace BPSK en GNU Radio — CubeSat STRaND-1

Laboratorio de comunicaciones digitales en GNU Radio Companion: una cadena BPSK
completa (transmisor → canal AWGN → receptor con filtro adaptado y recuperación
de temporización) con tres instrumentos que miden la señal que realmente
procesa el flujograma:

1. **Espectro FFT** en vivo (*QT GUI Frequency Sink*) de una toma IQ del canal,
   con las medidas de Welch (banda − piso, BW 99 %) debajo.
2. **Constelación BPSK**, al lado del espectro, con los símbolos que salen del
   filtro adaptado y del *Symbol Sync*.
3. **BER frente a Eb/N0**, contando bit a bit los errores entre la secuencia
   transmitida y la recibida, una vez alineadas.

![Analizador completo a Eb/N0 = 8 dB tras un barrido 0–12 dB](capturas/analizador_completo.png)

> **Qué es y qué no es.** STRaND-1 transmitía **FSK a 9600 bit/s con tramas
> AX.25/HDLC y NRZI** (AMSAT-UK, SatNOGS DB). La BPSK coherente de este
> analizador es un **modelo comparativo en banda base**, el mismo que usan
> `cadena_strand1_awgn.grc` y el modelo avanzado del proyecto. De STRaND-1 solo
> toma la tasa de 9600 bit/s y, si se elige esa fuente, el contenido de 100
> tramas reales de telemetría. **Nada de lo que muestra es una captura de una
> transmisión real del satélite.**

## Contenido

| Archivo | Qué es |
| --- | --- |
| `analizador_bpsk.grc` | El flujograma: fuente de verdad. Ábralo en GNU Radio Companion. |
| `analizador_bpsk.py` | Código generado por `grcc` a partir del `.grc` (no editar a mano). |
| `analizador_bpsk_{sonda_welch,sonda_simbolos,medidor_ber,telemetria}.py` | Los cuatro bloques *Embedded Python* del `.grc`, exportados por `grcc`. Su código vive dentro del `.grc`. |
| `parametros_analizador.py` | Archivo de configuración: cada parámetro con su procedencia (documentado / supuesto), la calibración Eb/N0 → ruido, la BER teórica y la carga de la telemetría. |
| `paneles_analizador.py` | El panel de BER y las etiquetas de medidas bajo el espectro FFT (Welch) y bajo la constelación. Los instala el bloque *Python Snippet* del `.grc`. |
| `sesion_analizador.py` | Arranca el flujograma generado desde un script (con o sin pantalla). |
| `barrido_ber_analizador.py` | Barrido reproducible de BER 0–12 dB con el mismo flujograma → `resultados/`. |
| `capturar_paneles.py` | Capturas de los tres paneles del flujograma en marcha → `capturas/`. |
| `resultados/ber_analizador_{prbs,telemetria}.{csv,json,png}` | Barridos de BER medidos. |
| `capturas/*.png`, `capturas/mediciones_capturas.json` | Capturas y los números que muestran. |
| `../tests/test_analizador_bpsk.py` | Validación técnica (13 pruebas). |
| `comparacion_bpsk_fsk.grc` (+ `comparacion_bpsk_fsk*.py` generados) | Segundo flujograma: **BPSK frente a FSK** con los mismos bits y la misma Eb/N0. Ver [Comparación BPSK frente a FSK](#comparación-bpsk-frente-a-fsk). |
| `paneles_comparacion.py`, `comparar_bpsk_fsk.py` | Panel de BER de las dos modulaciones y el barrido que guarda `resultados/comparacion_bpsk_fsk.{csv,json,png}`. |
| `../tests/test_comparacion_bpsk_fsk.py` | Validación de la comparación (6 pruebas). |

## Cómo ejecutarlo

Todo con el venv `strand` (GNU Radio 3.10.12 vía `include-system-site-packages`),
siempre a través del intérprete: los *wrappers* de `strand/bin/` tienen el
*shebang* roto.

```bash
cd cubesat/analizador_bpsk

# Interfaz gráfica: abrir en GRC y pulsar Run (F6)…
gnuradio-companion analizador_bpsk.grc
# …o lanzar directamente el código generado
../../strand/bin/python analizador_bpsk.py
../../strand/bin/python analizador_bpsk.py --ebn0-inicial 8 --fuente-inicial 1 --velocidad-inicial 100

# Barridos reproducibles de BER (≈1,5 min cada uno, sin ventana)
../../strand/bin/python barrido_ber_analizador.py
../../strand/bin/python barrido_ber_analizador.py --fuente telemetria

# Capturas de los paneles (≈1,5 min, sin ventana)
../../strand/bin/python capturar_paneles.py

# Validación
cd .. && ../strand/bin/python -m pytest tests/test_analizador_bpsk.py
```

Si se edita el `.grc` en GRC, guárdelo y regenere el `.py` (GRC lo hace al pulsar
*Generate*/*Run*; desde la terminal, `grcc -o . analizador_bpsk.grc`). La prueba
`test_codigo_generado_al_dia` falla si el `.py` quedó desfasado.

**Controles de la ventana.** *Eb/N0* (0–12 dB, paso 0,5) cambia el ruido en
vivo; *Fuente* elige la PRBS de prueba o la telemetría real; *Velocidad* fija el
ritmo del *Throttle* (1× = 9600 bit/s, como el satélite; «máxima» ≈ 1,5 Mbit/s
según la CPU). En el panel de BER, **Barrido 0–12 dB** recorre los 13 puntos
solo, cada uno hasta reunir 200 errores (con ≥ 2·10⁵ bits) o 4·10⁶ bits; úselo
con velocidad «máxima». **Borrar resultados** vacía la curva medida.

No se necesita ningún archivo temporal: la PRBS se genera en el flujograma y la
telemetría se lee de `frames_STRAND1.csv` (versionado). Si existe la copia
regenerable `frames_STRAND1_bits.bin`, se exige que coincida bit a bit.

## Arquitectura de transmisión y recepción

```
 PRBS (Random Uniform Source, semilla) ─┐
                                        ├─ Selector ─ Throttle ─┬─ Chunks to Symbols ─ Interp FIR RRC (×sps) ─┐
 Telemetría STRaND-1 (epy, CSV real) ───┘   (Fuente)  (9600·v)  │   bit 0→−1, 1→+1       α=0.35, 89 coef.      │
                                                                │                                              │
                                                                │   ┌───────────────────────── CANAL ──────────┘
                                                                │   Channel Model (sin ruido: deriva, Doppler, multitrayecto neutros)
                                                                │   Delay 3 muestras + MMSE Resampler 0.35 muestras  (retardo de propagación)
                                                                │   Add ◄── Noise Source gaussiano, amplitud 10^(−Eb/N0/20)   = AWGN
                                                                │        │
                                                                │        ├──► QT GUI Frequency Sink (FFT) ──────────► Panel 1: espectro
                                                                │        ├──► Sonda IQ ─ PSD Welch (medidas bajo el FFT)
                                                                │        │
                                                                │   FIR RRC adaptado ─ Symbol Sync (Gardner, MMSE 8 taps, 1 muestra/símbolo)
                                                                │        │
                                                                │        ├──► QT GUI Constellation Sink ────────────► Panel 2: constelación
                                                                │        ├──► Sonda de símbolos (medias, σ, Eb/N0 estimada)
                                                                │        │
                                                                │   Constellation Decoder (BPSK: umbral I = 0)
                                                                │        │ bits RX
                                                                └──► Medidor BER (alinea TX/RX, cuenta) ────────────► Panel 3: BER vs Eb/N0
                                                                  bits TX (referencia)
```

### Transmisor

- **Fuente**: `analog.random_uniform_source_b(0, 2, semilla)` — bits 0/1
  independientes y reproducibles — o el bloque *Telemetría STRaND-1*, que
  emite en bucle los 18 776 bits de las 100 tramas de `frames_STRAND1.csv`
  (tramas concatenadas, MSB primero, el mismo orden que la cadena del proyecto).
- **Mapeo BPSK**: *Chunks to Symbols* con la tabla `[-1, +1]` (bit 0 → −1,
  bit 1 → +1), en banda base compleja centrada en 0 Hz.
- **Sobremuestreo y conformación**: *Interpolating FIR Filter* (×`sps`, 8 por
  defecto → 76,8 kmuestras/s) con un **RRC** de α = 0,35 y 11 símbolos de
  longitud (89 coeficientes), normalizado a **energía unitaria** (Σh² = 1).

### Canal

- **AWGN** = *Noise Source* gaussiano complejo + *Add*. La amplitud es
  `10^(−Eb/N0/20)`. Con el RRC de energía unitaria y símbolos ±1, cada símbolo
  transmitido tiene Es = Eb = 1, y el *Noise Source* aporta una varianza
  compleja total amp² por muestra, que en estas unidades es N0
  (`test_noise_source_varianza_total_amp2`). Por eso N0 = 1/(Eb/N0) sin
  depender de `sps`, porque Eb ya suma las `sps` muestras del símbolo. El
  filtro adaptado deja los símbolos en ±1 con ruido de varianza N0/2 por
  componente, así que BER = Q(√(2·Eb/N0)).
- **¿Por qué no el ruido del *Channel Model*?** El bloque *Channel Model* genera
  su ruido con `fastnoise_source`, que sortea muestras de una reserva fija.
  Se midieron 4·10⁶ bits a 8 dB con cinco semillas. Con ese ruido, la
  BER/teoría varió entre 0,91 y 1,19 (χ² ≈ 49 con 4 g.l., muy por encima de la
  dispersión de Poisson); con *Noise Source*, entre 0,99 y 1,02. El *Channel
  Model* sigue en la cadena, con ruido 0, para añadir si se quiere una deriva
  de reloj (`epsilon_reloj`), un desvío de frecuencia o multitrayecto. Por
  defecto todo eso es neutro.
- **Retardo**: 3,35 muestras (*Delay* entero + *MMSE Resampler* fraccional). No
  es un dato del satélite: está para que el instante de muestreo óptimo no
  coincida con la rejilla de muestras y el sincronizador tenga que buscarlo.

### Receptor

1. **Filtro adaptado**: *FIR Filter* con los mismos coeficientes RRC. La
   cascada TX·RX es un coseno alzado con pico 1.
2. **Sincronización de temporización**: *Symbol Sync* con detector de
   **Gardner**, interpolador MMSE de 8 coeficientes, ancho de lazo 0,005 y una
   muestra por símbolo a la salida. Con el ancho por defecto de GRC (0,045) el
   *jitter* de temporización elevaba la BER un 14 % a 4 dB y un 20 % a 8 dB
   (4·10⁶ bits); con 0,005 queda en 1,01 y 0,99 veces la teoría, y 0,001 da lo
   mismo que 0,005.
3. **Muestras en el instante de símbolo**: la salida del *Symbol Sync*. Es lo
   que dibuja la constelación.
4. **Demodulación coherente y decisión**: *Constellation Decoder* con la
   constelación BPSK {−1, +1}. Elegir el punto más cercano equivale al umbral
   I = 0. No hace falta *Costas Loop*: el canal no rota la fase ni desplaza la
   frecuencia (Channel Model neutro), así que la referencia de portadora es
   conocida. Si se añade un `freq_offset` al *Channel Model*, habría que
   intercalar un *Costas Loop* de orden 2 tras el *Symbol Sync*.
5. **Comparación**: el *Medidor BER*.

## Los tres instrumentos

### Panel 1 — Espectro FFT (toma IQ), a la izquierda de la constelación

La fila superior de la ventana tiene dos bloques nativos del `.grc`, uno al lado
del otro: el **espectro FFT** (*QT GUI Frequency Sink*, `gui_hint` 1,0,1,2) y la
**constelación** (*QT GUI Constellation Sink*, `gui_hint` 1,2,1,2). Debajo de
cada uno, una etiqueta con lo que se mide sobre esos mismos datos.

El sink FFT recibe la salida del *Add* (señal más ruido, lo que entra al
receptor): FFT de 1024 puntos (Δf = 75 Hz), ventana de Hann, promedio
exponencial 0,1, eje de −38,4 a +38,4 kHz y de −70 a −10 dB (`FFT_*` en
`parametros_analizador.py`). La escala en dB del sink es relativa: a 10 dB el
piso queda en ≈ −42 dB y la banda unos 10 dB por encima.

Las medidas numéricas no salen del sink sino de la *Sonda IQ (Welch)*, conectada
a la misma salida del *Add*. Guarda las últimas 32 768 muestras en un búfer
circular y cada 0,5 s la etiqueta le pide la PSD, que se calcula así:

- segmentos de 1024 muestras (Δf = 75 Hz) con **ventana de Hann** y 50 % de
  solape: **63 periodogramas promediados**;
- escala de densidad bilateral (dB/Hz) y frecuencia centrada en 0 kHz. El eje
  va de −38,4 a +38,4 kHz: el rango pedido de ±40 kHz se recorta a ±fs/2, que
  con `sps` = 8 es todo el espectro disponible.

`psd_welch` es idéntica a `scipy.signal.welch(..., window='hann',
return_onesided=False, detrend=False)` (`test_welch_igual_a_scipy`). Sobre la
PSD, la etiqueta mide:

- **banda − piso**: media de la PSD en la parte plana del RRC (|f| < (1−α)·Rs/2)
  frente a la media fuera de banda. En la parte plana la señal vale Es = Eb y el
  ruido N0, así que lo esperado es **10·log10(1 + Eb/N0)**: 10,4 dB a 10 dB.
- **BW 99 %**: ancho de banda ocupado (ITU-R SM.328) sobre la PSD menos el piso.
  Por debajo de 9 dB de banda − piso no se informa, porque el residuo del ruido
  pesa más que las colas del 1 % (con un umbral de 6 dB, a 8 dB llegó a salir
  23,8 kHz en vez de ~11 kHz).

| Eb/N0 | banda − piso medido | esperado 10·log10(1+Eb/N0) | BW 99 % |
| --- | --- | --- | --- |
| 10 dB | 10,45 dB | 10,41 dB | 11,0 kHz |
| 8 dB | 8,74 dB | 8,64 dB | n/d (< 9 dB) |
| 2 dB | 3,97 dB | 4,12 dB | n/d (< 9 dB) |

El BW 99 % (≈ 11 kHz) queda por debajo del ancho total (1+α)·Rs = 12,96 kHz
del RRC, como corresponde.

| 10 dB | 2 dB |
| --- | --- |
| ![](capturas/espectro_fft_10dB.png) | ![](capturas/espectro_fft_2dB.png) |
| ![](capturas/espectro_medidas_10dB.png) | ![](capturas/espectro_medidas_2dB.png) |

La PSD de Welch ya no se dibuja en la ventana, pero `capturar_paneles.py` la
guarda como figura (`capturas/espectro_welch_{10,2}dB.png`).

### Panel 2 — Constelación (tras filtro adaptado y Symbol Sync)

El *QT GUI Constellation Sink* nativo (fondo oscuro del tema `dark.qss`, puntos
verdes, ejes ±1,5) está conectado a la salida del *Symbol Sync*: cada punto es
un símbolo que el receptor procesó de verdad. La *Sonda de símbolos* recibe
esas mismas muestras y calcula, sobre las últimas 4096, la media de cada grupo,
las σ de I y de Q y una Eb/N0 estimada desde la propia constelación,
A²/(2·σ_Q²). En BPSK la componente Q solo lleva ruido, así que su varianza es
N0/2.

| Eb/N0 | centro grupo «0» | centro grupo «1» | σ_Q medida | √(N0/2) | Eb/N0 estimada |
| --- | --- | --- | --- | --- | --- |
| 10 dB | −0,997 | +1,010 | 0,216 | 0,224 | 10,3 dB |
| 8 dB | −0,985 | +1,001 | 0,284 | 0,281 | 7,9 dB |
| 2 dB | −0,996 | +0,993 | 0,549 | 0,562 | 2,1 dB |

| 10 dB | 2 dB |
| --- | --- |
| ![](capturas/constelacion_10dB.png) | ![](capturas/constelacion_2dB.png) |

### Panel 3 — BER medida frente a Eb/N0

El *Medidor BER* recibe los bits transmitidos (referencia, tomados tras el
*Throttle*) y los decididos. GNU Radio entrega el mismo número de ítems por
ambas entradas, así que el bit recibido *n* corresponde al transmitido
*n − D*, donde *D* es el retardo de la cadena (10 bits aquí). El medidor:

1. **adquiere D** probando los retardos 0…256 sobre una ventana de 4096 bits y
   lo acepta solo si discrepa en menos del 30 %;
2. **cuenta** errores en bloques de 2048 bits. Un bloque sano queda pendiente
   y solo se suma cuando el siguiente también lo es;
3. **detecta pérdidas de sincronismo**: si un bloque supera el 30 % de errores
   (un deslizamiento de símbolo del lazo desplaza D), descarta ese bloque y el
   pendiente, anota la pérdida y vuelve a adquirir. En todos los barridos de
   abajo hubo 0 pérdidas;
4. al cambiar Eb/N0 **descarta 131 072 bits** para no mezclar bits del valor
   anterior. Es un margen holgado sobre lo que pueden retener los búferes entre
   el ruido y el medidor: unos 38 000 bits, estimado a partir de los tamaños de
   búfer por defecto de GNU Radio y no medido.

El panel dibuja la BER medida de cada Eb/N0 visitado con su **IC 95 % de
Wilson**. Los puntos sin errores se marcan como **cota superior 3/N** (regla
del tres), nunca como 0. Encima va la curva teórica Q(√(2Eb/N0)) en trazo
discontinuo, y un recuadro con Eb/N0, BER medida y teórica, errores/bits,
retardo y pérdidas.

**Barrido PRBS** (`resultados/ber_analizador_prbs.csv`):

| Eb/N0 (dB) | errores | bits | BER medida | BER teórica | medida/teoría |
| --- | --- | --- | --- | --- | --- |
| 0 | 79 824 | 1 001 472 | 7,97·10⁻² | 7,87·10⁻² | 1,013 |
| 2 | 70 679 | 1 865 728 | 3,79·10⁻² | 3,75·10⁻² | 1,010 |
| 4 | 23 755 | 1 865 728 | 1,27·10⁻² | 1,25·10⁻² | 1,019 |
| 6 | 4 408 | 1 794 048 | 2,46·10⁻³ | 2,39·10⁻³ | 1,029 |
| **8** | **314** | **1 658 880** | **1,89·10⁻⁴** | **1,91·10⁻⁴** | **0,991** |
| 9 | 200 | 5 322 752 | 3,76·10⁻⁵ | 3,36·10⁻⁵ | 1,117 |
| 10 | 36 | 11 169 792 | 3,2·10⁻⁶ | 3,9·10⁻⁶ | 0,83 |
| 11 | 4 | 10 434 560 | 3,8·10⁻⁷ | 2,6·10⁻⁷ | 1,47 |
| 12 | 0 | 11 180 032 | < 2,7·10⁻⁷ | 9,0·10⁻⁹ | — |

El punto de referencia del encargo (8 dB, BER ≈ 10⁻⁴) sale **1,89·10⁻⁴**, frente
a 1,91·10⁻⁴ teórico. Es un resultado medido, no impuesto. Con la telemetría real
como fuente (`resultados/ber_analizador_telemetria.csv`) la curva es la misma:
cociente entre 1,005 y 1,036 de 0 a 7 dB, 2,10·10⁻⁴ a 8 dB y 0 pérdidas de
sincronismo.

**Lectura honesta del ajuste.** De 5 a 12 dB la teoría cae dentro del IC 95 %
en todos los puntos. De 0 a 4 dB, con 2·10⁴–10⁵ errores por punto, el IC es de
±0,6–1,3 % y la medida queda **un 1–2 % por encima** de la teoría (≈ 0,03–0,05 dB),
fuera del intervalo en 4 de los 5 puntos. Lo atribuimos a la pérdida de
implementación del lazo de Gardner: el *jitter* de temporización crece con el
ruido, y con un ancho de lazo de 0,045 la diferencia sube al 14 % a 4 dB. Por
encima de 10 dB hay pocos errores (≤ 36) y eso limita la precisión; para
afinarla haría falta subir `--bits-max`.

![BER medida, barrido PRBS](resultados/ber_analizador_prbs.png)

## Comparación BPSK frente a FSK

`comparacion_bpsk_fsk.grc` es un segundo flujograma de GNU Radio. Con la
**misma secuencia de bits** (PRBS) y la **misma Eb/N0**, compara la BPSK de
este analizador con una **FSK binaria**, que es el tipo de modulación que
STRaND-1 documenta (FSK 9600).

![Comparación BPSK frente a FSK medida en GNU Radio](resultados/comparacion_bpsk_fsk.png)

```bash
gnuradio-companion comparacion_bpsk_fsk.grc            # o ../../strand/bin/python comparacion_bpsk_fsk.py
../../strand/bin/python comparar_bpsk_fsk.py           # barrido 0–12 dB (~50 s) → resultados/ y capturas/
../../strand/bin/python comparar_bpsk_fsk.py --solo-grafica   # rehace el PNG desde el JSON
```

**Las dos ramas**

| | BPSK | FSK |
| --- | --- | --- |
| Transmisor | *Chunks to Symbols* ±1 → *Interp FIR* RRC α = 0,35 | *Chunks to Symbols* ±1 → *Repeat* ×8 (pulso rectangular) → *Frequency Mod* (fase continua) |
| Señal | banda base, Eb = 1 | tonos a ±4,8 kHz (h = 1), envolvente 1/√8, Eb = 1 |
| Canal | *Noise Source* + *Add*, amplitud 10^(−Eb/N0/20) | igual, con otra semilla |
| Receptor | filtro adaptado RRC → *Delay* 7 → *Keep 1 in 8* → umbral I = 0 (coherente) | dos *Rotator* (bajan cada tono a 0 Hz) → *Integrate* ×8 → \|·\|² → resta → umbral 0 (energía, **no coherente**) |
| Teoría | Q(√(2Eb/N0)) | ½·exp(−Eb/2N0) |

- **Reloj de símbolo ideal en las dos ramas.** Aquí se compara la *modulación*,
  no los lazos de sincronismo; la BPSK con *Symbol Sync* real es la del
  analizador. *Keep 1 in N* conserva la **última** muestra de cada grupo de 8;
  por eso el *Delay* de 7 muestras, que deja el pico del coseno alzado
  (retardo RRC·RRC = 88 muestras) en esa posición. Sin él la BPSK quedaba
  4–40 veces por encima de la teoría.
- **h = 1 es un supuesto.** STRaND-1 documenta «FSK 9600», pero no su
  desviación. Con h = 1 los dos tonos son ortogonales para el detector de
  energía, y ½·exp(−Eb/2N0) es su BER exacta. El modelo básico del proyecto
  (`simular_enlace_rf_fsk_bpsk.py`) usa Δf·T = 0,5, que no es ortogonal para
  ese detector y por eso lleva una penalización respecto a su teoría.
- **Umbral de pérdida de sincronismo del medidor FSK: 0,42**, no 0,30. A 0 dB la
  FSK no coherente tiene BER 0,30. Con el umbral de la BPSK se descartaban
  bloques sanos y el punto de 0 dB salía en 0,96 veces la teoría. Un bloque
  desalineado da 0,5 ± 0,011 (2048 bits), muy por encima de 0,42.

**Resultados** (barrido del panel; cada punto con 200 errores en las dos
modulaciones, al menos 2·10⁵ bits y como máximo 4·10⁶; 0 pérdidas de sincronismo)

| Eb/N0 | BPSK medida | BPSK teoría | FSK medida | FSK teoría |
| --- | --- | --- | --- | --- |
| 0 dB | 7,87·10⁻² | 7,87·10⁻² | 3,04·10⁻¹ | 3,03·10⁻¹ |
| 4 dB | 1,25·10⁻² | 1,25·10⁻² | 1,42·10⁻¹ | 1,42·10⁻¹ |
| 8 dB | 1,95·10⁻⁴ | 1,91·10⁻⁴ | 2,13·10⁻² | 2,13·10⁻² |
| 10 dB | 4,4·10⁻⁶ (24 err.) | 3,9·10⁻⁶ | 3,36·10⁻³ | 3,37·10⁻³ |
| 12 dB | 0 en 5,4·10⁶ (< 5,6·10⁻⁷) | 9·10⁻⁹ | 1,80·10⁻⁴ | 1,81·10⁻⁴ |

Medido frente a teoría, los cocientes están entre 0,96 y 1,15 en BPSK (con ≥ 24
errores) y entre 0,993 y 1,003 en FSK. La tabla completa está en
`resultados/comparacion_bpsk_fsk.csv`.

**Qué muestra.** Para BER = 10⁻⁴, la BPSK coherente necesita 8,4 dB y la FSK
no coherente 12,3 dB: **3,9 dB de ventaja para la BPSK**. De esos 3,9 dB, 3 dB
se deben a que la BPSK es antipodal y la FSK ortogonal (la FSK coherente, en
punteado, queda en medio). El resto se debe a la detección no coherente. A
cambio, la FSK no necesita referencia de fase.

En el espectro (señales transmitidas sin ruido, misma potencia), la FSK con
pulsos rectangulares ocupa **21,3 kHz** (BW 99 %) frente a los **11,1 kHz** de
la BPSK con RRC. Además, con h = 1 muestra las dos rayas espectrales de los
tonos en ±4,8 kHz.

![Ventana de la comparación en GNU Radio a 8 dB](capturas/comparacion_bpsk_fsk.png)

## Validación técnica

`tests/test_analizador_bpsk.py` comprueba, con el flujograma real en marcha
(sin pantalla) cuando hace falta:

| Requisito | Prueba |
| --- | --- |
| El espectro proviene de la señal IQ real | `sonda_welch` está conectada a la salida del *Add* (`.grc`); `test_welch_igual_a_scipy`, `test_sonda_welch_bufer_circular`, y banda − piso = 10·log10(1+Eb/N0) ± 0,7 dB a 2 y 10 dB |
| Constelación en el instante de símbolo | el sink y la sonda cuelgan de la salida del *Symbol Sync* (`.grc`); grupos en ±1 ± 0,06 a 2, 6 y 10 dB |
| Más dispersión al bajar Eb/N0 | σ_Q(2 dB) > 2·σ_Q(10 dB); σ_Q(10 dB) = √(N0/2) ± 8 % |
| La BER baja al subir Eb/N0 | BER(2 dB) > BER(6 dB) > BER(10 dB) |
| BER con bits alineados | `test_medidor_alinea_y_cuenta_errores_exactos` (150 errores inyectados con retardo 17: cuenta exacta), `test_medidor_se_resincroniza_tras_deslizamiento` |
| Coherencia con la teoría BPSK-AWGN | BER/teoría = 1 ± 0,08 a 2 y 6 dB con ≥ 3·10⁵ y 10⁶ bits |
| Sin valores fijados a mano | calibración Eb/N0 → ruido verificada (`test_noise_source_varianza_total_amp2`), RRC de energía unitaria y pico 1, `.grc` ≡ `parametros_analizador.py`, `.py` generado al día |
| Telemetría real por la cadena | `test_flujograma_con_telemetria_real`, `test_telemetria_igual_a_la_cadena_del_proyecto` |

## Parámetros y procedencia

| Parámetro | Valor | Procedencia |
| --- | --- | --- |
| Tasa de bit | 9600 bit/s | **documentado** (AMSAT-UK, SatNOGS DB) |
| Modulación | BPSK coherente | **supuesto del modelo**. STRaND-1 usa FSK 9600 AX.25 |
| Muestras por símbolo | 8 (76,8 kmuestras/s) | supuesto (igual que `cadena_strand1_awgn.grc`) |
| Roll-off RRC / longitud | 0,35 / 11 símbolos | supuesto (modelo avanzado del proyecto) |
| Eb/N0 | 0–12 dB, paso 0,5 | supuesto |
| Semilla | 2026 (ruido: 2027) | supuesto |
| Retardo de canal | 3 + 0,35 muestras | supuesto |
| Lazo de Gardner | ancho 0,005, ganancia 1, amortiguamiento 1 | supuesto |
| Desvío de frecuencia / deriva / multitrayecto | 0 / 1,0 / [1] | supuesto (neutros) |

Los valores están en `parametros_analizador.py` y también en los bloques
*Parameter*/*Variable* del `.grc`. GRC evalúa los `import` en su propio
proceso, sin la carpeta del `.grc` en `sys.path`, así que el `.grc` no puede
leer el módulo al editarse. `test_grc_coincide_con_parametros` exige que ambos
coincidan: cambie un valor en los dos sitios. Los *Parameter* (`sps`, `semilla`,
`ebn0_inicial`, `velocidad_inicial`, `fuente_inicial`) son además argumentos de
línea de órdenes del `.py` generado.

## Limitaciones

- Modelo en banda base equivalente: no hay portadora UHF, ni FSK, ni tramas
  AX.25, ni FEC. La BER es la de los bits del canal.
- Canal AWGN puro por defecto, sin desvanecimiento ni Doppler. El modelo
  avanzado del proyecto (`simular_enlace_rf_bpsk_avanzado.py`) cubre Rice,
  Doppler residual y Costas.
- La telemetría son 18 776 bits repetidos en bucle: para BER < 10⁻⁵ se reutiliza
  el mismo contenido muchas veces, con ruido distinto.
- La velocidad «máxima» depende de la CPU (≈ 1,5 Mbit/s en el equipo de
  desarrollo). A 1× (tiempo real) reunir 10⁶ bits lleva casi 2 minutos y cada
  cambio de Eb/N0 descarta ≈ 14 s.
