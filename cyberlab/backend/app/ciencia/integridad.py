"""Integridad de los conjuntos científicos.

- El hash es SHA-256 del JSON canónico (claves ordenadas, sin espacios) del
  contenido y los metadatos: el mismo dato da siempre el mismo hash.
- El registro de integridad guarda ese hash firmado con HMAC-SHA256 y una
  clave del servidor. Un atacante que modifique un archivo y recalcule su hash
  no puede falsificar la firma sin la clave, así que la verificación lo detecta.
- La clave se genera al azar la primera vez y se guarda en
  `backend/.clave_integridad` (permisos 600, ignorada por git).
"""
import hashlib
import hmac
import json
import os
import secrets
from pathlib import Path

from ..config import ajustes


def canonico(contenido: dict, metadatos: dict) -> bytes:
    return json.dumps({"contenido": contenido, "metadatos": metadatos}, sort_keys=True,
                      separators=(",", ":"), ensure_ascii=False).encode()


def sha256(contenido: dict, metadatos: dict) -> str:
    return hashlib.sha256(canonico(contenido, metadatos)).hexdigest()


_clave: bytes | None = None


def clave() -> bytes:
    global _clave
    if _clave is None:
        ruta: Path = ajustes.archivo_clave_integridad
        if ruta.exists():
            _clave = bytes.fromhex(ruta.read_text().strip())
        else:
            _clave = secrets.token_bytes(32)
            fd = os.open(ruta, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w") as f:
                f.write(_clave.hex())
    return _clave


def firmar(h: str) -> str:
    return hmac.new(clave(), h.encode(), hashlib.sha256).hexdigest()


def firma_valida(h: str, firma: str) -> bool:
    return hmac.compare_digest(firmar(h), firma)
