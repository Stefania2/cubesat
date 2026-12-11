"""Catálogo científico: originales protegidos, copias del sandbox, permisos e integridad."""
from datetime import datetime

from sqlalchemy.orm import Session

from ..models import Clasificacion, ConjuntoCientifico, Entorno, RegistroIntegridad, Rol
from . import generador
from .integridad import firma_valida, firmar, sha256

ORDEN = [Clasificacion.PUBLICO, Clasificacion.INTERNO, Clasificacion.RESTRINGIDO, Clasificacion.CONFIDENCIAL]

# Hasta qué clasificación puede ver y descargar cada perfil los ORIGINALES.
# El Red Team no tiene acceso a originales: solo a las copias del sandbox, a través de los escenarios.
PERMISOS: dict[Rol, tuple[Clasificacion | None, Clasificacion | None]] = {
    Rol.ADMINISTRATOR: (Clasificacion.CONFIDENCIAL, Clasificacion.CONFIDENCIAL),
    Rol.SATELLITE_OPERATOR: (Clasificacion.RESTRINGIDO, Clasificacion.INTERNO),
    Rol.RED_TEAM: (None, None),
}


def permite(rol: Rol, clasificacion: Clasificacion, accion: str) -> bool:
    tope = PERMISOS[rol][0 if accion == "ver" else 1]
    return tope is not None and ORDEN.index(clasificacion) <= ORDEN.index(tope)


def sembrar_originales(db: Session) -> int:
    if db.query(ConjuntoCientifico).filter_by(entorno=Entorno.OPERACIONES).first():
        return 0
    conjuntos, t = generador.generar()
    for c in conjuntos:
        h = sha256(c["contenido"], c["metadatos"])
        db.add(ConjuntoCientifico(entorno=Entorno.OPERACIONES, codigo=c["codigo"], titulo=c["titulo"],
                                  mision=generador.MISION, capa=c["capa"], clasificacion=Clasificacion(c["clasificacion"]),
                                  adquirido=t, metadatos=c["metadatos"], contenido=c["contenido"], sha256=h,
                                  historial=c["historial"]))
        if not db.query(RegistroIntegridad).filter_by(codigo=c["codigo"]).first():
            db.add(RegistroIntegridad(codigo=c["codigo"], sha256=h, firma=firmar(h)))
    db.commit()
    return len(conjuntos)


def copiar_a_sandbox(db: Session) -> None:
    """Rehace las copias del sandbox a partir de los originales (estado limpio)."""
    from ..models import Exfiltracion
    ids = [c.id for c in db.query(ConjuntoCientifico).filter_by(entorno=Entorno.SANDBOX_RED)]
    if ids:
        db.query(Exfiltracion).filter(Exfiltracion.conjunto_id.in_(ids)).delete(synchronize_session=False)
        db.query(ConjuntoCientifico).filter(ConjuntoCientifico.id.in_(ids)).delete(synchronize_session=False)
    for o in db.query(ConjuntoCientifico).filter_by(entorno=Entorno.OPERACIONES).order_by(ConjuntoCientifico.codigo):
        db.add(ConjuntoCientifico(entorno=Entorno.SANDBOX_RED, codigo=o.codigo, titulo=o.titulo, mision=o.mision,
                                  capa=o.capa, clasificacion=o.clasificacion, adquirido=o.adquirido,
                                  metadatos=dict(o.metadatos), contenido=o.contenido, sha256=o.sha256,
                                  historial=list(o.historial), origen_id=o.id))
    db.commit()


def verificar(db: Session, c: ConjuntoCientifico) -> dict:
    """Comprueba el contenido contra el registro firmado (no contra el hash de la propia ficha)."""
    calculado = sha256(c.contenido, c.metadatos)
    reg = db.query(RegistroIntegridad).filter_by(codigo=c.codigo).one_or_none()
    firma_ok = reg is not None and firma_valida(reg.sha256, reg.firma)
    integro = firma_ok and calculado == reg.sha256
    if not firma_ok:
        motivo = "El registro de integridad no tiene una firma válida."
    elif integro:
        motivo = "El contenido coincide con el hash registrado y firmado."
    elif c.sha256 == calculado:
        motivo = "La ficha declara un hash recalculado que no coincide con el registro firmado: el archivo fue alterado y se intentó ocultar."
    else:
        motivo = "El contenido no coincide con el hash registrado: el archivo fue alterado."
    return {"codigo": c.codigo, "entorno": c.entorno.value, "hash_registrado": reg.sha256 if reg else None,
            "firma_registro_valida": firma_ok, "hash_declarado": c.sha256, "hash_calculado": calculado,
            "resultado": "INTEGRO" if integro else "ALTERADO", "motivo": motivo,
            "verificado": datetime.now().astimezone().isoformat()}


def tamano(c: ConjuntoCientifico) -> int:
    from .integridad import canonico
    return len(canonico(c.contenido, c.metadatos))


def ficha(c: ConjuntoCientifico, rol: Rol | None = None) -> dict:
    d = {"id": c.id, "codigo": c.codigo, "titulo": c.titulo, "mision": c.mision, "capa": c.capa,
         "clasificacion": c.clasificacion.value, "adquirido": c.adquirido.isoformat(), "metadatos": c.metadatos,
         "sha256": c.sha256, "historial": c.historial, "entorno": c.entorno.value, "bytes": tamano(c),
         "elementos": len(c.contenido.get("features", []))}
    if rol is not None:
        d["permisos"] = {"ver": permite(rol, c.clasificacion, "ver"), "descargar": permite(rol, c.clasificacion, "descargar")}
    return d
