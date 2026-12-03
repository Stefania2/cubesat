# Control gestual del gemelo digital

Interacción con el modelo 3D de STRaND-1 (página `/gemelo`) mediante la cámara web y
el reconocimiento de manos de MediaPipe. Es una capa **de visualización**: no lee ni
escribe telemetría, no cambia el estado ni los colores de los componentes, no envía
comandos (STRaND-1 no tiene canal de comandos) y no hace ninguna petición a la API.
La rotación y los desplazamientos son de presentación: **no son la actitud medida**
del satélite, que no la transmite.

## Uso

1. En el gemelo digital, botón **«Control gestual»** (abajo a la derecha del modelo).
2. En el panel, **«Activar cámara»** y aceptar el permiso del navegador. El vídeo se
   procesa en el navegador; no sale del equipo.
3. Gestos:

| Gesto | Efecto | Con ratón |
| --- | --- | --- |
| Mano abierta | Mover la palma gira el satélite; al cerrar o bajar la mano el giro se queda | Arrastrar |
| Pinza (pulgar–índice) | Selecciona la pieza bajo el cursor; mantenida, la desplaza | Clic en la pieza o en la lista |
| Dos manos abiertas | Separarlas acerca; juntarlas aleja | Rueda |
| Puño 1,5 s | Restablece piezas, rotación y cámara | Botón «Restablecer» |
| Dos puños 0,8 s | Alterna vista explotada ↔ vista anterior (una vez por gesto) | Botón «Explotada» |

En **Ajustes** se regulan la sensibilidad (×0,25–×3), el suavizado (0–100 %) y se
activa o desactiva cada función y cada eje de giro; se guardan en `localStorage`
(`strand1.gestos.ajustes`). **Calibración** muestra, por mano, el cociente de pinza y
los dedos extendidos. Si hay piezas movidas o giro, sobre el modelo aparece
«Vista manipulada · no es actitud medida» con su botón «Restablecer».

Al cerrar el panel se apagan la cámara y la detección; las manipulaciones se
conservan hasta restablecerlas.

## Arquitectura

Todo en `telemetria_strand1/frontend/`:

| Archivo | Papel |
| --- | --- |
| `src/lib/gestos/detectorManos.ts` | Carga `HandLandmarker` (import dinámico). GPU, o CPU si el WebGL es por software |
| `src/lib/gestos/useCamara.ts` | `getUserMedia` solo tras un clic; libera las pistas al parar o desmontar; errores clasificados |
| `src/lib/gestos/useSeguimientoManos.ts` | Bucle de inferencia a 24 Hz (`requestVideoFrameCallback`), clasifica cada fotograma |
| `src/lib/gestos/clasificador.ts` | Gestos por mano con histéresis, confirmación temporal y gracia; gesto principal |
| `src/lib/gestos/suavizado.ts` | Filtro One Euro (minCorte 0,8, beta 3 por omisión) |
| `src/lib/gestos/mapeo.ts` | Funciones puras: pantalla→NDC, rotación objetivo, zoom, límites de arrastre |
| `src/lib/gestos/ajustes.ts` | Ajustes, constantes de tiempo, persistencia |
| `src/lib/gestos/puente.ts` | Objeto compartido entre el panel (fuera del lienzo) y la escena (dentro) |
| `src/components/gemelo/gestos/registro.ts` | Registro de piezas manipulables con sus límites por ID |
| `src/components/gemelo/gestos/ControlGestual.tsx` | Dentro del `Canvas`: máquina de modos, raycasting, aplicación sobre la escena, cursor |
| `src/components/gemelo/gestos/PanelGestual.tsx` | Panel: cámara, estado, ayuda (`AyudaGestos`), ajustes (`ControlesAjustes`), calibración |

**Jerarquía de grupos en `Modelo3D.tsx`.** Cada pieza manipulable tiene tres niveles
con un único dueño cada uno: presentación (las animaciones conceptuales existentes:
despliegue, explotada, giro) → interacción (solo lo escribe la manipulación gestual)
→ geometría. Así el gesto nunca pelea con la animación y restablecer solo pone a
cero el nivel de interacción. Los IDs de componente no cambian.

**MediaPipe autoalojado.** `@mediapipe/tasks-vision` 0.10.17 (versión exacta). El
script `scripts/preparar-mediapipe.mjs` corre antes de `dev` y `build`: copia el WASM
desde `node_modules` a `public/assets/mediapipe/wasm/` (ignorado en git) y verifica
el SHA-256 del modelo `public/assets/mediapipe/hand_landmarker.task` (versionado,
7,8 MB). Si falta o no coincide, el build falla con el comando para descargarlo. La
ruta base se cambia con `VITE_MEDIAPIPE_BASE`.

## Pruebas

```bash
cd telemetria_strand1/frontend
npm test          # node --test pruebas/**/*.test.ts — 20 pruebas (clasificador, filtro, mapeo, ajustes)
npm run build     # tsc -b && vite build
```

Verificado además con Chrome sin interfaz y cámara simulada
(`--use-fake-device-for-media-stream`):

- camino normal, permiso denegado, sin cámara y cámara ocupada, con su mensaje;
- escena con gestos inyectados en el puente: giro 0,1π por décima de imagen,
  selección y arrastre con límite, zoom, puño (no restablece a 0,8 s, sí a 1,8 s),
  dos puños, ajustes desactivados, sensibilidad ×2;
- página real en desarrollo y en build de producción: ninguna petición a `/api` ni
  petición que no sea GET durante la sesión gestual; solo se descargan el bundle de
  MediaPipe, su WASM y el modelo;
- el modelo sin interactuar es idéntico píxel a píxel al de antes del cambio.

## Limitaciones conocidas

- Una pieza de la pila interna arrastrada de lado atraviesa la pared del chasis (no
  hay colisiones).
- La profundidad del arrastre es fija (plano paralelo a la pantalla).
- La mano abierta gira con cualquier movimiento; se desactiva en Ajustes.
- El aviso «Vista manipulada» se actualiza al terminar cada acción, no durante el arrastre.
- La consola muestra avisos informativos de MediaPipe (TensorFlow Lite / XNNPACK).
- En equipos sin GPU la inferencia corre en CPU (≈ 8–15 Hz en las pruebas con SwiftShader).
