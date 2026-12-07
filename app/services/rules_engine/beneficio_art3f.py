"""Política isolada do art. 3º-F do Decreto BA 7.799/2000.

Não substitui a classificação fiscal, a confirmação do credenciamento ou a
verificação da legislação no período. Sem evidência suficiente, pede revisão.
"""
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Literal, Optional

REDUCAO = Decimal("0.41176")
ICMS_EFETIVO = Decimal("0.25") * (1 - REDUCAO)
FCP_EFETIVO = Decimal("0.02") * (1 - REDUCAO)
CARGA_EFETIVA = ICMS_EFETIVO + FCP_EFETIVO
ORIGEM = "beneficio_fiscal:ba_7799_art_3f"
PARCIAIS = frozenset(("antecipacao_parcial", "antecipacao_parcial_antecipado"))

@dataclass(frozen=True)
class HabilitacaoArt3F:
    ativo: bool = False
    confirmado: bool = False
    credenciamento: Optional[str] = None
    vigencia_inicio: Optional[date] = None
    vigencia_fim: Optional[date] = None

@dataclass(frozen=True)
class DecisaoArt3F:
    status: Literal["aplicar", "normal", "revisar"]
    motivo: str
    aliquota: Optional[Decimal] = None

def avaliar_art_3f(
    habilitacao: HabilitacaoArt3F, *, data_operacao: date, uf_destino: str,
    interestadual: bool, destino: str, ncm: str,
    bebida_alcoolica: Optional[bool], sujeita_st: Optional[bool],
    refrescante_menos_8: Optional[bool] = None,
    regime_normal: bool, revenda: Optional[bool],
    legislacao_validada: bool = False,
) -> DecisaoArt3F:
    if not habilitacao.ativo:
        return DecisaoArt3F("normal", "beneficio_desativado")
    if uf_destino.upper() != "BA" or not interestadual or destino not in PARCIAIS or not regime_normal:
        return DecisaoArt3F("normal", "fora_do_escopo")
    if len(ncm) != 8 or not ncm.isascii() or not ncm.isdigit():
        return DecisaoArt3F("revisar", "ncm_invalido")
    if ncm[:4] not in {"2204", "2205", "2206", "2207", "2208"}:
        return DecisaoArt3F("normal", "ncm_fora_do_escopo")
    if bebida_alcoolica is False or sujeita_st is True or revenda is False:
        return DecisaoArt3F("normal", "mercadoria_ou_destinacao_inelegivel")
    if not habilitacao.confirmado:
        return DecisaoArt3F("revisar", "habilitacao_nao_confirmada")
    inicio, fim = habilitacao.vigencia_inicio, habilitacao.vigencia_fim
    if inicio and fim and inicio > fim:
        return DecisaoArt3F("revisar", "vigencia_invalida")
    if (inicio and data_operacao < inicio) or (fim and data_operacao > fim):
        return DecisaoArt3F("normal", "fora_da_vigencia")
    if not legislacao_validada:
        return DecisaoArt3F("revisar", "legislacao_do_periodo_nao_validada")
    if bebida_alcoolica is not True or sujeita_st is not False or revenda is not True:
        return DecisaoArt3F("revisar", "enquadramento_incompleto")
    if ncm.startswith("22089"):
        if refrescante_menos_8 is True:
            return DecisaoArt3F("normal", "excecao_refrescante")
        if refrescante_menos_8 is None:
            return DecisaoArt3F("revisar", "teor_alcoolico_ou_tipo_incerto")
    return DecisaoArt3F("aplicar", ORIGEM, CARGA_EFETIVA)
