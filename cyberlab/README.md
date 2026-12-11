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
| Mi cuenta (sesión e historial propio) | ✓ | ✓ | ✓ | 1 |
| Mission Control · Telemetry | ✓ | ✓ | | 2 |
| Scientific Data Center (City Mapping · Guildford) | ✓ | ✓ | | 3 |
| Cybersecurity Lab (6 escenarios, sandbox aislado) | ✓ | | ✓ | 3 |
| Security Operations Center (Blue Team) | ✓ | ✓ | | 4 |

## Plan por fases

1. **Arquitectura, base de datos y autenticación** — hecho.
2. **Motor de simulación, Mission Control y Telemetry** — hecho (ver abajo).
3. Scientific Data Center (mapa sintético de Guildford con Leaflet, metadatos,
   hashes, control de acceso) y los seis escenarios del Cybersecurity Lab sobre
   una copia aislada del estado.
4. SOC: línea temporal de incidentes, Blue Team (detectar, bloquear sesiones,
   revocar credenciales, restaurar, verificar integridad, informes).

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

## Procedencia de los valores

El laboratorio distinguirá siempre tres orígenes, y la interfaz los rotulará:

- **Documentado** — parámetros publicados de STRaND-1 (p. ej. 437,568 MHz,
  9600 bit/s FSK, CubeSat 3U), con su fuente.
- **Supuesto de ingeniería** — valores razonables sin fuente específica.
- **Simulado** — generado por el motor del laboratorio.

Ningún valor simulado se presentará como telemetría histórica real de STRaND-1;
la telemetría real vive en la plataforma `telemetria_strand1/`.
