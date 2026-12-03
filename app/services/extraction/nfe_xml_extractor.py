from decimal import Decimal
import re

from app.core.exceptions import ValidationException
from app.services.extraction.base import BaseNFEExtractor, ExtractedNFData, ExtractedItemNF, IBGE_UF_MAP
from app.services.extraction.inf_compl import extrair_aliquota_credito_icms
from app.services.extraction.xml_utils import (
    find_elem,
    find_first_descendant,
    get_decimal,
    get_text,
    parse_sefaz_datetime,
    parse_xml_root,
    strip_tag,
)

class NFeXMLExtractor(BaseNFEExtractor):
    """
    Extrator determinístico de dados de NF-e a partir do XML.
    Não utiliza IA/LLM, processa a estrutura oficial da SEFAZ (Schema NF-e v4.00 / v3.10).
    """

    _strip_tag = staticmethod(strip_tag)
    _find_elem = staticmethod(find_elem)
    _get_text = staticmethod(get_text)
    _get_decimal = staticmethod(get_decimal)

    def _parse_datetime(self, date_str: str):
        return parse_sefaz_datetime(date_str, "NF-e")

    def extract_from_xml(self, xml_content: bytes) -> ExtractedNFData:
        root = parse_xml_root(xml_content, "NF-e")

        # Localizar infNFe (pode estar dentro de NFe ou nfeProc)
        inf_nfe = find_first_descendant(root, "infNFe")

        if inf_nfe is None:
            raise ValidationException("Estrutura do XML não contém a tag obrigatória <infNFe>.")

        # Protocolo de autorização (protNFe/infProt), presente no nfeProc
        inf_prot = find_first_descendant(root, "infProt")

        # Chave de Acesso
        raw_id = inf_nfe.attrib.get("Id", "")
        chave_acesso = re.sub(r"\D", "", raw_id)

        # Dados de Identificação (<ide>)
        ide = self._find_elem(inf_nfe, "ide")
        numero_nota = self._get_text(ide, "nNF")
        serie = self._get_text(ide, "serie")
        data_str = self._get_text(ide, "dhEmi") or self._get_text(ide, "dEmi")
        data_emissao = self._parse_datetime(data_str)

        # No XML da NF-e, a tag <dhSaiEnt>/<dSaiEnt> representa a data/hora de saída
        # do emitente/fornecedor, e NUNCA a data de entrada no estabelecimento do cliente.
        # A data de entrada deve ser consultada exclusivamente no SPED Fiscal (C100 DT_E_S).
        data_entrada = None

        # Emitente (<emit>)
        emit = self._find_elem(inf_nfe, "emit")
        cnpj_emitente = self._get_text(emit, "CNPJ") or self._get_text(emit, "CPF")
        cnpj_emitente = re.sub(r"\D", "", cnpj_emitente)
        x_nome_emit = self._get_text(emit, "xNome")
        crt_emitente = self._get_text(emit, "CRT")

        ender_emit = self._find_elem(emit, "enderEmit")
        uf_emitente = self._get_text(ender_emit, "UF").strip().upper() if ender_emit is not None else ""

        # Fallback 1: tag <ide><cUF>
        if not uf_emitente:
            c_uf = self._get_text(ide, "cUF")
            if c_uf in IBGE_UF_MAP:
                uf_emitente = IBGE_UF_MAP[c_uf]

        # Fallback 2: Primeiros 2 dígitos da Chave de Acesso (cUF)
        if not uf_emitente and len(chave_acesso) >= 2:
            c_uf = chave_acesso[:2]
            if c_uf in IBGE_UF_MAP:
                uf_emitente = IBGE_UF_MAP[c_uf]

        # Destinatário (<dest>)
        dest = self._find_elem(inf_nfe, "dest")
        cnpj_destinatario = self._get_text(dest, "CNPJ") or self._get_text(dest, "CPF")
        cnpj_destinatario = re.sub(r"\D", "", cnpj_destinatario)

        ender_dest = self._find_elem(dest, "enderDest")
        uf_destinatario = self._get_text(ender_dest, "UF").strip().upper() if ender_dest is not None else ""

        # Totais da Nota (<total>/<ICMSTot>)
        total_elem = self._find_elem(inf_nfe, "total")
        icms_tot = self._find_elem(total_elem, "ICMSTot") if total_elem is not None else None
        v_total_nota = self._get_decimal(icms_tot, "vNF")
        v_bc_nota = self._get_decimal(icms_tot, "vBC")
        v_icms_nota = self._get_decimal(icms_tot, "vICMS")
        v_desc_nota = self._get_decimal(icms_tot, "vDesc")
        v_st_nota = self._get_decimal(icms_tot, "vST")
        v_icms_st_itens = Decimal("0.00")

        # Informações Complementares (<infAdic>/<infCpl>): pode autorizar crédito de ICMS
        inf_adic = self._find_elem(inf_nfe, "infAdic")
        aliq_credito_icms_inf_compl = extrair_aliquota_credito_icms(
            self._get_text(inf_adic, "infCpl")
        )

        # Itens da Nota (<det>)
        itens: list[ExtractedItemNF] = []
        for det in inf_nfe:
            if self._strip_tag(det.tag) != "det":
                continue

            item_num_str = det.attrib.get("nItem", str(len(itens) + 1))
            try:
                item_numero = int(item_num_str)
            except ValueError:
                item_numero = len(itens) + 1

            prod = self._find_elem(det, "prod")
            ncm = self._get_text(prod, "NCM")
            cest = self._get_text(prod, "CEST")
            cfop = self._get_text(prod, "CFOP")
            x_prod = self._get_text(prod, "xProd")
            v_prod = self._get_decimal(prod, "vProd")
            v_frete = self._get_decimal(prod, "vFrete")
            v_seg = self._get_decimal(prod, "vSeg")
            v_outro = self._get_decimal(prod, "vOutro")
            v_desc = self._get_decimal(prod, "vDesc")

            # Impostos (<imposto>)
            imposto = self._find_elem(det, "imposto")
            
            # IPI do item
            v_ipi = Decimal("0.00")
            ipi_elem = self._find_elem(imposto, "IPI")
            if ipi_elem is not None:
                for child in ipi_elem:
                    if self._strip_tag(child.tag) in ["IPITrib", "IPINT"]:
                        v_ipi = self._get_decimal(child, "vIPI")
                        break

            # ICMS do item -> extrai Base de Cálculo (vBC), Alíquota de Origem (A.ORI / pICMS) e Valor do ICMS (vICMS)
            v_bc_item = Decimal("0.00")
            p_icms_item = Decimal("0.00")
            p_cred_sn_item = Decimal("0.00")
            v_icms_item = Decimal("0.00")
            v_icms_st_item = Decimal("0.00")
            st_mva = None
            st_base = Decimal("0.00")
            st_mod = ""
            st_reduction = Decimal("0.00")
            origem_mercadoria = None
            csosn_item = None
            cst_xml_item = None
            icms_elem = self._find_elem(imposto, "ICMS")
            
            if icms_elem is not None:
                for icms_group in icms_elem:
                    group_tag = self._strip_tag(icms_group.tag)
                    # Origem da mercadoria (dígito 0 a 8)
                    orig_val = self._get_text(icms_group, "orig")
                    if orig_val:
                        origem_mercadoria = orig_val.strip()

                    cst_xml_item = self._get_text(icms_group, "CST") or None
                    # CSOSN para Simples Nacional
                    csosn_val = self._get_text(icms_group, "CSOSN")
                    if csosn_val:
                        csosn_item = csosn_val.strip()
                    elif group_tag.startswith("ICMSSN"):
                        csosn_item = group_tag.replace("ICMSSN", "").strip()

                    # Base de cálculo
                    bc_val = self._get_decimal(icms_group, "vBC")
                    if bc_val > 0:
                        v_bc_item = bc_val

                    # pCredSN é percentual de crédito do Simples, não pICMS:
                    # guardar separadamente e resolver A.ORI pela tabela se não há pICMS.
                    p_icms_item = self._get_decimal(icms_group, "pICMS")
                    p_cred_sn_item = self._get_decimal(icms_group, "pCredSN")

                    v_icms_st_item = max(
                        Decimal("0.00"), self._get_decimal(icms_group, "vICMSST")
                    )
                    if self._get_text(icms_group, "pMVAST"):
                        st_mva = self._get_decimal(icms_group, "pMVAST")
                        st_base = self._get_decimal(icms_group, "vBCST")
                        st_mod = self._get_text(icms_group, "modBCST")
                        st_reduction = self._get_decimal(icms_group, "pRedBCST")
                    v_icms_st_itens += v_icms_st_item
                    v_icms_val = self._get_decimal(icms_group, "vICMS")
                    if v_icms_val > 0:
                        v_icms_item = v_icms_val
                    break

            # A.ORI em decimal (ex: 12.00% -> 0.1200)
            a_ori = p_icms_item / Decimal("100.0") if p_icms_item > 1 else p_icms_item

            # Despesas acessórias do item (frete, seguro e outros encargos)
            v_despesas = v_frete + v_seg + v_outro

            # Valor Total do Item (V.Total daquele item)
            # V.Total = vProd + vFrete + vSeg + vOutro + vIPI - vDesc
            v_total_item = v_prod + v_despesas + v_ipi - v_desc
            base_sem_ipi = max(Decimal("0.00"), v_total_item - v_ipi)
            # Exigir BC-ST por MVA reproduzível sem frete, além de FOB e frete zero declarado.
            frete_fob_st_mva = None
            if (
                self._get_text(self._find_elem(inf_nfe, "transp"), "modFrete") == "1"
                and self._get_text(icms_tot, "vFrete")
                and self._get_decimal(icms_tot, "vFrete") == 0
                and v_frete == 0 and st_mva is not None and st_mva >= 0
                and st_mod == "4" and 0 <= st_reduction < 100
                and v_icms_st_item > 0 and st_base > 0 and v_total_item > 0
                and abs(st_base - v_total_item * (1 + st_mva / 100) * (1 - st_reduction / 100)) <= Decimal("0.03")
            ):
                frete_fob_st_mva = st_mva

            # A base total da capa nunca pode ser atribuída arbitrariamente a um
            # dos itens de uma NF-e com múltiplos produtos.
            # Se a base do item for zero (ex: Simples Nacional ou CST 60),
            # a base da mercadoria é apurada como v_total - v_ipi (frete/despesas integram a base de ICMS).
            # Quando a base destacada vier sem o desconto deduzido (v_bc_item > base_sem_ipi)
            # e houver desconto comercial informado, deduz o desconto comercial para apuração
            # líquida da base de cálculo.
            if v_bc_item == Decimal("0.00"):
                v_bc_item = base_sem_ipi
            elif v_desc > Decimal("0.00") and v_bc_item > base_sem_ipi:
                v_bc_item = max(Decimal("0.00"), min(v_bc_item - v_desc, base_sem_ipi))

            itens.append(ExtractedItemNF(
                item_numero=item_numero,
                ncm=re.sub(r"\D", "", ncm),
                cest=re.sub(r"\D", "", cest),
                cfop=cfop,
                descricao=x_prod,
                v_item=v_prod,
                v_total=v_total_item,
                base_calculo=v_bc_item,
                ipi_despesas=v_ipi,
                a_ori=a_ori,
                p_cred_sn=p_cred_sn_item / Decimal("100.0") if p_cred_sn_item > 1 else p_cred_sn_item,
                v_icms=v_icms_item,
                v_icms_st=v_icms_st_item,
                frete_fob_st_mva=frete_fob_st_mva,
                frete_fob_st_reducao=st_reduction / 100 if frete_fob_st_mva is not None else None,
                origem_mercadoria=origem_mercadoria,
                cst_xml=cst_xml_item,
                csosn=csosn_item,
                v_desc=v_desc,
            ))

        # Se houver discrepância e houver apenas 1 item, ajustar v_total_item com v_total_nota
        if len(itens) == 1 and v_total_nota > 0:
            itens[0].v_total = v_total_nota
            max_base_nota = max(Decimal("0.00"), v_total_nota - itens[0].ipi_despesas)
            if v_bc_nota > 0:
                if v_desc_nota > Decimal("0.00") and v_bc_nota > max_base_nota:
                    itens[0].base_calculo = max(Decimal("0.00"), min(v_bc_nota - v_desc_nota, max_base_nota))
                else:
                    itens[0].base_calculo = v_bc_nota
            elif itens[0].base_calculo <= 0:
                itens[0].base_calculo = max_base_nota

        # O vST do total só é atribuível a um item quando existe apenas um.
        # Em NF-e mista, não distribuir imposto retido de um produto a outro.
        if len(itens) == 1 and itens[0].v_icms_st <= 0 and v_st_nota > 0:
            itens[0].v_icms_st = v_st_nota

        fornecedor_simples = crt_emitente in ("1", "2", "4") or any(bool(it.csosn) for it in itens)

        return ExtractedNFData(
            chave_acesso=chave_acesso,
            numero_nota=numero_nota,
            serie=serie,
            cnpj_emitente=cnpj_emitente,
            uf_emitente=uf_emitente,
            cnpj_destinatario=cnpj_destinatario,
            uf_destinatario=uf_destinatario,
            data_emissao=data_emissao,
            data_entrada=data_entrada,
            v_total_nota=v_total_nota,
            v_bc_nota=v_bc_nota,
            v_icms_nota=v_icms_nota,
            v_desc_nota=v_desc_nota,
            aliq_credito_icms_inf_compl=aliq_credito_icms_inf_compl,
            c_stat_protocolo=self._get_text(inf_prot, "cStat") or None,
            protocolo_autorizacao=self._get_text(inf_prot, "nProt") or None,
            itens=itens,
            raw_metadata={
                "qtd_itens": len(itens),
                # Apenas evidência extraída do XML. Não infere ST de valores do SPED.
                "icms_st_xml": float(max(Decimal("0.00"), v_st_nota, v_icms_st_itens)),
                "crt": crt_emitente,
                "emit_nome": x_nome_emit,
                "fornecedor_simples_nacional": fornecedor_simples,
            }
        )
