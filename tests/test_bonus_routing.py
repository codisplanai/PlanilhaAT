from types import SimpleNamespace
from datetime import datetime
from app.services.rules_engine.bonus_routing import bonus_decision, route_bonus_revenda, assess_bonus

def test_bonus_por_item_e_st():
    note = SimpleNamespace(chave_acesso="NF1", numero_nota="1")
    item = SimpleNamespace(item_numero=1, cst_sped="060", csosn=None, v_icms_st=0)
    assert bonus_decision(note,item,{"NF1": True, "NF1:1": False}) is False
    assert bonus_decision(note,item,{"NF1": True}) is True
    assert route_bonus_revenda(item,None,False) == "antecipacao_tributaria"
    assert route_bonus_revenda(item,"antecipacao_parcial",True) == "antecipacao_parcial"

def test_catalogo_requer_revisao_sem_evidencia(monkeypatch):
    note = SimpleNamespace(chave_acesso="NF1", numero_nota="1", data_emissao=datetime(2026,12,1))
    item = SimpleNamespace(item_numero=1, cst_sped="000", csosn=None, v_icms_st=0, ncm="22030000", cest="0302100", descricao="Cerveja", descricao_confiavel=True)
    entries = [{"ncm":"22030000","cest":["03.021.00"],"descricao":"Cerveja"}]
    monkeypatch.setattr("app.services.rules_engine.bonus_routing.MvaResolver.get_anexo_entries", lambda: entries)
    assert assess_bonus(note,item)["classificacao"] == "revisar"
    assert route_bonus_revenda(item,None,False,note,{"NF1:1:st":True}) == "antecipacao_tributaria"
    assert route_bonus_revenda(item,None,False,note,{"NF1:1:st":False}) == "antecipacao_parcial"
    item.cst_sped = "010"
    assert assess_bonus(note,item)["classificacao"] == "tributaria"
    item.descricao = "Outro produto"
    assert assess_bonus(note,item)["classificacao"] == "revisar"
