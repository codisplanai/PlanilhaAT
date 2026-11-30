import type { ExtractedItem, ExtractedNote } from './domain';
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

/** Only remove explicit inch measurements for review suggestions; never use this
 * family signature as authority to auto-apply a tax rule. */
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
      family, item.mvaXml,
    ]) : JSON.stringify(['individual', item.key]);
    const existing = groups.get(key);
    if (existing) existing.items.push(item);
    else groups.set(key, {key, family, items: [item]});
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
