from pydantic import ValidationError
import pytest

from app.schemas.empresa import BeneficioArt3FConfig, EmpresaCreate, EmpresaUpdate
from app.schemas.local_processing import LocalEmpresaOut


def test_desativado_por_padrao():
    assert not BeneficioArt3FConfig().ativo
    assert EmpresaUpdate().beneficio_art3f is None
    empresa = EmpresaCreate(razao_social="Empresa teste", cnpj="12345678000195", uf="BA", perfil_regras_id=1)
    assert not empresa.beneficio_art3f.ativo
    local = LocalEmpresaOut(id=1, razao_social="Empresa teste", cnpj="12345678000195",
                            uf="BA", perfil_regras_id=1, optante_simples_nacional=False)
    assert not local.beneficio_art3f.ativo


def test_ativacao_sem_numero_ou_datas():
    config = BeneficioArt3FConfig(ativo=True, confirmado=True)
    assert config.credenciamento is None and config.vigencia_inicio is None and config.vigencia_fim is None
    assert config.dict()["ativo"] is True


@pytest.mark.parametrize("dados", [
    {"ativo": True},
    {"ativo": "true", "confirmado": True},
    {"vigencia_inicio": "2026-04-31"},
    {"vigencia_inicio": "2026-05-01", "vigencia_fim": "2026-04-30"},
    {"vigencia_fim": "30/04/2026"},
    {"aliquota": 0.01},
])
def test_config_invalida(dados):
    with pytest.raises(ValidationError):
        BeneficioArt3FConfig(**dados)
