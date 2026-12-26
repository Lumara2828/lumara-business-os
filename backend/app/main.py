"""Lumara Business OS — API.

Cada módulo de negócio é um router independente sobre a mesma base de dados;
módulos das fases seguintes (produção, stock, marketing, vendas, finanças…)
são acrescentados aqui sem alterar os existentes.
"""
import logging

from fastapi import FastAPI, Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded
from sqlalchemy.exc import DataError, IntegrityError
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.config import settings
from app.core.rate_limit import limiter
from app.modules.assistente.router import router as assistente
from app.modules.agenda.router import router as agenda
from app.modules.auditoria.router import router as auditoria
from app.modules.ausencias.router import router as ausencias
from app.modules.funcoes.router import router as funcoes
from app.modules.automacao.router import router as automacoes
from app.modules.auth.router import router as auth
from app.modules.configuracao.router import router as configuracao
from app.modules.dashboard.router import router as dashboard
from app.modules.equipa.router import router as equipa
from app.modules.eventos.router import router as eventos
from app.modules.financas.router import router as financas
from app.modules.ia.router import router as ia
from app.modules.integracoes.router import router as integracoes
from app.modules.marketing.router import router as marketing
from app.modules.notificacoes.router import router as notificacoes
from app.modules.ocorrencias.router import router as ocorrencias
from app.modules.responsabilidades.router import router as responsabilidades
from app.modules.procedimentos.router import router as procedimentos
from app.modules.relatorios.router import router as relatorios
from app.modules.producao.router import router as producao
from app.modules.rotina.router import router as rotina
from app.modules.stock.router import router as stock
from app.modules.tarefas.router import router as tarefas
from app.modules.vendas.router import router as vendas

log = logging.getLogger("lumara")

app = FastAPI(title="Lumara Business OS — API", version="6.0.0-fase6",
              docs_url="/docs" if settings.ambiente != "producao" else None, redoc_url=None,
              openapi_url="/openapi.json" if settings.ambiente != "producao" else None)
app.state.limiter = limiter
app.add_middleware(CORSMiddleware, allow_origins=settings.lista_cors, allow_methods=["*"],
                   allow_headers=["Authorization", "Content-Type"], expose_headers=["Content-Disposition"])


@app.middleware("http")
async def cabecalhos_seguranca(request: Request, call_next):
    resposta = await call_next(request)
    resposta.headers.setdefault("X-Content-Type-Options", "nosniff")
    resposta.headers.setdefault("X-Frame-Options", "DENY")
    resposta.headers.setdefault("Referrer-Policy", "no-referrer")
    resposta.headers.setdefault("Cache-Control", "no-store")
    return resposta


for r in (auth, equipa, tarefas, notificacoes, ocorrencias, responsabilidades, rotina, dashboard, auditoria, configuracao,
          stock, producao, marketing, ia, integracoes, vendas, eventos, financas, procedimentos, assistente, relatorios, automacoes, ausencias, funcoes, agenda):
    app.include_router(r)


def _erro(codigo: str, mensagem: str, detalhes=None) -> dict:
    corpo = {"codigo": codigo, "mensagem": mensagem}
    if detalhes is not None:
        corpo["detalhes"] = detalhes
    return corpo


@app.exception_handler(StarletteHTTPException)
async def erro_http(request: Request, exc: StarletteHTTPException):
    corpo = exc.detail if isinstance(exc.detail, dict) and "codigo" in exc.detail else _erro("erro_http", str(exc.detail))
    return JSONResponse(status_code=exc.status_code, content=corpo, headers=getattr(exc, "headers", None))


def _n(v) -> str:
    """Número no formato de Angola (vírgula decimal), sem casas inúteis."""
    t = f"{v}"
    return t.replace(".", ",")


# Melhoria nº 23: todas as mensagens de validação em português (nunca o texto em inglês da biblioteca).
TRADUCOES = {
    "missing": lambda c: "Campo obrigatório.",
    "string_too_short": lambda c: "Texto demasiado curto." if c.get("min_length", 1) <= 1 else f"Texto demasiado curto (mínimo {c['min_length']} caracteres).",
    "string_too_long": lambda c: f"Texto demasiado longo (máximo {c['max_length']} caracteres)." if "max_length" in c else "Texto demasiado longo.",
    "string_pattern_mismatch": lambda c: "Formato inválido.",
    "string_type": lambda c: "Indique um texto.",
    "too_short": lambda c: f"Indique pelo menos {c.get('min_length', 1)}.",
    "too_long": lambda c: f"No máximo {c.get('max_length')}.",
    "greater_than": lambda c: f"Tem de ser maior que {_n(c.get('gt'))}.",
    "greater_than_equal": lambda c: f"Tem de ser igual ou maior que {_n(c.get('ge'))}.",
    "less_than": lambda c: f"Tem de ser menor que {_n(c.get('lt'))}.",
    "less_than_equal": lambda c: f"Tem de ser igual ou menor que {_n(c.get('le'))}.",
    "decimal_parsing": lambda c: "Número inválido.",
    "decimal_type": lambda c: "Número inválido.",
    "float_parsing": lambda c: "Número inválido.",
    "float_type": lambda c: "Número inválido.",
    "int_parsing": lambda c: "Indique um número inteiro.",
    "int_type": lambda c: "Indique um número inteiro.",
    "int_from_float": lambda c: "Indique um número inteiro.",
    "decimal_max_places": lambda c: f"No máximo {c.get('decimal_places')} casas decimais.",
    "decimal_max_digits": lambda c: "Número demasiado grande.",
    "decimal_whole_digits": lambda c: "Número demasiado grande.",
    "bool_parsing": lambda c: "Valor inválido (sim ou não).",
    "bool_type": lambda c: "Valor inválido (sim ou não).",
    "date_from_datetime_parsing": lambda c: "Data inválida.",
    "date_from_datetime_inexact": lambda c: "Data inválida.",
    "date_parsing": lambda c: "Data inválida.",
    "date_type": lambda c: "Data inválida.",
    "datetime_parsing": lambda c: "Data e hora inválidas.",
    "datetime_type": lambda c: "Data e hora inválidas.",
    "time_parsing": lambda c: "Hora inválida.",
    "time_type": lambda c: "Hora inválida.",
    "uuid_parsing": lambda c: "Identificador inválido.",
    "uuid_type": lambda c: "Identificador inválido.",
    "literal_error": lambda c: "Valor não permitido.",
    "enum": lambda c: "Valor não permitido.",
    "url_parsing": lambda c: "Endereço (URL) inválido.",
    "url_type": lambda c: "Endereço (URL) inválido.",
    "url_scheme": lambda c: "O endereço tem de começar por http:// ou https://.",
    "json_invalid": lambda c: "Pedido inválido.",
    "list_type": lambda c: "Lista inválida.",
    "dict_type": lambda c: "Dados inválidos.",
    "model_type": lambda c: "Dados inválidos.",
    "model_attributes_type": lambda c: "Dados inválidos.",
}
# Nomes dos campos mais comuns, para a mensagem principal dizer onde está o erro.
ROTULOS_CAMPO = {
    "quantidade": "Quantidade", "titulo": "Título", "prazo": "Prazo", "whatsapp": "WhatsApp", "telefone": "Telefone",
    "email": "Email", "nome": "Nome", "valor_kz": "Valor", "preco_kz": "Preço", "custo_unitario": "Custo unitário",
    "desconto_kz": "Desconto", "taxa_entrega_kz": "Taxa de entrega", "data_movimento": "Data", "data_pagamento": "Data do pagamento",
    "validade": "Validade", "stock_minimo": "Stock mínimo", "codigo": "Código", "descricao": "Descrição", "motivo": "Motivo",
    "password_nova": "Nova palavra-passe", "data_publicacao": "Data de publicação", "tema": "Tema", "rendimento": "Rendimento",
}


def _mensagem(e: dict) -> str:
    tipo, ctx = e.get("type", ""), e.get("ctx") or {}
    if tipo in ("value_error", "assertion_error"):  # as nossas validações já escrevem em português
        return str(e.get("msg", "")).removeprefix("Value error, ").removeprefix("Assertion failed, ")
    if tipo == "string_pattern_mismatch" and any(p in ("whatsapp", "telefone") for p in e.get("loc", [])):
        return "Use só números, espaços e os sinais + ( ) -."
    f = TRADUCOES.get(tipo)
    try:
        return f(ctx) if f else "Valor inválido."
    except Exception:  # noqa: BLE001
        return "Valor inválido."


@app.exception_handler(RequestValidationError)
async def erro_validacao(request: Request, exc: RequestValidationError):
    detalhes = []
    for e in exc.errors():
        loc = [p for p in e.get("loc", [])[1:]]
        detalhes.append({"campo": ".".join(str(p) for p in loc), "mensagem": _mensagem(e),
                         "rotulo": next((ROTULOS_CAMPO[p] for p in reversed(loc) if isinstance(p, str) and p in ROTULOS_CAMPO), None)})
    if len(detalhes) == 1:
        d = detalhes[0]
        principal = f"{d['rotulo']}: {d['mensagem'][0].lower()}{d['mensagem'][1:]}" if d["rotulo"] and d["mensagem"] != "Campo obrigatório." \
            else (f"{d['rotulo']}: campo obrigatório." if d["rotulo"] else d["mensagem"])
    else:
        principal = "Alguns campos estão em falta ou são inválidos."
    return JSONResponse(status_code=status.HTTP_400_BAD_REQUEST,
                        content=_erro("validacao", principal, jsonable_encoder(detalhes)))


@app.exception_handler(IntegrityError)
@app.exception_handler(DataError)
async def erro_dados(request: Request, exc: Exception):
    log.warning("Violação de integridade: %s", exc)
    return JSONResponse(status_code=400, content=_erro("dados_invalidos", "Os dados violam uma regra de integridade."))


@app.exception_handler(RateLimitExceeded)
async def erro_limite(request: Request, exc: RateLimitExceeded):
    return JSONResponse(status_code=429, content=_erro("demasiados_pedidos", "Demasiadas tentativas. Aguarde um minuto."))


@app.get("/health", include_in_schema=False)
def health():
    return {"estado": "ok"}
