from decimal import Decimal
from typing import Any, Dict, Optional
from app.services.calculation.base import BaseCalculator, CalculationResult, round_currency

class AntecipacaoTributariaCalculator(BaseCalculator):
    """
    Cálculo de Antecipação Tributária (com encerramento de fase / ST):
      Base ST = V.Total * (1 + MVA) [se MVA for configurado], ou V.Total.
      V.Total já inclui o IPI; IPI_Despesas é informado separadamente para conferência.
      Débito = Base ST × A.DST
      Crédito = Base de Cálculo × A.ORI
      Valor Devido = Débito − Crédito
    """

    def calculate(
        self,
        v_total: Decimal,
        base_calculo: Decimal,
        ipi_despesas: Decimal,
        a_ori: Decimal,
        a_dst: Decimal,
        parametros_extras: Optional[Dict[str, Any]] = None
    ) -> CalculationResult:
        params = parametros_extras or {}
        mva_str = params.get("mva", "0.0")
        try:
            mva = Decimal(str(mva_str))
            if mva > 1:
                mva = mva / Decimal("100.0")
        except Exception:
            mva = Decimal("0.0")

        # O valor total recebido do extrator já inclui IPI e despesas.
        # Não somar o IPI novamente na base ST (inclusive FCP separado).
        base_st = v_total * (Decimal("1.0") + mva) if mva > 0 else v_total

        reducao_raw = params.get("reducao")
        reducao = Decimal("0.0")
        if reducao_raw is not None and str(reducao_raw).strip() != "":
            try:
                reducao = Decimal(str(reducao_raw))
                if reducao > 1:
                    reducao = reducao / Decimal("100.0")
            except Exception:
                reducao = Decimal("0.0")

        if reducao > Decimal("0.0"):
            base_st = base_st * (Decimal("1.0") - reducao)

        valor_pago_str = params.get("valor_pago", "0.0")
        try:
            valor_pago = Decimal(str(valor_pago_str))
        except Exception:
            valor_pago = Decimal("0.0")

        debito = round_currency(base_st * a_dst)
        credito = round_currency(base_calculo * a_ori)
        valor_devido = round_currency((debito - credito) - valor_pago)

        return CalculationResult(
            debito=debito,
            credito=credito,
            valor_devido=valor_devido,
            detalhes={
                "tipo": "antecipacao_tributaria",
                "mva_aplicado": str(mva),
                "reducao_aplicada": str(reducao) if reducao > Decimal("0.0") else None,
                "base_st": str(round_currency(base_st)),
                "valor_pago": str(round_currency(valor_pago)),
            }
        )
