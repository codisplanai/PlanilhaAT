from datetime import date
from decimal import Decimal, ROUND_HALF_UP

import pytest

from app.services.rules_engine.beneficio_art3f import (
    HabilitacaoArt3F, avaliar_art_3f, CARGA_EFETIVA, ICMS_EFETIVO, FCP_EFETIVO,
)

BASE = dict(data_operacao=date(2026, 4, 9), uf_destino="BA",
            interestadual=True, destino="antecipacao_parcial", ncm="22060090",
            bebida_alcoolica=True, sujeita_st=False, regime_normal=True,
            revenda=True, legislacao_validada=True)
HABILITADA = HabilitacaoArt3F(ativo=True, confirmado=True)

def test_carga_e_memoria_de_calculo():
    decisao = avaliar_art_3f(HABILITADA, **BASE)
    assert decisao.status == "aplicar"
    assert decisao.aliquota == CARGA_EFETIVA == Decimal("0.1588248")
    assert ICMS_EFETIVO + FCP_EFETIVO == CARGA_EFETIVA
    devido = Decimal("11225.10") * CARGA_EFETIVA - Decimal("737.80")
    assert devido.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) == Decimal("1045.02")

@pytest.mark.parametrize("alteracoes,esperado", [
    ({"ncm": "22029900"}, "normal"),
    ({"ncm": "22030000"}, "normal"),
    ({"ncm": "22072019", "bebida_alcoolica": False}, "normal"),
    ({"ncm": "22072019", "bebida_alcoolica": None}, "revisar"),
    ({"ncm": "22089000", "refrescante_menos_8": True}, "normal"),
    ({"ncm": "22089000", "refrescante_menos_8": None}, "revisar"),
    ({"ncm": "22089000", "refrescante_menos_8": False}, "aplicar"),
    ({"sujeita_st": True}, "normal"),
    ({"sujeita_st": None}, "revisar"),
    ({"interestadual": False}, "normal"),
    ({"destino": "difal"}, "normal"),
    ({"destino": "antecipacao_tributaria"}, "normal"),
    ({"regime_normal": False}, "normal"),
    ({"revenda": None}, "revisar"),
    ({"legislacao_validada": False}, "revisar"),
    ({"ncm": "2206"}, "revisar"),
])
def test_elegibilidade(alteracoes, esperado):
    assert avaliar_art_3f(HABILITADA, **(BASE | alteracoes)).status == esperado

@pytest.mark.parametrize("habilitacao,esperado", [
    (HabilitacaoArt3F(), "normal"),
    (HabilitacaoArt3F(ativo=True), "revisar"),
    (HABILITADA, "aplicar"),
    (HabilitacaoArt3F(True, True, vigencia_inicio=date(2026, 5, 1)), "normal"),
    (HabilitacaoArt3F(True, True, vigencia_fim=date(2026, 3, 31)), "normal"),
    (HabilitacaoArt3F(True, True, vigencia_inicio=date(2026, 5, 1), vigencia_fim=date(2026, 4, 1)), "revisar"),
])
def test_habilitacao(habilitacao, esperado):
    assert avaliar_art_3f(habilitacao, **BASE).status == esperado
