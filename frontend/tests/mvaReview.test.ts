import test from 'node:test';
import assert from 'node:assert/strict';
import { validMvaDecision, manualMvaEngineValue, mvaReviewKey, groupMvaPendencies, batchMvaDecisions, mvaMemorySignature, resolveMvaMemory } from '../src/lib/localProcessing/mvaReview.ts';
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

import type { LocalProcessingContext } from '../src/types/localProcessing.ts';
import type { MvaMemoryRule } from '../src/types/perfil.ts';
test('memória fiscal exige assinatura exata, escopo, vigência e ausência de conflito',()=>{
  const context={empresa:{id:4,uf:'BA',optante_simples_nacional:false},perfil:{id:2,configuracoes_extras:{}}} as LocalProcessingContext;
  const note={rawMetadata:{crt:'3'},cnpjEmitente:'12345678000195',ufEmitente:'MG'} as ExtractedNote;
  const item={ncm:'83024200',cest:'',cfop:'2403',descricao:'GONZO 5/8" COM FURO',descricaoConfiavel:true,cstIcms:'00',aOri:0.07} as ExtractedItem;
  const params={context,note,item,destination:'antecipacao_tributaria' as const,column:'ajustada' as const,anexoItems:[],aOri:.07,aDst:.205,reducao:null,motivo:'MVA pendente: NCM 83024200 não encontrado no Anexo 1 carregado no sistema.',reclassificado:false};
  const signature=mvaMemorySignature(params)!;
  assert.ok(signature);
  const rule={id:'r1',perfil_id:2,empresa_id:4,ativo:true,assinatura:signature,mva:90.15,justificativa:'Fundamento fiscal',vigencia_inicio:'2026-11-01',vigencia_fim:'2026-12-31'} as MvaMemoryRule;
  context.perfil.configuracoes_extras.memoria_fiscal_mva=[rule];
  assert.equal(resolveMvaMemory(context,signature,'2026-12-01')?.mva,90.15);
  assert.equal(resolveMvaMemory(context,signature,'2027-01-01'),undefined);
  assert.equal(resolveMvaMemory(context,mvaMemorySignature({...params,item:{...item,descricao:'GONZO 1/4" COM FURO'}}),'2026-12-01'),undefined);
  assert.equal(mvaMemorySignature({...params,note:{...note,rawMetadata:{}}}),undefined);
  const conditional=mvaMemorySignature({...params,motivo:'MVA pendente: mais de um caso de MVA'})!;
  context.perfil.configuracoes_extras.memoria_fiscal_mva=[{...rule,assinatura:conditional}];
  assert.equal(resolveMvaMemory(context,conditional,'2026-12-01'),undefined);
  context.perfil.configuracoes_extras.memoria_fiscal_mva=[rule];
  context.empresa.id=5;
  assert.equal(resolveMvaMemory(context,signature,'2026-12-01'),undefined);
  context.perfil.configuracoes_extras.memoria_fiscal_mva=[rule,{...rule,id:'r2',empresa_id:null,mva:80}];
  assert.equal(resolveMvaMemory(context,signature,'2026-12-01')?.mva,80);
  context.empresa.id=4;
  assert.equal(resolveMvaMemory(context,signature,'2026-12-01'),undefined);
});
