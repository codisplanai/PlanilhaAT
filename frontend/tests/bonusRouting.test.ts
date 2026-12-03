import test from 'node:test';
import assert from 'node:assert/strict';
import { bonusDecision, routeBonusRevenda } from '../src/lib/localProcessing/bonusRouting.ts';
import { initialBonusDecisions } from '../src/lib/bonusDecisions.ts';
import type { ExtractedNote, ExtractedItem } from '../src/lib/localProcessing/domain.ts';
import type { NotaBonificacaoPendencia } from '../src/types/solicitacao.ts';
const note = { chaveAcesso: 'NF1', numeroNota: '1' } as ExtractedNote;
const item = { itemNumero: 1 } as ExtractedItem;
test('decisão por item precede decisão legada por nota', () => {
  assert.equal(bonusDecision(note,item,{NF1:true,'NF1:1':false}),false);
  assert.equal(bonusDecision(note,item,{NF1:true}),true);
});
test('ST escriturada em qualquer CFOP de confirmação', () => {
  for (const cfop of ['2910','2911','2949']) {
    assert.equal(routeBonusRevenda({...item,cfop,cstSped:'060'},null,false),'antecipacao_tributaria');
  }
});
test('reclassificação explícita tem prioridade', () => {
  assert.equal(routeBonusRevenda({...item,cstSped:'060'},'antecipacao_parcial',true),'antecipacao_parcial');
});
test('modal inicializa decisões independentes por item', () => {
  const pending = {chave_acesso:'NF1',sugestao_revenda:true,itens:[{numero:1},{numero:2}]} as NotaBonificacaoPendencia;
  assert.deepEqual(initialBonusDecisions([pending],false),{'NF1:1':true,'NF1:2':true});
});
