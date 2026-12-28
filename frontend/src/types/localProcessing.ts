import type {
  AvisoAvaliacao,
  CteSemNfePendencia,
  ItemExcluido,
  NotaBonificacaoPendencia,
  Convenio5291Pendencia,
  Convenio5291Decision,
  NotaFiscalProcessada,
  NotaIgnorada,
  Solicitacao,
  TipoPlanilha,
} from './solicitacao';
import type { Empresa } from './empresa';
import type { RegraAliquota } from './regra';
import type { RegraCfop } from './regraCfop';
import type { RegraExclusaoParcial } from './regraExclusaoParcial';
import type { RegraFcp } from './regraFcp';
import type { RegraReclassificacaoCfop } from './regraReclassificacaoCfop';
import type { RegraReducao } from './regraReducao';
import type { DiagnosticRecorder } from '../lib/processingDiagnostics';
import type { PerfilConfiguracoesExtras } from './perfil';

export interface LocalTemplateDescriptor {
  id: number;
  empresa_id?: number | null;
  tipo: TipoPlanilha;
  versao: number;
  capacidade_linhas?: number | null;
  arquivo_hash: string;
  mapeamento_campos: {
    start_row: number;
    columns: Record<string, string>;
    sheet_name?: string | null;
    header_cell?: string | null;
    aliquota_format?: 'decimal' | 'percent_number' | null;
    extra_options?: Record<string, unknown>;
  };
  observacoes?: string | null;
}

export interface LocalProcessingProfile {
  id: number;
  nome: string;
  descricao?: string | null;
  configuracoes_extras: PerfilConfiguracoesExtras;
}

export interface LocalProcessingContext {
  empresa: Pick<
    Empresa,
    | 'id'
    | 'razao_social'
    | 'cnpj'
    | 'inscricao_estadual'
    | 'uf'
    | 'perfil_regras_id'
    | 'optante_simples_nacional'
    | 'atividade'
    | 'a_ori_fixa_parcial'
    | 'fornecedores_uso_consumo'
    | 'beneficio_art3f'
  > & {
    termo_acordo?: {
      id: number;
      aliquota: number;
      descricao?: string | null;
    } | null;
  };
  perfil: LocalProcessingProfile;
  regras_aliquotas: RegraAliquota[];
  regras_cfop: RegraCfop[];
  regras_reducao: RegraReducao[];
  regras_reclassificacao: RegraReclassificacaoCfop[];
  regras_exclusao_parcial: RegraExclusaoParcial[];
  regras_fcp?: RegraFcp[];
  margens_seguranca_templates: Partial<Record<TipoPlanilha, number>>;
  templates_ativos: LocalTemplateDescriptor[];
  mva_anexo: LocalMvaEntry[];
}

export interface LocalMvaEntry {
  ncm: string;
  /** Número do item no Anexo 1 (ex.: "3.3.1"). */
  item?: string | null;
  mva?: number | string | null;
  /** Mais de um caso indica MVA condicional (ex.: contrato de fidelidade). */
  mva_ajustada?: Array<{ caso?: string | null; aliquotas?: Record<string, number | string | null> }> | null;
  mva_original?: Array<{ caso?: string | null; valor?: number | string | null }> | null;
  cest?: string[] | null;
  descricao?: string | null;
  autopecas?: boolean;
  vigencia_inicio?: string | null;
  vigencia_fim?: string | null;
}

export interface MvaPending {
  key: string;
  numeroNota: string;
  chaveAcesso: string;
  itemNumero: number;
  descricao: string;
  ncm: string;
  cest: string;
  cfop: string;
  aOri: number;
  aDst: number;
  column: 'original' | 'ajustada' | null;
  mvaXml: number | null;
  motivo: string;
  suggestions: Array<{ label: string; value: number }>;
  /** Fiscal context used only for conservative review grouping. */
  regime?: string;
  ufOrigem?: string;
  ufDestino?: string;
  cst?: string;
  descricaoConfiavel?: boolean;
  enquadramento?: string;
  competencia?: string;
  aOriEfetiva?: number;
  reducao?: number | null;
  assinaturaMemoria?: string;
  dataEmissao?: string;
}
export type MvaDecision = { mva: number | null; justificativa: string };

export interface UsoConsumoPending {
  key: string;
  chaveAcesso: string;
  numeroNota: string;
  serie: string;
  cnpj: string;
  fornecedor: string;
  quantidadeItens: number;
  quantidadeItensNota?: number;
  itens?: { ncm: string; descricao: string }[];
  valorTotal: number;
}

export interface LocalFiscalInput {
  xmlFiles: File[];
  spedFile?: File | null;
  spedFiles?: File[];
  entrySheet?: File | null;
  entryMapping?: import('../lib/localProcessing/xlsx').EntryMapping;
}

export interface Art3FPending {
  key: string;
  chaveAcesso: string;
  numeroNota: string;
  itemNumero: number;
  ncm: string;
  cest: string;
  descricao: string;
  motivo: string;
  permiteDecisao: boolean;
}
export type Art3FDecision = 'aplicar' | 'normal';

export interface LocalProcessingRequest {
  solicitacaoId: string;
  periodoInicio: string;
  periodoFim: string;
  context: LocalProcessingContext;
  input: LocalFiscalInput;
  bonusDecisions?: Record<string, boolean>;
  usoConsumoDecisions?: Record<string, boolean>;
  convenio5291Decisions?: Record<string, Convenio5291Decision>;
  approvedRecipientExclusions?: ReadonlySet<string>;
  ignoreMissingCteNotes?: boolean;
  reviewPendingMva?: boolean;
  reviewDifalEntryDates?: boolean;
  difalEntryDates?: Record<string, string | null>;
  mvaDecisions?: Record<string, MvaDecision>;
  reviewPendingArt3F?: boolean;
  art3fDecisions?: Record<string, Art3FDecision>;
  diagnostic?: DiagnosticRecorder;
}

export interface LocalOutputRow {
  numero_nota: string;
  serie?: string | null;
  chave_acesso?: string | null;
  cnpj_emitente?: string | null;
  uf_emitente?: string | null;
  cnpj_destinatario: string;
  uf_destinatario?: string | null;
  data_emissao: string;
  data_entrada?: string | null;
  item_numero: number;
  descricao?: string | null;
  ncm: string;
  cfop?: string | null;
  v_total: number;
  base_calculo: number;
  ipi_despesas: number;
  mva: number;
  reducao?: number | null;
  red?: string;
  aliq_simples: string;
  difal_ipi_na_base_icms?: boolean;
  a_ori: number | null;
  /** Opcional só na planilha de controle (ausente se não houver regra de alíquota). */
  a_dst?: number;
  debito: number;
  credito: number;
  valor_devido: number;
  valor_pago?: number;
}

export interface LocalGeneratedArtifact {
  tipo: TipoPlanilha;
  templateId: number;
  filename: string;
  bytes: ArrayBuffer;
  totalNotas: number;
  totalValorDevido: number;
}

export interface LocalProcessingResult {
  preAnalysis: {
    requer_decisao: boolean;
    notas_bonificacao: NotaBonificacaoPendencia[];
    itens_convenio_52_91: Convenio5291Pendencia[];
    ctes_sem_nfe?: CteSemNfePendencia[];
    itens_mva?: MvaPending[];
    itens_art3f?: Art3FPending[];
    notas_uso_consumo?: UsoConsumoPending[];
  };
  solicitacao?: Solicitacao;
  notasProcessadas: Omit<NotaFiscalProcessada, 'id' | 'solicitacao_id' | 'criado_em'>[];
  notasIgnoradas: NotaIgnorada[];
  itensExcluidos: ItemExcluido[];
  avisosAvaliacao: AvisoAvaliacao[];
  cfopsSemRegra: Record<string, number>;
  rowsByDestination: Partial<Record<TipoPlanilha, LocalOutputRow[]>>;
  fcpRowsByDestination?: Partial<Record<TipoPlanilha, LocalOutputRow[]>>;
  artifacts: LocalGeneratedArtifact[];
  emissoesSemXml?: string;
  mensagem?: string | null;
}

export interface LocalProcessingPersistPayload {
  notas_processadas: Array<{
    chave_acesso?: string | null;
    numero_nota: string;
    serie?: string | null;
    cnpj_emitente?: string | null;
    uf_emitente?: string | null;
    cnpj_destinatario: string;
    uf_destinatario?: string | null;
    data_emissao: string;
    data_entrada?: string | null;
    origem_data_entrada?: string | null;
    item_numero: number;
    ncm: string;
    cfop?: string | null;
    destino_planilha?: TipoPlanilha | null;
    v_total: number;
    base_calculo: number;
    ipi_despesas: number;
    a_ori: number;
    a_dst_resolvida: number;
    debito: number;
    credito: number;
    valor_devido: number;
    metadados_extras: Record<string, unknown>;
  }>;
  saidas: Array<{
    tipo: TipoPlanilha;
    template_id?: number | null;
    total_notas: number;
    total_valor_devido: number;
    aviso?: string | null;
  }>;
  notas_ignoradas: NotaIgnorada[];
  itens_excluidos: ItemExcluido[];
  avisos_avaliacao: AvisoAvaliacao[];
  cfops_sem_regra: Record<string, number>;
  mensagem?: string | null;
}
