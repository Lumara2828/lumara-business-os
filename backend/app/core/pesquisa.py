"""Melhoria nº 24: pesquisa que ignora acentos e maiúsculas («oleo» encontra «Óleo»)."""
from sqlalchemy import func


def termo(texto: str) -> str:
    t = texto.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{t}%"


def contem(coluna, texto: str):
    return func.unaccent(func.coalesce(coluna, "")).ilike(func.unaccent(termo(texto)), escape="\\")
