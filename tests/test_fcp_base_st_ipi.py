from decimal import Decimal as D

import pytest

from app.services.calculation.antecipacao_tributaria import AntecipacaoTributariaCalculator


@pytest.mark.parametrize("mva,base_st,icms,fcp", [
    ("60", "1760.00", "370.00", "35.20"),
    ("0", "1100.00", "205.00", "22.00"),
])
def test_at_e_fcp_nao_duplicam_ipi_incluso_no_valor_total(mva, base_st, icms, fcp):
    calc = AntecipacaoTributariaCalculator()
    common = dict(v_total=D("1100"), base_calculo=D("1000"),
                  ipi_despesas=D("100"), parametros_extras={"mva": mva})
    principal = calc.calculate(**common, a_ori=D("0.07"), a_dst=D("0.25"))
    adicional = calc.calculate(**common, a_ori=D("0"), a_dst=D("0.02"))
    assert D(principal.detalhes["base_st"]) == D(base_st)
    assert D(adicional.detalhes["base_st"]) == D(base_st)
    assert principal.valor_devido == D(icms)
    assert adicional.credito == D("0")
    assert adicional.valor_devido == D(fcp)
