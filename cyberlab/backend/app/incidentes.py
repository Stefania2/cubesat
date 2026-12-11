"""Incidentes: un detector abre uno (o reutiliza el abierto del mismo escenario y actor)."""
from sqlalchemy.orm import Session

from .models import Entorno, Incidente, Severidad, ahora
from .seguridad import registrar_evento

RANGO = [Severidad.INFO, Severidad.LOW, Severidad.MEDIUM, Severidad.HIGH, Severidad.CRITICAL]


def abrir(db: Session, escenario: str, titulo: str, severidad: Severidad, actor_id: int | None,
          detalle: dict | None = None, entorno: Entorno = Entorno.SANDBOX_RED) -> Incidente:
    inc = (db.query(Incidente).filter(Incidente.escenario == escenario, Incidente.actor_id == actor_id,
                                      Incidente.estado != "RESUELTO").order_by(Incidente.id.desc()).first())
    nuevo = inc is None
    if nuevo:
        inc = Incidente(escenario=escenario, titulo=titulo, severidad=severidad, actor_id=actor_id, detalle={})
        db.add(inc)
        db.flush()
    elif RANGO.index(severidad) > RANGO.index(inc.severidad):
        # Escala: el título pasa a describir el hecho más grave.
        inc.severidad, inc.titulo = severidad, titulo
    hechos = list(inc.detalle.get("hechos", []))
    hechos.append({"ts": ahora().isoformat(), "titulo": titulo, **(detalle or {})})
    inc.detalle = {**inc.detalle, "hechos": hechos[-50:]}
    inc.actualizado = ahora()
    registrar_evento(db, severidad, f"incidente_{escenario}",
                     f"{'Incidente abierto' if nuevo else f'Incidente #{inc.id} actualizado'}: {titulo}",
                     entorno=entorno, datos={"incidente_id": inc.id, **(detalle or {})})
    return inc
