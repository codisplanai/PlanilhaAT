import type { ExtractedItem, ExtractedNote } from './domain';
import type { MvaMemoryRule } from '../../types/perfil';
import type { TipoPlanilha } from '../../types/solicitacao';
import type { MvaDecision, MvaPending, LocalProcessingContext } from '../../types/localProcessing';
import { normalizeDescription } from './domain.ts';
import { interstateRateKey, type MvaColumn } from './rules.ts';
export function mvaReviewKey(note: ExtractedNote, item: ExtractedItem): string {
  return JSON.stringify([note.chaveAcesso || [note.cnpjEmitente,note.serie,note.numeroNota,note.dataEmissao],item.itemNumero]);
}
export function validMvaDecision(decision: MvaDecision | undefined): decision is MvaDecision {
  return !!decision && typeof decision.justificativa === 'string'
    && decision.justificativa.trim().length >= 5 && decision.justificativa.length <= 500
    && (decision.mva === null || (typeof decision.mva === 'number' && Number.isFinite(decision.mva)
      && decision.mva >= 0 && decision.mva <= 10000));
}
export function manualMvaEngineValue(value: number): number {
  return value <= 1 ? value / 100 : value;
}

/** Sugestão de conferência, nunca enquadramento automático: item 3.19 do
 * Anexo 1 BA diverge dos códigos 22060090/02.023.00 ou 02.999.00 do XML.
 * A confirmação exige análise da descrição, teor alcoólico e classificação.
 */
export function beverageMvaSuggestions(
  context: LocalProcessingContext, item: ExtractedItem,
  column: MvaColumn | null, aOri: number,
): Array<{label: string; value: number}> {
  const cest = (item.cest ?? '').replace(/\D/g, '');
  if (context.empresa.uf !== 'BA' || item.ncm.replace(/\D/g, '') !== '22060090'
    || !['0202300', '0299900'].includes(cest) || !column || !item.descricaoConfiavel
    || !/\b(COQUETEL|BEB ALC BX|BEBIDA ALCOOLICA DE BAIXO TEOR)\b/.test(normalizeDescription(item.descricao))) return [];
  const key = interstateRateKey(aOri);
  const rows = context.mva_anexo.filter(row => row.item === '3.19'
    && row.ncm.replace(/\D/g, '') === '22089'
    && (row.cest ?? []).some(code => code.replace(/\D/g, '') === '0200300'));
  const values = new Set<number>();
  for (const row of rows) {
    const cases = column === 'original' ? row.mva_original : row.mva_ajustada;
    for (const entry of cases ?? []) {
      const raw = 'valor' in entry ? entry.valor : key && 'aliquotas' in entry ? entry.aliquotas?.[key] : null;
      if (raw != null && raw !== '' && Number.isFinite(Number(raw)) && Number(raw) >= 0) values.add(Number(raw));
    }
  }
  return [...values].map(value => ({
    label: 'Conferir Anexo 1, item 3.19 (teor alcoólico inferior a 8%; NCM/CEST divergentes)',
    value,
  }));
}

/** Normalize the display label only; descriptions do not define fiscal groups
 * and this family must never be used to auto-apply a tax rule. */
export function mvaDescriptionFamily(description: string): string {
  return normalizeDescription(description.replace(/\b\d+(?:\s+\d+\/\d+|\/\d+|[.,]\d+)?\s*(?:"|″|\bPOL(?:EGADAS?)?\b)/gi, ' '));
}
export interface MvaReviewGroup { key: string; family: string; items: MvaPending[] }
export function groupMvaPendencies(items: MvaPending[]): MvaReviewGroup[] {
  const groups = new Map<string, MvaReviewGroup>();
  for (const item of items) {
    const family = mvaDescriptionFamily(item.descricao);
    // Missing fiscal evidence makes the item individual, not a wildcard.
    const compatible = item.descricaoConfiavel && family && /^\d{8}$/.test(item.ncm)
      && item.column && item.regime && item.ufOrigem && item.ufDestino && item.enquadramento
      && item.competencia && Number.isFinite(item.aOri) && Number.isFinite(item.aDst);
    const key = compatible ? JSON.stringify([
      item.ncm, item.cest || '', item.cfop, item.aOri, item.aDst, item.column,
      item.regime, item.ufOrigem, item.ufDestino, item.cst || '', item.enquadramento,
      item.competencia, item.aOriEfetiva ?? null, item.reducao ?? null, item.motivo,
      item.mvaXml,
    ]) : JSON.stringify(['individual', item.key]);
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(item);
      // Do not describe a mixed group using the first product's name.
      if (existing.family !== family) existing.family = 'Descrições variadas — conferir itens';
    } else groups.set(key, {key, family, items: [item]});
  }
  return [...groups.values()];
}

export function batchMvaDecisions(
  group: MvaReviewGroup, selectedKeys: readonly string[], decision: MvaDecision | undefined,
): Record<string, MvaDecision> {
  if (!validMvaDecision(decision)) return {};
  const selected = new Set(selectedKeys);
  return Object.fromEntries(group.items.filter(item => selected.has(item.key))
    .map(item => [item.key, {...decision, justificativa: decision.justificativa.trim()}]));
}

/** Exact product + context only. Group families are deliberately not reused here. */
export function mvaMemorySignature(params: {
  context: LocalProcessingContext; note: ExtractedNote; item: ExtractedItem;
  destination: TipoPlanilha; column: MvaColumn | null; anexoItems: string[];
  aOri: number; aDst: number; reducao: number | null; motivo: string; reclassificado: boolean;
}): string | undefined {
  const {context,note,item,destination,column,anexoItems,aOri,aDst,reducao,motivo,reclassificado}=params;
  const crt=String(note.rawMetadata.crt??'');
  const description=item.descricao.normalize('NFC').trim().toUpperCase().replace(/\s+/g,' ');
  const cst=item.cstIcms||item.csosn||item.cstSped||'';
  const cnpj=note.cnpjEmitente.replace(/\D/g,'');
  const ncm=item.ncm.replace(/\D/g,''), cest=(item.cest||'').replace(/\D/g,'');
  if (!item.descricaoConfiavel || !description || description.length>300 || !column
    || !['1','2','3','4'].includes(crt) || !/^\d{2,3}$/.test(cst) || !/^\d{14}$/.test(cnpj)
    || !/^\d{8}$/.test(ncm) || (cest&&!/^\d{7}$/.test(cest)) || !/^\d{4}$/.test(item.cfop)
    || !/^[A-Z]{2}$/.test(note.ufEmitente) || !/^[A-Z]{2}$/.test(context.empresa.uf)
    || ![item.aOri,aDst,aOri].every(v=>Number.isFinite(v)&&v>=0)) return undefined;
  // Destination, reclassification and Anexo evidence must still match.
  const signature=JSON.stringify([ncm,cest,description,item.cfop,item.aOri,aDst,column,crt,
    note.ufEmitente,context.empresa.uf,cst,JSON.stringify([destination,[...anexoItems].sort(),reclassificado]),
    aOri,reducao,motivo,item.stXml?.mva??null,item.stXml?.modalidade??'',cnpj,
    context.empresa.optante_simples_nacional?'SN':'NORMAL']);
  return signature.length<=2000?signature:undefined;
}
export function matchingMvaMemory(context: LocalProcessingContext, signature: string|undefined, date: string, includeExpired=false): MvaMemoryRule[] {
  if (!signature || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const rules=context.perfil.configuracoes_extras.memoria_fiscal_mva;
  if (!Array.isArray(rules)) return [];
  return rules.filter(r=>r && r.ativo===true && r.perfil_id===context.perfil.id
    && (r.empresa_id===null||r.empresa_id===context.empresa.id) && r.assinatura===signature
    && /^\d{4}-\d{2}-\d{2}$/.test(r.vigencia_inicio) && /^\d{4}-\d{2}-\d{2}$/.test(r.vigencia_fim)
    && (includeExpired ? r.vigencia_inicio<=date : (r.vigencia_inicio<=date && date<=r.vigencia_fim))
    && typeof r.mva==='number' && validMvaDecision({mva:r.mva,justificativa:r.justificativa}));
}
export function resolveMvaMemory(context: LocalProcessingContext, signature: string|undefined, date: string): MvaMemoryRule|undefined {
  // Conditional Anexo cases, absent tables and PMPF require fresh review even
  // with a remembered decision. Only missing NCM is eligible for auto-reuse.
  if (!signature) return undefined;
  const parts: unknown = JSON.parse(signature);
  if (!Array.isArray(parts) || typeof parts[14]!=='string' || !/^MVA pendente: NCM \d{8} não encontrado no Anexo 1 carregado no sistema\.$/.test(parts[14])) return undefined;
  const rules=matchingMvaMemory(context,signature,date);
  // Any different active percentage is a conflict, including company vs profile.
  return rules.length && new Set(rules.map(r=>r.mva)).size===1 ? rules[0] : undefined;
}
