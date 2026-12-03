import type { JsonObject } from './common';


export type Convenio5291AdjustmentAction = 'automatico' | 'revisar' | 'nao_aplicar';

export interface Convenio5291Adjustment extends JsonObject {
  id: string;
  ncm: string;
  acao: Convenio5291AdjustmentAction;
  termos_descricao: string[];
  vigencia_inicio?: string | null;
  vigencia_fim?: string | null;
  motivo?: string | null;
}

export interface Convenio5291Config extends JsonObject {
  enabled: boolean;
  aplicar_automaticamente_seguros: boolean;
  solicitar_confirmacao_duvidosos: boolean;
  considerar_cst20_como_indicio: boolean;
  ajustes: Convenio5291Adjustment[];
}

export interface MvaGrupoConfig extends JsonObject {
  '4': string;
  '7': string;
  '12': string;
  original: string;
}

export interface MvaAntecipacaoTributariaConfig extends JsonObject {
  enabled: boolean;
  empresa_cnpj: string;
  special_ncms: string[];
  description_fallback_ncms: string[];
  special_keywords: string[];
  exclusion_keywords: string[];
  mvas: {
    especial: MvaGrupoConfig;
    demais: MvaGrupoConfig;
  };
}

export interface MvaMemoryInput {
  assinatura: string;
  mva: number;
  justificativa: string;
  vigencia_inicio?: string | null;
  vigencia_fim?: string | null;
}
export interface MvaMemoryRule extends MvaMemoryInput {
  id: string;
  perfil_id: number;
  empresa_id: number | null;
  ativo: boolean;
  criado_por: string;
  criado_por_nome: string;
  criado_em: string;
  desativado_por?: string;
  desativado_em?: string;
}
export interface MvaMemoryBatch {
  escopo: 'empresa' | 'perfil';
  empresa_id: number;
  regras: MvaMemoryInput[];
}
export interface BonusMemoryInput {
  assinatura: string;
  tributaria: boolean;
  justificativa: string;
  vigencia_inicio: string;
  vigencia_fim: string;
}
export interface BonusMemoryRule extends BonusMemoryInput {
  id: string;
  perfil_id: number;
  empresa_id: number;
  ativo: boolean;
  criado_por: string;
  criado_por_nome: string;
  criado_em: string;
  desativado_por?: string;
  desativado_em?: string;
}
export interface PerfilConfiguracoesExtras extends JsonObject {
  memoria_fiscal_bonificacao?: BonusMemoryRule[];
  memoria_fiscal_mva?: MvaMemoryRule[];
  limitar_a_ori_reducoes?: boolean;
  politica_aliquotas_iguais_parcial?: Record<string, boolean> | boolean;
  politica_aliquotas_iguais_ufs?: string[];
  mva_revenda_antecipacao_tributaria?: MvaAntecipacaoTributariaConfig;
  convenio_icms_52_91_anexo_i?: Convenio5291Config;
  convenio_icms_52_91_anexo_ii?: Convenio5291Config;
}

export interface PerfilRegras {
  id: number;
  nome: string;
  descricao?: string | null;
  configuracoes_extras: PerfilConfiguracoesExtras;
  criado_em: string;
  atualizado_em: string;
}

export interface PerfilRegrasCreate {
  nome: string;
  descricao?: string | null;
  configuracoes_extras?: PerfilConfiguracoesExtras;
}

export interface PerfilRegrasUpdate {
  nome?: string;
  descricao?: string | null;
  configuracoes_extras?: PerfilConfiguracoesExtras;
}

export type CopiarRegrasSecao = 'aliquotas' | 'cfop' | 'reducao' | 'reclassificacao' | 'exclusao' | 'fcp';

export interface CopiarRegrasPayload {
  secao: CopiarRegrasSecao;
  /** Omitido = seção inteira. */
  regra_ids?: number[];
  perfil_destino_ids?: number[];
  todos_os_demais?: boolean;
}

export interface CopiarRegrasResultadoPerfil {
  perfil_id: number;
  perfil_nome: string;
  copiadas: number;
  ignoradas: number;
}

export interface CopiarRegrasResultado {
  resultados: CopiarRegrasResultadoPerfil[];
}
