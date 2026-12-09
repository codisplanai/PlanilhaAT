"""Regressão de precedência XML/SPED na conciliação de itens."""
from decimal import Decimal

import pytest

from app.services.extraction.base import ExtractedItemNF, ExtractedNFData
from app.services.pipeline_helpers import enrich_sped_with_xml


def item(numero, ncm, cfop, valor, **kwargs):
    value = Decimal(valor)
    return ExtractedItemNF(
        item_numero=numero, ncm=ncm, cfop=cfop,
        v_item=value, v_total=value, base_calculo=value,
        ipi_despesas=Decimal("0"), a_ori=Decimal("0.12"), **kwargs,
    )


def note(items, origem):
    return ExtractedNFData(
        numero_nota="8598", v_total_nota=sum(i.v_total for i in items),
        v_bc_nota=sum(i.base_calculo for i in items),
        itens=items, origem_extracao=origem,
    )


def test_casa_vip_8598():
    sped = note([
        item(1, "39252000", "2403", "1962.60", cst_sped="060"),
        item(2, "35061090", "2403", "1164.14", cst_sped="060"),
    ], "sped")
    xml = note([
        item(1, "39252000", "6102", "1962.60", cest="1001800", cst_xml="00"),
        item(2, "35061090", "6102", "1164.14", cst_xml="00"),
    ], "xml")
    enrich_sped_with_xml(sped, xml)
    assert [i.cfop for i in sped.itens] == ["6102", "6102"]
    assert sped.itens[1].cst_sped == "060"
    assert sped.itens[1].cst_xml == "00"
    assert sped.raw_metadata["cfop_origem"] == "xml_precedencia_fiscal"


@pytest.mark.parametrize("entrada,saida,esperado", [
    ("2403", "6102", "6102"),
    ("2102", "6403", "6403"),
    ("2556", "6102", "2556"),
    ("2407", "6403", "2407"),
    ("2551", "6101", "2551"),
    ("1556", "5102", "1556"),
    ("1407", "5403", "1407"),
    ("1551", "5102", "1551"),
    ("1905", "5905", "1905"),
    ("2102", "6102", "2102"),
])
def test_cfop_finalidade(entrada, saida, esperado):
    sped = note([item(1, "35061090", entrada, "1164.14")], "sped")
    xml = note([item(1, "35061090", saida, "1164.14")], "xml")
    enrich_sped_with_xml(sped, xml)
    assert sped.itens[0].cfop == esperado


def test_nota_mista():
    sped = note([
        item(1, "39252000", "2403", "1962.60"),
        item(2, "35061090", "2556", "1164.14"),
    ], "sped")
    xml = note([
        item(1, "39252000", "6102", "1962.60"),
        item(2, "35061090", "6102", "1164.14"),
    ], "xml")
    enrich_sped_with_xml(sped, xml)
    assert [i.cfop for i in sped.itens] == ["6102", "2556"]
    assert sped.raw_metadata["cfop_origem"] == "xml_sped_finalidade_mista"


def test_uniforme_nao_reclassifica_revenda():
    sped = note([
        item(1, "39252000", "2403", "1962.60"),
        item(2, "35061090", "2403", "1164.14"),
    ], "sped")
    xml = note([item(1, "35061090", "6102", "1164.14")], "xml")
    enrich_sped_with_xml(sped, xml)
    assert sped.itens[0].cfop == "6102"
