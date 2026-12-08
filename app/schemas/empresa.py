import re
from decimal import Decimal
from typing import Optional, List, Literal
from datetime import date, datetime
from pydantic import BaseModel, Field, StrictBool, root_validator, validator

from app.constants import ATIVIDADE_COMERCIO, ATIVIDADES_EMPRESA, UFS_BRASIL
from app.schemas.regra_aliquota_empresa import TermoAcordoOut
from app.schemas.validators import clean_uf, normalizar_aliquota
from app.services.validation.sanity_checker import validate_cnpj_digits

# Compatibilidade pública para integrações que importam este nome.
VALID_UFS = UFS_BRASIL

def clean_cnpj(v: str) -> str:
    cleaned = re.sub(r"\D", "", v)
    if len(cleaned) != 14:
        raise ValueError("CNPJ deve conter exatamente 14 dígitos")
    return cleaned

def clean_atividade(v: Optional[str]) -> Optional[str]:
    if v is None:
        return v
    clean = str(v).strip().lower()
    if clean not in ATIVIDADES_EMPRESA:
        raise ValueError("Atividade inválida (use 'comercio' ou 'industria')")
    return clean

class NcmFornecedorUsoConsumo(BaseModel):
    ncm: str
    descricao: str = Field("", max_length=255)

    @validator("ncm", pre=True)
    def validar_ncm(cls, value):
        if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}|[0-9]{8}", value.strip()):
            raise ValueError("NCM deve conter exatamente 4 ou 8 dígitos")
        return value.strip()

    @validator("descricao")
    def limpar_descricao(cls, value):
        return value.strip()

    class Config:
        extra = "forbid"


class FornecedorUsoConsumo(BaseModel):
    cnpj: str
    nome: str = Field("", max_length=255)
    modo: Literal["confirmacao", "automatico"] = "confirmacao"
    ncms: List[NcmFornecedorUsoConsumo] = Field(default_factory=list, max_items=500)

    @validator("ncms")
    def validar_ncms(cls, value):
        if len({item.ncm for item in value}) != len(value):
            raise ValueError("NCM duplicado no fornecedor")
        return value

    @validator("cnpj")
    def validar_cnpj(cls, value):
        value = clean_cnpj(value)
        if not validate_cnpj_digits(value):
            raise ValueError("CNPJ do fornecedor inválido")
        return value

    @validator("nome")
    def limpar_nome(cls, value):
        return value.strip()

    class Config:
        extra = "forbid"


def validar_fornecedores(value):
    if value is not None and len({item.cnpj for item in value}) != len(value):
        raise ValueError("CNPJ de fornecedor duplicado")
    return value


class BeneficioArt3FConfig(BaseModel):
    ativo: StrictBool = False
    confirmado: StrictBool = False
    credenciamento: Optional[str] = Field(None, max_length=255)
    vigencia_inicio: Optional[str] = None
    vigencia_fim: Optional[str] = None
    observacoes: Optional[str] = Field(None, max_length=2000)

    @validator("vigencia_inicio", "vigencia_fim")
    def validar_data(cls, value):
        if value is not None:
            if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
                raise ValueError("Data deve estar no formato AAAA-MM-DD")
            date.fromisoformat(value)
        return value

    @root_validator(skip_on_failure=True)
    def validar_habilitacao(cls, values):
        if values.get("ativo") and not values.get("confirmado"):
            raise ValueError("Confirme a habilitação fiscal antes de ativar o benefício")
        inicio, fim = values.get("vigencia_inicio"), values.get("vigencia_fim")
        if inicio and fim and inicio > fim:
            raise ValueError("Início da vigência posterior ao fim")
        return values

    class Config:
        extra = "forbid"


class EmpresaBase(BaseModel):
    razao_social: str = Field(..., max_length=255, example="Empresa Exemplo LTDA")
    cnpj: str = Field(..., example="12345678000195")
    inscricao_estadual: Optional[str] = Field(None, max_length=30, example="83592715")
    uf: str = Field(..., min_length=2, max_length=2, example="BA")
    perfil_regras_id: int = Field(..., example=1)
    optante_simples_nacional: bool = False
    atividade: str = Field(ATIVIDADE_COMERCIO, example="comercio")
    a_ori_fixa_parcial: Optional[Decimal] = Field(None, example=0.12)
    fornecedores_uso_consumo: List[FornecedorUsoConsumo] = Field(default_factory=list, max_items=500)
    _validar_fornecedores = validator('fornecedores_uso_consumo', allow_reuse=True)(validar_fornecedores)
    beneficio_art3f: BeneficioArt3FConfig = Field(default_factory=BeneficioArt3FConfig)
    ativo: bool = True

    @validator("cnpj")
    def validate_cnpj(cls, v):
        return clean_cnpj(v)

    @validator("atividade")
    def validate_atividade(cls, v):
        return clean_atividade(v)

    @validator("a_ori_fixa_parcial")
    def validate_a_ori_fixa_parcial(cls, v):
        return normalizar_aliquota(v)

    @validator("uf")
    def validate_uf(cls, v):
        return clean_uf(v)

    @validator("razao_social")
    def validate_name(cls, value):
        clean = value.strip()
        if not clean:
            raise ValueError("Razão social não pode ser vazia")
        return clean

    class Config:
        extra = "forbid"

class EmpresaCreate(EmpresaBase):
    pass

class EmpresaUpdate(BaseModel):
    razao_social: Optional[str] = None
    cnpj: Optional[str] = None
    inscricao_estadual: Optional[str] = None
    uf: Optional[str] = None
    perfil_regras_id: Optional[int] = None
    optante_simples_nacional: Optional[bool] = None
    atividade: Optional[str] = None
    a_ori_fixa_parcial: Optional[Decimal] = None
    fornecedores_uso_consumo: Optional[List[FornecedorUsoConsumo]] = Field(None, max_items=500)
    _validar_fornecedores = validator('fornecedores_uso_consumo', allow_reuse=True)(validar_fornecedores)
    beneficio_art3f: Optional[BeneficioArt3FConfig] = None
    ativo: Optional[bool] = None

    @validator("atividade")
    def validate_atividade(cls, v):
        return clean_atividade(v)

    @validator("cnpj")
    def validate_cnpj(cls, v):
        if v is not None:
            return clean_cnpj(v)
        return v

    @validator("a_ori_fixa_parcial")
    def validate_a_ori_fixa_parcial(cls, v):
        return normalizar_aliquota(v)

    @validator("uf")
    def validate_uf(cls, v):
        return clean_uf(v)

    @validator("razao_social")
    def validate_optional_name(cls, value):
        if value is not None and not value.strip():
            raise ValueError("Razão social não pode ser vazia")
        return value.strip() if value is not None else value

    class Config:
        extra = "forbid"

class EmpresaOut(EmpresaBase):
    id: int
    termo_acordo: Optional[TermoAcordoOut] = None
    criado_em: datetime
    atualizado_em: datetime

    class Config:
        orm_mode = True
