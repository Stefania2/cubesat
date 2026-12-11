from app.ciencia import generador
from app.ciencia.integridad import sha256
from app.models import ConjuntoCientifico, Entorno, EventoSeguridad
from conftest import CSRF, entrar


def test_generador_determinista_y_sintetico():
    a, _ = generador.generar()
    b, _ = generador.generar()
    assert [sha256(x["contenido"], x["metadatos"]) for x in a] == [sha256(x["contenido"], x["metadatos"]) for x in b]
    assert all(x["metadatos"]["naturaleza"] == "SINTETICO" for x in a)
    clases = {f["properties"]["clase"] for f in a[1]["contenido"]["features"]}
    assert {"AGUA", "URBANO_DENSO", "RESIDENCIAL", "VEGETACION"} <= clases   # el río y la ciudad aparecen


def test_catalogo_y_permisos_por_perfil(cliente):
    entrar(cliente, "operador")
    fichas = {f["codigo"]: f for f in cliente.get("/api/ciencia/conjuntos").json()}
    assert len(fichas) == 5
    assert fichas["SDC-GLD-004"]["permisos"] == {"ver": True, "descargar": False}
    assert fichas["SDC-GLD-005"]["permisos"] == {"ver": False, "descargar": False}
    assert cliente.get("/api/ciencia/conjuntos/SDC-GLD-002/capa").json()["type"] == "FeatureCollection"
    assert cliente.get("/api/ciencia/conjuntos/SDC-GLD-005/capa").status_code == 403
    assert cliente.get("/api/ciencia/conjuntos/SDC-GLD-004/descarga").status_code == 403
    d = cliente.get("/api/ciencia/conjuntos/SDC-GLD-002/descarga")
    assert d.status_code == 200 and "SINTÉTICO" in d.text and d.headers["x-content-sha256"] == fichas["SDC-GLD-002"]["sha256"]
    entrar(cliente, "redteam")
    assert cliente.get("/api/ciencia/conjuntos").status_code == 403
    entrar(cliente, "admin")
    assert cliente.get("/api/ciencia/conjuntos/SDC-GLD-005/descarga").status_code == 200


def test_denegaciones_y_descargas_auditadas(cliente, db):
    entrar(cliente, "operador")
    cliente.get("/api/ciencia/conjuntos/SDC-GLD-005/capa")
    cliente.get("/api/ciencia/conjuntos/SDC-GLD-001/descarga")
    cats = [e.categoria for e in db.query(EventoSeguridad)]
    assert "acceso_datos_denegado" in cats and "descarga_datos" in cats


def test_originales_integros(cliente):
    entrar(cliente, "operador")
    for codigo in ("SDC-GLD-001", "SDC-GLD-003"):
        r = cliente.post(f"/api/ciencia/conjuntos/{codigo}/verificar", headers=CSRF).json()
        assert r["resultado"] == "INTEGRO" and r["firma_registro_valida"]


def test_sandbox_es_una_copia_separada(cliente, db):
    orig = db.query(ConjuntoCientifico).filter_by(entorno=Entorno.OPERACIONES).count()
    copias = db.query(ConjuntoCientifico).filter_by(entorno=Entorno.SANDBOX_RED).all()
    assert orig == len(copias) == 5 and all(c.origen_id for c in copias)
