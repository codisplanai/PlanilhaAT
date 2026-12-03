import type { ExtractedItem, ExtractedNote } from './domain.ts';
import { TAX_SUBSTITUTION_DESTINATIONS, PARTIAL_DESTINATIONS, normalizeDescription } from './domain.ts';
import type { LocalMvaEntry } from '../../types/localProcessing';
import type { TipoPlanilha } from '../../types/solicitacao';

export function bonusItemKey(note: ExtractedNote, item: ExtractedItem): string {
  return (note.chaveAcesso || String(note.numeroNota)) + ':' + item.itemNumero;
}

export function bonusDecision(note: ExtractedNote, item: ExtractedItem, decisions?: Record<string, boolean>): boolean | undefined {
  return decisions?.[bonusItemKey(note, item)] ?? decisions?.[note.chaveAcesso] ?? decisions?.[String(note.numeroNota)];
}

export type BonusClassification = 'tributaria' | 'parcial' | 'revisar';
export interface BonusAssessment { classificacao: BonusClassification; motivo: string }

export function assessBonus(item: ExtractedItem, note: ExtractedNote, entries: LocalMvaEntry[],
  destination: TipoPlanilha | null = null, reclassified = false): BonusAssessment {
  if (destination && TAX_SUBSTITUTION_DESTINATIONS.has(destination)) return {classificacao:'tributaria', motivo:'Regra de CFOP do perfil'};
  if (reclassified && destination && PARTIAL_DESTINATIONS.has(destination)) return {classificacao:'parcial', motivo:'Reclassificação explícita do perfil'};
  const cst = item.cstSped ?? (note.origemExtracao === 'sped' ? item.cstIcms ?? '' : '');
  if (/^[0-8]?60$/.test(cst) || item.csosn === '500') return {classificacao:'tributaria', motivo:'ST anteriormente retida conforme CST/CSOSN'};
  const ncm = (item.ncm ?? '').replace(/\D/g, '');
  const cest = (item.cest ?? '').replace(/\D/g, '');
  const date = (note.dataEmissao ?? '').slice(0,10);
  if (ncm.length !== 8 || ncm === '00000000' || !entries.length || !date.startsWith('2026-'))
    return {classificacao:'revisar', motivo:'NCM, competência ou catálogo insuficiente'};
  const candidates = entries.filter(e => {
    const code = String(e.ncm ?? '').replace(/\D/g, '');
    return ((code && ncm.startsWith(code)) || (e.autopecas && !code && cest === '0199900')) &&
      (!e.vigencia_inicio || e.vigencia_inicio <= date) && (!e.vigencia_fim || e.vigencia_fim >= date);
  });
  const evidence = /^[0-8]?(10|30|70)$/.test(cst) ||
    /^(201|202|203)$/.test(item.csosn ?? '') || (item.vIcmsSt ?? 0) > 0;
  const matches = candidates.filter(e => cest.length === 7 && (Array.isArray(e.cest) ? e.cest : [e.cest]).some(c => String(c ?? '').replace(/\D/g,'') === cest));
  if (evidence && matches.length && item.descricaoConfiavel) {
    const desc = normalizeDescription(item.descricao);
    const exact = matches.filter(e => !e.autopecas && desc && normalizeDescription(e.descricao ?? '') === desc);
    if (exact.length === 1) return {classificacao:'tributaria', motivo:'NCM, CEST, descrição e evidência fiscal de ST compatíveis'};
  }
  if (!candidates.length && !cest && !evidence) return {classificacao:'parcial', motivo:'Sem correspondência no Anexo I e sem indicador de ST'};
  return {classificacao:'revisar', motivo: (matches.length ? matches : candidates).slice(0,4).map(e => [e.item,e.descricao].filter(Boolean).join(' — ')).join('; ') || 'CEST ou evidência fiscal sem correspondência no Anexo I'};
}

export function routeBonusRevenda(item: ExtractedItem, destination: TipoPlanilha | null, reclassified: boolean,
  note?: ExtractedNote, entries: LocalMvaEntry[] = [], decisions?: Record<string, boolean>): TipoPlanilha {
  // Compatibilidade com chamadas legadas; fluxo novo envia o documento e o catálogo.
  if (!note) {
    if (destination && TAX_SUBSTITUTION_DESTINATIONS.has(destination)) return 'antecipacao_tributaria';
    if (reclassified && destination && PARTIAL_DESTINATIONS.has(destination)) return 'antecipacao_parcial';
    return /^[0-8]?60$/.test(item.cstSped ?? '') || item.csosn === '500' ? 'antecipacao_tributaria' : 'antecipacao_parcial';
  }
  const assessment = assessBonus(item,note,entries,destination,reclassified);
  if (assessment.classificacao === 'tributaria') return 'antecipacao_tributaria';
  if (assessment.classificacao === 'parcial') return 'antecipacao_parcial';
  const manual = decisions?.[bonusItemKey(note,item) + ':st'];
  if (typeof manual === 'boolean') return manual ? 'antecipacao_tributaria' : 'antecipacao_parcial';
  // Clientes antigos enviam decisão por nota. Novos clientes exigem revisão no modal.
  return 'antecipacao_parcial';
}
