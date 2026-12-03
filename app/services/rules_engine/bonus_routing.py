"""Decisão de bonificação compartilhada por NF-e e CT-e."""
import re
from app.constants import ANTECIPACAO_PARCIAL, ANTECIPACAO_TRIBUTARIA, DESTINOS_TRIBUTARIA
from app.services.rules_engine.parcial_decision import DESTINOS_PARCIAL
from app.services.rules_engine.mva_resolver import MvaResolver
from app.services.rules_engine.descricao_matcher import normalizar


def bonus_decision(note, item, decisions):
    decisions = decisions or {}
    key = f"{note.chave_acesso or note.numero_nota}:{item.item_numero}"
    return decisions.get(key, decisions.get(note.chave_acesso, decisions.get(str(note.numero_nota))))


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
    evidence = bool(re.fullmatch(r"[0-8]?(10|30|70)", item.cst_sped or "")) or item.csosn in ("201","202","203") or item.v_icms_st > 0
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


def route_bonus_revenda(item, destination, reclassified, note=None, decisions=None):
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
    return ANTECIPACAO_TRIBUTARIA if (decisions or {}).get(key) is True else ANTECIPACAO_PARCIAL
