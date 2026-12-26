"""Controlo de qualidade dos lotes.

- Todo o lote novo de produto acabado ou intermédio nasce em quarentena.
- Em quarentena ou rejeitado, não pode ser vendido nem usado na produção (só dado como perda).
- A Produção regista medições, rejeita e volta a pôr em quarentena. Só a CEO aprova, e só ela
  tira um lote de «rejeitado».
- Os controlos registados são imutáveis: uma correcção é um novo controlo.
"""
from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.audit import registar
from app.core.errors import ErroNegocio, nao_encontrado, proibido
from app.core.permissions import P
from app.core.tempo import hoje
from app.dependencies import Contexto
from app.modules.stock import service as stock
from app.modules.stock.models import ControloQualidade, Lote

ROTULO_QUALIDADE = {"quarentena": "Em quarentena", "aprovado": "Aprovado", "rejeitado": "Rejeitado"}


@dataclass
class DadosControlo:
    decisao: str | None = None
    ph: Decimal | None = None
    ph_metodo: str | None = None
    ph_nao_aplicavel: bool = False
    aspecto: str | None = None
    peso_g: Decimal | None = None
    observacoes: str | None = None


def registar_controlo(db: Session, ctx: Contexto, lote_id, d: DadosControlo) -> ControloQualidade:
    from app.modules.producao.models import NaoConformidade
    lote = db.get(Lote, lote_id)
    if lote is None:
        raise nao_encontrado("Lote")
    stock.bloquear_artigo(db, lote.artigo_id)  # o mesmo bloqueio das saídas: não se vende um lote a meio de uma decisão
    db.refresh(lote)
    metodo, aspecto, obs = ((v or "").strip() or None for v in (d.ph_metodo, d.aspecto, d.observacoes))
    if d.ph is not None and d.ph_nao_aplicavel:
        raise ErroNegocio("ph_incoerente", "Indique o valor de pH ou marque «não se aplica», não os dois.")
    if d.ph is not None and not metodo:
        raise ErroNegocio("ph_sem_metodo", "Indique como mediu o pH (ex.: medidor ou fitas, solução a 1%).")
    if d.decisao is None and not (d.ph is not None or aspecto or d.peso_g is not None or obs):
        raise ErroNegocio("controlo_vazio", "Registe pelo menos uma medição ou observação.")

    antes = lote.estado_qualidade
    aprova = ctx.pode(P.QUALIDADE_APROVAR)
    if d.decisao is not None:
        if d.decisao == antes:
            raise ErroNegocio("sem_alteracao", f"O lote já está «{ROTULO_QUALIDADE[antes].lower()}».")
        if d.decisao == "aprovado":
            if not aprova:
                raise proibido("Só a CEO aprova lotes.")
            if not aspecto or (d.ph is None and not d.ph_nao_aplicavel):
                raise ErroNegocio("controlo_incompleto", "Para aprovar, registe o aspecto e o pH (ou marque que o pH não se aplica).")
            if lote.validade is not None and lote.validade < hoje():
                raise ErroNegocio("lote_expirado", "Este lote está fora de prazo e não pode ser aprovado.")
            if db.scalar(select(func.count()).where(NaoConformidade.lote_id == lote.id, NaoConformidade.estado == "aberta")):
                raise ErroNegocio("nao_conformidade_aberta", "Resolva primeiro as não conformidades abertas deste lote.")
        else:
            if antes == "rejeitado" and not aprova:
                raise proibido("Só a CEO altera um lote rejeitado.")
            if not obs:
                raise ErroNegocio("motivo_obrigatorio", "Indique o motivo nas observações.")
        lote.estado_qualidade = d.decisao
    c = ControloQualidade(lote_id=lote.id, decisao=d.decisao, ph=d.ph, ph_metodo=metodo, ph_nao_aplicavel=d.ph_nao_aplicavel,
                          aspecto=aspecto, peso_g=d.peso_g, observacoes=obs, registado_por_id=ctx.utilizador.id)
    db.add(c)
    db.flush()
    registar(db, utilizador_id=ctx.utilizador.id, accao="controlo_qualidade", entidade="lote", entidade_id=lote.id,
             resumo=f"Controlo do lote {lote.numero} de {lote.artigo.nome}"
                    + (f": {ROTULO_QUALIDADE[d.decisao].lower()}" if d.decisao else ""),
             alteracoes={"estado_qualidade": [antes, d.decisao]} if d.decisao else None, ip=ctx.ip)
    return c
