"""Decisão de bonificação compartilhada por NF-e e CT-e."""
import re
import json
from app.core.exceptions import ValidationException
from app.services.rules_engine.revenda_antecipacao_policy import RevendaAntecipacaoTributariaPolicy
from app.constants import ANTECIPACAO_PARCIAL, ANTECIPACAO_TRIBUTARIA, DESTINOS_TRIBUTARIA
from app.services.rules_engine.parcial_decision import DESTINOS_PARCIAL
from app.services.rules_engine.mva_resolver import MvaResolver
from app.services.rules_engine.descricao_matcher import normalizar


def bonus_decision(note, item, decisions):
    decisions = decisions or {}
    key = f"{note.chave_acesso or note.numero_nota}:{item.item_numero}"
    return decisions.get(key, decisions.get(note.chave_acesso, decisions.get(str(note.numero_nota))))


def bonus_memory_signature(note, item, empresa):
    def digits(v):
        return re.sub(r"\D", "", v or "")
    ncm, cest, cfop = digits(item.ncm), digits(item.cest), digits(item.cfop)
    supplier, uf_o, uf_d = digits(note.cnpj_emitente), note.uf_emitente, empresa.uf
    desc = normalizar(item.descricao) if item.descricao_confiavel else ""
    cst, csosn = digits(item.cst_sped), digits(item.csosn)
    xml_cst = digits(getattr(item,"cst_xml",None))
    year = str(note.data_emissao.year) if note.data_emissao else ""
    if not re.fullmatch(r"\d{8}",ncm) or ncm == "00000000" or (cest and not re.fullmatch(r"\d{7}",cest)) or not re.fullmatch(r"[26](910|911|949)",cfop):
        return None
    if not desc or len(desc)>300 or not re.fullmatch(r"\d{14}",supplier) or not all(re.fullmatch(r"[A-Z]{2}",uf or "") for uf in (uf_o,uf_d)):
        return None
    if not re.fullmatch(r"\d{0,3}",cst) or not re.fullmatch(r"\d{0,3}",csosn) or not re.fullmatch(r"\d{0,3}",xml_cst) or not re.fullmatch(r"20\d{2}",year):
        return None
    return json.dumps([ncm,cest,desc,cfop,supplier,uf_o,uf_d,cst,csosn,"1" if item.v_icms_st>0 else "0",xml_cst,year],ensure_ascii=False,separators=(",",":"))


def bonus_memory(note,item,empresa):
    if empresa is None:
        return None
    signature = bonus_memory_signature(note,item,empresa)
    if not signature:
        return None
    perfil = getattr(empresa,'perfil_regras',None)
    rules = (perfil.configuracoes_extras or {}).get("memoria_fiscal_bonificacao", []) if perfil else []
    if not isinstance(rules,list):
        return None
    date = note.data_emissao.date().isoformat()
    matches = [r for r in rules if isinstance(r,dict) and r.get("ativo") is True and r.get("empresa_id")==empresa.id and r.get("perfil_id")==perfil.id
               and r.get("assinatura")==signature and type(r.get("tributaria")) is bool and str(r.get("vigencia_inicio",""))<=date<=str(r.get("vigencia_fim",""))]
    if not matches or len({r["tributaria"] for r in matches}) != 1:
        return None
    return {"classificacao":"tributaria" if matches[0]["tributaria"] else "parcial", "motivo":"Memória fiscal: "+matches[0].get("justificativa","")}


def assess_bonus_for_company(note,item,empresa,resolver=None):
    if empresa is not None:
        perfil = getattr(empresa,"perfil_regras",None)
        if RevendaAntecipacaoTributariaPolicy.config_for_empresa(perfil.configuracoes_extras if perfil else {}, empresa.cnpj):
            return {"classificacao":"tributaria","motivo":"Política de revenda do perfil"}
    resolution = resolver.reclassificar_cfop(perfil_regras_id=empresa.perfil_regras_id,ncm=item.ncm,descricao=item.descricao if item.descricao_confiavel else None,cfop_original=item.cfop) if resolver is not None and empresa is not None else None
    assessment = assess_bonus(note,item,resolution.destino if resolution else None,resolution.reclassificado if resolution else False)
    if assessment["classificacao"]=="revisar":
        return bonus_memory(note,item,empresa) or assessment
    return assessment


def assess_bonus(note, item, destination=None, reclassified=False, entries=None):
    if destination in DESTINOS_TRIBUTARIA:
        return {"classificacao": "tributaria", "motivo": "Regra de CFOP do perfil"}
    if reclassified and destination in DESTINOS_PARCIAL:
        return {"classificacao": "parcial", "motivo": "Reclassificação explícita do perfil"}
    if re.fullmatch(r"[0-8]?60", item.cst_sped or "") or item.csosn == "500":
        return {"classificacao": "tributaria", "motivo": "ST anteriormente retida conforme CST/CSOSN"}
    entries = MvaResolver.get_anexo_entries() if entries is None else entries
    ncm = re.sub(r"\D", "", item.ncm or "")
    cest = re.sub(r"\D", "", item.cest or "")
    date = note.data_emissao.date().isoformat() if note.data_emissao else ""
    if len(ncm) != 8 or ncm == "00000000" or not entries or not date.startswith("2026-"):
        return {"classificacao": "revisar", "motivo": "NCM, competência ou catálogo insuficiente"}
    candidates = [e for e in entries if ((e.get("ncm") and ncm.startswith(e["ncm"])) or
                  (e.get("autopecas") and not e.get("ncm") and cest == "0199900"))
                  and (not e.get("vigencia_inicio") or e["vigencia_inicio"] <= date)
                  and (not e.get("vigencia_fim") or e["vigencia_fim"] >= date)]
    evidence = bool(re.fullmatch(r"[0-8]?(10|30|60|70)", item.cst_sped or "")) or bool(re.fullmatch(r"(10|30|60|70)",getattr(item,"cst_xml",None) or "")) or item.csosn in ("201","202","203") or item.v_icms_st > 0
    matches = [e for e in candidates if len(cest) == 7 and cest in MvaResolver._cests_do_item(e)]
    if evidence and matches and item.descricao_confiavel:
        desc = normalizar(item.descricao)
        exact = [e for e in matches if not e.get("autopecas") and desc and normalizar(e.get("descricao")) == desc]
        if len(exact) == 1:
            return {"classificacao": "tributaria", "motivo": "NCM, CEST, descrição e evidência fiscal de ST compatíveis"}
    if not candidates and not cest and not evidence:
        return {"classificacao": "parcial", "motivo": "Sem correspondência no Anexo I e sem indicador de ST"}
    reason = "; ".join(" — ".join(str(v) for v in (e.get("item"),e.get("descricao")) if v) for e in (matches or candidates)[:4])
    return {"classificacao": "revisar", "motivo": reason or "CEST ou evidência fiscal sem correspondência no Anexo I"}


def route_bonus_revenda(item, destination, reclassified, note=None, decisions=None, empresa=None, all_revenda_st=False):
    if all_revenda_st:
        return ANTECIPACAO_TRIBUTARIA
    if destination in DESTINOS_TRIBUTARIA:
        return ANTECIPACAO_TRIBUTARIA
    if reclassified and destination in DESTINOS_PARCIAL:
        return ANTECIPACAO_PARCIAL
    if note is None:
        return ANTECIPACAO_TRIBUTARIA if re.fullmatch(r"[0-8]?60", item.cst_sped or "") or item.csosn == "500" else ANTECIPACAO_PARCIAL
    assessment = assess_bonus(note,item,destination,reclassified)
    if assessment["classificacao"] == "tributaria":
        return ANTECIPACAO_TRIBUTARIA
    if assessment["classificacao"] == "parcial":
        return ANTECIPACAO_PARCIAL
    key = f"{note.chave_acesso or note.numero_nota}:{item.item_numero}:st"
    manual = (decisions or {}).get(key)
    if isinstance(manual,bool):
        return ANTECIPACAO_TRIBUTARIA if manual else ANTECIPACAO_PARCIAL
    memory = bonus_memory(note,item,empresa)
    if memory:
        return ANTECIPACAO_TRIBUTARIA if memory["classificacao"]=="tributaria" else ANTECIPACAO_PARCIAL
    if isinstance((decisions or {}).get(key[:-3]),bool):
        raise ValidationException(f"Enquadramento fiscal pendente para NF {note.numero_nota}, item {item.item_numero}.")
    return ANTECIPACAO_PARCIAL
