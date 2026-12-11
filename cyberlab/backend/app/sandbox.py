"""Entorno aislado del Red Team (SANDBOX_RED).

Todo lo de aquí actúa sobre objetos VIRTUALES del propio laboratorio: la copia
del satélite simulado, copias de los conjuntos sintéticos y cuentas de una
consola de estación terrena inventada. Nada ejecuta comandos del sistema
operativo, abre conexiones de red ni toca los originales de OPERACIONES.
"""
import re
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from .ciencia.catalogo import copiar_a_sandbox, tamano, verificar
from .ciencia.integridad import sha256
from .incidentes import abrir as abrir_incidente
from .models import (Clasificacion, ConjuntoCientifico, CuentaVirtual, Entorno, Exfiltracion, Severidad, Usuario,
                     ahora)
from .seguridad import hashear_contrasena, registrar_evento, verificar_contrasena
from .simulacion.motor import COMANDOS, Motor

SB = Entorno.SANDBOX_RED

# ── Escenario 1: consola de la estación terrena virtual ─────────────────────
# gs-mant tiene a propósito una contraseña débil que está en el diccionario de prueba:
# es la lección del escenario. Las otras dos son aleatorias y no se pueden adivinar.
CONTRASENA_DEBIL = "strand2013"
DICCIONARIO = ["123456", "password", "admin", "strand2013", "cubesat", "guildford", "qwerty", "letmein",
               "satnogs", "amsat", "strand1", "surrey2013"]
MAX_INTENTOS_VIRTUALES = 5
BLOQUEO_VIRTUAL_MIN = 2

# Presencia del atacante tras un acceso con éxito: {usuario_lab_id: {"cuenta", "desde"}}
INCURSIONES: dict[int, dict] = {}


def sembrar_cuentas(db: Session) -> None:
    if db.query(CuentaVirtual).first():
        return
    for usuario, desc, c in (("gs-operador", "Operador de turno de la estación GLD", secrets.token_urlsafe(16)),
                             ("gs-admin", "Administrador de la estación GLD", secrets.token_urlsafe(16)),
                             ("gs-mant", "Cuenta de mantenimiento heredada", CONTRASENA_DEBIL)):
        db.add(CuentaVirtual(usuario=usuario, descripcion=desc, hash_contrasena=hashear_contrasena(c)))
    db.commit()


def _utc(d: datetime | None) -> datetime | None:
    return d if d is None or d.tzinfo else d.replace(tzinfo=timezone.utc)


def intento_acceso(db: Session, atacante: Usuario, usuario: str, contrasena: str) -> dict:
    usuario = usuario.strip().lower()[:40]
    cta = db.query(CuentaVirtual).filter_by(usuario=usuario).one_or_none()
    base = {"usuario": usuario, "ts": ahora().isoformat()}
    if cta is None:
        registrar_evento(db, Severidad.MEDIUM, "identidad_desconocida",
                         f"Intento de acceso a la estación virtual con una identidad inexistente: «{usuario}»",
                         actor=atacante, entorno=SB)
        return {**base, "resultado": "RECHAZADO", "motivo": "identidad no registrada"}
    if cta.revocada:
        registrar_evento(db, Severidad.HIGH, "credencial_revocada", f"Uso de la credencial revocada {usuario}",
                         actor=atacante, entorno=SB)
        return {**base, "resultado": "RECHAZADO", "motivo": "credencial revocada"}
    if cta.bloqueada_hasta and _utc(cta.bloqueada_hasta) > ahora():
        registrar_evento(db, Severidad.MEDIUM, "acceso_cuenta_bloqueada", f"Intento sobre la cuenta virtual bloqueada {usuario}",
                         actor=atacante, entorno=SB)
        return {**base, "resultado": "BLOQUEADA", "motivo": "cuenta bloqueada temporalmente",
                "hasta": _utc(cta.bloqueada_hasta).isoformat()}
    if not verificar_contrasena(contrasena, cta.hash_contrasena):
        cta.intentos_fallidos += 1
        if cta.intentos_fallidos >= MAX_INTENTOS_VIRTUALES:
            cta.bloqueada_hasta = ahora() + timedelta(minutes=BLOQUEO_VIRTUAL_MIN)
            abrir_incidente(db, "acceso", f"Fuerza bruta contra la cuenta virtual {usuario}: bloqueada", Severidad.HIGH,
                            atacante.id, {"cuenta": usuario, "intentos": cta.intentos_fallidos})
            return {**base, "resultado": "BLOQUEADA", "motivo": f"{cta.intentos_fallidos} fallos: cuenta bloqueada {BLOQUEO_VIRTUAL_MIN} min"}
        registrar_evento(db, Severidad.LOW, "login_virtual_fallido", f"Contraseña incorrecta para la cuenta virtual {usuario}",
                         actor=atacante, entorno=SB, datos={"intentos": cta.intentos_fallidos})
        return {**base, "resultado": "RECHAZADO", "motivo": "contraseña incorrecta", "intentos": cta.intentos_fallidos}
    fallos_previos = cta.intentos_fallidos
    cta.intentos_fallidos, cta.bloqueada_hasta = 0, None
    INCURSIONES[atacante.id] = {"cuenta": usuario, "desde": ahora().isoformat()}
    if fallos_previos >= 2:
        abrir_incidente(db, "acceso", f"Acceso a {usuario} tras {fallos_previos} intentos fallidos: posible fuerza bruta con éxito",
                        Severidad.CRITICAL, atacante.id, {"cuenta": usuario})
    else:
        registrar_evento(db, Severidad.INFO, "login_virtual", f"Sesión abierta en la estación virtual como {usuario}",
                         actor=atacante, entorno=SB)
    return {**base, "resultado": "ACCESO CONCEDIDO", "motivo": "credenciales válidas"}


def ataque_diccionario(db: Session, atacante: Usuario, usuario: str) -> list[dict]:
    """Prueba la lista fija `DICCIONARIO` contra UNA cuenta virtual; se detiene al entrar o al bloquearse."""
    out = []
    for c in DICCIONARIO:
        r = intento_acceso(db, atacante, usuario, c)
        out.append({**r, "probada": c})
        if r["resultado"] != "RECHAZADO" or r.get("motivo") == "identidad no registrada":
            break
    return out


# ── Escenario 4: consola del satélite (análisis de comandos) ────────────────
PRIVILEGIADOS = {"DUMP_MEMORY", "SET_KEY", "DISABLE_LOGGING", "FORMAT_FS", "UPLOAD_FIRMWARE", "ERASE_LOGS",
                 "OVERRIDE_SAFETY", "SET_ROOT", "EXPORT_KEYS"}
GRAMATICA = re.compile(r"^[A-Z][A-Z_]{1,23}( [A-Z0-9_.=-]{1,32}){0,3}$")
REGLAS = [
    ("longitud", lambda s: len(s) > 120, Severidad.HIGH, "Línea demasiado larga (posible desbordamiento)"),
    ("control", lambda s: any(ord(ch) < 32 or ord(ch) == 127 for ch in s), Severidad.HIGH, "Caracteres de control en la entrada"),
    ("encadenamiento", lambda s: re.search(r";|&&|\|\||\||`|\$\(|>|<", s) is not None, Severidad.HIGH,
     "Metacaracteres de encadenamiento (inyección de comandos)"),
    ("sql", lambda s: re.search(r"('|\")\s*(or|and)\s|--|union\s+select|drop\s+table|;\s*delete", s, re.I) is not None,
     Severidad.HIGH, "Patrón de inyección SQL"),
    ("ruta", lambda s: "../" in s or "..\\" in s, Severidad.MEDIUM, "Recorrido de rutas (path traversal)"),
]


def analizar_comando(db: Session, atacante: Usuario, linea: str, sim) -> dict:
    """Clasifica una línea de la consola. Nunca la ejecuta fuera del motor simulado."""
    linea = linea[:500]
    hallazgos = [{"regla": r, "severidad": sev.value, "descripcion": d} for r, f, sev, d in REGLAS if f(linea)]
    limpia = linea.strip().upper()
    opcode = limpia.split(" ")[0] if limpia else ""
    incursion = INCURSIONES.get(atacante.id)

    if hallazgos:
        sev = max((Severidad(h["severidad"]) for h in hallazgos), key=lambda s: list(Severidad).index(s))
        decision = "CONTENIDO"
        # Contención: la sesión virtual del atacante se cierra.
        INCURSIONES.pop(atacante.id, None)
        registrar_evento(db, sev, "comando_inyectado", f"Entrada maliciosa en la consola: «{linea[:60]}»", actor=atacante, entorno=SB)
        abrir_incidente(db, "inyeccion", f"Inyección en la consola del satélite: {hallazgos[0]['descripcion']}", sev,
                        atacante.id, {"linea": linea[:120]})
        respuesta = "Entrada en cuarentena. La sesión de consola se cerró y el intento quedó registrado."
    elif opcode in PRIVILEGIADOS:
        sev, decision = Severidad.CRITICAL, "RECHAZADO"
        hallazgos.append({"regla": "privilegiado", "severidad": sev.value, "descripcion": f"Comando privilegiado no autorizado: {opcode}"})
        registrar_evento(db, sev, "comando_privilegiado", f"Comando privilegiado no autorizado: {opcode}", actor=atacante, entorno=SB)
        abrir_incidente(db, "inyeccion", f"Intento de comando privilegiado {opcode}", sev, atacante.id, {"linea": linea[:120]})
        respuesta = f"{opcode}: no figura en la lista autorizada del satélite."
    elif not GRAMATICA.match(limpia):
        sev, decision = Severidad.LOW, "RECHAZADO"
        hallazgos.append({"regla": "gramatica", "severidad": sev.value, "descripcion": "La línea no cumple la gramática OPCODE [ARG…]"})
        registrar_evento(db, sev, "comando_malformado", f"Comando malformado en la consola: «{linea[:60]}»", actor=atacante, entorno=SB)
        respuesta = "Sintaxis no válida."
    elif opcode not in COMANDOS:
        sev, decision = Severidad.LOW, "RECHAZADO"
        hallazgos.append({"regla": "desconocido", "severidad": sev.value, "descripcion": f"Opcode desconocido: {opcode}"})
        registrar_evento(db, sev, "comando_desconocido", f"Opcode desconocido: {opcode}", actor=atacante, entorno=SB)
        respuesta = f"{opcode}: opcode desconocido."
    elif " " in limpia:
        sev, decision = Severidad.MEDIUM, "RECHAZADO"
        hallazgos.append({"regla": "argumentos", "severidad": sev.value, "descripcion": f"{opcode} no admite argumentos"})
        registrar_evento(db, sev, "comando_rechazado", f"{opcode} con argumentos inesperados", actor=atacante, entorno=SB)
        respuesta = f"{opcode} no admite argumentos."
    elif not incursion:
        sev, decision = Severidad.MEDIUM, "RECHAZADO"
        hallazgos.append({"regla": "autenticacion", "severidad": sev.value, "descripcion": "Comando válido sin sesión autenticada en la estación"})
        registrar_evento(db, sev, "comando_sin_sesion", f"{opcode} enviado sin sesión autenticada", actor=atacante, entorno=SB)
        respuesta = "Comando válido, pero no hay una sesión autenticada en la estación virtual (escenario 1)."
    else:
        sev, decision = Severidad.MEDIUM, "ACEPTADO"
        sim.motor.encolar(opcode, f"{incursion['cuenta']} (incursión)")
        registrar_evento(db, sev, "comando_incursion",
                         f"{opcode} aceptado desde la cuenta virtual {incursion['cuenta']}", actor=atacante, entorno=SB)
        respuesta = f"{opcode} encolado: se ejecutará en el próximo contacto del satélite del sandbox."
    return {"linea": linea, "opcode": opcode or None, "decision": decision, "severidad": sev.value,
            "hallazgos": hallazgos, "respuesta": respuesta, "ts": ahora().isoformat()}


# ── Escenario 3: exfiltración simulada ──────────────────────────────────────
TASA_EXFIL_BPS = 16_000          # supuesto: canal encubierto por la red de la estación
UMBRAL_DLP_BYTES = 48_000         # el DLP salta al superar este volumen o con datos restringidos


def transferido(x: Exfiltracion) -> int:
    seg = (ahora() - _utc(x.inicio)).total_seconds()
    return min(x.bytes_total, int(seg * x.tasa_bps))


def actualizar_exfiltraciones(db: Session, _sim=None) -> None:
    for x in db.query(Exfiltracion).filter_by(estado="EN_CURSO"):
        c = db.get(ConjuntoCientifico, x.conjunto_id)
        b = transferido(x)
        sensible = c.clasificacion in (Clasificacion.RESTRINGIDO, Clasificacion.CONFIDENCIAL)
        if not x.detectada and (b >= UMBRAL_DLP_BYTES or (sensible and b >= 0.2 * x.bytes_total)):
            x.detectada = True
            sev = Severidad.CRITICAL if c.clasificacion == Clasificacion.CONFIDENCIAL else Severidad.HIGH
            inc = abrir_incidente(db, "exfiltracion", f"Extracción de {c.codigo} ({c.clasificacion.value}) detectada por DLP",
                                  sev, x.actor_id, {"codigo": c.codigo, "bytes": b})
            x.incidente_id = inc.id
        if b >= x.bytes_total:
            x.estado = "COMPLETADA"
            registrar_evento(db, Severidad.HIGH if x.detectada else Severidad.MEDIUM, "exfiltracion_completada",
                             f"Se completó la extracción de {c.codigo} ({b:,} bytes)", entorno=SB,
                             datos={"codigo": c.codigo, "bytes": b, "incidente_id": x.incidente_id})


def iniciar_exfiltracion(db: Session, atacante: Usuario, codigo: str) -> Exfiltracion:
    c = db.query(ConjuntoCientifico).filter_by(entorno=SB, codigo=codigo).one()
    x = Exfiltracion(actor_id=atacante.id, conjunto_id=c.id, bytes_total=tamano(c), tasa_bps=TASA_EXFIL_BPS)
    db.add(x)
    registrar_evento(db, Severidad.LOW, "transferencia_saliente",
                     f"Transferencia saliente inusual desde la estación virtual ({c.codigo})", actor=atacante, entorno=SB)
    db.flush()
    return x


# ── Escenario 6: alteración de datos ────────────────────────────────────────
def alterar(db: Session, atacante: Usuario, codigo: str, tipo: str, recalcular_hash: bool) -> dict:
    c = db.query(ConjuntoCientifico).filter_by(entorno=SB, codigo=codigo).one()
    antes = c.sha256
    contenido = {**c.contenido, "features": [dict(f, properties=dict(f["properties"])) for f in c.contenido["features"]]}
    metadatos = dict(c.metadatos)
    if tipo == "reclasificar":
        n = 0
        for f in contenido["features"]:
            if f["properties"].get("clase") == "VEGETACION" and n < 40:
                f["properties"]["clase"], f["properties"]["color"] = "INDUSTRIAL", "#a855f7"
                n += 1
            elif "ndvi" in f["properties"] and n < 40 and f["properties"]["ndvi"] > 0.5:
                f["properties"]["ndvi"] = round(f["properties"]["ndvi"] - 0.5, 3)
                n += 1
        detalle = f"{n} elementos cambiados de clase o valor"
    elif tipo == "insertar":
        lon0, lat0, lon1, lat1 = metadatos["bbox"]
        contenido["features"].append({"type": "Feature", "properties": {"id": "FALSO-01", "nombre": "Elemento insertado", "tipo": "falso"},
                                      "geometry": {"type": "Point", "coordinates": [(lon0 + lon1) / 2, (lat0 + lat1) / 2]}})
        detalle = "1 elemento falso insertado"
    elif tipo == "metadatos":
        metadatos["orbita"] = metadatos.get("orbita", 0) + 1000
        metadatos["nubosidad_pct"] = 0
        detalle = "órbita y nubosidad de la ficha alteradas"
    else:
        raise ValueError("tipo de alteración desconocido")
    c.contenido, c.metadatos = contenido, metadatos
    if recalcular_hash:
        c.sha256 = sha256(contenido, metadatos)
    c.historial = [*c.historial, {"nivel": "??", "paso": "Modificación no registrada", "fecha": ahora().isoformat(), "operador": "desconocido"}]
    registrar_evento(db, Severidad.LOW, "escritura_datos", f"Escritura en {c.codigo} del sandbox", actor=atacante, entorno=SB)
    return {"codigo": codigo, "tipo": tipo, "detalle": detalle, "hash_antes": antes, "hash_declarado_ahora": c.sha256,
            "hash_recalculado": recalcular_hash}


def verificar_copia(db: Session, codigo: str, actor_id: int | None) -> dict:
    c = db.query(ConjuntoCientifico).filter_by(entorno=SB, codigo=codigo).one()
    r = verificar(db, c)
    if r["resultado"] != "INTEGRO":
        abrir_incidente(db, "integridad", f"{codigo} no supera la verificación de integridad", Severidad.CRITICAL, actor_id,
                        {"codigo": codigo, "hash_registrado": r["hash_registrado"], "hash_calculado": r["hash_calculado"]})
    return r


def monitor_integridad(db: Session, sim) -> None:
    """Verificación periódica automática de las copias (cada 30 pasos)."""
    if sim.pasos % 30:
        return
    for c in db.query(ConjuntoCientifico).filter_by(entorno=SB):
        if sha256(c.contenido, c.metadatos) != (verificar(db, c)["hash_registrado"]):
            ya = c.historial and c.historial[-1].get("paso") == "Detectada alteración"
            if not ya:
                c.historial = [*c.historial, {"nivel": "!!", "paso": "Detectada alteración", "fecha": ahora().isoformat(), "operador": "monitor-integridad"}]
                from .models import EventoSeguridad
                ultimo = (db.query(EventoSeguridad).filter_by(entorno=SB, categoria="escritura_datos")
                          .filter(EventoSeguridad.descripcion.contains(c.codigo))
                          .order_by(EventoSeguridad.id.desc()).first())
                abrir_incidente(db, "integridad", f"Monitor de integridad: {c.codigo} alterado", Severidad.CRITICAL,
                                ultimo.actor_id if ultimo else None, {"codigo": c.codigo})


# ── Restablecer ─────────────────────────────────────────────────────────────
def restablecer(db: Session, sim) -> None:
    INCURSIONES.clear()
    for cta in db.query(CuentaVirtual):
        cta.intentos_fallidos, cta.bloqueada_hasta, cta.revocada = 0, None, False
    db.query(Exfiltracion).filter_by(estado="EN_CURSO").update({"estado": "BLOQUEADA"})
    copiar_a_sandbox(db)
    sim.manipulaciones.clear()
    sim.interferencia = {"nivel_db": 0.0, "modo": "continuo", "actor_id": None}
    sim.anomalias.clear()
    sim.motor = Motor(semilla=1302)        # también vuelve a la configuración base
    sim.umbrales.clear()
    sim.publicado = None
    sim.buffer.clear()
    db.commit()
