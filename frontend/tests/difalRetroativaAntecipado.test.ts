import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomParserPolyfill } from './domPolyfill.ts';
import { buildContext, chave, processar, spedJaneiro, xmlNfe } from './localFixtures.ts';
import { routePaidEarlyDestination } from '../src/lib/localProcessing/rules.ts';
import { calculateTax } from '../src/lib/localProcessing/calculations.ts';
import { readZip } from '../src/lib/localProcessing/zip.ts';
import { XML_NS, parseXml, workbookSheets, getSharedStrings, getCellValue } from '../src/lib/localProcessing/xlsx.ts';

installDomParserPolyfill();

const CHAVE_901 = chave('2601', 901);
const CHAVE_950 = chave('2512', 950);
const CHAVE_960 = chave('2601', 960);
const CHAVE_970 = chave('2512', 970);
const AVISO_RETROATIVA =
  'Nota emitida antes do período (15/12/2025) com entrada no SPED do período: '
  + 'apenas itens de DIFAL (uso/consumo e ativo) foram considerados.';

const nota901 = { numero: '901', chave: CHAVE_901, dtDoc: '10012026', dtEntrada: '20012026', itens: [['2556', '100,00']] as Array<[string, string]> };

function retroativa(itens: Array<[string, string]>) {
  return { numero: '950', chave: CHAVE_950, dtDoc: '15122025', dtEntrada: '05012026', itens };
}

test('routePaidEarlyDestination: DIFAL sem entrada vai para DIFAL Antecipado só no Simples', () => {
  assert.equal(routePaidEarlyDestination('difal', true, true), 'difal_antecipado');
  assert.equal(routePaidEarlyDestination('difal', true, false), 'difal');
  assert.equal(routePaidEarlyDestination('difal', false, true), 'difal');
});

test('Regime Normal aceita uso/consumo retroativo', async () => {
  const result = await processar(buildContext(), {
    sped: spedJaneiro([retroativa([['2556', '800,00']])]),
    xmls: [['950.xml', xmlNfe('950', CHAVE_950, '800.00', '2025-12-15', '6102')]],
  });
  assert.equal(result.rowsByDestination.difal?.length, 1);
  assert.equal(result.rowsByDestination.difal?.[0].data_entrada, '2026-01-05');
  assert.ok(!result.notasIgnoradas.some((nota) => nota.numero_nota === '950'));
});

test('retroativa mista mantém apenas DIFAL', async () => {
  const result = await processar(buildContext(), {
    sped: spedJaneiro([retroativa([['2556', '500,00'], ['2102', '300,00']])]),
  });
  assert.deepEqual(Object.keys(result.rowsByDestination), ['difal']);
  assert.equal(result.rowsByDestination.difal?.[0].v_total, 500);
  assert.deepEqual(result.cfopsSemRegra, {});
  assert.ok(result.avisosAvaliacao.some((aviso) => aviso.aviso === AVISO_RETROATIVA));
});

test('retroativa sem DIFAL continua ignorada', async () => {
  const result = await processar(buildContext(), {
    sped: spedJaneiro([retroativa([['2102', '300,00']]), nota901]),
  });
  const ignorada = result.notasIgnoradas.find((nota) => nota.numero_nota === '950');
  assert.ok(ignorada?.motivo.includes('fora do período informado'));
  assert.ok(!result.notasProcessadas.some((nota) => nota.numero_nota === '950'));
});

test('Simples não aceita DIFAL retroativa', async () => {
  const result = await processar(buildContext({ simples: true }), {
    sped: spedJaneiro([retroativa([['2556', '800,00']]), nota901]),
  });
  assert.ok(result.notasIgnoradas.some((nota) => nota.numero_nota === '950'));
  assert.ok(!result.notasProcessadas.some((nota) => nota.numero_nota === '950'));
});

test('Simples: bonificação sem entrada vai para DIFAL Antecipado', async () => {
  const result = await processar(
    buildContext({ simples: true }),
    {
      sped: spedJaneiro([nota901]),
      xmls: [['960.xml', xmlNfe('960', CHAVE_960, '400.00', '2026-01-25', '6911')]],
    },
    { [CHAVE_960]: false },
  );
  assert.equal(result.rowsByDestination.difal_antecipado?.length, 1);
  assert.equal(result.rowsByDestination.difal_antecipado?.[0].data_entrada, null);
  assert.ok(result.artifacts.some((artifact) => artifact.tipo === 'difal_antecipado'));
});

const MOTIVO_SEM_ENTRADA = 'Bonificação/amostra/outras entradas para uso/consumo sem entrada no período: no Regime Normal a DIFAL é apurada no mês da entrada (SPED).';

test('Regime Normal: bonificação sem entrada fica para o mês da entrada', async () => {
  const result = await processar(
    buildContext(),
    {
      sped: spedJaneiro([nota901]),
      xmls: [['960.xml', xmlNfe('960', CHAVE_960, '400.00', '2026-01-25', '6911')]],
    },
    { [CHAVE_960]: false },
  );
  assert.ok(!result.notasProcessadas.some((item) => item.numero_nota === '960'));
  assert.equal(result.notasIgnoradas.find((nota) => nota.numero_nota === '960')?.motivo, MOTIVO_SEM_ENTRADA);
  assert.equal(result.rowsByDestination.difal_antecipado, undefined);
});

test('Regime Normal: bonificação sem fonte de entradas continua DIFAL', async () => {
  const result = await processar(
    buildContext(),
    { xmls: [['960.xml', xmlNfe('960', CHAVE_960, '400.00', '2026-01-25', '6911')]] },
    { [CHAVE_960]: false },
  );
  assert.deepEqual(result.notasProcessadas.map((item) => item.destino_planilha), ['difal']);
});

const bonificacaoRetroativa = { numero: '970', chave: CHAVE_970, dtDoc: '20122025', dtEntrada: '06012026', itens: [['2911', '250,00']] as Array<[string, string]> };

test('pré-análise lista bonificação retroativa no Regime Normal', async () => {
  const result = await processar(buildContext(), { sped: spedJaneiro([bonificacaoRetroativa]) });
  assert.equal(result.preAnalysis.requer_decisao, true);
  assert.ok(result.preAnalysis.notas_bonificacao.some((nota) => nota.chave_acesso === CHAVE_970));
});

test('pré-análise do Simples não lista bonificação retroativa', async () => {
  const result = await processar(buildContext({ simples: true }), {
    sped: spedJaneiro([bonificacaoRetroativa, nota901]),
  });
  assert.ok(!result.preAnalysis.notas_bonificacao.some((nota) => nota.chave_acesso === CHAVE_970));
});

test('DIFAL: XML com vBC incluindo IPI mantém total e separa base econômica da base do crédito', async () => {
  const xml = xmlNfe('901', CHAVE_901, '1000.00', '2026-01-10', '6556')
    .replace('<vNF>1000.00</vNF>', '<vIPI>100.00</vIPI><vNF>1100.00</vNF>')
    .replaceAll('<vBC>1000.00</vBC>', '<vBC>1100.00</vBC>')
    .replace('</ICMS></imposto>', '</ICMS><IPI><IPITrib><vIPI>100.00</vIPI></IPITrib></IPI></imposto>');
  const result = await processar(buildContext(), { xmls: [['901.xml', xml]] });
  const row = result.rowsByDestination.difal?.[0];
  assert.ok(row);
  assert.equal(row.v_total, 1100);
  assert.equal(row.base_calculo, 1000);
  assert.equal(row.ipi_despesas, 100);
  assert.equal(row.difal_ipi_na_base_icms, true);
  assert.equal(row.credito, 132);
  assert.equal(Math.round(row.valor_devido * 100), 11761);
});

for (const destination of ['difal', 'difal_antecipado'] as const) {
  test(`${destination}: IPI não é somado duas vezes no cálculo`, () => {
    const input = { vTotal: 1100, baseCalculo: 1000, ipiDespesas: 100, aOri: 0.12, aDst: 0.205 };
    const normal = calculateTax(destination, input);
    assert.equal(normal.credito, 120);
    assert.equal(normal.detalhes.base_st, 1232.7);
    assert.equal(normal.debito, 252.7);
    const integral = calculateTax(destination, { ...input, difalIpiNaBaseIcms: true });
    assert.equal(integral.credito, 132);
    assert.equal(integral.detalhes.base_st, 1217.61);
    assert.equal(integral.debito, 249.61);
    const simples = calculateTax(destination, { ...input, aliqSimples: 'S' });
    assert.equal(simples.detalhes.base_st, 1383.65);
    const numerico = calculateTax(destination, { ...input, aliqSimples: '3.59' });
    assert.equal(numerico.detalhes.base_st, 1338.49);
  });
}

// Regressão sintética dos valores observados no RP-158: o SPED pode zerar o ICMS
// e propagar CSOSN de outra nota; o XML deve prevalecer no regime e valores.
test('DIFAL: CRT normal e A.ORI 7% do XML prevalecem sobre SPED zerado e CSOSN de outra NF', async () => {
  const nota = { ...nota901, itens: [['2911', '16,75']] as Array<[string, string]> };
  const outra = { ...nota901, numero: '960', chave: CHAVE_960, itens: [['2910', '4,00']] as Array<[string, string]> };
  const sped = spedJaneiro([nota, outra])
    .replace('|000|2911||16,75|12,00|', '|090|2911||0,00|0,00|')
    .replace('|000|2910|', '|500|2910|');
  const xml1 = xmlNfe('901', CHAVE_901, '16.75', '2026-01-10', '6911').replace('<pICMS>12.00</pICMS>', '<pICMS>7.00</pICMS>');
  const xml2 = xmlNfe('960', CHAVE_960, '4.00', '2026-01-10', '6910')
    .replace('<vNF>4.00</vNF>', '<vIPI>0.13</vIPI><vNF>4.13</vNF>')
    .replace('</ICMS></imposto>', '</ICMS><IPI><IPITrib><vIPI>0.13</vIPI></IPITrib></IPI></imposto>');
  const context = buildContext();
  for (const template of context.templates_ativos) {
    if (template.tipo === 'difal') template.mapeamento_campos.aliquota_format = 'percent_number';
  }
  const result = await processar(context, { sped, xmls: [['901.xml', xml1], ['960.xml', xml2]] }, { [CHAVE_901 + ':1']: false, [CHAVE_960 + ':1']: false });
  const rows = result.rowsByDestination.difal ?? [];
  const primeira = rows.find(r => r.numero_nota === '901');
  const segunda = rows.find(r => r.numero_nota === '960');
  assert.ok(primeira && segunda);
  assert.equal(primeira.a_ori, 0.07);
  assert.equal(primeira.aliq_simples, 'N');
  assert.equal(primeira.credito, 1.17);
  assert.equal(segunda.aliq_simples, 'N');
  assert.equal(segunda.a_ori, 0.12);
  assert.equal(segunda.v_total, 4.13);
  assert.equal(segunda.base_calculo, 4);
  assert.equal(segunda.ipi_despesas, 0.13);
  assert.equal(segunda.credito, 0.48);
  const artifact = result.artifacts.find(a => a.tipo === 'difal');
  assert.ok(artifact);
  const entries = await readZip(artifact.bytes);
  const sheet = workbookSheets(entries).find(s => !s.hidden);
  assert.ok(sheet);
  const doc = parseXml(entries.get(sheet.path)!, sheet.path);
  const shared = getSharedStrings(entries);
  const cells = Array.from(doc.getElementsByTagNameNS(XML_NS, 'c'));
  const cell = (ref: string) => cells.find(c => c.getAttribute('r') === ref)!;
  const value = (ref: string) => getCellValue(cell(ref), shared);
  for (const [number, total, ipi, rate] of [
    ['901', '16.75', '0', '7'],
    ['960', '4', '0.13', '12'],
  ]) {
    const noteCell = cells.find(c => /^D\d+$/.test(c.getAttribute('r') ?? '') && getCellValue(c, shared) === number);
    assert.ok(noteCell, 'NF deve estar no arquivo XLSX');
    const row = noteCell.getAttribute('r')!.slice(1);
    assert.equal(value('E' + row), total);
    assert.equal(value('F' + row), ipi);
    assert.equal(value('G' + row), 'N');
    assert.equal(value('J' + row), rate);
    assert.ok(cell('H' + row).getElementsByTagNameNS(XML_NS, 'f').length);
  }
});
