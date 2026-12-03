from types import SimpleNamespace
from app.services.rules_engine.bonus_routing import bonus_decision, route_bonus_revenda

def test_bonus_por_item_e_st():
    note = SimpleNamespace(chave_acesso="NF1", numero_nota="1")
    item = SimpleNamespace(item_numero=1, cst_sped="060", csosn=None, v_icms_st=0)
    assert bonus_decision(note,item,{"NF1": True, "NF1:1": False}) is False
    assert bonus_decision(note,item,{"NF1": True}) is True
    assert route_bonus_revenda(item,None,False) == "antecipacao_tributaria"
    assert route_bonus_revenda(item,"antecipacao_parcial",True) == "antecipacao_parcial"
