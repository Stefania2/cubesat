"""Cybersecurity Lab: los seis escenarios del Red Team sobre el sandbox aislado.
Perfiles RED_TEAM y ADMINISTRATOR; restablecer el sandbox, solo el administrador."""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import sandbox
from ..ciencia.catalogo import ficha
from ..db import obtener_db
from ..deps import requiere_rol
from ..models import ConjuntoCientifico, CuentaVirtual, Entorno, EventoSeguridad, Exfiltracion, Incidente, Rol, Severidad, Usuario
from ..seguridad import registrar_evento
from ..simulacion.servicio import gestor

router = APIRouter(prefix="/api/red", tags=["cybersecurity lab"])
rojo = requiere_rol(Rol.RED_TEAM, Rol.ADMINISTRATOR)
solo_admin = requiere_rol(Rol.ADMINISTRATOR)
SB = Entorno.SANDBOX_RED


def _sim():
    return gestor[SB]


@router.get("/estado")
def estado(u: Usuario = Depends(rojo), db: Session = Depends(obtener_db)):
    sandbox.actualizar_exfiltraciones(db)
    db.commit()
    sim = _sim()
    exf = db.query(Exfiltracion).filter_by(actor_id=u.id).order_by(Exfiltracion.id.desc()).limit(10).all()
    conjuntos = {c.id: c for c in db.query(ConjuntoCientifico).filter_by(entorno=SB)}
    return {
        "incursion": sandbox.INCURSIONES.get(u.id),
        "cuentas": [{"usuario": c.usuario, "descripcion": c.descripcion, "intentos": c.intentos_fallidos,
                     "bloqueada": bool(c.bloqueada_hasta and sandbox._utc(c.bloqueada_hasta) > sandbox.ahora()),
                     "revocada": c.revocada} for c in db.query(CuentaVirtual).order_by(CuentaVirtual.id)],
        "diccionario": sandbox.DICCIONARIO,
        "conjuntos": [ficha(c) for c in sorted(conjuntos.values(), key=lambda c: c.codigo)],
        "exfiltraciones": [{"id": x.id, "codigo": conjuntos[x.conjunto_id].codigo if x.conjunto_id in conjuntos else "?",
                            "clasificacion": conjuntos[x.conjunto_id].clasificacion.value if x.conjunto_id in conjuntos else "?",
                            "bytes_total": x.bytes_total, "bytes": sandbox.transferido(x) if x.estado == "EN_CURSO" else
                            (x.bytes_total if x.estado == "COMPLETADA" else sandbox.transferido(x)),
                            "tasa_bps": x.tasa_bps, "inicio": x.inicio, "estado": x.estado, "detectada": x.detectada,
                            "incidente_id": x.incidente_id} for x in exf],
        "manipulaciones": [{"grupo": g, "campo": c, "valor": m["valor"]} for (g, c), m in sim.manipulaciones.items()],
        "interferencia": {k: v for k, v in sim.interferencia.items() if k != "actor_id"},
        "comandos": list(sandbox.COMANDOS),
    }


@router.get("/consecuencias")
def consecuencias(u: Usuario = Depends(rojo), db: Session = Depends(obtener_db)):
    """Lo que el sistema registró en el sandbox (alertas, detecciones, incidentes)."""
    ev = (db.query(EventoSeguridad).filter_by(entorno=SB)
          .order_by(EventoSeguridad.ts.desc(), EventoSeguridad.id.desc()).limit(60).all())
    inc = db.query(Incidente).order_by(Incidente.id.desc()).limit(20).all()
    return {"eventos": [{"id": e.id, "ts": e.ts, "severidad": e.severidad.value, "categoria": e.categoria,
                         "descripcion": e.descripcion, "propio": e.actor_id == u.id} for e in ev],
            "incidentes": [{"id": i.id, "abierto": i.abierto, "escenario": i.escenario, "titulo": i.titulo,
                            "severidad": i.severidad.value, "estado": i.estado, "propio": i.actor_id == u.id,
                            "hechos": len(i.detalle.get("hechos", []))} for i in inc if i.actor_id in (u.id, None)]}


# ── 1. Acceso no autorizado ──────────────────────────────────────────────
class Intento(BaseModel):
    usuario: str = Field(min_length=1, max_length=60)
    contrasena: str = Field(default="", max_length=120)


@router.post("/acceso/intento")
def intento(p: Intento, u: Usuario = Depends(rojo), db: Session = Depends(obtener_db)):
    r = sandbox.intento_acceso(db, u, p.usuario, p.contrasena)
    db.commit()
    return r


class Objetivo(BaseModel):
    usuario: str = Field(min_length=1, max_length=60)


@router.post("/acceso/diccionario")
def diccionario(p: Objetivo, u: Usuario = Depends(rojo), db: Session = Depends(obtener_db)):
    r = sandbox.ataque_diccionario(db, u, p.usuario)
    db.commit()
    return r


@router.post("/acceso/salir")
def salir(u: Usuario = Depends(rojo)):
    sandbox.INCURSIONES.pop(u.id, None)
    return {"incursion": None}


# ── 2. Manipulación de telemetría ────────────────────────────────────────
CAMPOS = {("eps", "voltaje"): float, ("eps", "soc"): float, ("termico", "interna"): float, ("termico", "bateria"): float,
          ("obc", "cpu"): float, ("adcs", "roll"): float, ("adcs", "pitch"): float, ("adcs", "yaw"): float,
          ("enlace", "downlink"): str, ("enlace", "uplink"): str}
VALORES_ENLACE = {"ADQUIRIDO", "SIN ENLACE", "TX DESACTIVADO", "NOMINAL"}


class Manipulacion(BaseModel):
    grupo: str
    campo: str
    valor: float | str


@router.post("/telemetria/manipular")
def manipular(p: Manipulacion, u: Usuario = Depends(rojo), db: Session = Depends(obtener_db)):
    tipo = CAMPOS.get((p.grupo, p.campo))
    if tipo is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Ese campo no se puede manipular en este escenario.")
    if tipo is float:
        try:
            valor = float(p.valor)
        except ValueError:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Se esperaba un número.") from None
        if not -1000 <= valor <= 1000:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Valor fuera de rango.")
    else:
        valor = str(p.valor).upper()
        if valor not in VALORES_ENLACE:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"Valores admitidos: {', '.join(sorted(VALORES_ENLACE))}.")
    _sim().manipulaciones[(p.grupo, p.campo)] = {"valor": valor, "actor_id": u.id}
    registrar_evento(db, Severidad.INFO, "escritura_telemetria", f"Escritura en el flujo de telemetría del sandbox ({p.grupo}.{p.campo})",
                     actor=u, entorno=SB)
    db.commit()
    return {"manipulaciones": len(_sim().manipulaciones)}


@router.post("/telemetria/limpiar")
def limpiar(u: Usuario = Depends(rojo)):
    _sim().manipulaciones.clear()
    return {"manipulaciones": 0}


# ── 3. Exfiltración ──────────────────────────────────────────────────────
class Codigo(BaseModel):
    codigo: str = Field(min_length=3, max_length=40)


@router.post("/exfiltracion")
def exfiltrar(p: Codigo, u: Usuario = Depends(rojo), db: Session = Depends(obtener_db)):
    if u.id not in sandbox.INCURSIONES:
        registrar_evento(db, Severidad.MEDIUM, "exfiltracion_sin_acceso", f"Intento de extraer {p.codigo} sin sesión en la estación",
                         actor=u, entorno=SB)
        db.commit()
        raise HTTPException(status.HTTP_403_FORBIDDEN,
                            "Sin acceso a la estación virtual: primero consigue una sesión (escenario 1).")
    if not db.query(ConjuntoCientifico).filter_by(entorno=SB, codigo=p.codigo).first():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conjunto no encontrado en el sandbox.")
    x = sandbox.iniciar_exfiltracion(db, u, p.codigo)
    db.commit()
    return {"id": x.id, "bytes_total": x.bytes_total, "tasa_bps": x.tasa_bps}


# ── 4. Inyección de comandos ─────────────────────────────────────────────
class Linea(BaseModel):
    linea: str = Field(min_length=1, max_length=500)


@router.post("/consola")
def consola(p: Linea, u: Usuario = Depends(rojo), db: Session = Depends(obtener_db)):
    r = sandbox.analizar_comando(db, u, p.linea, _sim())
    db.commit()
    return r


# ── 5. Interferencia ─────────────────────────────────────────────────────
class Interferencia(BaseModel):
    nivel_db: float = Field(ge=0, le=40)
    modo: Literal["continuo", "pulsado"] = "continuo"


@router.post("/interferencia")
def interferencia(p: Interferencia, u: Usuario = Depends(rojo), db: Session = Depends(obtener_db)):
    _sim().interferencia = {"nivel_db": p.nivel_db, "modo": p.modo, "actor_id": u.id if p.nivel_db else None}
    registrar_evento(db, Severidad.INFO, "ruido_rf", f"Ruido añadido al canal del sandbox: {p.nivel_db:g} dB ({p.modo})",
                     actor=u, entorno=SB)
    db.commit()
    return _sim().interferencia | {"actor_id": None}


# ── 6. Integridad de datos ───────────────────────────────────────────────
class Alteracion(BaseModel):
    codigo: str = Field(min_length=3, max_length=40)
    tipo: Literal["reclasificar", "insertar", "metadatos"]
    recalcular_hash: bool = False


@router.post("/integridad/alterar")
def alterar(p: Alteracion, u: Usuario = Depends(rojo), db: Session = Depends(obtener_db)):
    try:
        r = sandbox.alterar(db, u, p.codigo, p.tipo, p.recalcular_hash)
    except Exception:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conjunto no encontrado en el sandbox.") from None
    db.commit()
    return r


@router.post("/integridad/verificar")
def verificar(p: Codigo, u: Usuario = Depends(rojo), db: Session = Depends(obtener_db)):
    r = sandbox.verificar_copia(db, p.codigo, u.id)
    db.commit()
    return r


# ── Restablecer ──────────────────────────────────────────────────────────
@router.post("/restablecer")
def restablecer(u: Usuario = Depends(solo_admin), db: Session = Depends(obtener_db)):
    sandbox.restablecer(db, _sim())
    registrar_evento(db, Severidad.MEDIUM, "sandbox_restablecido", f"{u.username} restableció el sandbox del Red Team", actor=u,
                     entorno=SB)
    db.commit()
    return {"ok": True}
