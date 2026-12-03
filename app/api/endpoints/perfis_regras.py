from copy import deepcopy
from datetime import date, datetime, timezone
from typing import Literal
from uuid import uuid4
import json
import math
import re

from pydantic import BaseModel, Field, validator, StrictBool
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.api.persistence import commit_and_refresh, delete_and_commit, get_by_id_or_404
from app.core.database import get_db
from app.core.security import get_current_user, require_admin, is_admin_or_senior
from app.models.empresa import Empresa
from app.models.profile import Profile
from app.models.perfil_regras import PerfilRegras
from app.schemas.perfil_regras import (
    PerfilRegrasCreate, PerfilRegrasUpdate, PerfilRegrasOut, PerfilRegrasDuplicar,
    PerfilRegrasCopiarRegras, CopiaRegrasResultado,
)
from app.services.copia_regras import SECOES, clonar_regras_perfil, copiar_regras

router = APIRouter(
    prefix="/perfis-regras",
    tags=["Perfis de Regras"],
    dependencies=[Depends(get_current_user)],
)

@router.post("", response_model=PerfilRegrasOut, status_code=status.HTTP_201_CREATED)
def criar_perfil(payload: PerfilRegrasCreate, db: Session = Depends(get_db)):
    existente = db.query(PerfilRegras).filter(PerfilRegras.nome == payload.nome).first()
    if existente:
        raise HTTPException(status_code=400, detail=f"Já existe um perfil com o nome '{payload.nome}'.")

    perfil = PerfilRegras(
        nome=payload.nome,
        descricao=payload.descricao,
        configuracoes_extras={k: v for k, v in (payload.configuracoes_extras or {}).items() if k not in ('memoria_fiscal_mva', 'memoria_fiscal_bonificacao')}
    )
    db.add(perfil)
    return commit_and_refresh(db, perfil)

@router.get("", response_model=List[PerfilRegrasOut])
def listar_perfis(db: Session = Depends(get_db)):
    return db.query(PerfilRegras).all()

@router.get("/{id}", response_model=PerfilRegrasOut)
def obter_perfil(id: int, db: Session = Depends(get_db)):
    return get_by_id_or_404(db, PerfilRegras, id, "Perfil de regras não encontrado.")

@router.put("/{id}", response_model=PerfilRegrasOut)
def atualizar_perfil(id: int, payload: PerfilRegrasUpdate, db: Session = Depends(get_db)):
    perfil = _locked_profile(db, id)

    if payload.nome is not None:
        existente = db.query(PerfilRegras).filter(PerfilRegras.nome == payload.nome, PerfilRegras.id != id).first()
        if existente:
            raise HTTPException(status_code=409, detail="Outro perfil já utiliza este nome.")
        perfil.nome = payload.nome
    if "descricao" in payload.__fields_set__:
        perfil.descricao = payload.descricao
    if payload.configuracoes_extras is not None:
        extras = dict(payload.configuracoes_extras)
        extras.pop('memoria_fiscal_mva', None)
        if 'memoria_fiscal_mva' in (perfil.configuracoes_extras or {}):
            extras['memoria_fiscal_mva'] = perfil.configuracoes_extras['memoria_fiscal_mva']
        extras.pop('memoria_fiscal_bonificacao', None)
        if 'memoria_fiscal_bonificacao' in (perfil.configuracoes_extras or {}):
            extras['memoria_fiscal_bonificacao'] = perfil.configuracoes_extras['memoria_fiscal_bonificacao']
        perfil.configuracoes_extras = extras

    return commit_and_refresh(db, perfil)

@router.delete("/{id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_admin)])
def deletar_perfil(id: int, db: Session = Depends(get_db)):
    perfil = get_by_id_or_404(db, PerfilRegras, id, "Perfil de regras não encontrado.")
    if perfil.empresas:
        raise HTTPException(status_code=409, detail="O perfil está vinculado a empresas e não pode ser excluído.")
    delete_and_commit(db, perfil)


@router.post("/{id}/duplicar", response_model=PerfilRegrasOut, status_code=status.HTTP_201_CREATED)
def duplicar_perfil(id: int, payload: PerfilRegrasDuplicar, db: Session = Depends(get_db)):
    origem = get_by_id_or_404(db, PerfilRegras, id, "Perfil de regras não encontrado.")
    if db.query(PerfilRegras).filter(PerfilRegras.nome == payload.nome).first():
        raise HTTPException(status_code=409, detail="Outro perfil já utiliza este nome.")

    copia = PerfilRegras(
        nome=payload.nome,
        descricao=origem.descricao,
        configuracoes_extras=deepcopy({k: v for k, v in (origem.configuracoes_extras or {}).items() if k not in ('memoria_fiscal_mva', 'memoria_fiscal_bonificacao')}),
    )
    clonar_regras_perfil(origem, copia)

    # Uma única transação evita deixar um perfil parcialmente duplicado.
    db.add(copia)
    return commit_and_refresh(db, copia, "Outro perfil já utiliza este nome.")


@router.post(
    "/{id}/copiar-regras",
    response_model=CopiaRegrasResultado,
    dependencies=[Depends(require_admin)],
)
def copiar_regras_para_perfis(id: int, payload: PerfilRegrasCopiarRegras, db: Session = Depends(get_db)):
    origem = get_by_id_or_404(db, PerfilRegras, id, "Perfil de regras não encontrado.")

    if payload.todos_os_demais:
        destinos = db.query(PerfilRegras).filter(PerfilRegras.id != id).order_by(PerfilRegras.nome).all()
    else:
        ids = list(dict.fromkeys(payload.perfil_destino_ids))
        if id in ids:
            raise HTTPException(status_code=422, detail="O perfil de origem não pode ser destino.")
        destinos = db.query(PerfilRegras).filter(PerfilRegras.id.in_(ids)).all()
        if len(destinos) != len(ids):
            raise HTTPException(status_code=404, detail="Perfil de destino não encontrado.")

    if payload.regra_ids is not None:
        relacao = SECOES[payload.secao][0]
        ids_origem = {r.id for r in getattr(origem, relacao)}
        if not set(payload.regra_ids) <= ids_origem:
            raise HTTPException(status_code=404, detail="Regra não encontrada no perfil de origem.")

    resultados = copiar_regras(db, origem, payload.secao, destinos, payload.regra_ids)
    # Uma única transação: nenhum perfil fica parcialmente copiado.
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Não foi possível copiar as regras.")
    return {"resultados": resultados}

# Stored inside the existing profile JSON; dedicated mutations protect author, scope
# and history from generic profile updates and profile duplication.
class MvaMemoryInput(BaseModel):
    assinatura: str = Field(..., min_length=10, max_length=2000)
    mva: float = Field(..., ge=0, le=10000)
    justificativa: str = Field(default="", max_length=500)
    vigencia_inicio: date | None = None
    vigencia_fim: date | None = None

    @validator("assinatura")
    def valid_signature(cls, value):
        try:
            parts = json.loads(value)
            if not isinstance(parts, list) or len(parts) != 19:
                raise ValueError()
            ncm, cest, descricao, cfop, origem, destino, coluna, crt, uf_o, uf_d, cst, enquad, efetiva, reducao, motivo, xml_mva, modalidade, fornecedor, regime_dest = parts
            if not all(isinstance(x, str) for x in (ncm,cest,descricao,cfop,coluna,crt,uf_o,uf_d,cst,enquad,motivo,modalidade,fornecedor,regime_dest)):
                raise ValueError()
            if not re.fullmatch(r"\d{8}", ncm) or (cest and not re.fullmatch(r"\d{7}", cest)):
                raise ValueError()
            if not descricao.strip() or len(descricao) > 300 or not re.fullmatch(r"\d{4}", cfop):
                raise ValueError()
            if crt not in ("1","2","3","4") or coluna != ("original" if crt in ("1","4") else "ajustada"):
                raise ValueError()
            if not all(re.fullmatch(r"[A-Z]{2}", uf) for uf in (uf_o,uf_d)) or not re.fullmatch(r"\d{2,3}",cst):
                raise ValueError()
            if not re.fullmatch(r"\d{14}", fornecedor) or regime_dest not in ("SN","NORMAL") or not enquad or not motivo:
                raise ValueError()
            for rate in (origem,destino,efetiva,reducao,xml_mva):
                if rate is None:
                    continue
                if type(rate) not in (int,float) or not math.isfinite(rate) or rate < 0:
                    raise ValueError()
            if any(type(rate) not in (int,float) for rate in (origem,destino,efetiva)):
                raise ValueError()
        except (ValueError, TypeError):
            raise ValueError("Assinatura fiscal incompleta ou inválida.")
        return value

    @validator("justificativa")
    def valid_reason(cls, value):
        return value.strip()

    @validator("vigencia_fim")
    def valid_end(cls, value, values):
        if value is not None and values.get("vigencia_inicio") and value < values["vigencia_inicio"]:
            raise ValueError("Vigência final anterior à inicial.")
        return value

    class Config:
        extra = "forbid"


class MvaMemoryBatch(BaseModel):
    empresa_id: int = Field(..., gt=0)
    escopo: Literal["empresa", "perfil"]
    regras: List[MvaMemoryInput] = Field(..., min_items=1, max_items=500)

    class Config:
        extra = "forbid"


def _locked_profile(db, id):
    perfil = db.query(PerfilRegras).filter(PerfilRegras.id == id).with_for_update().first()
    if perfil is None:
        raise HTTPException(status_code=404, detail="Perfil de regras não encontrado.")
    return perfil


def _memory_rules(perfil):
    rules = (perfil.configuracoes_extras or {}).get("memoria_fiscal_mva", [])
    return list(rules) if isinstance(rules, list) else []


@router.post("/{id}/memoria-mva", response_model=PerfilRegrasOut)
def salvar_memoria_mva(id: int, payload: MvaMemoryBatch, db: Session = Depends(get_db), user: Profile = Depends(get_current_user)):
    if payload.escopo == "perfil" and not is_admin_or_senior(user):
        raise HTTPException(status_code=403, detail="Regras para todo o perfil exigem Administrador ou Contador Sênior.")
    perfil = _locked_profile(db, id)
    empresa = db.get(Empresa, payload.empresa_id)
    if not empresa or not empresa.ativo or empresa.perfil_regras_id != id:
        raise HTTPException(status_code=404, detail="Empresa ativa não vinculada a este perfil.")
    scope = empresa.id if payload.escopo == "empresa" else None
    rules = _memory_rules(perfil)
    now = datetime.now(timezone.utc).isoformat()
    for entry in payload.regras:
        signature = json.loads(entry.assinatura)
        if signature[9] != empresa.uf or signature[18] != ("SN" if empresa.optante_simples_nacional else "NORMAL"):
            raise HTTPException(status_code=422, detail="Contexto fiscal incompatível com a empresa.")
        if not math.isfinite(entry.mva):
            raise HTTPException(status_code=422, detail="MVA inválida.")
        new = {"assinatura": entry.assinatura, "mva": entry.mva, "justificativa": entry.justificativa,
               "vigencia_inicio": entry.vigencia_inicio.isoformat() if entry.vigencia_inicio else None,
               "vigencia_fim": entry.vigencia_fim.isoformat() if entry.vigencia_fim else None,
               "empresa_id": scope, "perfil_id": id}
        if any(all(r.get(k) == v for k,v in new.items()) and r.get("ativo") is True for r in rules):
            continue
        rules.append({**new, "id": str(uuid4()), "ativo": True, "criado_por": str(user.id),
                      "criado_por_nome": user.nome, "criado_em": now})
    if len(rules) > 5000:
        raise HTTPException(status_code=409, detail="Limite de registros da memória fiscal atingido.")
    perfil.configuracoes_extras = {**(perfil.configuracoes_extras or {}), "memoria_fiscal_mva": rules}
    return commit_and_refresh(db, perfil)


@router.post("/{id}/memoria-mva/{regra_id}/desativar", response_model=PerfilRegrasOut)
def desativar_memoria_mva(id: int, regra_id: str, db: Session = Depends(get_db), user: Profile = Depends(get_current_user)):
    perfil = _locked_profile(db, id)
    rules = _memory_rules(perfil)
    target = next((r for r in rules if r.get("id") == regra_id), None)
    if target is None:
        raise HTTPException(status_code=404, detail="Regra não encontrada.")
    if not is_admin_or_senior(user) and (target.get("empresa_id") is None or target.get("criado_por") != str(user.id)):
        raise HTTPException(status_code=403, detail="Você não pode desativar esta regra.")
    rules = [{**r, "ativo": False, "desativado_por": str(user.id), "desativado_em": datetime.now(timezone.utc).isoformat()}
             if r.get("id") == regra_id and r.get("ativo") else r for r in rules]
    perfil.configuracoes_extras = {**(perfil.configuracoes_extras or {}), "memoria_fiscal_mva": rules}
    return commit_and_refresh(db, perfil)



class BonusMemoryInput(BaseModel):
    assinatura: str = Field(..., min_length=10, max_length=1500)
    tributaria: StrictBool
    justificativa: str = Field(..., min_length=5, max_length=500)
    vigencia_inicio: date
    vigencia_fim: date

    @validator("assinatura")
    def valid_signature(cls, value):
        try:
            parts = json.loads(value)
            if not isinstance(parts, list) or len(parts) != 12 or not all(isinstance(x, str) for x in parts):
                raise ValueError()
            ncm, cest, desc, cfop, fornecedor, uf_o, uf_d, cst, csosn, st, xml_cst, ano = parts
            if not re.fullmatch(r"\d{8}", ncm) or ncm == "00000000" or (cest and not re.fullmatch(r"\d{7}", cest)):
                raise ValueError()
            if not desc.strip() or len(desc) > 300 or not re.fullmatch(r"[26](910|911|949)", cfop):
                raise ValueError()
            if not re.fullmatch(r"\d{14}", fornecedor) or not all(re.fullmatch(r"[A-Z]{2}", uf) for uf in (uf_o, uf_d)):
                raise ValueError()
            if not re.fullmatch(r"\d{0,3}", cst) or not re.fullmatch(r"\d{0,3}", csosn) or not re.fullmatch(r"\d{0,3}", xml_cst) or st not in ("0", "1") or not re.fullmatch(r"20\d{2}", ano):
                raise ValueError()
        except (ValueError, TypeError):
            raise ValueError("Assinatura de classificação fiscal inválida.")
        return json.dumps(parts, ensure_ascii=False, separators=(",", ":"))

    @validator("justificativa")
    def valid_reason(cls, value):
        value = value.strip()
        if len(value) < 5:
            raise ValueError("Justificativa fiscal obrigatória.")
        return value

    @validator("vigencia_fim")
    def valid_end(cls, value, values):
        start = values.get("vigencia_inicio")
        signature = values.get("assinatura")
        if not start or not signature or value < start or str(start.year) != json.loads(signature)[11] or value.year != start.year:
            raise ValueError("Vigência deve permanecer no ano da emissão.")
        return value

    class Config:
        extra = "forbid"


class BonusMemoryBatch(BaseModel):
    empresa_id: int = Field(..., gt=0)
    regras: List[BonusMemoryInput] = Field(..., min_items=1, max_items=500)

    class Config:
        extra = "forbid"


def _bonus_memory_rules(perfil):
    rules = (perfil.configuracoes_extras or {}).get("memoria_fiscal_bonificacao", [])
    return list(rules) if isinstance(rules, list) else []


@router.post("/{id}/memoria-bonificacao", response_model=PerfilRegrasOut)
def salvar_memoria_bonificacao(id: int, payload: BonusMemoryBatch, db: Session = Depends(get_db), user: Profile = Depends(get_current_user)):
    perfil = _locked_profile(db, id)
    empresa = db.get(Empresa, payload.empresa_id)
    if not empresa or not empresa.ativo or empresa.perfil_regras_id != id:
        raise HTTPException(status_code=404, detail="Empresa ativa não vinculada a este perfil.")
    rules = _bonus_memory_rules(perfil)
    now = datetime.now(timezone.utc).isoformat()
    for entry in payload.regras:
        if json.loads(entry.assinatura)[6] != empresa.uf:
            raise HTTPException(status_code=422, detail="UF fiscal incompatível com a empresa.")
        new = {"assinatura": entry.assinatura, "tributaria": entry.tributaria, "justificativa": entry.justificativa,
               "vigencia_inicio": entry.vigencia_inicio.isoformat(), "vigencia_fim": entry.vigencia_fim.isoformat(),
               "empresa_id": empresa.id, "perfil_id": id}
        if any(all(r.get(k) == v for k,v in new.items()) and r.get("ativo") is True for r in rules):
            continue
        rules.append({**new, "id": str(uuid4()), "ativo": True, "criado_por": str(user.id),
                      "criado_por_nome": user.nome, "criado_em": now})
    if len(rules) > 5000:
        raise HTTPException(status_code=409, detail="Limite de registros da memória fiscal atingido.")
    perfil.configuracoes_extras = {**(perfil.configuracoes_extras or {}), "memoria_fiscal_bonificacao": rules}
    return commit_and_refresh(db, perfil)


@router.post("/{id}/memoria-bonificacao/{regra_id}/desativar", response_model=PerfilRegrasOut)
def desativar_memoria_bonificacao(id: int, regra_id: str, db: Session = Depends(get_db), user: Profile = Depends(get_current_user)):
    perfil = _locked_profile(db, id)
    rules = _bonus_memory_rules(perfil)
    target = next((r for r in rules if r.get("id") == regra_id), None)
    if target is None:
        raise HTTPException(status_code=404, detail="Regra não encontrada.")
    if not is_admin_or_senior(user) and target.get("criado_por") != str(user.id):
        raise HTTPException(status_code=403, detail="Você não pode desativar esta regra.")
    rules = [{**r, "ativo": False, "desativado_por": str(user.id), "desativado_em": datetime.now(timezone.utc).isoformat()}
             if r.get("id") == regra_id and r.get("ativo") else r for r in rules]
    perfil.configuracoes_extras = {**(perfil.configuracoes_extras or {}), "memoria_fiscal_bonificacao": rules}
    return commit_and_refresh(db, perfil)
