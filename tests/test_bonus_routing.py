from types import SimpleNamespace
from datetime import datetime
from app.services.rules_engine.bonus_routing import bonus_decision, route_bonus_revenda, assess_bonus, bonus_memory_signature, bonus_memory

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

def test_memoria_classificacao_contexto_e_conflitos(monkeypatch):
    import pytest
    from app.core.exceptions import ValidationException
    note = SimpleNamespace(chave_acesso="NF1", numero_nota="1", data_emissao=datetime(2026,12,1),cnpj_emitente="98765432000180",uf_emitente="SP")
    item = SimpleNamespace(item_numero=1, cst_sped=None,cst_xml="00",csosn=None,v_icms_st=0,ncm="22030000",cest="0302100",cfop="6910",descricao="Cerveja",descricao_confiavel=True)
    perfil=SimpleNamespace(id=1,configuracoes_extras={})
    empresa=SimpleNamespace(id=1,uf="BA",perfil_regras=perfil)
    signature=bonus_memory_signature(note,item,empresa)
    assert signature == '["22030000","0302100","CERVEJA","6910","98765432000180","SP","BA","","","0","00","2026"]'
    rule=dict(assinatura=signature,empresa_id=1,perfil_id=1,ativo=True,tributaria=True,vigencia_inicio="2026-12-01",vigencia_fim="2026-12-31",justificativa="Conferência fiscal")
    perfil.configuracoes_extras["memoria_fiscal_bonificacao"]=[rule]
    monkeypatch.setattr("app.services.rules_engine.bonus_routing.MvaResolver.get_anexo_entries",lambda:[{"ncm":"22030000","cest":["03.021.00"],"descricao":"Cerveja"}])
    assert bonus_memory(note,item,empresa)["classificacao"]=="tributaria"
    assert route_bonus_revenda(item,None,False,note,{"NF1:1":True},empresa)=="antecipacao_tributaria"
    assert route_bonus_revenda(item,"antecipacao_parcial",True,note,{"NF1:1":True},empresa)=="antecipacao_parcial"
    empresa.id=2
    assert bonus_memory(note,item,empresa) is None
    empresa.id=1
    note.data_emissao=datetime(2026,11,30)
    assert bonus_memory(note,item,empresa) is None
    note.data_emissao=datetime(2026,12,1)
    perfil.configuracoes_extras["memoria_fiscal_bonificacao"]=[rule,{**rule,"tributaria":False}]
    assert bonus_memory(note,item,empresa) is None
    with pytest.raises(ValidationException,match="Enquadramento fiscal pendente"):
        route_bonus_revenda(item,None,False,note,{"NF1:1":True},empresa)
