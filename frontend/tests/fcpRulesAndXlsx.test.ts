import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { installDomParserPolyfill } from './domPolyfill.ts';

installDomParserPolyfill();

import {
  resolveFcp,
  resolveStandardDestinationRate,
} from '../src/lib/localProcessing/rules.ts';
import {
  XML_NS,
  fillTemplateLocally,
  getCellValue,
  getSharedStrings,
  parseXml,
  workbookSheets,
} from '../src/lib/localProcessing/xlsx.ts';
import { readZip } from '../src/lib/localProcessing/zip.ts';
import type { ExtractedItem } from '../src/lib/localProcessing/domain.ts';
import type { LocalOutputRow, LocalTemplateDescriptor } from '../src/types/localProcessing.ts';
import type { RegraFcp } from '../src/types/regraFcp.ts';
import { buildContext } from './localFixtures.ts';

function makeItem(overrides: Partial<ExtractedItem> = {}): ExtractedItem {
  return {
    itemNumero: 1,
    ncm: '22030000',
    cest: '',
    cfop: '6403',
    descricao: 'CERVEJA PILSEN LATA 350ML',
    descricaoConfiavel: true,
    vItem: 1000,
    vTotal: 1000,
    baseCalculo: 1000,
    ipiDespesas: 0,
    aOri: 0.07,
    vIcms: 70,
    ...overrides,
  };
}

function makeFcpRule(
  id: number,
  ncm: string,
  aliquota: number,
  extra: Partial<RegraFcp> = {},
): RegraFcp {
  return {
    id,
    perfil_regras_id: 1,
    uf: 'BA',
    ncm,
    termos_inclusao: [],
    termos_exclusao: [],
    aliquota,
    aplicar_com_termo_acordo: true,
    descricao: null,
    excecoes: [],
    ...extra,
  };
}

function loadTemplateBytes(name = 'antecipacao_tributaria'): ArrayBuffer {
  const file = 'storage/templates/modelo_padrao_' + name + '.xlsx';
  const resolved = fs.existsSync(file) ? file : path.resolve('..', file);
  const buf = fs.readFileSync(resolved);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

function atTemplateDescriptor(): LocalTemplateDescriptor {
  return {
    id: 10,
    tipo: 'antecipacao_tributaria',
    versao: 1,
    capacidade_linhas: 35,
    arquivo_hash: 'hash-at',
    mapeamento_campos: {
      start_row: 4,
      header_cell: 'A2',
      aliquota_format: 'percent_number',
      columns: {
        item_index: 'A',
        data_entrada: 'B',
        data_emissao: 'C',
        numero_nota: 'D',
        v_total: 'E',
        base_calculo: 'F',
        ipi_despesas: 'G',
        mva: 'H',
        reducao: 'I',
        a_dst: 'J',
        a_ori: 'K',
        red: 'L',
        valor_pago: 'S',
      },
    },
  };
}

function sampleMainRow(overrides: Partial<LocalOutputRow> = {}): LocalOutputRow {
  return {
    numero_nota: '1001',
    cnpj_destinatario: '12345678000195',
    data_emissao: '2026-05-05',
    data_entrada: '2026-05-10',
    item_numero: 1,
    ncm: '22030000',
    v_total: 1000,
    base_calculo: 1000,
    ipi_despesas: 0,
    mva: 64.39,
    reducao: null,
    red: '',
    aliq_simples: 'N',
    a_ori: 0.07,
    a_dst: 0.25,
    debito: 410.98,
    credito: 70,
    valor_devido: 340.98,
    valor_pago: 0,
    ...overrides,
  };
}

function sampleFcpRow(overrides: Partial<LocalOutputRow> = {}): LocalOutputRow {
  return {
    ...sampleMainRow(),
    a_dst: 0.02,
    a_ori: 0,
    debito: 32.88,
    credito: 0,
    valor_devido: 32.88,
    valor_pago: 0,
    ...overrides,
  };
}

function readCell(doc: XMLDocument, ref: string, shared: string[]): { value: string; hasFormula: boolean; formulaText: string } {
  const cell = Array.from(doc.getElementsByTagNameNS(XML_NS, 'c')).find((c) => c.getAttribute('r') === ref);
  if (!cell) return { value: '', hasFormula: false, formulaText: '' };
  const formulaEl = cell.getElementsByTagNameNS(XML_NS, 'f')[0];
  return {
    value: getCellValue(cell, shared),
    hasFormula: Boolean(formulaEl),
    formulaText: formulaEl?.textContent ?? '',
  };
}

test('exportação fiscal remove R$ inclusive do formato 44 e preserva valores e fórmulas', async () => {
  const header = { razaoSocial: 'Teste', competencia: '11/2026', month: 11, year: 2026 };
  for (const name of [
    'antecipacao_parcial', 'antecipacao_parcial_simples', 'antecipacao_parcial_antecipado',
    'antecipacao_parcial_antecipado_simples', 'antecipacao_tributaria',
    'antecipacao_tributaria_antecipado', 'difal',
  ]) {
    const template = atTemplateDescriptor();
    template.tipo = name as LocalTemplateDescriptor['tipo'];
    template.mapeamento_campos.columns = { v_total: 'E', data_emissao: 'C' };
    const rows = [sampleMainRow({ v_total: 1446.69 })];
    const input = loadTemplateBytes(name);
    const original = await readZip(input);
    const output = await fillTemplateLocally(input, template, rows, header, rows);
    const entries = await readZip(output);
    const styles = parseXml(entries.get('xl/styles.xml')!, 'styles.xml');
    const formats = Array.from(styles.getElementsByTagNameNS(XML_NS, 'numFmt'));
    const xfs = Array.from(styles.getElementsByTagNameNS(XML_NS, 'cellXfs')[0].children);
    assert.ok(formats.every(fmt => !fmt.getAttribute('formatCode')?.includes('R$')), name);
    assert.ok(xfs.every(xf => xf.getAttribute('numFmtId') !== '44'), name);
    const sheets = workbookSheets(entries).filter(s => !s.hidden);
    assert.equal(sheets.length, 2, name);
    const formulaRefs = (doc: XMLDocument) => Array.from(doc.getElementsByTagNameNS(XML_NS, 'c'))
      .filter(c => c.getElementsByTagNameNS(XML_NS, 'f').length).map(c => c.getAttribute('r'));
    const main = sheets.find(s => original.has(s.path))!;
    const expected = formulaRefs(parseXml(original.get(main.path)!, main.path));
    assert.ok(expected.length > 0, name);
    for (const sheet of sheets) {
      const doc = parseXml(entries.get(sheet.path)!, sheet.path);
      assert.equal(Number(readCell(doc, 'E4', []).value), 1446.69, name);
      assert.deepEqual(formulaRefs(doc), expected, name);
      if (name === 'antecipacao_parcial_simples') {
        for (const ref of ['E4', 'G4', 'J4']) {
          const cell = Array.from(doc.getElementsByTagNameNS(XML_NS, 'c')).find(c => c.getAttribute('r') === ref)!;
          const id = xfs[Number(cell.getAttribute('s'))].getAttribute('numFmtId');
          const fmt = formats.find(f => f.getAttribute('numFmtId') === id);
          assert.equal(fmt?.getAttribute('formatCode'), '_-* #,##0.00_-;\\-* #,##0.00_-;_-* "-"??_-;_-@_-');
        }
      }
    }
  }
});

test('resolveStandardDestinationRate casa prefixo NCM mais especifico', () => {
  const context = buildContext();
  context.regras_aliquotas = [
    { id: 1, perfil_regras_id: 1, uf: 'BA', ncm: null, aliquota: 0.205, parametros_extras: {}, criado_em: '', atualizado_em: '' },
    { id: 2, perfil_regras_id: 1, uf: 'BA', ncm: '2203', aliquota: 0.25, parametros_extras: {}, criado_em: '', atualizado_em: '' },
    { id: 3, perfil_regras_id: 1, uf: 'BA', ncm: '22030000', aliquota: 0.27, parametros_extras: {}, criado_em: '', atualizado_em: '' },
  ];

  const exact = resolveStandardDestinationRate(context, makeItem({ ncm: '22030000' }));
  assert.equal(exact.aliquota, 0.27);
  assert.equal(exact.origem, 'regra_ncm:3');

  const formatted = resolveStandardDestinationRate(context, makeItem({ ncm: '2203.00.00' }));
  assert.equal(formatted.aliquota, 0.27);
  assert.equal(formatted.origem, 'regra_ncm:3');

  const prefix = resolveStandardDestinationRate(context, makeItem({ ncm: '22039900' }));
  assert.equal(prefix.aliquota, 0.25);
  assert.equal(prefix.origem, 'regra_ncm:2');

  const fallback = resolveStandardDestinationRate(context, makeItem({ ncm: '22011000' }));
  assert.equal(fallback.aliquota, 0.205);
  assert.equal(fallback.origem, 'padrao_uf:1');

  const zeroNcm = resolveStandardDestinationRate(context, makeItem({ ncm: '00000000' }));
  assert.equal(zeroNcm.aliquota, 0.205);
  assert.equal(zeroNcm.origem, 'padrao_uf:1');
});

test('resolveFcp aplica excecao exata, termos, exclusao e aplicar_com_termo_acordo', () => {
  const context = buildContext();
  context.regras_fcp = [
    makeFcpRule(10, '22021000', 0.02, {
      termos_inclusao: ['REFRIGERANTE', 'REFRI*'],
      termos_exclusao: ['AGUA'],
      descricao: 'Refrigerantes BA',
      excecoes: [
        { id: 101, descricao_exata: 'REFRIGERANTE DIET ESPECIAL', enquadrado: false },
        { id: 102, descricao_exata: 'GUARANA DO NORTE', enquadrado: true },
      ],
    }),
    makeFcpRule(11, '22021000', 0.02, {
      uf: 'SE',
      descricao: 'Bebidas SE',
    }),
    makeFcpRule(12, '2203', 0.02, {
      aplicar_com_termo_acordo: false,
      descricao: 'Cervejas sem termo acordo',
    }),
    makeFcpRule(13, '22030000', 0.04, {
      termos_inclusao: ['CRAFT'],
      descricao: 'Cerveja artesanal',
    }),
  ];

  // Exceção negativa bloqueia mesmo casando termo de inclusão
  assert.equal(
    resolveFcp(context, makeItem({ ncm: '22021000', descricao: 'Refrigerante Diet Especial' })),
    null,
  );

  // Exceção positiva aplica origem excecao_fcp:<id> mesmo sem termo de inclusão
  const resExcPos = resolveFcp(context, makeItem({ ncm: '22021000', descricao: 'Guaraná do Norte' }));
  assert.ok(resExcPos);
  assert.equal(resExcPos.aliquota, 0.02);
  assert.equal(resExcPos.origem, 'excecao_fcp:102');

  // Termos de inclusão / exclusão
  const resRefri = resolveFcp(context, makeItem({ ncm: '22021000', descricao: 'REFRIGERANTE COLA 2L' }));
  assert.ok(resRefri);
  assert.equal(resRefri.aliquota, 0.02);
  assert.equal(resRefri.origem, 'fcp_produto:10');

  assert.equal(
    resolveFcp(context, makeItem({ ncm: '22021000', descricao: 'REFRIGERANTE COM AGUA MINERAL' })),
    null,
  );

  // Precedência: termos > genérica e respeito ao prefixo mais específico
  const resCraft = resolveFcp(context, makeItem({ ncm: '22030000', descricao: 'CERVEJA CRAFT IPA' }));
  assert.ok(resCraft);
  assert.equal(resCraft.aliquota, 0.04);
  assert.equal(resCraft.origem, 'fcp_produto:13');

  // aplicar_com_termo_acordo=false sem e com termo_acordo
  const resSemAcordo = resolveFcp(context, makeItem({ ncm: '22030000', descricao: 'CERVEJA PILSEN' }));
  assert.ok(resSemAcordo);
  assert.equal(resSemAcordo.aliquota, 0.02);
  assert.equal(resSemAcordo.origem, 'fcp_produto:12');

  context.empresa.termo_acordo = { id: 50, aliquota: 0.12, descricao: 'Acordo Atacado' };
  assert.equal(
    resolveFcp(context, makeItem({ ncm: '22030000', descricao: 'CERVEJA PILSEN' })),
    null,
  );
  // Regra com aplicar_com_termo_acordo=true continua aplicando com termo_acordo
  const resComAcordo = resolveFcp(context, makeItem({ ncm: '22030000', descricao: 'CERVEJA CRAFT IPA' }));
  assert.ok(resComAcordo);
  assert.equal(resComAcordo.aliquota, 0.04);

  // Colisão com mesma alíquota -> aplica e gera aviso
  context.empresa.termo_acordo = null;
  context.regras_fcp = [
    makeFcpRule(21, '22021000', 0.02, { termos_inclusao: ['REFRI*'], descricao: 'Regra A' }),
    makeFcpRule(22, '22021000', 0.02, { termos_inclusao: ['REFRIGERANTE'], descricao: 'Regra B' }),
  ];
  const resColisaoIgual = resolveFcp(context, makeItem({ ncm: '22021000', descricao: 'REFRIGERANTE GUARANA' }));
  assert.ok(resColisaoIgual);
  assert.equal(resColisaoIgual.aliquota, 0.02);
  assert.equal(resColisaoIgual.origem, 'fcp_produto:21');
  assert.ok(resColisaoIgual.aviso);
  assert.match(resColisaoIgual.aviso!, /FCP/);

  // Colisão com alíquotas divergentes -> lança Error
  context.regras_fcp[1].aliquota = 0.04;
  assert.throws(
    () => resolveFcp(context, makeItem({ ncm: '22021000', descricao: 'REFRIGERANTE GUARANA' })),
    (err: Error) => {
      assert.match(err.message, /FCP/);
      assert.match(err.message, /22021000/);
      return true;
    },
  );

  // Filtro de perfil_regras_id e colisão de exceções exatas
  context.regras_fcp = [
    makeFcpRule(29, '22021000', 0.05, { perfil_regras_id: 999 }),
    makeFcpRule(30, '22021000', 0.02, {
      excecoes: [{ id: 201, descricao_exata: 'GUARANA ESPECIAL', enquadrado: true }],
    }),
    makeFcpRule(31, '22021000', 0.02, {
      excecoes: [{ id: 202, descricao_exata: 'GUARANA ESPECIAL', enquadrado: true }],
    }),
  ];
  const resExcColisao = resolveFcp(context, makeItem({ ncm: '22021000', descricao: 'Guaraná Especial' }));
  assert.ok(resExcColisao);
  assert.equal(resExcColisao.origem, 'excecao_fcp:201');
  assert.match(resExcColisao.aviso!, /exceções de FCP/);
});

test('resolveFcp sem descricao confiavel casa regra generica e ignora regra com termos', () => {
  const context = buildContext();
  context.regras_fcp = [
    makeFcpRule(31, '2203', 0.02, { termos_exclusao: ['SEM ALCOOL'], descricao: 'Cervejas' }),
    makeFcpRule(32, '22021000', 0.02, { termos_inclusao: ['REFRIGERANTE'], descricao: 'Refrigerantes' }),
  ];

  // Sem descrição confiável: regra genérica casa (mesmo tendo termos_exclusao)
  const resGen = resolveFcp(
    context,
    makeItem({ ncm: '22030000', descricao: 'CERVEJA SEM ALCOOL 350ML', descricaoConfiavel: false }),
  );
  assert.ok(resGen);
  assert.equal(resGen.aliquota, 0.02);
  assert.equal(resGen.origem, 'fcp_produto:31');

  // Com descrição confiável que casa exclusão da genérica: não casa
  assert.equal(
    resolveFcp(
      context,
      makeItem({ ncm: '22030000', descricao: 'CERVEJA SEM ALCOOL 350ML', descricaoConfiavel: true }),
    ),
    null,
  );

  // Sem descrição confiável: regra com termos_inclusao NÃO casa
  assert.equal(
    resolveFcp(
      context,
      makeItem({ ncm: '22021000', descricao: 'REFRIGERANTE COLA 2L', descricaoConfiavel: false }),
    ),
    null,
  );
});

test('fillTemplateLocally gera segunda aba MM-AAAA FCP preservando workbook, rels, desenhos e formulas', async () => {
  const templateBytes = loadTemplateBytes();
  const output = await fillTemplateLocally(
    templateBytes,
    atTemplateDescriptor(),
    [sampleMainRow()],
    { razaoSocial: 'BEBIDAS BAHIA LTDA', ie: '83592715', competencia: '05/2026', month: 5, year: 2026 },
    [sampleFcpRow()],
  );

  const entries = await readZip(output);
  const sheets = workbookSheets(entries);
  const visible = sheets.filter((s) => !s.hidden);

  assert.deepEqual(
    visible.map((s) => s.name),
    ['05-2026', '05-2026 FCP'],
  );
  assert.equal(visible[0].active, true);
  assert.equal(visible[1].active, false);

  const mainPath = visible[0].path;
  const fcpPath = visible[1].path;
  assert.notEqual(mainPath, fcpPath);

  // Override em [Content_Types].xml
  const contentTypesRaw = entries.get('[Content_Types].xml');
  assert.ok(contentTypesRaw);
  const contentTypes = new TextDecoder('utf-8').decode(contentTypesRaw);
  assert.ok(contentTypes.includes(`/${fcpPath}`), 'esperava Override para a aba FCP em [Content_Types].xml');

  // Relacionamentos de desenho clonados para ambas as abas
  const mainFile = mainPath.split('/').pop()!;
  const fcpFile = fcpPath.split('/').pop()!;
  const mainRels = entries.get(`xl/worksheets/_rels/${mainFile}.rels`);
  const fcpRels = entries.get(`xl/worksheets/_rels/${fcpFile}.rels`);
  assert.ok(mainRels, 'esperava .rels da aba principal');
  assert.ok(fcpRels, 'esperava .rels clonado na aba FCP');
  assert.equal(
    new TextDecoder('utf-8').decode(fcpRels),
    new TextDecoder('utf-8').decode(mainRels),
  );

  const shared = getSharedStrings(entries);
  const mainDoc = parseXml(entries.get(mainPath)!, mainPath);
  const fcpDoc = parseXml(entries.get(fcpPath)!, fcpPath);

  // Ambas as abas preservam a tag <drawing>
  assert.equal(mainDoc.getElementsByTagNameNS(XML_NS, 'drawing').length, 1);
  assert.equal(fcpDoc.getElementsByTagNameNS(XML_NS, 'drawing').length, 1);

  // Cabeçalho e valores principais
  assert.match(readCell(mainDoc, 'A2', shared).value, /BEBIDAS BAHIA LTDA/);
  assert.match(readCell(mainDoc, 'A2', shared).value, /05\/2026/);
  assert.equal(readCell(mainDoc, 'J4', shared).value, '25');
  assert.equal(readCell(mainDoc, 'K4', shared).value, '7');

  // Cabeçalho e valores FCP (A.DST=2, A.ORI=0)
  assert.match(readCell(fcpDoc, 'A2', shared).value, /BEBIDAS BAHIA LTDA/);
  assert.match(readCell(fcpDoc, 'A2', shared).value, /05\/2026/);
  assert.equal(readCell(fcpDoc, 'D4', shared).value, '1001');
  assert.equal(readCell(fcpDoc, 'E4', shared).value, '1000');
  assert.equal(readCell(fcpDoc, 'H4', shared).value, '64.39');
  assert.equal(readCell(fcpDoc, 'J4', shared).value, '2');
  assert.equal(readCell(fcpDoc, 'K4', shared).value, '0');
  assert.equal(readCell(fcpDoc, 'S4', shared).value, '0');

  // Fórmulas preservadas em ambas as abas
  for (const [label, doc] of [['05-2026', mainDoc], ['05-2026 FCP', fcpDoc]] as const) {
    assert.equal(readCell(doc, 'N4', shared).hasFormula, true, `${label}!N4 deve manter fórmula`);
    assert.equal(readCell(doc, 'O4', shared).formulaText, 'N4*J4%');
    assert.equal(readCell(doc, 'E39', shared).formulaText, 'SUM(E4:E38)');
    assert.equal(readCell(doc, 'Q39', shared).formulaText, 'SUM(Q4:Q38)');
  }
});

test('fillTemplateLocally limpa linhas residuais na aba principal e na aba FCP', async () => {
  const templateBytes = loadTemplateBytes();
  const output = await fillTemplateLocally(
    templateBytes,
    atTemplateDescriptor(),
    [sampleMainRow({ data_entrada: null })],
    { razaoSocial: 'BEBIDAS BAHIA LTDA', ie: '83592715', competencia: '05/2026', month: 5, year: 2026 },
    [sampleFcpRow({ data_entrada: null })],
  );

  const entries = await readZip(output);
  const sheets = workbookSheets(entries);
  const visible = sheets.filter((s) => !s.hidden);
  const shared = getSharedStrings(entries);

  assert.equal(visible.length, 2);

  for (const sheet of visible) {
    const doc = parseXml(entries.get(sheet.path)!, sheet.path);
    // Linha 4 com data_entrada: null limpa resíduo de B4 do template
    assert.equal(readCell(doc, 'B4', shared).value, '', `${sheet.name}!B4 deve ser limpa quando data_entrada é null`);

    // Linhas residuais 5 e 6 do template limpas nas colunas de dados
    for (const ref of ['D5', 'E5', 'F5', 'G5', 'H5', 'I5', 'J5', 'K5', 'S5', 'H6', 'J6', 'S6']) {
      assert.equal(readCell(doc, ref, shared).value, '', `${sheet.name}!${ref} deve ser limpa`);
    }

    // item_index pré-numerado no modelo permanece intacto
    assert.equal(readCell(doc, 'A5', shared).value, '2');
    assert.equal(readCell(doc, 'A6', shared).value, '3');

    // Fórmulas da grade e linha 39 =SUM(...) intactas
    assert.equal(readCell(doc, 'N5', shared).hasFormula, true);
    assert.equal(readCell(doc, 'O5', shared).formulaText, 'N5*J5%');
    assert.equal(readCell(doc, 'Q5', shared).formulaText, 'O5-P5');
    for (const col of ['E', 'F', 'G', 'N', 'O', 'P', 'Q', 'S', 'T']) {
      assert.match(readCell(doc, `${col}39`, shared).formulaText, /^SUM\(/, `${sheet.name}!${col}39 deve manter SUM`);
    }
  }
});

test('fillTemplateLocally sem fcpRows gera aba unica e competencia existente nao duplica nomes', async () => {
  const templateBytes = loadTemplateBytes();
  const singleOut = await fillTemplateLocally(
    templateBytes,
    atTemplateDescriptor(),
    [sampleMainRow()],
    { razaoSocial: 'BEBIDAS BAHIA LTDA', ie: '83592715', competencia: '05/2026', month: 5, year: 2026 },
    [],
  );
  const singleSheets = workbookSheets(await readZip(singleOut));
  assert.deepEqual(
    singleSheets.filter((s) => !s.hidden).map((s) => s.name),
    ['05-2026'],
  );

  // Competência 12/2025 já existe no modelo ("12-2025" e "12-2025 FCP"): não duplica nome nem seleciona aba errada
  const decOut = await fillTemplateLocally(
    templateBytes,
    atTemplateDescriptor(),
    [sampleMainRow()],
    { razaoSocial: 'BEBIDAS BAHIA LTDA', ie: '83592715', competencia: '12/2025', month: 12, year: 2025 },
    [sampleFcpRow()],
  );
  const decSheets = workbookSheets(await readZip(decOut));
  const allLowerNames = decSheets.map((s) => s.name.toLowerCase());
  assert.equal(new Set(allLowerNames).size, allLowerNames.length, 'nomes de abas no workbook devem ser únicos');
  assert.deepEqual(
    decSheets.filter((s) => !s.hidden).map((s) => s.name),
    ['12-2025', '12-2025 FCP'],
  );
});

test('datas geradas usam formato brasileiro explícito, mantendo serial e proteção (principal e FCP)', async () => {
  const rows = [
    sampleMainRow({ data_entrada: '2026-11-09', data_emissao: '2026-11-04' }),
    sampleMainRow({ data_entrada: '2026-11-16', data_emissao: '2026-11-13', numero_nota: '1002' }),
  ];
  const header = { razaoSocial: 'Teste', competencia: '11/2026', month: 11, year: 2026 };
  const output = await fillTemplateLocally(loadTemplateBytes(), atTemplateDescriptor(), rows, header, rows);
  const entries = await readZip(output);
  const styles = parseXml(entries.get('xl/styles.xml')!, 'styles.xml');
  const formats = Array.from(styles.getElementsByTagNameNS(XML_NS, 'numFmt'));
  const xfs = Array.from(styles.getElementsByTagNameNS(XML_NS, 'cellXfs')[0].children);
  for (const sheet of workbookSheets(entries).filter((s) => s.name === '11-2026' || s.name === '11-2026 FCP')) {
    const doc = parseXml(entries.get(sheet.path)!, sheet.path);
    for (const [ref, iso] of [['B4', '2026-11-09'], ['C4', '2026-11-04'], ['B5', '2026-11-16'], ['C5', '2026-11-13']]) {
      const cell = Array.from(doc.getElementsByTagNameNS(XML_NS, 'c')).find((c) => c.getAttribute('r') === ref)!;
      const style = xfs[Number(cell.getAttribute('s'))];
      assert.equal(formats.find((fmt) => fmt.getAttribute('numFmtId') === style.getAttribute('numFmtId'))?.getAttribute('formatCode'), 'dd\\/mm\\/yyyy');
      assert.equal(style.getAttribute('applyNumberFormat'), '1');
      assert.equal(cell.getAttribute('t'), 'n');
      assert.equal(Number(getCellValue(cell, [])), (Date.parse(iso + 'T00:00:00Z') - Date.UTC(1899, 11, 30)) / 86400000);
    }
  }
  assert.equal(workbookSheets(entries).filter((s) => s.name === '11-2026' || s.name === '11-2026 FCP').length, 2);
});

test('RED. e percentual seguem a redução efetiva em cada linha, inclusive FCP e mapeamento legado', async () => {
  const template=atTemplateDescriptor();
  delete template.mapeamento_campos.columns.red;
  const output=await fillTemplateLocally(loadTemplateBytes(),template,
    [sampleMainRow({reducao:0.41463,red:'n'}),sampleMainRow({reducao:0,red:'s'}),sampleMainRow({reducao:null,red:''})],
    {razaoSocial:'TESTE',competencia:'05/2026',month:5,year:2026},
    [sampleFcpRow({reducao:null,red:'S'}),sampleFcpRow({reducao:0.1,red:'N'})]);
  const entries=await readZip(output);
  const shared=getSharedStrings(entries);
  const visible=workbookSheets(entries).filter(s=>!s.hidden);
  assert.equal(visible.length,2);
  const main=parseXml(entries.get(visible[0].path)!,visible[0].path);
  const fcp=parseXml(entries.get(visible[1].path)!,visible[1].path);
  for(const [doc,ref,value] of [[main,'I4','41.463'],[main,'L4','S'],[main,'I5',''],[main,'L5','N'],[main,'I6',''],[main,'L6','N'],[main,'L7',''],[fcp,'I4',''],[fcp,'L4','N'],[fcp,'I5','10'],[fcp,'L5','S'],[fcp,'L6','']] as const) {
    assert.equal(readCell(doc,ref,shared).value,value,ref);
  }
  assert.equal(readCell(main,'N4',shared).hasFormula,true);
  assert.equal(readCell(fcp,'N4',shared).hasFormula,true);
});


test('FCP cosmeticos: oito itens de exemplo e exclusoes legais', () => {
  const context = buildContext();
  context.regras_fcp = [
    makeFcpRule(50, '33043', 0.02, { termos_inclusao: [], termos_exclusao: [] }),
    makeFcpRule(60, '33041', 0.02),
    makeFcpRule(61, '3304201', 0.02),
    makeFcpRule(62, '3304209', 0.02),
    makeFcpRule(63, '3304991', 0.02),
    makeFcpRule(64, '33053', 0.02),
    makeFcpRule(65, '33073', 0.02),
    makeFcpRule(66, '33079', 0.02, { termos_inclusao: ["depilat*","cera depilat*","papel perfumado","papel impregnado","papel revestido","papeis perfumados","papeis impregnados","papeis revestidos","lenco perfumado","lenco demaqui*","lenco desmaqui*","algodao impregnado","pasta impregnada","ouate*","tecido impregnado","tecido revestido","tecido recoberto","feltro impregnado","feltro revestido","feltro recoberto","tecido perfumado","feltro perfumado"] }),
    makeFcpRule(51, '330491', 0.02, { termos_inclusao: ["maquiag*","maquilag*","po compacto","po facial","po translucido","po solto","blush"], termos_exclusao: ["talco*","polvilho*"] }),
    makeFcpRule(52, '3304999', 0.02, { termos_inclusao: ["hidrat*","creme*","locao","serum","esfoli*","bronze*","maquiag*","maquilag*","gel facial","gel corporal","mascara facial","oleo corporal"], termos_exclusao: ["medicament*","medicinal","protetor solar","filtro solar","bloqueador solar","antissolar*","antisolar*","anti solar*","fotoprotetor*","assadura*","fps*","spf*"] }),
    makeFcpRule(53, '33052', 0.02, { termos_inclusao: [], termos_exclusao: [] }),
    makeFcpRule(54, '33059', 0.02, { termos_inclusao: ["tint*","tonaliz*","color*","mascara*","tratament*","creme*","ct","finaliz*","reparad*","leave in","oleo*","serum","ampola*","matiz*","ativador*"], termos_exclusao: ["condicionador*","condicionad*","cond","condic*"] }),
    makeFcpRule(55, '2847', 0.02, { termos_inclusao: Array.from({ length: 31 }, (_, i) => i + 10).flatMap((v) => [`${v} vol*`, `${v} v`, `${v}v`, `${v}vol*`]), termos_exclusao: ["medicinal","medicament*","hospitalar","industrial"] }),
    makeFcpRule(56, '48182', 0.02, { termos_inclusao: ["desmaqui*","demaqui*","removedor de maquiagem"], termos_exclusao: [] }),
  ];
  for (const [ncm, descricao] of [
    ['33059000', 'CT TRATAMENTO OLEO ARGAN'], ['33059000', 'CT OLEO COCO'],
    ['33059000', 'CT QUERATINA'], ['33059000', 'TINT PRETO'],
    ['33052000', 'GUANIDINA REGULAR'], ['33052000', 'GUANIDINA INFANTIL'],
    ['33052000', 'GUANIDINA SUPER'], ['33043000', 'REMOV ESM ACETONA'],
    ['28470000', 'AGUA OXIGENADA 20 VOL'], ['48182000', 'LENCO DESMAQUIANTE'],
    ['33041000', 'BATOM'],
    ['33042010', 'SOMBRA'],
    ['33042090', 'MAQUIAGEM OLHOS'],
    ['33049100', 'PO COMPACTO'],
    ['33049910', 'CREME NUTRITIVO'],
    ['33049990', 'LOCAO HIDRATANTE'],
    ['33053000', 'LAQUE'],
    ['33073000', 'SAIS PERFUMADOS PARA BANHO'],
    ['33079000', 'CERA DEPILATORIA'],
    ['33079000', 'PAPEL REVESTIDO DE COSMETICOS'],
    ['33059000', 'XAMPU COLORANTE'],
    ['28470000', 'AGUA OXIGENADA 10 V'],
    ['28470000', 'AGUA OXIGENADA 15 VOL'],
    ['28470000', 'AGUA OXIGENADA 25VOL'],
    ['28470000', 'AGUA OXIGENADA 40 V'],
  ]) {
    assert.equal(resolveFcp(context, makeItem({ ncm, descricao }))?.aliquota, 0.02, descricao);
  }
  for (const [ncm, descricao] of [
    ['33059000', 'CREME CONDICIONADOR'], ['33049100', 'TALCO PERFUMADO'],
    ['33049990', 'CREME PROTETOR SOLAR'], ['33049990', 'CREME PARA ASSADURA'],
    ['33072010', 'DEO AERO'], ['34011190', 'SABONETE'], ['33051000', 'XAMPU COMUM'],
    ['28470000', 'AGUA OXIGENADA 10 VOL MEDICINAL'], ['28470000', 'AGUA OXIGENADA 50 VOL'],
    ['48182000', 'LENCO DE PAPEL'],
    ['28470000', 'AGUA OXIGENADA 9 VOL'],
    ['28470000', 'AGUA OXIGENADA 41 VOL'],
    ['33049100', 'POLVILHO PERFUMADO'],
    ['33059000', 'CT CONDICIONADOR'],
    ['33079000', 'PREPARACAO NAO IDENTIFICADA'],
    ['33049990', 'CREME ANTI SOLAR'],
  ]) {
    assert.equal(resolveFcp(context, makeItem({ ncm, descricao })), null, descricao);
  }
  assert.equal(resolveFcp(context, makeItem({ ncm: '33059000', descricao: 'CT TRATAMENTO', descricaoConfiavel: false })), null);
});
