from collections.abc import Iterator

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import ajustes


class Base(DeclarativeBase):
    pass


def crear_motor(url: str):
    kwargs = {"pool_pre_ping": True}
    if url.startswith("sqlite"):
        # Las pruebas usan SQLite en memoria compartida entre hilos.
        from sqlalchemy.pool import StaticPool
        kwargs = {"connect_args": {"check_same_thread": False}, "poolclass": StaticPool}
    return create_engine(url, **kwargs)


motor = crear_motor(ajustes.database_url)
SesionDB = sessionmaker(bind=motor, autoflush=False, expire_on_commit=False)


def obtener_db() -> Iterator[Session]:
    db = SesionDB()
    try:
        yield db
    finally:
        db.close()
