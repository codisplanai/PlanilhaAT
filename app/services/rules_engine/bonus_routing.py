"""Decisão de bonificação compartilhada por NF-e e CT-e."""
import re
from app.constants import ANTECIPACAO_PARCIAL, ANTECIPACAO_TRIBUTARIA, DESTINOS_TRIBUTARIA
from app.services.rules_engine.parcial_decision import DESTINOS_PARCIAL


def bonus_decision(note, item, decisions):
    decisions = decisions or {}
    key = f"{note.chave_acesso or note.numero_nota}:{item.item_numero}"
    return decisions.get(key, decisions.get(note.chave_acesso, decisions.get(str(note.numero_nota))))


def route_bonus_revenda(item, destination, reclassified):
    if destination in DESTINOS_TRIBUTARIA:
        return ANTECIPACAO_TRIBUTARIA
    if reclassified and destination in DESTINOS_PARCIAL:
        return ANTECIPACAO_PARCIAL
    if re.fullmatch(r"[0-8]?(10|30|60|70)", item.cst_sped or "") or item.csosn in ("201", "202", "203", "500") or item.v_icms_st > 0:
        return ANTECIPACAO_TRIBUTARIA
    return ANTECIPACAO_PARCIAL
