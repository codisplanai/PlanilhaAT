import assert from 'node:assert/strict';
import test from 'node:test';
import { installDomParserPolyfill } from './domPolyfill.ts';
import { buildContext, chave, processar, xmlNfe } from './localFixtures.ts';

installDomParserPolyfill();
const key = chave('2601', 123);
const xml = xmlNfe('123', key, '1000.00', '2026-01-15', '6102');
const input = { xmls: [['123.xml', xml]] as Array<[string, string]> };

test('Fornecedor automático: nota vai só para DIFAL; outra empresa mantém regra normal', async () => {
  const ctx = buildContext();
  ctx.empresa.fornecedores_uso_consumo = [{ cnpj: '98765432000180', nome: '', modo: 'automatico' }];
  const result = await processar(ctx, input);
  assert.equal(result.preAnalysis.requer_decisao, false);
  assert.deepEqual(result.notasProcessadas.map(n => n.destino_planilha), ['difal']);
  assert.equal(result.notasProcessadas[0].metadados_extras.fornecedor_uso_consumo, 'automatico');
  const other = await processar(buildContext(), input);
  assert.deepEqual(other.notasProcessadas.map(n => n.destino_planilha), ['antecipacao_parcial']);
});

test('Fornecedor manual exige decisão por nota e permite recusar', async () => {
  const ctx = buildContext();
  ctx.empresa.fornecedores_uso_consumo = [{ cnpj: '98765432000180', nome: 'Fornecedor', modo: 'confirmacao' }];
  const waiting = await processar(ctx, input);
  assert.equal(waiting.preAnalysis.requer_decisao, true);
  assert.equal(waiting.preAnalysis.notas_uso_consumo?.[0].key, key);
  assert.equal(waiting.notasProcessadas.length, 0);
  const confirmed = await processar(ctx, input, undefined, { [key]: true });
  assert.deepEqual(confirmed.notasProcessadas.map(n => n.destino_planilha), ['difal']);
  const rejected = await processar(ctx, input, undefined, { [key]: false });
  assert.deepEqual(rejected.notasProcessadas.map(n => n.destino_planilha), ['antecipacao_parcial']);
});

test('Fornecedor cadastrado não redireciona operação interna', async () => {
  const ctx = buildContext();
  ctx.empresa.fornecedores_uso_consumo = [{ cnpj: '98765432000180', nome: '', modo: 'automatico' }];
  await assert.rejects(
    processar(ctx, { xmls: [['123.xml', xml.replace('<UF>SP</UF>', '<UF>BA</UF>')]] }),
    /Nenhuma NF-e válida para apuração interestadual/,
  );
});


test('Filtro de NCM mantém os itens não correspondentes no fluxo normal', async () => {
  const ctx = buildContext();
  const first = xmlNfe('123', key, '500.00', '2026-01-15', '6102');
  const det = first.match(/<det nItem="1">[\s\S]*?<\/det>/)?.[0];
  assert.ok(det);
  const mixed = first.replace('<vNF>500.00</vNF>', '<vNF>1000.00</vNF>')
    .replace('<vProd>500.00</vProd><vBC>500.00</vBC>', '<vProd>1000.00</vProd><vBC>1000.00</vBC>')
    .replace('</infNFe>', det.replace('nItem="1"', 'nItem="2"').replace('21069090', '73181500') + '</infNFe>');
  const mixedInput = { xmls: [['mixed.xml', mixed]] as Array<[string, string]> };
  const rule = { cnpj: '98765432000180', nome: '', modo: 'automatico' as const, ncms: [{ ncm: '2106' }] };
  ctx.empresa.fornecedores_uso_consumo = [rule];
  const automatic = await processar(ctx, mixedInput);
  assert.deepEqual(automatic.notasProcessadas.map(n => n.destino_planilha).sort(), ['antecipacao_parcial', 'difal']);
  assert.equal(automatic.notasProcessadas.find(n => n.destino_planilha === 'antecipacao_parcial')?.metadados_extras.fornecedor_uso_consumo, undefined);
  ctx.empresa.fornecedores_uso_consumo = [{ ...rule, modo: 'confirmacao', ncms: [{ ncm: '21069090' }] }];
  const waiting = await processar(ctx, mixedInput);
  assert.equal(waiting.preAnalysis.notas_uso_consumo?.[0].quantidadeItens, 1);
  assert.equal(waiting.preAnalysis.notas_uso_consumo?.[0].quantidadeItensNota, 2);
  const confirmed = await processar(ctx, mixedInput, undefined, { [key]: true });
  assert.deepEqual(confirmed.notasProcessadas.map(n => n.destino_planilha).sort(), ['antecipacao_parcial', 'difal']);
  ctx.empresa.fornecedores_uso_consumo = [{ ...rule, modo: 'confirmacao', ncms: [{ ncm: '21069091' }] }];
  const noMatch = await processar(ctx, mixedInput);
  assert.equal(noMatch.preAnalysis.requer_decisao, false);
  assert.deepEqual(noMatch.notasProcessadas.map(n => n.destino_planilha), ['antecipacao_parcial']);
});
