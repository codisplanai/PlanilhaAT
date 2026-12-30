from decimal import Decimal

from app.services.extraction.inf_compl import extrair_aliquota_credito_icms


def test_credito_abreviado_9531():
    texto = (
        "NAO GERA DIREITO A CREDITO FISCAL DE IPI. "
        "PERMITE O APROVEITAMENTO DO CREDITO DE ICMS NO VALOR DE R$ 193.25, "
        "CORRESPONDENTE A\nALIQ. DE 3.14% NOS TERMOS DO ART. 23 DA LC 123/2006"
    )
    assert extrair_aliquota_credito_icms(texto) == Decimal("0.0314")
    negativa = texto.replace("PERMITE", "NÃO PERMITE")
    assert extrair_aliquota_credito_icms(negativa) is None
