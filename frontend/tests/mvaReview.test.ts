import test from 'node:test';
import assert from 'node:assert/strict';
import { validMvaDecision, manualMvaEngineValue, mvaReviewKey, groupMvaPendencies, batchMvaDecisions } from '../src/lib/localProcessing/mvaReview.ts';
import type { ExtractedItem, ExtractedNote } from '../src/lib/localProcessing/domain.ts';

test('MVA manual exige justificativa, número finito e não negativo',()=>{
  assert.equal(validMvaDecision({mva:90.15,justificativa:'Anexo 1, caso geral'}),true);
  assert.equal(validMvaDecision({mva:null,justificativa:'Base PMPF'}),true);
  for(const mva of [-1,NaN,Infinity,10001]) assert.equal(validMvaDecision({mva,justificativa:'Anexo 1'}),false);
  assert.equal(validMvaDecision({mva:90.15,justificativa:''}),false);
  assert.equal(manualMvaEngineValue(0.5),.005);
  assert.equal(manualMvaEngineValue(90.15),90.15);
});
test('decisão isolada por chave e item',()=>{
  const note={chaveAcesso:'1'.repeat(44)} as ExtractedNote;
  const item={itemNumero:1} as ExtractedItem;
  assert.notEqual(mvaReviewKey(note,item),mvaReviewKey(note,{...item,itemNumero:2}));
  assert.notEqual(mvaReviewKey(note,item),mvaReviewKey({...note,chaveAcesso:'2'.repeat(44)},item));
});

import type { MvaPending } from '../src/types/localProcessing.ts';
const pending = (key:string, overrides:Partial<MvaPending> = {}): MvaPending => ({
  key, numeroNota:'18305', chaveAcesso:'1'.repeat(44), itemNumero:1,
  descricao:'GONZO NAO PASSANTE 5/8" COM FURO', ncm:'83024200', cest:'',
  cfop:'2403', aOri:0.07, aDst:0.205, column:'ajustada', mvaXml:null,
  motivo:'NCM ausente no Anexo', suggestions:[], regime:'3', ufOrigem:'MG', ufDestino:'BA',
  cst:'00', descricaoConfiavel:true, enquadramento:'AT', competencia:'2026-11',
  aOriEfetiva:0.07, reducao:null, ...overrides,
});
test('agrupa dimensões em polegadas, não produtos fiscalmente incompatíveis',()=>{
  const variants:Partial<MvaPending>[] = [
    {descricao:'GONZO PASSANTE 5/8" COM FURO'}, {cest:'0100100'}, {aOri:0.12}, {aDst:0.19},
    {regime:'2'}, {column:'original'}, {cfop:'2401'}, {competencia:'2026-12'},
    {enquadramento:'OUTRO'}, {descricaoConfiavel:false}, {regime:''}, {mvaXml:50},
    {ufOrigem:'SP'}, {reducao:0.1}, {cst:'20'}, {aOriEfetiva:0.1},
  ];
  const groups=groupMvaPendencies([pending('a'),pending('b',{descricao:'GONZO NAO PASSANTE 1 1/4" COM FURO'}),...variants.map((v,i)=>pending(String(i),v))]);
  assert.equal(groups.length,variants.length+1);
  assert.deepEqual(groups[0].items.map(p=>p.key),['a','b']);
});
test('decisão em lote respeita seleção e validação, inclusive manter pendente',()=>{
  const [group]=groupMvaPendencies([pending('a'),pending('b')]);
  const d={mva:90.15,justificativa:'Fundamento fiscal'};
  assert.deepEqual(batchMvaDecisions(group,['b','fora'],d),{b:d});
  assert.deepEqual(batchMvaDecisions(group,['a'],{mva:90,justificativa:''}),{});
  assert.deepEqual(batchMvaDecisions(group,['a','b'],{mva:null,justificativa:'PMPF vigente'}),{a:{mva:null,justificativa:'PMPF vigente'},b:{mva:null,justificativa:'PMPF vigente'}});
});
