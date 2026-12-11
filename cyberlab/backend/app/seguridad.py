"""Contraseñas, tokens de sesión y auditoría.

- Contraseñas: scrypt de la biblioteca estándar (función de derivación con
  coste de memoria, recomendada por OWASP), sal aleatoria de 16 bytes y
  comparación en tiempo constante. Formato: ``scrypt$n$r$p$sal_hex$hash_hex``.
- Tokens: 32 bytes aleatorios; en la base solo se guarda su SHA-256.
"""
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from .config import ajustes
from .models import Acceso, Entorno, EventoSeguridad, Sesion, Severidad, Usuario, ahora

_N, _R, _P, _LARGO = 2**14, 8, 1, 32
LONGITUD_MINIMA = 10


def hashear_contrasena(contrasena: str) -> str:
    sal = secrets.token_bytes(16)
    h = hashlib.scrypt(contrasena.encode(), salt=sal, n=_N, r=_R, p=_P, dklen=_LARGO)
    return f"scrypt${_N}${_R}${_P}${sal.hex()}${h.hex()}"


def verificar_contrasena(contrasena: str, guardado: str) -> bool:
    try:
        esquema, n, r, p, sal, h = guardado.split("$")
        if esquema != "scrypt":
            return False
        calc = hashlib.scrypt(contrasena.encode(), salt=bytes.fromhex(sal), n=int(n), r=int(r), p=int(p),
                              dklen=len(bytes.fromhex(h)))
        return hmac.compare_digest(calc, bytes.fromhex(h))
    except (ValueError, TypeError):
        return False


# Hash de relleno: verificar contra él cuando el usuario no existe iguala el
# tiempo de respuesta y no delata qué nombres de usuario son válidos.
_HASH_RELLENO = hashear_contrasena(secrets.token_urlsafe(16))


def verificar_relleno(contrasena: str) -> None:
    verificar_contrasena(contrasena, _HASH_RELLENO)


def validar_politica(contrasena: str) -> str | None:
    """Devuelve el motivo de rechazo o None si la contraseña es aceptable."""
    if len(contrasena) < LONGITUD_MINIMA:
        return f"La contraseña debe tener al menos {LONGITUD_MINIMA} caracteres."
    if contrasena.lower() == contrasena or contrasena.upper() == contrasena or not any(c.isdigit() for c in contrasena):
        return "La contraseña debe combinar mayúsculas, minúsculas y números."
    return None


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def abrir_sesion(db: Session, usuario: Usuario, ip: str | None, agente: str | None) -> str:
    token = secrets.token_urlsafe(32)
    t = ahora()
    db.add(Sesion(token_hash=hash_token(token), usuario_id=usuario.id, creada=t, ultima_actividad=t,
                  expira=t + timedelta(minutes=ajustes.sesion_minutos), ip=ip, agente=(agente or "")[:255]))
    return token


def _utc(d: datetime) -> datetime:
    # SQLite devuelve fechas sin zona; PostgreSQL con zona. Se normaliza a UTC.
    from datetime import timezone
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def sesion_valida(db: Session, token: str | None) -> Sesion | None:
    """Devuelve la sesión si sigue viva; si caducó, la cierra y devuelve None."""
    if not token:
        return None
    s = db.query(Sesion).filter_by(token_hash=hash_token(token)).one_or_none()
    if s is None or s.revocada:
        return None
    t = ahora()
    motivo = None
    if _utc(s.expira) <= t:
        motivo = "caducada"
    elif _utc(s.ultima_actividad) + timedelta(minutes=ajustes.inactividad_minutos) <= t:
        motivo = "inactividad"
    elif not s.usuario.activo:
        motivo = "cuenta desactivada"
    if motivo:
        s.revocada, s.motivo_cierre = True, motivo
        db.commit()
        return None
    s.ultima_actividad = t
    db.commit()
    return s


def esta_bloqueado(u: Usuario) -> bool:
    return u.bloqueado_hasta is not None and _utc(u.bloqueado_hasta) > ahora()


def registrar_acceso(db: Session, username: str, usuario: Usuario | None, exito: bool, motivo: str,
                     ip: str | None, agente: str | None) -> None:
    db.add(Acceso(username_intentado=username[:80], usuario_id=usuario.id if usuario else None,
                  exito=exito, motivo=motivo, ip=ip, agente=(agente or "")[:255]))


def registrar_evento(db: Session, severidad: Severidad, categoria: str, descripcion: str,
                     actor: Usuario | None = None, entorno: Entorno = Entorno.SISTEMA,
                     datos: dict | None = None) -> None:
    db.add(EventoSeguridad(severidad=severidad, categoria=categoria, descripcion=descripcion,
                           actor_id=actor.id if actor else None, entorno=entorno, datos=datos))
