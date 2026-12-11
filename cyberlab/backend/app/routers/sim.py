"""Satélite virtual: estado, historial, alertas, comandos, configuración y WebSocket de telemetría.
Operador y administrador; el control del motor (velocidad, pausa) y la configuración, solo el administrador.
El operador también puede observar el sandbox (solo lectura) para ver lo que el Red Team le hace."""
import asyncio
import contextlib
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..config import ajustes
from ..db import SesionDB, obtener_db
from ..deps import requiere_rol
from ..models import AlertaOperacional, ComandoSimulado, Entorno, MuestraTelemetria, Rol, Severidad, Usuario, ahora
from ..seguridad import registrar_evento, sesion_valida
from ..simulacion import configuracion
from ..simulacion.motor import COMANDOS
from ..simulacion.parametros import ESTACIONES, tabla
from ..simulacion.servicio import gestor

router = APIRouter(tags=["satélite virtual"])
AZUL = (Rol.ADMINISTRATOR, Rol.SATELLITE_OPERATOR)
operacion = requiere_rol(*AZUL)
solo_admin = requiere_rol(Rol.ADMINISTRATOR)


ACCESO = {Entorno.OPERACIONES: AZUL, Entorno.SANDBOX_RED: (Rol.ADMINISTRATOR, Rol.SATELLITE_OPERATOR, Rol.RED_TEAM)}


def _sim(entorno: Entorno = Entorno.OPERACIONES):
    return gestor[entorno]


def lectura(entorno: Entorno = Entorno.OPERACIONES, u: Usuario = Depends(requiere_rol(*Rol))) -> Entorno:
    """OPERACIONES: operador y admin. SANDBOX: también el Red Team. El resto, 403."""
    if u.rol not in ACCESO.get(entorno, ()):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Tu perfil no tiene acceso a la telemetría de ese entorno.")
    return entorno


@router.get("/api/sim/estado")
def estado(entorno: Entorno = Depends(lectura)):
    s = _sim(entorno)
    return {**s.mensaje(), "traza": s.motor.traza()}


@router.get("/api/sim/historial")
def historial(minutos: int = Query(15, ge=1, le=720), entorno: Entorno = Depends(lectura),
              db: Session = Depends(obtener_db)):
    """Muestras guardadas (una cada 5 s reales) de los últimos `minutos` reales."""
    filas = (db.query(MuestraTelemetria)
             .filter(MuestraTelemetria.entorno == entorno,
                     MuestraTelemetria.ts >= ahora() - timedelta(minutes=minutos))
             .order_by(MuestraTelemetria.ts, MuestraTelemetria.id).all())
    return [{k: f.datos[k] for k in ("t_sim", "orbita", "enlace", "eps", "obc", "adcs", "termico") if k in f.datos}
            for f in filas]


@router.get("/api/sim/alertas")
def alertas(solo_activas: bool = False, limite: int = Query(100, ge=1, le=500), entorno: Entorno = Depends(lectura),
            db: Session = Depends(obtener_db)):
    q = db.query(AlertaOperacional).filter_by(entorno=entorno)
    if solo_activas:
        q = q.filter_by(activa=True)
    return [{"id": a.id, "ts": a.ts, "t_sim": a.t_sim, "subsistema": a.subsistema, "variable": a.variable,
             "nivel": a.nivel, "valor": a.valor, "umbral": a.umbral, "mensaje": a.mensaje, "activa": a.activa,
             "resuelta": a.resuelta}
            for a in q.order_by(AlertaOperacional.ts.desc(), AlertaOperacional.id.desc()).limit(limite)]


@router.get("/api/sim/parametros")
def parametros(_: Usuario = Depends(operacion)):
    """Valores vigentes del satélite de operaciones; lo que cambió el administrador sale como «configurado»."""
    s = _sim()
    filas = [{**x, "valor": s.motor.config[x["clave"]], "procedencia": configuracion.CONFIGURADO,
              "fuente": f"Configurado por el administrador (base: {x['valor']} {x['unidad']}, {x['procedencia']})".replace(" ,", ",")}
             if x["clave"] in s.motor.config else x for x in tabla()]
    return {"parametros": filas, "estaciones": ESTACIONES,
            "umbrales": [{"subsistema": sub, "variable": v, "comparacion": op, "aviso": a, "critico": c, "unidad": u,
                          "procedencia": configuracion.CONFIGURADO if f"{sub}/{v}" in s.umbrales else "supuesto"}
                         for sub, v, _, op, a, c, u in configuracion.umbrales_vigentes(s)]}


class PeticionComando(BaseModel):
    comando: str = Field(min_length=1, max_length=80)


@router.get("/api/sim/comandos")
def comandos(_: Usuario = Depends(operacion), db: Session = Depends(obtener_db)):
    recientes = (db.query(ComandoSimulado).filter_by(entorno=Entorno.OPERACIONES)
                 .order_by(ComandoSimulado.ts.desc(), ComandoSimulado.id.desc()).limit(30).all())
    autores = {u.id: u.username for u in db.query(Usuario).all()}
    return {"catalogo": COMANDOS,
            "recientes": [{"id": c.id, "ts": c.ts, "comando": c.comando, "estado": c.estado, "resultado": c.resultado,
                           "ejecutado": c.ejecutado, "autor": autores.get(c.usuario_id)} for c in recientes]}


@router.post("/api/sim/comandos", status_code=202)
def enviar_comando(p: PeticionComando, u: Usuario = Depends(operacion), db: Session = Depends(obtener_db)):
    """Solo comandos de la lista autorizada. Se encolan y se ejecutan en el próximo contacto."""
    texto = p.comando.strip().upper()
    if texto not in COMANDOS:
        db.add(ComandoSimulado(entorno=Entorno.OPERACIONES, usuario_id=u.id, comando=p.comando[:80],
                               estado="RECHAZADO", resultado="Comando fuera de la lista autorizada", ejecutado=ahora()))
        registrar_evento(db, Severidad.MEDIUM, "comando_rechazado",
                         f"{u.username} envió un comando no autorizado: «{p.comando[:60]}»", actor=u,
                         entorno=Entorno.OPERACIONES)
        db.commit()
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Comando fuera de la lista autorizada.")
    c = ComandoSimulado(entorno=Entorno.OPERACIONES, usuario_id=u.id, comando=texto, estado="EN_COLA")
    db.add(c)
    db.flush()
    _sim().motor.encolar(texto, u.username, c.id)
    registrar_evento(db, Severidad.INFO, "comando", f"{u.username} encoló {texto}", actor=u,
                     entorno=Entorno.OPERACIONES, datos={"comando_id": c.id})
    db.commit()
    return {"id": c.id, "estado": c.estado,
            "nota": "Se ejecutará en cuanto el satélite tenga contacto con una estación."}


class Control(BaseModel):
    factor: float | None = Field(default=None, ge=1, le=120)
    pausada: bool | None = None


@router.post("/api/sim/control")
def control(p: Control, entorno: Entorno = Entorno.OPERACIONES, u: Usuario = Depends(solo_admin),
            db: Session = Depends(obtener_db)):
    s = _sim(entorno)
    cambios = []
    if p.factor is not None and p.factor != s.factor:
        cambios.append(f"velocidad ×{s.factor:g} → ×{p.factor:g}")
        s.factor = p.factor
    if p.pausada is not None and p.pausada != s.pausada:
        cambios.append("pausada" if p.pausada else "reanudada")
        s.pausada = p.pausada
    if cambios:
        registrar_evento(db, Severidad.MEDIUM, "configuracion", f"{u.username} cambió la simulación: {', '.join(cambios)}",
                         actor=u, entorno=Entorno.OPERACIONES)
        db.commit()
    return {"factor": s.factor, "pausada": s.pausada}


class Umbral(BaseModel):
    aviso: float
    critico: float


class Configuracion(BaseModel):
    parametros: dict[str, float] = Field(default_factory=dict)
    umbrales: dict[str, Umbral] = Field(default_factory=dict)
    restaurar: bool = False


@router.get("/api/sim/configuracion")
def ver_configuracion(entorno: Entorno = Depends(lectura)):
    return configuracion.estado(_sim(entorno))


@router.post("/api/sim/configuracion")
def configurar(p: Configuracion, entorno: Entorno = Entorno.OPERACIONES, u: Usuario = Depends(solo_admin),
               db: Session = Depends(obtener_db)):
    if entorno not in ACCESO:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Entorno sin satélite.")
    s = _sim(entorno)
    if p.restaurar:
        n = configuracion.restaurar(s)
        cambios = [f"restaurados {n} valores base"] if n else []
    else:
        try:
            cambios = configuracion.aplicar(s, p.parametros, {k: (x.aviso, x.critico) for k, x in p.umbrales.items()})
        except ValueError as e:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from None
    if cambios:
        registrar_evento(db, Severidad.MEDIUM, "configuracion",
                         f"{u.username} configuró el satélite de {entorno.value}: {'; '.join(cambios)}",
                         actor=u, entorno=entorno, datos={"cambios": cambios})
        db.commit()
    return {**configuracion.estado(s), "cambios": cambios}


@router.websocket("/ws/telemetria")
async def ws_telemetria(ws: WebSocket, entorno: Entorno = Entorno.OPERACIONES):
    # Origen: evita que una página de otro sitio abra el socket con la cookie del usuario.
    origen = ws.headers.get("origin")
    if origen and origen not in ajustes.cors_origenes:
        await ws.close(code=4403)
        return
    with SesionDB() as db:
        s = sesion_valida(db, ws.cookies.get(ajustes.cookie_nombre))
        permitido = s is not None and s.usuario.rol in ACCESO.get(entorno, ())
    if not permitido:
        await ws.close(code=4401)
        return
    await ws.accept()
    sim = _sim(entorno)
    cola: asyncio.Queue = asyncio.Queue(maxsize=30)
    sim.suscriptores.add(cola)
    try:
        await ws.send_json({"tipo": "historial", "muestras": list(sim.buffer)[-300:]})
        await ws.send_json({"tipo": "muestra", **sim.mensaje(), "traza": sim.motor.traza()})
        while True:
            m = await cola.get()
            await ws.send_json({"tipo": "muestra", **m})
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        sim.suscriptores.discard(cola)
        with contextlib.suppress(Exception):
            await ws.close()
