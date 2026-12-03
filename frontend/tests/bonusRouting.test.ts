import test from 'node:test';
import assert from 'node:assert/strict';
import { bonusDecision, routeBonusRevenda, assessBonus, bonusMemorySignature, resolveBonusMemory } from '../src/lib/localProcessing/bonusRouting.ts';
import { initialBonusDecisions } from '../src/lib/bonusDecisions.ts';
import type { ExtractedNote, ExtractedItem } from '../src/lib/localProcessing/domain.ts';
import { buildContext, chave, xmlNfe, processar } from './localFixtures.ts';
import { installDomParserPolyfill } from './domPolyfill.ts';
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

test('memória fiscal: escopo, fornecedor, vencimento, conflito e prioridade de regra', () => {
  const ctx = buildContext();
  const doc = {...note,dataEmissao:'2026-12-01',cnpjEmitente:'98765432000180',ufEmitente:'SP',origemExtracao:'xml' as const};
  const product = {...item,ncm:'22030000',cest:'0302100',cfop:'6910',descricao:'Cerveja',descricaoConfiavel:true,cstIcms:'00'};
  const signature = bonusMemorySignature(doc,product,ctx);
  assert.ok(signature);
  const rule = {id:'r1',perfil_id:1,empresa_id:1,ativo:true,criado_por:'u',criado_por_nome:'Analista',criado_em:'2026-12-01',assinatura:signature,tributaria:true,justificativa:'Conferência fiscal',vigencia_inicio:'2026-12-01',vigencia_fim:'2026-12-31'};
  ctx.perfil.configuracoes_extras.memoria_fiscal_bonificacao=[rule];
  const entries = [{ncm:'22030000',cest:['03.021.00'],descricao:'Cerveja'}];
  assert.equal(resolveBonusMemory(doc,product,ctx)?.classificacao,'tributaria');
  assert.equal(routeBonusRevenda(product,null,false,doc,entries,{'NF1:1':true},ctx),'antecipacao_tributaria');
  assert.equal(routeBonusRevenda(product,'antecipacao_parcial',true,doc,entries,{'NF1:1':true},ctx),'antecipacao_parcial');
  assert.equal(resolveBonusMemory({...doc,cnpjEmitente:'12345678000195'},product,ctx),undefined);
  assert.equal(resolveBonusMemory({...doc,dataEmissao:'2026-11-30'},product,ctx),undefined);
  assert.equal(resolveBonusMemory(doc,product,{...ctx,empresa:{...ctx.empresa,id:2}}),undefined);
  ctx.perfil.configuracoes_extras.memoria_fiscal_bonificacao=[rule,{...rule,id:'r2',tributaria:false}];
  assert.equal(resolveBonusMemory(doc,product,ctx),undefined);
  assert.throws(()=>routeBonusRevenda(product,null,false,doc,entries,{'NF1:1':true},ctx),/Enquadramento fiscal pendente/);
});
installDomParserPolyfill();
test('processamento misto: confirmação incompleta pausa e duas destinações da mesma NF são preservadas', async () => {
  const ctx = buildContext();
  const key=chave('2601',123);
  const first=xmlNfe('123',key,'500.00','2026-01-15','6910');
  const det=first.match(/<det nItem="1">[\s\S]*?<\/det>/)?.[0];
  assert.ok(det);
  const mixed=first.replace('<vNF>500.00</vNF>','<vNF>1000.00</vNF>').replace('<vProd>500.00</vProd><vBC>500.00</vBC>','<vProd>1000.00</vProd><vBC>1000.00</vBC>').replace('</infNFe>',det.replace('nItem="1"','nItem="2"')+'</infNFe>');
  const input={xmls:[['mixed.xml',mixed]] as Array<[string,string]>};
  const pending=await processar(ctx,input,{[key+':1']:true,[key+':2']:false});
  assert.equal(pending.preAnalysis.requer_decisao,true);
  assert.deepEqual(pending.preAnalysis.notas_bonificacao[0].itens?.map(i=>i.numero),[1]);
  const result=await processar(ctx,input,{[key+':1']:true,[key+':1:st']:false,[key+':2']:false});
  assert.equal(result.preAnalysis.requer_decisao,false);
  assert.deepEqual(result.notasProcessadas.map(n=>n.destino_planilha).sort(),['antecipacao_parcial','difal']);
});
