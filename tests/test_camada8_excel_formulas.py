import os
import pytest
import openpyxl
from decimal import Decimal
from datetime import datetime, date

from app.services.excel.template_filler import TemplateFiller
from app.services.excel.formula_guard import FormulaGuard
from app.core.exceptions import TemplateIntegrityException

def test_exportacao_sem_real_preserva_formulas_totais_e_fcp(tmp_path):
    source, target = tmp_path / "modelo.xlsx", tmp_path / "saida.xlsx"
    wb = openpyxl.Workbook()
    ws = wb.active
    ws["E4"].number_format = r'_- "R$"\ * #,##0.00_-;\-"R$"\ * #,##0.00_-;_-"R$"\ * "-"??_-;_-@_-'
    ws["F4"] = "=E4*G4"
    ws["F4"].number_format = '[$R$-416]#,##0.00;[Red]-[$R$-416]#,##0.00'
    ws["G4"] = 0.12
    ws["G4"].number_format = '0.00%'
    ws["F5"] = "=SUM(F4:F4)"
    ws["F5"].number_format = '"R$ "#,##0.00'
    wb.save(source)
    wb.close()
    rows = [{"v_total": Decimal("1446.69")}]
    TemplateFiller.fill_template(
        template_path=str(source), output_path=str(target), rows_data=rows, fcp_rows=rows,
        mapping={"start_row": 4, "columns": {"v_total": "E"}},
    )
    result = openpyxl.load_workbook(target)
    assert len(result.worksheets) == 2
    for sheet in result.worksheets:
        assert sheet["E4"].value == 1446.69
        assert sheet["E4"].number_format == r'_- * #,##0.00_-;\-* #,##0.00_-;_-* "-"??_-;_-@_-'
        assert sheet["F4"].value == "=E4*G4"
        assert sheet["F4"].number_format == '#,##0.00;[Red]-#,##0.00'
        assert sheet["G4"].number_format == '0.00%'
        assert sheet["F5"].number_format == '#,##0.00'
        assert sheet["F5"].value == "=SUM(F4:F4)"
    result.close()


def test_preenchimento_excel_preserva_todas_formulas(create_sample_excel_template, tmp_path):
    template_path = create_sample_excel_template("antecipacao_parcial")
    output_path = str(tmp_path / "output_test.xlsx")

    # Mapeamento estrito para as colunas de ENTRADA (A, B, C, D, E, F, G)
    # Colunas com fórmulas (H, I, J) NÃO são escritas diretamente pelo sistema
    mapping = {
        "start_row": 4,
        "sheet_name": "Planilha AT",
        "columns": {
            "numero_nota": "A",
            "data_emissao": "B",
            "ncm": "C",
            "v_total": "D",
            "base_calculo": "E",
            "a_ori": "F",
            "a_dst": "G"
        }
    }

    # Dados a preencher em 2 linhas (linhas 4 e 5)
    rows_data = [
        {
            "numero_nota": "1001",
            "data_emissao": date(2026, 1, 10),
            "ncm": "84713012",
            "v_total": Decimal("5000.00"),
            "base_calculo": Decimal("5000.00"),
            "a_ori": Decimal("0.1200"),
            "a_dst": Decimal("0.2050")
        },
        {
            "numero_nota": "1002",
            "data_emissao": date(2026, 1, 12),
            "ncm": "39269090",
            "v_total": Decimal("2500.00"),
            "base_calculo": Decimal("2000.00"),
            "a_ori": Decimal("0.1200"),
            "a_dst": Decimal("0.1800")
        }
    ]

    # Carregar original e extrair o mapa de fórmulas antes do preenchimento
    wb_orig = openpyxl.load_workbook(template_path, data_only=False)
    orig_formulas = FormulaGuard.extract_formula_map(wb_orig)
    wb_orig.close()

    # Executar o preenchimento
    TemplateFiller.fill_template(
        template_path=template_path,
        mapping=mapping,
        rows_data=rows_data,
        output_path=output_path
    )

    # Abrir a planilha de saída e inspecionar célula a célula
    wb_out = openpyxl.load_workbook(output_path, data_only=False)
    ws_out = wb_out["Planilha AT"]

    # 1. Conferir valores de entrada escritos
    assert ws_out["A4"].value == "1001"
    if isinstance(ws_out["B4"].value, (datetime, date)):
        assert ws_out["B4"].value.strftime("%d/%m/%Y") == "10/01/2026"
    else:
        assert ws_out["B4"].value == "10/01/2026"
    assert ws_out["C4"].value == "84713012"
    assert float(ws_out["D4"].value) == 5000.0
    assert float(ws_out["E4"].value) == 5000.0
    assert float(ws_out["F4"].value) == 0.12
    assert float(ws_out["G4"].value) == 0.205

    assert ws_out["A5"].value == "1002"
    assert float(ws_out["D5"].value) == 2500.0

    # 2. Conferir que as fórmulas originais das linhas 4 e 5 continuam INTACTAS
    assert ws_out["H4"].value == "=D4*G4"
    assert ws_out["I4"].value == "=E4*F4"
    assert ws_out["J4"].value == "=H4-I4"

    assert ws_out["H5"].value == "=D5*G5"
    assert ws_out["I5"].value == "=E5*F5"
    assert ws_out["J5"].value == "=H5-I5"

    # 3. Conferir que os totalizadores de rodapé continuam com fórmulas INTACTAS
    assert ws_out["D12"].value == "=SUM(D4:D10)"
    assert ws_out["E12"].value == "=SUM(E4:E10)"
    assert ws_out["H12"].value == "=SUM(H4:H10)"
    assert ws_out["I12"].value == "=SUM(I4:I10)"
    assert ws_out["J12"].value == "=SUM(J4:J10)"

    # 4. Verificação de integridade 100% via FormulaGuard
    FormulaGuard.verify_wb_integrity(orig_formulas, wb_out)
    wb_out.close()

def test_bloqueio_de_sobrescrita_acidental_de_formula(create_sample_excel_template, tmp_path):
    template_path = create_sample_excel_template("antecipacao_parcial")
    output_path = str(tmp_path / "output_fail.xlsx")

    # Mapeamento com erro: tenta mapear 'v_total' para a coluna H (que contém a fórmula =D4*G4)
    bad_mapping = {
        "start_row": 4,
        "sheet_name": "Planilha AT",
        "columns": {
            "v_total": "H" # Coluna H tem fórmula!
        }
    }

    rows_data = [{"v_total": Decimal("1000.00")}]

    with pytest.raises(TemplateIntegrityException) as exc_info:
        TemplateFiller.fill_template(
            template_path=template_path,
            mapping=bad_mapping,
            rows_data=rows_data,
            output_path=output_path
        )

    assert "Tentativa de sobrescrever fórmula na célula H4" in str(exc_info.value)
    # Garante que o arquivo de saída não foi gerado/corrompido
    assert not os.path.exists(output_path)

def test_datas_excel_formato_brasileiro_principal_e_fcp(tmp_path):
    template = tmp_path / "template.xlsx"
    output = tmp_path / "output.xlsx"
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "NOVEMBRO"
    for row in (4, 5):
        for col in ("B", "C"):
            ws[f"{col}{row}"].number_format = "m/d/yy"
        ws[f"D{row}"] = f"=B{row}+1"
    ws.protection.sheet = True
    wb.save(template)
    wb.close()
    rows = [
        {"data_entrada": date(2026, 11, 9), "data_emissao": date(2026, 11, 4)},
        {"data_entrada": date(2026, 11, 16), "data_emissao": date(2026, 11, 13)},
    ]
    TemplateFiller.fill_template(str(template), {"start_row": 4, "columns": {"data_entrada": "B", "data_emissao": "C"}},
                                 rows, str(output), fcp_rows=rows)
    result = openpyxl.load_workbook(output)
    assert len(result.worksheets) == 2
    for sheet in result.worksheets:
        for row_idx, values in enumerate(rows, start=4):
            for col, field in (("B", "data_entrada"), ("C", "data_emissao")):
                cell = sheet[f"{col}{row_idx}"]
                assert cell.number_format == r"dd\/mm\/yyyy"
                assert cell.value.date() == values[field]
                assert cell.protection.locked
            assert sheet[f"D{row_idx}"].value == f"=B{row_idx}+1"
    assert result.worksheets[0].protection.sheet
    result.close()


def test_tributaria_reducao_indicador_em_mercadoria_frete_e_fcp(tmp_path):
    source = str(tmp_path / "at_reducao.xlsx")
    output = str(tmp_path / "at_resultado.xlsx")
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Planilha AT"
    ws["H3"], ws["I3"], ws["J3"], ws["K3"], ws["L3"], ws["S3"] = "MVA", "Redução", "A.DST", "A.ORI", "RED.", "Pago"
    for row in range(4, 9):
        ws[f"N{row}"] = f'=IF(L{row}="S",100*(1-I{row}/100),100)'
        ws[f"I{row}"], ws[f"L{row}"] = 99, "S"
    ws["N9"] = "=SUM(N4:N8)"
    ws.protection.sheet = True
    wb.save(source)
    wb.close()
    mapping = {"start_row":4,"sheet_name":"Planilha AT","aliquota_format":"percent_number","columns":{"mva":"H","a_dst":"J","a_ori":"K"}}
    rows = [{"mva":Decimal("0.6439"),"reducao":Decimal("0.41463"),"red":"n"},{"reducao":None,"red":"S"},{"reducao":Decimal("0"),"red":"S"}]
    fcp = [{"reducao":None,"red":"S"},{"reducao":Decimal("0.1"),"red":"N"}]
    TemplateFiller.fill_template(source,mapping,rows,output,fcp_rows=fcp)
    wb = openpyxl.load_workbook(output,data_only=False)
    main, separate = wb.worksheets
    assert [(main[f"I{r}"].value,main[f"L{r}"].value) for r in range(4,8)] == [(41.463,"S"),(None,"N"),(None,"N"),(None,None)]
    assert [(separate[f"I{r}"].value,separate[f"L{r}"].value) for r in range(4,7)] == [(None,"N"),(10,"S"),(None,None)]
    assert main["N4"].value == '=IF(L4="S",100*(1-I4/100),100)'
    assert separate["N9"].value == "=SUM(N4:N8)"
    assert main.protection.sheet and separate.protection.sheet
    wb.close()


def test_datas_textuais_normalizadas_sem_inverter_mes_e_dia(tmp_path):
    template = tmp_path / "datas.xlsx"
    output = tmp_path / "resultado.xlsx"
    wb = openpyxl.Workbook()
    ws = wb.active
    ws["C5"] = "=B5+1"
    ws["D4"].number_format = "0.00"
    wb.save(template)
    wb.close()
    rows = [
        {"data_entrada": "06/04/2026", "data_emissao": "2026-04-05T23:00:00-03:00"},
        {"data_entrada": "2026-04-22", "data_emissao": None},
    ]
    TemplateFiller.fill_template(
        str(template), {"start_row": 4, "columns": {"data_entrada": "B", "data_emissao": "C"}},
        rows, str(output),
    )
    result = openpyxl.load_workbook(output)
    sheet = result.active
    assert sheet["B4"].value.date() == date(2026, 4, 6)
    assert sheet["C4"].value.date() == date(2026, 4, 5)
    assert sheet["C5"].value == "=B5+1"
    for address in ("B4", "C4", "B5", "C5"):
        assert sheet[address].number_format == r"dd\/mm\/yyyy"
    assert sheet["D4"].number_format == "0.00"
    result.close()
