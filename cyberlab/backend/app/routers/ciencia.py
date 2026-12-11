"""Scientific Data Center: catálogo, capas, descarga controlada e integridad de los ORIGINALES."""
import json

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from ..ciencia.catalogo import ficha, permite, verificar
from ..ciencia.integridad import canonico
from ..db import obtener_db
from ..deps import requiere_rol
from ..models import ConjuntoCientifico, Entorno, Rol, Severidad, Usuario
from ..seguridad import registrar_evento

router = APIRouter(prefix="/api/ciencia", tags=["datos científicos"])
operacion = requiere_rol(Rol.ADMINISTRATOR, Rol.SATELLITE_OPERATOR)


def _original(db: Session, codigo: str) -> ConjuntoCientifico:
    c = db.query(ConjuntoCientifico).filter_by(entorno=Entorno.OPERACIONES, codigo=codigo).one_or_none()
    if c is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conjunto no encontrado.")
    return c


def _denegar(db: Session, u: Usuario, c: ConjuntoCientifico, accion: str):
    registrar_evento(db, Severidad.MEDIUM, "acceso_datos_denegado",
                     f"{u.username} ({u.rol.value}) intentó {accion} {c.codigo} ({c.clasificacion.value})",
                     actor=u, entorno=Entorno.OPERACIONES, datos={"codigo": c.codigo})
    db.commit()
    raise HTTPException(status.HTTP_403_FORBIDDEN,
                        f"Tu perfil no puede {accion} datos clasificados como {c.clasificacion.value}.")


@router.get("/conjuntos")
def conjuntos(u: Usuario = Depends(operacion), db: Session = Depends(obtener_db)):
    """Fichas de todos los conjuntos (los metadatos son visibles; el contenido, según permiso)."""
    return [ficha(c, u.rol) for c in
            db.query(ConjuntoCientifico).filter_by(entorno=Entorno.OPERACIONES).order_by(ConjuntoCientifico.codigo)]


@router.get("/conjuntos/{codigo}/capa")
def capa(codigo: str, u: Usuario = Depends(operacion), db: Session = Depends(obtener_db)):
    c = _original(db, codigo)
    if not permite(u.rol, c.clasificacion, "ver"):
        _denegar(db, u, c, "ver")
    if c.clasificacion.value in ("RESTRINGIDO", "CONFIDENCIAL"):
        registrar_evento(db, Severidad.INFO, "consulta_datos", f"{u.username} consultó {c.codigo} ({c.clasificacion.value})",
                         actor=u, entorno=Entorno.OPERACIONES, datos={"codigo": c.codigo})
        db.commit()
    return c.contenido


@router.get("/conjuntos/{codigo}/descarga")
def descarga(codigo: str, u: Usuario = Depends(operacion), db: Session = Depends(obtener_db)):
    c = _original(db, codigo)
    if not permite(u.rol, c.clasificacion, "descargar"):
        _denegar(db, u, c, "descargar")
    registrar_evento(db, Severidad.LOW if c.clasificacion.value in ("PUBLICO", "INTERNO") else Severidad.MEDIUM,
                     "descarga_datos", f"{u.username} descargó el original {c.codigo} ({c.clasificacion.value})",
                     actor=u, entorno=Entorno.OPERACIONES, datos={"codigo": c.codigo, "sha256": c.sha256})
    db.commit()
    cuerpo = json.dumps({"aviso": "DATO SINTÉTICO del STRaND-1 Cybersecurity Lab", **json.loads(canonico(c.contenido, c.metadatos)),
                         "sha256": c.sha256}, ensure_ascii=False, indent=1)
    return Response(cuerpo, media_type="application/geo+json",
                    headers={"Content-Disposition": f'attachment; filename="{c.codigo}.geojson"', "X-Content-SHA256": c.sha256})


@router.post("/conjuntos/{codigo}/verificar")
def verificar_original(codigo: str, u: Usuario = Depends(operacion), db: Session = Depends(obtener_db)):
    c = _original(db, codigo)
    r = verificar(db, c)
    if r["resultado"] != "INTEGRO":
        registrar_evento(db, Severidad.CRITICAL, "integridad_fallida", f"{c.codigo} (original) no supera la verificación",
                         actor=u, entorno=Entorno.OPERACIONES, datos=r)
        db.commit()
    return r
