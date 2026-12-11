# STRaND-1 Cybersecurity Lab

Laboratorio educativo de **operaciones satelitales y ciberseguridad** sobre un
gemelo virtual del CubeSat STRaND-1. Aplicación independiente de la plataforma
de telemetría (`telemetria_strand1/`): tiene su propia base de datos, su propio
backend y su propio frontend, y no lee ni modifica los datos de la plataforma.

> **Todo es virtual.** Satélite, credenciales, datos científicos y ataques son
> simulados. Nada se conecta con un satélite operativo, una estación terrena o
> un transmisor, y ningún escenario explota sistemas reales.

## Arranque (local)

```bash
# Una sola vez: base de datos propia (el rol `strand` ya tiene CREATEDB)
PGPASSWORD=strand psql -h localhost -U strand -d postgres -c "CREATE DATABASE cyberlab"

./arrancar.sh      # API en http://127.0.0.1:8100 (docs en /docs) · panel en http://localhost:5180
```

Al primer arranque se crean tres cuentas de demostración, una por perfil, con
contraseñas **aleatorias** que se escriben en `backend/.credenciales_demo.txt`
(permisos 600, ignorado por git). Para regenerarlas, vacía la tabla `usuarios`
(o borra la base) y vuelve a arrancar.

Pruebas del backend (SQLite en memoria, sin tocar PostgreSQL):

```bash
cd backend && ../../../strand_api/bin/python -m pytest
```

## Arquitectura

```
cyberlab/
├── backend/                 FastAPI + SQLAlchemy (venv ../../strand_api)
│   ├── app/
│   │   ├── config.py        ajustes LAB_* (entorno o backend/.env)
│   │   ├── db.py            motor y sesiones de base de datos
│   │   ├── models.py        usuarios, sesiones, accesos, eventos de seguridad
│   │   ├── seguridad.py     scrypt, tokens, bloqueo, auditoría
│   │   ├── deps.py          sesión actual, control de roles, CSRF
│   │   ├── semilla.py       cuentas de demostración aleatorias
│   │   └── routers/         auth (login/logout/yo) · admin
│   └── tests/
└── frontend/                React 19 + TypeScript + Vite + Tailwind v4
    └── src/
        ├── lib/             cliente API, contexto de sesión, árbol de módulos
        ├── components/      consola (barra + menú por perfil), UI
        └── pages/           login, administración, mi cuenta, módulos por fase
```

### Seguridad implementada (fase 1)

| Control | Cómo |
| --- | --- |
| Contraseñas | scrypt (n=2¹⁴, r=8, p=1), sal de 16 bytes, comparación en tiempo constante; política de 10+ caracteres con mayúsculas, minúsculas y números |
| Sesiones | token aleatorio de 32 bytes en cookie `HttpOnly` + `SameSite=Strict`; en la base solo su SHA-256; caducan a las 8 h o tras 60 min sin uso |
| CSRF | toda petición que cambia estado exige la cabecera `X-Lab-Solicitud` |
| Fuerza bruta | 5 fallos → cuenta bloqueada 5 min; mismo mensaje y mismo tiempo de respuesta exista o no el usuario |
| Roles | `ADMINISTRATOR`, `SATELLITE_OPERATOR`, `RED_TEAM`, comprobados en el backend en cada ruta; un intento denegado queda auditado |
| Revocación | cambiar el rol, desactivar la cuenta o restablecer la contraseña cierra sus sesiones; el administrador puede revocar cualquier sesión |
| Auditoría | historial de accesos (cada intento) y registro de eventos con severidad INFO/LOW/MEDIUM/HIGH/CRITICAL y entorno (`SISTEMA`, `OPERACIONES`, `SANDBOX_RED`) |

### Perfiles y módulos

| Módulo | Admin | Operador | Red Team | Fase |
| --- | :-: | :-: | :-: | :-: |
| Administración (usuarios, sesiones, accesos, registro) | ✓ | | | 1 |
| Administración · Satélite virtual (parámetros y umbrales) | ✓ | | | 5 |
| Mi cuenta (sesión e historial propio) | ✓ | ✓ | ✓ | 1 |
| Mission Control · Telemetry | ✓ | ✓ | | 2 |
| Mission Control · vista del sandbox (solo lectura) | ✓ | ✓ | | 5 |
| Scientific Data Center (City Mapping · Guildford) | ✓ | ✓ | | 3 |
| Cybersecurity Lab (6 escenarios, sandbox aislado) | ✓ | | ✓ | 3 |
| Security Operations Center (Blue Team) | ✓ | ✓ | | 4 |

## Plan por fases

1. **Arquitectura, base de datos y autenticación** — hecho.
2. **Motor de simulación, Mission Control y Telemetry** — hecho (ver abajo).
3. **Scientific Data Center y Cybersecurity Lab** — hecho (ver abajo).
4. **SOC y Blue Team** — hecho (ver abajo).
5. **Configuración del satélite, vista del sandbox para el Blue Team y cierre** — hecho (ver abajo).

## Fase 2: motor de simulación

`backend/app/simulacion/`: `parametros.py` (cada parámetro con su procedencia),
`motor.py` (física pura y determinista) y `servicio.py` (ciclo de 1 Hz, alertas,
historial y difusión por WebSocket).

- **Órbita**: circular con altura, inclinación y movimiento medio del TLE
  (periodo 100,2 min), rotación terrestre por GMST, Sol según la fecha, eclipse
  por sombra cilíndrica (~33 % de cada vuelta).
- **Enlace**: tres estaciones **virtuales** en lugares reales (Guildford,
  Bogotá, Svalbard), elevación mínima 5°; pérdida de espacio libre a la
  distancia real, Eb/N0, BER de FSK no coherente, pérdida de tramas. Los
  parámetros coinciden con el presupuesto de enlace del proyecto de grado.
- **EPS, OBC, ADCS, térmico**: modelos sencillos de balance y primer orden con
  parámetros **supuestos** (STRaND-1 no los publicó).
- **Tiempo**: ×20 por defecto (1 s real = 20 s simulados, una órbita ≈ 5 min);
  el administrador puede cambiarlo (×1…×120) o pausar.
- **Comandos**: lista cerrada (`PING`, `SAFE_MODE_ON/OFF`, `TX_ENABLE/DISABLE`,
  `DETUMBLE`, `REBOOT_OBC`); viajan por la subida y esperan en cola hasta el
  próximo contacto. Cualquier otro texto se rechaza y se audita.
- **Alertas**: umbrales supuestos con histéresis (`parametros.UMBRALES`); se
  guardan en `alertas_operacionales` y las críticas también en el registro de
  seguridad.
- **Historial**: `telemetria_simulada`, una muestra cada 5 s reales, 12 h de retención.

API: `GET /api/sim/{estado,historial,alertas,parametros,comandos}`,
`POST /api/sim/comandos`, `POST /api/sim/control` (admin), `WS /ws/telemetria`
(cookie de sesión, perfil operador/admin y origen permitido).

Para una segunda copia de pruebas sin tocar la que está en uso:
`LAB_CORS_ORIGENES='["http://localhost:5181"]' uvicorn … --port 8101` y
`LAB_API=http://127.0.0.1:8101 LAB_PUERTO=5181 npx vite`.

## Fase 3: datos científicos y escenarios de ataque

### Scientific Data Center (`backend/app/ciencia/`, `/api/ciencia/*`)

Misión **CITY-MAPPING-GLD** sobre Guildford. Los cinco conjuntos son
**sintéticos** (reglas alrededor del centro y del río Wey, semilla fija) y lo
dicen en sus metadatos, en la página y en cada descarga.

| Conjunto | Capa | Clasificación | Operador | Admin |
| --- | --- | --- | --- | --- |
| SDC-GLD-001 | huella y puntos de control | PUBLICO | ver · descargar | todo |
| SDC-GLD-002 | cobertura del suelo | INTERNO | ver · descargar | todo |
| SDC-GLD-003 | NDVI | INTERNO | ver · descargar | todo |
| SDC-GLD-004 | instalaciones (inventadas) | RESTRINGIDO | solo ver | todo |
| SDC-GLD-005 | escena L0 y calibración | CONFIDENCIAL | — | todo |

El Red Team no ve los originales. Cada denegación y cada descarga quedan
auditadas. **Integridad**: SHA-256 del JSON canónico, guardado en
`registro_integridad` y firmado con HMAC-SHA256; la clave se genera sola en
`backend/.clave_integridad` (600, ignorada por git). La verificación compara con
el registro firmado, así que recalcular el hash de la ficha no oculta un cambio.
Fondo cartográfico: OpenStreetMap / CARTO (requiere internet en el navegador).

### Cybersecurity Lab (`backend/app/sandbox.py`, `/api/red/*`)

Entorno `SANDBOX_RED`: un segundo satélite simulado (otra semilla), copias de los
conjuntos y una consola de estación terrena virtual con tres cuentas. Ningún
escenario ejecuta comandos del sistema, abre conexiones ni toca `OPERACIONES`.

| Escenario | Qué hace el atacante | Qué detecta el sistema |
| --- | --- | --- |
| 1 Unauthorized Access | intentos manuales o un diccionario fijo de 12 contraseñas contra las cuentas virtuales (`gs-mant` tiene una débil a propósito) | fallos, identidades inexistentes, bloqueo tras 5 fallos, acceso tras varios fallos (CRITICAL) |
| 2 Telemetry Manipulation | sobrescribe valores publicados (voltaje, carga, temperaturas, CPU, actitud, estado del enlace); el motor sigue con los reales | detectores de coherencia física: voltaje/carga, saltos térmicos o de actitud imposibles, enlace contra geometría |
| 3 Data Exfiltration | con sesión del escenario 1, «extrae» copias; el progreso se calcula a 16 kB/s supuestos, no se envía nada | DLP por volumen (48 kB) o por clasificación (20 % de un RESTRINGIDO/CONFIDENCIAL) |
| 4 Command Injection | escribe en la consola del satélite | gramática `OPCODE [ARG…]` y reglas (encadenamiento, SQL, rutas, control, longitud, opcodes privilegiados); la inyección se contiene y cierra la sesión |
| 5 Communication Interference | añade 0–40 dB de ruido, continuo o pulsado | Eb/N0 medido frente al que permite la geometría (déficit > 6 dB) |
| 6 Data Integrity Attack | reclasifica celdas, inserta un elemento o cambia metadatos; puede recalcular el hash | verificación contra el registro firmado y monitor automático cada 30 pasos |

Cada detección abre o escala un **incidente** (`incidentes`) y escribe en el
registro de seguridad con su severidad. El administrador ve el sandbox en
Mission Control (selector de entorno) y puede restablecerlo
(`POST /api/red/restablecer`). El SOC y el Blue Team (fase 4) trabajarán sobre
esos incidentes.

## Fase 4: Security Operations Center (`backend/app/soc.py`, `/api/soc/*`)

Para operador y administrador (Blue Team). Trabaja sobre los incidentes que
abren los detectores de la fase 3.

- **Panorama**: incidentes activos por severidad, accesos fallidos, eventos
  sospechosos, alertas de integridad, volumen extraído, cambios de
  configuración, actividad de usuarios y sesiones; barra de eventos por
  severidad (INFO, LOW, MEDIUM, HIGH, CRITICAL).
- **Blue Team**: cola de incidentes con ciclo DETECTADO → INVESTIGANDO →
  CONTENIDO → RESUELTO, evidencia del escenario, eventos relacionados, notas y
  cronología. Respuestas: cerrar la sesión virtual del intruso, bloquear
  transferencias, revocar una cuenta virtual (rota su contraseña), purgar
  telemetría inyectada, mitigar interferencia, restaurar un conjunto desde el
  original, verificar integridad, restaurar el satélite del sandbox y
  desactivar la cuenta del atacante (solo admin). Cada respuesta se audita y
  contiene el incidente; lanzada sin incidente, contiene los abiertos de su
  escenario.
- **Incident Timeline**: carriles por escenario con acciones del atacante,
  detecciones y respuestas.
- **Red Team**: marcador por escenario (acciones, detectados, contenidos,
  resueltos, MTTD, MTTR) y actividad del atacante.
- **Consola de eventos** con filtros, **informes** Markdown por incidente y
  general, y **notificaciones** emergentes de eventos HIGH/CRITICAL.

## Fase 5: configuración del satélite virtual y cierre

- **Configuración** (`backend/app/simulacion/configuracion.py`, pestaña *Satélite virtual* en
  Administración): el administrador cambia parámetros de ingeniería del modelo
  (potencia de TX, ganancia de la estación, pérdidas, elevación mínima, batería,
  generación solar, consumos, carga de entrada en modo seguro) y los umbrales de
  alerta, por separado en el satélite de operaciones y en el del sandbox. Cada valor
  tiene un rango; una petición con un valor fuera de rango no aplica ninguno.
  Frecuencia, tasa de bits y órbita son datos de la misión y no se configuran.
  Los cambios actúan en el motor al instante, se auditan como `configuracion`
  (el SOC los cuenta como cambios de configuración) y el valor pasa a rotularse
  **configurado**, también en la tabla de procedencia de Telemetry. Restaurar el
  satélite (SOC) o el sandbox vuelve a los valores base.
  API: `GET /api/sim/configuracion?entorno=…` (operador y admin; el sandbox también
  Red Team) y `POST /api/sim/configuracion?entorno=…` (solo admin; `parametros`,
  `umbrales` o `restaurar`).
- **Vista del sandbox para el Blue Team**: el operador puede elegir el entorno en
  Mission Control y ver, en solo lectura, la telemetría manipulada o interferida
  del sandbox. Sigue sin acceso al Cybersecurity Lab; responde desde el SOC.
- **Frontend**: cada página se carga de forma diferida (`React.lazy`); el fragmento
  inicial baja a ~255 kB y three.js, Leaflet y Recharts solo se descargan con su página.
- **Prueba de extremo a extremo** (`tests/test_flujo_completo.py`): los seis
  escenarios, el operador viendo las consecuencias, un incidente por escenario,
  respuesta y cierre del Blue Team, informe, y vuelta del satélite y los datos al
  estado original sin que operaciones se entere (criterios de validación 6–10).

## Procedencia de los valores

El laboratorio distingue siempre el origen de cada valor, y la interfaz lo rotula:

- **Documentado** — parámetros publicados de STRaND-1 (p. ej. 437,568 MHz,
  9600 bit/s FSK, CubeSat 3U), con su fuente.
- **Supuesto de ingeniería** — valores razonables sin fuente específica.
- **Simulado** — generado por el motor del laboratorio.
- **Configurado** — cambiado por el administrador (fase 5); deja de ser un dato de la misión.

Ningún valor simulado se presentará como telemetría histórica real de STRaND-1;
la telemetría real vive en la plataforma `telemetria_strand1/`.
