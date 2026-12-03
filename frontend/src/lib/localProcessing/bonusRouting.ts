import type { ExtractedItem, ExtractedNote } from './domain.ts';
import { TAX_SUBSTITUTION_DESTINATIONS, PARTIAL_DESTINATIONS } from './domain.ts';
import type { TipoPlanilha } from '../../types/solicitacao';

export function bonusItemKey(note: ExtractedNote, item: ExtractedItem): string {
  return (note.chaveAcesso || String(note.numeroNota)) + ':' + item.itemNumero;
}

export function bonusDecision(note: ExtractedNote, item: ExtractedItem, decisions?: Record<string, boolean>): boolean | undefined {
  return decisions?.[bonusItemKey(note, item)] ?? decisions?.[note.chaveAcesso] ?? decisions?.[String(note.numeroNota)];
}

export function routeBonusRevenda(item: ExtractedItem, destination: TipoPlanilha | null, reclassified: boolean): TipoPlanilha {
  if (destination && TAX_SUBSTITUTION_DESTINATIONS.has(destination)) return 'antecipacao_tributaria';
  if (reclassified && destination && PARTIAL_DESTINATIONS.has(destination)) return 'antecipacao_parcial';
  // CST/CSOSN e ST destacada são evidências de enquadramento, não de quitação.
  if (/^[0-8]?(10|30|60|70)$/.test(item.cstSped ?? '') ||
      /^(201|202|203|500)$/.test(item.csosn ?? '') || (item.vIcmsSt ?? 0) > 0) return 'antecipacao_tributaria';
  return 'antecipacao_parcial';
}
