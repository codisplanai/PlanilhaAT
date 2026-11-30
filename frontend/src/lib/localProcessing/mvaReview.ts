import type { ExtractedItem, ExtractedNote } from './domain';
import type { MvaDecision, LocalProcessingContext } from '../../types/localProcessing';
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
