import test from 'node:test';
import assert from 'node:assert/strict';
import { bonusDecision, routeBonusRevenda, assessBonus } from '../src/lib/localProcessing/bonusRouting.ts';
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

test('catálogo: NCM sozinho nunca confirma ST; caso ambíguo pede decisão', () => {
  const doc = {...note, dataEmissao:'2026-12-01'};
  const product = {...item,ncm:'22030000',cest:'0302100',descricao:'Cerveja',descricaoConfiavel:true};
  const entries = [{ncm:'22030000',cest:['03.021.00'],descricao:'Cerveja'}];
  assert.equal(assessBonus(product,doc,entries).classificacao,'revisar');
  assert.equal(routeBonusRevenda(product,null,false,doc,entries,{'NF1:1:st':true}),'antecipacao_tributaria');
  assert.equal(routeBonusRevenda(product,null,false,doc,entries,{'NF1:1:st':false}),'antecipacao_parcial');
  assert.equal(assessBonus({...product,cstSped:'010'},doc,entries).classificacao,'tributaria');
  assert.equal(assessBonus({...product,cstSped:'010',descricao:'Outro produto'},doc,entries).classificacao,'revisar');
});
test('catálogo: fora da vigência ou inexistente requer revisão', () => {
  assert.equal(assessBonus({...item,ncm:'22030000'}, {...note,dataEmissao:'2025-12-01'}, [{ncm:'22030000'}]).classificacao,'revisar');
});
