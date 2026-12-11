"""Security Operations Center (Blue Team): operador y administrador."""
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import soc
from ..db import obtener_db
from ..deps import requiere_rol
from ..models import Entorno, EventoSeguridad, Incidente, Rol, Severidad, Usuario
from ..simulacion.servicio import gestor

router = APIRouter(prefix="/api/soc", tags=["SOC"])
azul = requiere_rol(Rol.ADMINISTRATOR, Rol.SATELLITE_OPERATOR)
ORDEN = [s.value for s in Severidad]


def _incidente(db: Session, iid: int) -> Incidente:
    i = db.get(Incidente, iid)
    if i is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Incidente no encontrado.")
    return i


def _evento(e: EventoSeguridad, us: dict[int, str]) -> dict:
    return {"id": e.id, "ts": soc._iso(e.ts), "severidad": e.severidad.value, "categoria": e.categoria,
            "entorno": e.entorno.value, "actor": us.get(e.actor_id) if e.actor_id else None, "descripcion": e.descripcion,
            "incidente_id": (e.datos or {}).get("incidente_id")}


@router.get("/resumen")
def resumen(_: Usuario = Depends(azul), db: Session = Depends(obtener_db)):
    return soc.resumen(db)


@router.get("/eventos")
def eventos(severidad_min: str = "INFO", entorno: Entorno | None = None, categoria: str | None = None,
            desde_id: int = 0, limite: int = Query(300, ge=1, le=2000), _: Usuario = Depends(azul),
            db: Session = Depends(obtener_db)):
    q = db.query(EventoSeguridad).filter(EventoSeguridad.id > desde_id,
                                         EventoSeguridad.severidad.in_([Severidad(s) for s in ORDEN[ORDEN.index(severidad_min):]]))
    if entorno:
        q = q.filter(EventoSeguridad.entorno == entorno)
    if categoria:
        q = q.filter(EventoSeguridad.categoria.like(f"%{categoria}%"))
    us = soc._usuarios(db)
    return [_evento(e, us) for e in q.order_by(EventoSeguridad.ts.desc(), EventoSeguridad.id.desc()).limit(limite)]


@router.get("/incidentes")
def incidentes(_: Usuario = Depends(azul), db: Session = Depends(obtener_db)):
    us = soc._usuarios(db)
    return [soc.resumen_incidente(i, us) for i in db.query(Incidente).order_by(Incidente.abierto.desc(), Incidente.id.desc())]


@router.get("/incidentes/{iid}")
def incidente(iid: int, _: Usuario = Depends(azul), db: Session = Depends(obtener_db)):
    i = _incidente(db, iid)
    us = soc._usuarios(db)
    d = i.detalle or {}
    return {**soc.resumen_incidente(i, us), "hechos": d.get("hechos", []), "notas": d.get("notas", []),
            "acciones_realizadas": d.get("acciones", []), "eventos": [_evento(e, us) for e in soc.relacionados(db, i)],
            "evidencia": soc.evidencia(db, i, gestor[Entorno.SANDBOX_RED])}


class CambioEstado(BaseModel):
    estado: str
    nota: str | None = Field(default=None, max_length=500)


@router.post("/incidentes/{iid}/estado")
def estado(iid: int, p: CambioEstado, u: Usuario = Depends(azul), db: Session = Depends(obtener_db)):
    i = _incidente(db, iid)
    try:
        soc.cambiar_estado(db, i, p.estado, u, p.nota)
    except ValueError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from None
    db.commit()
    return soc.resumen_incidente(i, soc._usuarios(db))


class Nota(BaseModel):
    texto: str = Field(min_length=1, max_length=1000)


@router.post("/incidentes/{iid}/nota")
def nota(iid: int, p: Nota, u: Usuario = Depends(azul), db: Session = Depends(obtener_db)):
    i = _incidente(db, iid)
    soc._anotar(i, "notas", {"ts": soc.ahora().isoformat(), "autor": u.username, "texto": p.texto})
    if i.estado == "DETECTADO":
        soc.cambiar_estado(db, i, "INVESTIGANDO", u, None)
    db.commit()
    return {"ok": True}


@router.get("/acciones")
def acciones(_: Usuario = Depends(azul)):
    return soc.ACCIONES


class Respuesta(BaseModel):
    accion: str
    incidente_id: int | None = None
    objetivo: str | None = Field(default=None, max_length=60)


@router.post("/respuesta")
def respuesta(p: Respuesta, u: Usuario = Depends(azul), db: Session = Depends(obtener_db)):
    if p.accion not in soc.ACCIONES:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Acción desconocida.")
    i = _incidente(db, p.incidente_id) if p.incidente_id else None
    try:
        r = soc.responder(db, u, p.accion, gestor[Entorno.SANDBOX_RED], i, p.objetivo)
    except PermissionError as e:
        raise HTTPException(status.HTTP_403_FORBIDDEN, str(e)) from None
    except ValueError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from None
    db.commit()
    return r


@router.get("/marcador")
def marcador(_: Usuario = Depends(azul), db: Session = Depends(obtener_db)):
    return soc.marcador(db)


@router.get("/incidentes/{iid}/informe")
def informe_incidente(iid: int, _: Usuario = Depends(azul), db: Session = Depends(obtener_db)):
    md = soc.informe_incidente(db, _incidente(db, iid))
    return Response(md, media_type="text/markdown; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="incidente-{iid}.md"'})


@router.get("/informe")
def informe(_: Usuario = Depends(azul), db: Session = Depends(obtener_db)):
    return Response(soc.informe_global(db), media_type="text/markdown; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="informe-seguridad.md"'})
