import pytest
from pydantic import ValidationError

from app.schemas.perfil_regras import PerfilRegrasUpdate


VALID_CONFIG = {
    "enabled": True,
    "empresa_cnpj": "33.906.322/0001-53",
    "special_ncms": ["6403.99.90", "42033000"],
    "description_fallback_ncms": ["62171000"],
    "special_keywords": ["cinto"],
    "exclusion_keywords": ["mochila", "palmilha"],
    "mvas": {
        "especial": {
            "4": "61,81",
            "7": "56.75",
            "12": 48.33,
            "original": "34",
        },
        "demais": {
            "4": "69.06",
            "7": "63.77",
            "12": "54.97",
            "original": 40,
        },
    },
}


def test_normaliza_configuracao_mva_do_perfil():
    payload = PerfilRegrasUpdate(
        configuracoes_extras={
            "mva_revenda_antecipacao_tributaria": VALID_CONFIG,
        }
    )

    config = payload.configuracoes_extras["mva_revenda_antecipacao_tributaria"]

    assert config["empresa_cnpj"] == "33906322000153"
    assert config["special_ncms"] == ["64039990", "42033000"]
    assert config["special_keywords"] == ["CINTO"]
    assert config["exclusion_keywords"] == ["MOCHILA", "PALMILHA"]
    assert config["mvas"]["especial"]["4"] == "61.81"
    assert config["mvas"]["especial"]["original"] == "34.00"
    assert config["mvas"]["demais"]["original"] == "40.00"


def test_rejeita_configuracao_mva_sem_cnpj_autorizado():
    invalid = {
        **VALID_CONFIG,
        "empresa_cnpj": "",
    }

    with pytest.raises(ValidationError, match="empresa_cnpj"):
        PerfilRegrasUpdate(
            configuracoes_extras={
                "mva_revenda_antecipacao_tributaria": invalid,
            }
        )


def test_rejeita_ncm_invalido_na_configuracao_mva():
    invalid = {
        **VALID_CONFIG,
        "special_ncms": ["6403999"],
    }

    with pytest.raises(ValidationError, match="8 dígitos"):
        PerfilRegrasUpdate(
            configuracoes_extras={
                "mva_revenda_antecipacao_tributaria": invalid,
            }
        )


def test_rejeita_percentual_mva_fora_da_faixa():
    invalid = {
        **VALID_CONFIG,
        "mvas": {
            **VALID_CONFIG["mvas"],
            "especial": {
                **VALID_CONFIG["mvas"]["especial"],
                "7": "999.00",
            },
        },
    }

    with pytest.raises(ValidationError, match="entre 0% e 500%"):
        PerfilRegrasUpdate(
            configuracoes_extras={
                "mva_revenda_antecipacao_tributaria": invalid,
            }
        )

def test_memoria_mva_validacao_de_assinatura_e_vigencia():
    import json
    from app.api.endpoints.perfis_regras import MvaMemoryInput
    signature = json.dumps(["83024200","","GONZO COM FURO","2403",0.07,0.205,"ajustada","3","MG","BA","00","AT",0.07,None,"NCM ausente",None,"","12345678000195","NORMAL"])
    data = dict(assinatura=signature,mva=90.15,justificativa="Fundamento fiscal",vigencia_inicio="2026-11-01",vigencia_fim="2026-12-31")
    assert MvaMemoryInput(**data).mva == 90.15
    with pytest.raises(ValidationError):
        MvaMemoryInput(**{**data,"vigencia_fim":"2026-10-01"})
    with pytest.raises(ValidationError):
        MvaMemoryInput(**{**data,"assinatura":"[]"})
    assert MvaMemoryInput(**{**data,"justificativa":"    "}).justificativa == ""
    open_rule = MvaMemoryInput(assinatura=signature, mva=90.15)
    assert open_rule.justificativa == ""
    assert open_rule.vigencia_inicio is None and open_rule.vigencia_fim is None
    with pytest.raises(ValidationError):
        MvaMemoryInput(**{**data,"justificativa":"x"*501})

def test_memoria_mva_persistencia_escopo_e_historico(client, db_session):
    import json
    from app.models.empresa import Empresa
    from app.models.perfil_regras import PerfilRegras
    perfil = PerfilRegras(nome="Memoria MVA", configuracoes_extras={"outro": True})
    db_session.add(perfil)
    db_session.flush()
    empresa = Empresa(cnpj="12345678000195", razao_social="Empresa", uf="BA", perfil_regras_id=perfil.id)
    db_session.add(empresa)
    db_session.commit()
    url = f"/api/v1/perfis-regras/{perfil.id}"
    signature = json.dumps(["83024200","","GONZO COM FURO","2403",0.07,0.205,"ajustada","3","MG","BA","00","AT",0.07,None,"NCM ausente",None,"","12345678000195","NORMAL"])
    rule = dict(assinatura=signature,mva=90.15,justificativa="Fundamento fiscal",vigencia_inicio="2026-11-01",vigencia_fim="2026-12-31")
    payload = {"empresa_id": empresa.id, "escopo": "empresa", "regras": [rule]}
    assert client.post(url+"/memoria-mva",json={**payload,"empresa_id":999999}).status_code == 404
    response = client.post(url+"/memoria-mva",json=payload)
    assert response.status_code == 200, response.text
    saved = response.json()["configuracoes_extras"]["memoria_fiscal_mva"][0]
    assert saved["empresa_id"] == empresa.id and saved["criado_por"] and saved["criado_em"]
    response = client.post(url+"/memoria-mva",json=payload)
    assert len(response.json()["configuracoes_extras"]["memoria_fiscal_mva"]) == 1
    response = client.put(url,json={"configuracoes_extras":{"memoria_fiscal_mva":[],"outro":False}})
    assert response.json()["configuracoes_extras"]["memoria_fiscal_mva"][0]["id"] == saved["id"]
    duplicate = client.post(url+"/duplicar",json={"nome":"Copia sem memoria"})
    assert duplicate.status_code == 201, duplicate.text
    assert "memoria_fiscal_mva" not in duplicate.json()["configuracoes_extras"]
    response = client.post(url+"/memoria-mva/"+saved["id"]+"/desativar")
    assert response.status_code == 200, response.text
    disabled = response.json()["configuracoes_extras"]["memoria_fiscal_mva"][0]
    assert not disabled["ativo"] and disabled["desativado_por"] and disabled["desativado_em"]
    open_payload = {**payload, "regras": [{"assinatura": signature, "mva": 90.15}]}
    response = client.post(url+"/memoria-mva", json=open_payload)
    assert response.status_code == 200, response.text
    rules = response.json()["configuracoes_extras"]["memoria_fiscal_mva"]
    assert len(rules) == 2
    assert rules[1]["ativo"] and rules[1]["justificativa"] == ""
    assert rules[1]["vigencia_inicio"] is None and rules[1]["vigencia_fim"] is None
    response = client.post(url+"/memoria-mva", json=open_payload)
    assert len(response.json()["configuracoes_extras"]["memoria_fiscal_mva"]) == 2


def test_memoria_bonificacao_api_escopo_vigencia_historico(client, db_session):
    import json
    from app.models.empresa import Empresa
    from app.models.perfil_regras import PerfilRegras
    perfil = PerfilRegras(nome="Memoria classificacao", configuracoes_extras={"outro": True})
    db_session.add(perfil)
    db_session.flush()
    empresa = Empresa(cnpj="12345678000195", razao_social="Empresa", uf="BA", perfil_regras_id=perfil.id)
    db_session.add(empresa)
    db_session.commit()
    url = f"/api/v1/perfis-regras/{perfil.id}"
    signature = json.dumps(["22030000","0302100","CERVEJA","6910","98765432000180","SP","BA","","","0","00","2026"])
    rule = dict(assinatura=signature,tributaria=True,justificativa="Fundamento fiscal",vigencia_inicio="2026-11-01",vigencia_fim="2026-12-31")
    payload = {"empresa_id":empresa.id,"regras":[rule]}
    assert client.post(url+"/memoria-bonificacao",json={**payload,"empresa_id":999999}).status_code==404
    assert client.post(url+"/memoria-bonificacao",json={**payload,"regras":[{**rule,"vigencia_fim":"2027-01-01"}]}).status_code==422
    response = client.post(url+"/memoria-bonificacao",json=payload)
    assert response.status_code==200,response.text
    saved=response.json()["configuracoes_extras"]["memoria_fiscal_bonificacao"][0]
    assert saved["empresa_id"]==empresa.id and saved["criado_por"] and saved["tributaria"] is True
    response=client.post(url+"/memoria-bonificacao",json=payload)
    assert len(response.json()["configuracoes_extras"]["memoria_fiscal_bonificacao"])==1
    response=client.put(url,json={"configuracoes_extras":{"memoria_fiscal_bonificacao":[]}})
    assert response.json()["configuracoes_extras"]["memoria_fiscal_bonificacao"][0]["id"]==saved["id"]
    duplicate=client.post(url+"/duplicar",json={"nome":"Copia sem classificacao"})
    assert duplicate.status_code==201,duplicate.text
    assert "memoria_fiscal_bonificacao" not in duplicate.json()["configuracoes_extras"]
    response=client.post(url+"/memoria-bonificacao/"+saved["id"]+"/desativar")
    assert response.status_code==200,response.text
    disabled=response.json()["configuracoes_extras"]["memoria_fiscal_bonificacao"][0]
    assert not disabled["ativo"] and disabled["desativado_por"] and disabled["desativado_em"]
