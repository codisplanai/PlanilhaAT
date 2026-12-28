import assert from 'node:assert/strict';
import test from 'node:test';

import { installDomParserPolyfill } from './domPolyfill.ts';
installDomParserPolyfill();

import {
  buildEntryDateIndexFromBuffers,
  fillAndReorderEntryDatesInXlsx,
} from '../src/lib/localProcessing/entryDateFiller.ts';
import {
  XML_NS,
  columnLetters,
  excelSerialToIso,
  fillTemplateLocally,
  getCellValue,
  getSharedStrings,
  isoToExcelSerial,
  parseXml,
} from '../src/lib/localProcessing/xlsx.ts';
import { readZip, writeZip } from '../src/lib/localProcessing/zip.ts';

const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function createPagoAntecipadamenteXlsx(): ArrayBuffer {
  const wbXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${XML_NS}" xmlns:r="${REL_NS}">
  <bookViews><workbookView activeTab="0"/></bookViews>
  <sheets><sheet name="01-2026" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`;

  const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="${XML_NS}" count="2" uniqueCount="2">
  <si><t>TOTAL</t></si>
  <si><t>Pago via DAE</t></si>
</sst>`;

  const serialEmissao1 = isoToExcelSerial('2026-01-10');
  const serialEmissao2 = isoToExcelSerial('2026-01-15');
  const serialEmissao3 = isoToExcelSerial('2026-01-20');
  const serialEmissao4 = isoToExcelSerial('2026-01-25');
  const serialEntradaJaPreenchida = isoToExcelSerial('2026-02-01');

  // Linha 4: NF 101 - ja tinha data preenchida (2026-02-01) e VR.PAGO manual em O4 = 150
  // Linha 5: NF 102 - sem data, vai ser preenchida pelo SPED (2026-02-10)
  // Linha 6: NF 102* - subitem sem data, vai ser preenchida pelo SPED (2026-02-10) com obs sharedString in P6
  // Linha 7: NF 103 - sem data em nenhuma fonte, deve subir para o topo (linha 4) preservando O7 = 999
  // Linha 8: linha vazia do modelo com formulas
  // Linha 9: TOTALIZADOR
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${XML_NS}">
  <sheetData>
    <row r="2"><c r="A2" t="inlineStr"><is><t>Empresa Teste</t></is></c></row>
    <row r="3">
      <c r="A3" t="inlineStr"><is><t>ITEM</t></is></c>
      <c r="B3" t="inlineStr"><is><t>DATA ENTRADA</t></is></c>
      <c r="C3" t="inlineStr"><is><t>DATA EMISSÃO</t></is></c>
      <c r="D3" t="inlineStr"><is><t>N. FISCAL</t></is></c>
      <c r="E3" t="inlineStr"><is><t>V. TOTAL</t></is></c>
      <c r="J3" t="inlineStr"><is><t>DÉBITO</t></is></c>
      <c r="O3" t="inlineStr"><is><t>VR. PAGO</t></is></c>
    </row>
    <row r="4">
      <c r="A4" t="n"><v>1</v></c>
      <c r="B4" s="15" t="n"><v>${serialEntradaJaPreenchida}</v></c>
      <c r="C4" s="15" t="n"><v>${serialEmissao1}</v></c>
      <c r="D4" t="inlineStr"><is><t>101</t></is></c>
      <c r="E4" t="n"><v>1000</v></c>
      <c r="J4"><f>E4*0.205</f><v>205</v></c>
      <c r="O4" t="n"><v>150</v></c>
    </row>
    <row r="5">
      <c r="A5" t="n"><v>2</v></c>
      <c r="B5" s="15"/>
      <c r="C5" s="15" t="n"><v>${serialEmissao2}</v></c>
      <c r="D5" t="inlineStr"><is><t>102</t></is></c>
      <c r="E5" t="n"><v>2000</v></c>
      <c r="J5"><f>E5*0.205</f><v>410</v></c>
    </row>
    <row r="6">
      <c r="A6" t="n"><v>3</v></c>
      <c r="B6" s="15"/>
      <c r="C6" s="15" t="n"><v>${serialEmissao3}</v></c>
      <c r="D6" t="inlineStr"><is><t>102*</t></is></c>
      <c r="E6" t="n"><v>500</v></c>
      <c r="J6"><f>E6*0.205</f><v>102.5</v></c>
      <c r="P6" t="s"><v>1</v></c>
    </row>
    <row r="7">
      <c r="A7" t="n"><v>4</v></c>
      <c r="B7" s="15"/>
      <c r="C7" s="15" t="n"><v>${serialEmissao4}</v></c>
      <c r="D7" t="inlineStr"><is><t>103</t></is></c>
      <c r="E7" t="n"><v>3000</v></c>
      <c r="J7"><f>E7*0.205</f><v>615</v></c>
      <c r="O7" t="n"><v>999</v></c>
    </row>
    <row r="8">
      <c r="B8" s="15"/>
      <c r="J8"><f>E8*0.205</f></c>
    </row>
    <row r="9">
      <c r="D9" t="s"><v>0</v></c>
      <c r="E9"><f>SUM(E4:E8)</f></c>
      <c r="J9"><f>SUM(J4:J8)</f></c>
    </row>
  </sheetData>
</worksheet>`;

  const encoder = new TextEncoder();
  const entries = new Map<string, Uint8Array>([
    ['xl/workbook.xml', encoder.encode(wbXml)],
    ['xl/_rels/workbook.xml.rels', encoder.encode(relsXml)],
    ['xl/sharedStrings.xml', encoder.encode(sharedStringsXml)],
    ['xl/worksheets/sheet1.xml', encoder.encode(sheetXml)],
  ]);
  return writeZip(entries);
}

test('preenche datas em branco via SPED/planilha, preserva ja preenchidas e move pendentes para o topo sem quebrar formulas', async () => {
  const spedText = [
    '|0000|019|0|01022026|28022026|Cliente Teste|12345678000195||BA|123|2927408|||A|1|',
    '|0150|F1|FORNECEDOR|1058|98765432000180||SP|3550308||R|1||C|',
    // NF 101 vem no SPED com data diferente (2026-02-20), mas NAO deve sobrescrever a data ja preenchida (2026-02-01)
    '|C100|0|1|F1|55|00|1|101|35260198765432000180550010000001011000000101|10012026|20022026|1000,00|0|0,00|0,00|1000,00|0|0,00|0,00|0,00|1000,00|120,00|0,00|0,00|0,00|0,00|0,00|0,00|0,00|',
    // NF 102 recebe 2026-02-10
    '|C100|0|1|F1|55|00|1|102|35260198765432000180550010000001021000000102|15012026|10022026|2000,00|0|0,00|0,00|2000,00|0|0,00|0,00|0,00|2000,00|240,00|0,00|0,00|0,00|0,00|0,00|0,00|0,00|',
    '|9999|5|',
  ].join('\n');

  const encoder = new TextEncoder();
  const index = await buildEntryDateIndexFromBuffers({
    spedBuffers: [{ name: 'sped_fev.txt', buffer: encoder.encode(spedText).buffer }],
  });

  const inputXlsx = createPagoAntecipadamenteXlsx();
  const result = await fillAndReorderEntryDatesInXlsx(
    inputXlsx,
    'RP-155_Cliente_Parcial-Antecipado_01-2026.xlsx',
    index,
  );

  assert.equal(result.outputFilename, 'RP-155_Cliente_Parcial-Antecipado_01-2026_atualizada.xlsx');
  assert.deepEqual(result.summary, {
    totalRows: 4,
    filledNow: 2,
    alreadyFilled: 1,
    stillPending: 1,
  });

  // Ordem esperada:
  // Linha 4 (topo): NF 103 (pendente, sem data)
  // Linha 5: NF 101 (ja preenchida: 2026-02-01)
  // Linha 6: NF 102 (preenchida agora: 2026-02-10)
  // Linha 7: NF 102* (preenchida agora: 2026-02-10)
  assert.deepEqual(
    result.rowsReport.map((r) => ({
      linha: r.linhaExcel,
      nota: r.numeroNota,
      entrada: r.dataEntrada,
      status: r.status,
    })),
    [
      { linha: 4, nota: '103', entrada: null, status: 'pendente' },
      { linha: 5, nota: '101', entrada: '2026-02-01', status: 'ja_preenchida' },
      { linha: 6, nota: '102', entrada: '2026-02-10', status: 'preenchida_agora' },
      { linha: 7, nota: '102*', entrada: '2026-02-10', status: 'preenchida_agora' },
    ],
  );

  // Inspecionar XML gerado diretamente
  const outEntries = await readZip(result.bytes);
  const shared = getSharedStrings(outEntries);
  const outDoc = parseXml(outEntries.get('xl/worksheets/sheet1.xml')!, 'sheet1.xml');
  const rowsByNum = new Map<number, Element>();
  for (const row of Array.from(outDoc.getElementsByTagNameNS(XML_NS, 'row'))) {
    rowsByNum.set(Number(row.getAttribute('r')), row);
  }

  const cellMap = (rowNum: number) => {
    const map = new Map<string, Element>();
    for (const c of Array.from(rowsByNum.get(rowNum)!.getElementsByTagNameNS(XML_NS, 'c'))) {
      map.set(columnLetters(c.getAttribute('r') ?? ''), c);
    }
    return map;
  };

  const r4 = cellMap(4);
  assert.equal(getCellValue(r4.get('A')!, shared), '1');
  assert.equal(getCellValue(r4.get('B')!, shared), '');
  const styles = parseXml(outEntries.get('xl/styles.xml')!, 'styles.xml');
  const xfs = styles.getElementsByTagNameNS(XML_NS, 'cellXfs')[0].children;
  const formats = Array.from(styles.getElementsByTagNameNS(XML_NS, 'numFmt'));
  for (const line of [4, 5, 6, 7]) {
    for (const col of ['B', 'C']) {
      const style = xfs[Number(cellMap(line).get(col)!.getAttribute('s'))];
      const code = formats.find((fmt) => fmt.getAttribute('numFmtId') === style.getAttribute('numFmtId'));
      assert.equal(code?.getAttribute('formatCode'), 'dd\\/mm\\/yyyy');
      assert.equal(style.getAttribute('applyNumberFormat'), '1');
    }
  }
  assert.equal(getCellValue(r4.get('D')!, shared), '103');
  assert.equal(getCellValue(r4.get('O')!, shared), '999'); // Edicao manual acompanhou a NF 103
  assert.equal(r4.get('J')!.getElementsByTagNameNS(XML_NS, 'f')[0]?.textContent, 'E4*0.205');

  const r5 = cellMap(5);
  assert.equal(getCellValue(r5.get('A')!, shared), '2');
  assert.equal(excelSerialToIso(Number(getCellValue(r5.get('B')!, shared))), '2026-02-01');
  assert.equal(getCellValue(r5.get('D')!, shared), '101');
  assert.equal(getCellValue(r5.get('O')!, shared), '150'); // Edicao manual acompanhou a NF 101
  assert.equal(r5.get('J')!.getElementsByTagNameNS(XML_NS, 'f')[0]?.textContent, 'E5*0.205');

  const r6 = cellMap(6);
  assert.equal(getCellValue(r6.get('A')!, shared), '3');
  assert.equal(excelSerialToIso(Number(getCellValue(r6.get('B')!, shared))), '2026-02-10');
  assert.equal(getCellValue(r6.get('D')!, shared), '102');
  assert.equal(r6.get('O'), undefined); // Nao herdou VR.PAGO antigo da linha 6
  assert.equal(r6.get('J')!.getElementsByTagNameNS(XML_NS, 'f')[0]?.textContent, 'E6*0.205');

  const r7 = cellMap(7);
  assert.equal(getCellValue(r7.get('A')!, shared), '4');
  assert.equal(excelSerialToIso(Number(getCellValue(r7.get('B')!, shared))), '2026-02-10');
  assert.equal(getCellValue(r7.get('D')!, shared), '102*');
  assert.equal(getCellValue(r7.get('P')!, shared), 'Pago via DAE'); // sharedString acompanhou 102*
  assert.equal(getCellValue(r7.get('O')!, shared), ''); // Valor antigo de O7 foi limpo
  assert.equal(r7.get('J')!.getElementsByTagNameNS(XML_NS, 'f')[0]?.textContent, 'E7*0.205');

  // Linha 9 (TOTALIZADOR) permanece intocada
  const r9 = cellMap(9);
  assert.equal(getCellValue(r9.get('D')!, shared), 'TOTAL');
  assert.equal(r9.get('E')!.getElementsByTagNameNS(XML_NS, 'f')[0]?.textContent, 'SUM(E4:E8)');
});

test('cruza planilha contabil (.tsv/.xls) e mantem pendente quando ha datas conflitantes sem desambiguacao', async () => {
  const tsv = [
    'Número Nota\tDt.Escritur.',
    '000102\t12/02/2026',
    '000103\t14/02/2026',
    '000103\t18/02/2026', // Conflito sem dataEmissao/vTotal na planilha contabil
  ].join('\r\n');

  const encoder = new TextEncoder();
  const index = await buildEntryDateIndexFromBuffers({
    entrySheetBuffers: [{ name: 'entradas.xls', buffer: encoder.encode(tsv).buffer }],
  });

  const result = await fillAndReorderEntryDatesInXlsx(
    createPagoAntecipadamenteXlsx(),
    'planilha.xlsx',
    index,
  );

  assert.deepEqual(result.summary, {
    totalRows: 4,
    filledNow: 2, // 102 e 102*
    alreadyFilled: 1, // 101
    stillPending: 1, // 103 ambigua
  });
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /NF 103/);
  assert.equal(result.rowsReport[0].numeroNota, '103');
  assert.equal(result.rowsReport[0].status, 'pendente');
});

function createDualSheetFcpXlsx(activeTab = '0'): ArrayBuffer {
  const wbXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${XML_NS}" xmlns:r="${REL_NS}">
  <bookViews><workbookView activeTab="${activeTab}"/></bookViews>
  <sheets>
    <sheet name="01-2026" sheetId="1" r:id="rId1"/>
    <sheet name="01-2026 FCP" sheetId="2" r:id="rId2"/>
    <sheet name="12-2025 FCP" sheetId="3" state="hidden" r:id="rId3"/>
  </sheets>
</workbook>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
</Relationships>`;

  const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="${XML_NS}" count="1" uniqueCount="1">
  <si><t>TOTAL</t></si>
</sst>`;

  const serialEmissao1 = isoToExcelSerial('2026-01-10');
  const serialEmissao2 = isoToExcelSerial('2026-01-15');
  const serialEmissao3 = isoToExcelSerial('2026-01-20');

  const buildSheet = (aDst: number, aOri: number, includeThirdRow: boolean) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${XML_NS}">
  <sheetData>
    <row r="2"><c r="A2" t="inlineStr"><is><t>BEBIDAS BAHIA LTDA</t></is></c></row>
    <row r="3">
      <c r="A3" t="inlineStr"><is><t>ITEM</t></is></c>
      <c r="B3" t="inlineStr"><is><t>DATA ENTRADA</t></is></c>
      <c r="C3" t="inlineStr"><is><t>DATA EMISSÃO</t></is></c>
      <c r="D3" t="inlineStr"><is><t>N. FISCAL</t></is></c>
      <c r="E3" t="inlineStr"><is><t>V. TOTAL</t></is></c>
      <c r="J3" t="inlineStr"><is><t>A.DST</t></is></c>
      <c r="K3" t="inlineStr"><is><t>A.ORI</t></is></c>
      <c r="O3" t="inlineStr"><is><t>DÉBITO</t></is></c>
    </row>
    <row r="4">
      <c r="A4" t="n"><v>1</v></c>
      <c r="B4" s="15"/>
      <c r="C4" s="15" t="n"><v>${serialEmissao1}</v></c>
      <c r="D4" t="inlineStr"><is><t>201</t></is></c>
      <c r="E4" t="n"><v>1000</v></c>
      <c r="J4" t="n"><v>${aDst}</v></c>
      <c r="K4" t="n"><v>${aOri}</v></c>
      <c r="O4"><f>E4*J4%</f><v>${1000 * (aDst / 100)}</v></c>
    </row>
    <row r="5">
      <c r="A5" t="n"><v>2</v></c>
      <c r="B5" s="15"/>
      <c r="C5" s="15" t="n"><v>${serialEmissao2}</v></c>
      <c r="D5" t="inlineStr"><is><t>202</t></is></c>
      <c r="E5" t="n"><v>500</v></c>
      <c r="J5" t="n"><v>${aDst}</v></c>
      <c r="K5" t="n"><v>${aOri}</v></c>
      <c r="O5"><f>E5*J5%</f><v>${500 * (aDst / 100)}</v></c>
    </row>
    ${includeThirdRow ? `<row r="6">
      <c r="A6" t="n"><v>3</v></c>
      <c r="B6" s="15"/>
      <c r="C6" s="15" t="n"><v>${serialEmissao3}</v></c>
      <c r="D6" t="inlineStr"><is><t>203</t></is></c>
      <c r="E6" t="n"><v>300</v></c>
      <c r="J6" t="n"><v>20.5</v></c>
      <c r="K6" t="n"><v>12</v></c>
      <c r="O6"><f>E6*J6%</f><v>61.5</v></c>
    </row>` : ''}
    <row r="7">
      <c r="D7" t="s"><v>0</v></c>
      <c r="E7"><f>SUM(E4:E6)</f></c>
      <c r="O7"><f>SUM(O4:O6)</f></c>
    </row>
  </sheetData>
</worksheet>`;

  const hiddenLegacyXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${XML_NS}"><sheetData><row r="3"><c r="B3" t="inlineStr"><is><t>DATA ENTRADA</t></is></c><c r="D3" t="inlineStr"><is><t>N. FISCAL</t></is></c></row><row r="4"><c r="B4"/><c r="D4" t="inlineStr"><is><t>999</t></is></c></row></sheetData></worksheet>`;

  const encoder = new TextEncoder();
  return writeZip(new Map<string, Uint8Array>([
    ['xl/workbook.xml', encoder.encode(wbXml)],
    ['xl/_rels/workbook.xml.rels', encoder.encode(relsXml)],
    ['xl/sharedStrings.xml', encoder.encode(sharedStringsXml)],
    ['xl/worksheets/sheet1.xml', encoder.encode(buildSheet(25, 12, true))],
    ['xl/worksheets/sheet2.xml', encoder.encode(buildSheet(2, 0, false))],
    ['xl/worksheets/sheet3.xml', encoder.encode(hiddenLegacyXml)],
  ]));
}

test('fillAndReorderEntryDatesInXlsx sincroniza aba principal e aba FCP', async () => {
  const spedText = [
    '|0000|019|0|01022026|28022026|Bebidas Bahia|12345678000195||BA|123|2927408|||A|1|',
    '|0150|F1|FORNECEDOR|1058|98765432000180||SP|3550308||R|1||C|',
    // NF 201 fica pendente (sem registro no SPED); NF 202 recebe 2026-02-10; NF 203 (so principal) recebe 2026-02-05
    '|C100|0|1|F1|55|00|1|202|35260198765432000180550010000002021000000202|15012026|10022026|500,00|0|0,00|0,00|500,00|0|0,00|0,00|0,00|500,00|60,00|0,00|0,00|0,00|0,00|0,00|0,00|0,00|',
    '|C100|0|1|F1|55|00|1|203|35260198765432000180550010000002031000000203|20012026|05022026|300,00|0|0,00|0,00|300,00|0|0,00|0,00|0,00|300,00|36,00|0,00|0,00|0,00|0,00|0,00|0,00|0,00|',
    '|9999|5|',
  ].join('\n');

  const encoder = new TextEncoder();
  const index = await buildEntryDateIndexFromBuffers({
    spedBuffers: [{ name: 'sped_fev.txt', buffer: encoder.encode(spedText).buffer }],
  });

  // Mesmo quando o arquivo foi salvo com a aba FCP ativa (activeTab="1"), identifica corretamente principal + FCP
  const result = await fillAndReorderEntryDatesInXlsx(
    createDualSheetFcpXlsx('1'),
    'BEBIDAS_AT-Antecipado_01-2026.xlsx',
    index,
  );

  assert.equal(result.sheetName, '01-2026');
  assert.deepEqual(result.summary, {
    totalRows: 3,
    filledNow: 2,
    alreadyFilled: 0,
    stillPending: 1,
  });

  const outEntries = await readZip(result.bytes);
  const shared = getSharedStrings(outEntries);

  const readCells = (sheetPath: string) => {
    const doc = parseXml(outEntries.get(sheetPath)!, sheetPath);
    const byRow = new Map<number, Map<string, Element>>();
    for (const row of Array.from(doc.getElementsByTagNameNS(XML_NS, 'row'))) {
      const rNum = Number(row.getAttribute('r'));
      const map = new Map<string, Element>();
      for (const c of Array.from(row.getElementsByTagNameNS(XML_NS, 'c'))) {
        map.set(columnLetters(c.getAttribute('r') ?? ''), c);
      }
      byRow.set(rNum, map);
    }
    return byRow;
  };

  // Aba principal "01-2026": ordem esperada -> linha 4: NF 201 (pendente), linha 5: NF 203 (05/02), linha 6: NF 202 (10/02)
  const mainRows = readCells('xl/worksheets/sheet1.xml');
  assert.equal(getCellValue(mainRows.get(4)!.get('D')!, shared), '201');
  assert.equal(getCellValue(mainRows.get(4)!.get('B')!, shared), '');
  assert.equal(getCellValue(mainRows.get(5)!.get('D')!, shared), '203');
  assert.equal(excelSerialToIso(Number(getCellValue(mainRows.get(5)!.get('B')!, shared))), '2026-02-05');
  assert.equal(getCellValue(mainRows.get(6)!.get('D')!, shared), '202');
  assert.equal(excelSerialToIso(Number(getCellValue(mainRows.get(6)!.get('B')!, shared))), '2026-02-10');
  assert.equal(mainRows.get(4)!.get('O')!.getElementsByTagNameNS(XML_NS, 'f')[0]?.textContent, 'E4*J4%');

  // Aba FCP "01-2026 FCP": contem NF 201 e NF 202; ordem esperada -> linha 4: NF 201 (pendente), linha 5: NF 202 (10/02)
  const fcpRows = readCells('xl/worksheets/sheet2.xml');
  assert.equal(getCellValue(fcpRows.get(4)!.get('D')!, shared), '201');
  assert.equal(getCellValue(fcpRows.get(4)!.get('B')!, shared), '');
  assert.equal(getCellValue(fcpRows.get(4)!.get('J')!, shared), '2');
  assert.equal(getCellValue(fcpRows.get(4)!.get('K')!, shared), '0');
  assert.equal(getCellValue(fcpRows.get(5)!.get('D')!, shared), '202');
  assert.equal(excelSerialToIso(Number(getCellValue(fcpRows.get(5)!.get('B')!, shared))), '2026-02-10');
  assert.equal(getCellValue(fcpRows.get(5)!.get('J')!, shared), '2');
  assert.equal(getCellValue(fcpRows.get(5)!.get('K')!, shared), '0');
  assert.equal(fcpRows.get(4)!.get('O')!.getElementsByTagNameNS(XML_NS, 'f')[0]?.textContent, 'E4*J4%');

  // Aba oculta legada "12-2025 FCP" nao deve ser tocada
  const hiddenRows = readCells('xl/worksheets/sheet3.xml');
  assert.equal(getCellValue(hiddenRows.get(4)!.get('D')!, shared), '999');
  assert.equal(getCellValue(hiddenRows.get(4)!.get('B')!, shared), '');
});

test('emissão como texto vira data numérica após reordenar, inclusive na aba FCP', async () => {
  const entries = await readZip(createDualSheetFcpXlsx('0'));
  for (const path of ['xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']) {
    const xml = new TextDecoder().decode(entries.get(path)!);
    entries.set(path, new TextEncoder().encode(xml.replace(/<c r="C4"[^>]*>.*?<\/c>/,
      '<c r="C4" t="inlineStr"><is><t>06/04/2026 15:10:00</t></is></c>')));
  }
  const result = await fillAndReorderEntryDatesInXlsx(writeZip(entries), 'pago.xlsx', new Map());
  const out = await readZip(result.bytes);
  for (const path of ['xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']) {
    const sheet = parseXml(out.get(path)!, path);
    const cell = Array.from(sheet.getElementsByTagNameNS(XML_NS, 'c')).find(c => c.getAttribute('r') === 'C4')!;
    assert.equal(cell.getAttribute('t'), 'n');
    assert.equal(excelSerialToIso(Number(getCellValue(cell, []))), '2026-04-06');
    assert.ok(cell.getAttribute('s'));
  }
});

test('todos os destinos mantêm dia, mês e ano com separadores literais nos calendários de 1900 e 1904', async () => {
  const types = [
    'antecipacao_parcial', 'antecipacao_parcial_antecipado', 'antecipacao_parcial_simples',
    'antecipacao_parcial_antecipado_simples', 'antecipacao_tributaria', 'antecipacao_tributaria_antecipado',
    'difal', 'difal_antecipado', 'controle_imposto_pago_entrada',
  ] as const;
  const entries = await readZip(createPagoAntecipadamenteXlsx());
  const original = new TextDecoder().decode(entries.get('xl/workbook.xml')!);
  for (const offset of [0, 1462]) {
    entries.set('xl/workbook.xml', new TextEncoder().encode(offset
      ? original.replace('<bookViews>', '<workbookPr date1904="1"/><bookViews>') : original));
    for (const tipo of types) {
      const output = await fillTemplateLocally(writeZip(entries), {
        id: 1, tipo, versao: 1, arquivo_hash: 'test',
        mapeamento_campos: { start_row: 4, columns: { data_entrada: 'B', data_emissao: 'C', numero_nota: 'D' } },
      }, [{ numero_nota: '100', data_entrada: '06/04/2026', data_emissao: '2026-04-05T23:30:00-03:00' } as import('../src/types/localProcessing.ts').LocalOutputRow],
      { razaoSocial: 'Teste', competencia: '01/2026', month: 1, year: 2026 });
      const out = await readZip(output);
      const doc = parseXml(out.get('xl/worksheets/sheet1.xml')!, 'dados');
      const styles = parseXml(out.get('xl/styles.xml')!, 'styles');
      const formats = Array.from(styles.getElementsByTagNameNS(XML_NS, 'numFmt'));
      const xfs = styles.getElementsByTagNameNS(XML_NS, 'cellXfs')[0].children;
      for (const [address, date] of [['B4', '2026-04-06'], ['C4', '2026-04-05']]) {
        const cell = Array.from(doc.getElementsByTagNameNS(XML_NS, 'c')).find(c => c.getAttribute('r') === address)!;
        assert.equal(Number(getCellValue(cell, [])), isoToExcelSerial(date) - offset, tipo);
        const id = xfs[Number(cell.getAttribute('s'))].getAttribute('numFmtId');
        assert.equal(formats.find(f => f.getAttribute('numFmtId') === id)?.getAttribute('formatCode'), 'dd\\/mm\\/yyyy');
      }
    }
  }
});

test('vencimento por emissão da NF-e, sem alterar fórmulas, fretes ou colunas alheias', async () => {
  const path = 'xl/worksheets/sheet1.xml';
  const entries = await readZip(createPagoAntecipadamenteXlsx());
  const original = new TextDecoder().decode(entries.get(path)!);
  for (const [col, label, expected] of [
    ['U', 'DATA VENC.', true], ['Q', 'DATA VENC. DAE', true],
    ['P', 'Data de vencimento', true], ['U', 'Data de pagamento', false],
  ] as const) {
    const sheet = original.replace('<row r="3">', `<row r="3"><c r="${col}3" t="inlineStr"><is><t>${label}</t></is></c>`)
      .replace('<row r="6">', `<row r="6"><c r="${col}6"><f>C6+30</f></c>`)
      .replace('<row r="8">', `<row r="8"><c r="${col}8"><v>40000</v></c>`);
    entries.set(path, new TextEncoder().encode(sheet));
    const rows = ['2026-11-30T23:59:59-03:00', '31/12/2026', '2026-11-02', '2026-11-03']
      .map((data_emissao, i) => ({
        numero_nota: String(100 + i), data_emissao, data_entrada: '2027-01-01',
        descricao: i === 3 ? 'CT-e 103' : 'Produto',
      } as import('../src/types/localProcessing.ts').LocalOutputRow));
    const output = await fillTemplateLocally(writeZip(entries), {
      id: 1, tipo: 'antecipacao_tributaria_antecipado', versao: 1, arquivo_hash: 'test',
      mapeamento_campos: { start_row: 4, columns: { numero_nota: 'D', data_entrada: 'B' } },
    }, rows, { razaoSocial: 'Teste', competencia: '01/2026', month: 1, year: 2026 });
    const out = await readZip(output);
    const cells = Array.from(parseXml(out.get(path)!, 'dados').getElementsByTagNameNS(XML_NS, 'c'));
    const find = (row: number) => cells.find(c => c.getAttribute('r') === col + row);
    const value = (row: number) => find(row) ? getCellValue(find(row)!, []) : '';
    assert.equal(value(4), expected ? String(isoToExcelSerial('2026-12-25')) : '');
    assert.equal(value(5), expected ? String(isoToExcelSerial('2027-01-25')) : '');
    assert.equal(find(6)?.getElementsByTagNameNS(XML_NS, 'f')[0]?.textContent, 'C6+30');
    assert.equal(value(7), '');
    assert.equal(value(8), expected ? '' : '40000');
  }
});

test('RP-158 calcula DIFAL do Simples e crédito com IPI, inclusive fórmulas compartilhadas e total em cache', async () => {
  const path = 'xl/worksheets/sheet1.xml';
  const entries = await readZip(createPagoAntecipadamenteXlsx());
  const formulas = {
    H: 'IF(G4="",0,(IF(G4="N",((E4+F4)-(E4*J4%))/(1-(I4/100)),IF(G4="S",((E4+F4)/(1-(I4/100))),IF(G4&gt;0,((E4+F4)-(E4*G4))/(1-(I4/100)))))))',
    K: 'H4*I4%', L: 'E4*J4%',
    M: 'IF(G4="",0,IF(G4="S",H4*((I4-J4)%),IF(G4="N",K4-L4,IF(G4&gt;0,H4*((I4-J4)%)))))',
    O: 'M4-N4',
  };
  const row = (n: number) => '<row r="' + n + '">' + Object.entries(formulas).map(([col, f], si) =>
    '<c r="' + col + n + '"><f t="shared" si="' + si + '"' + (n === 4
      ? ' ref="' + col + '4:' + col + '5">' + f + '</f>' : '/>') + '<v>0</v></c>').join('') + '</row>';
  entries.set(path, new TextEncoder().encode(
    '<worksheet xmlns="' + XML_NS + '"><sheetData><row r="2"><c r="A2"/></row>' + row(4) + row(5)
    + '<row r="6"><c r="M6"><f>SUM(M4:M5)</f><v>0</v></c></row></sheetData></worksheet>',
  ));
  const rows = [
    { numero_nota: '1551', v_total: 419.26, ipi_despesas: 0, a_dst: .205, a_ori: .07, aliq_simples: 'S' },
    { numero_nota: '28892*', v_total: 473.82, ipi_despesas: 12.20, a_dst: .205, a_ori: .04, aliq_simples: 'N', difal_ipi_na_base_icms: true },
  ] as import('../src/types/localProcessing.ts').LocalOutputRow[];
  const output = await fillTemplateLocally(writeZip(entries), {
    id: 1, tipo: 'difal', versao: 1, arquivo_hash: 'test',
    mapeamento_campos: { start_row: 4, aliquota_format: 'percent_number', columns: { numero_nota: 'D', v_total: 'E', ipi_despesas: 'F', aliq_simples: 'G', a_dst: 'I', a_ori: 'J' } },
  }, rows, { razaoSocial: 'Teste', competencia: '11/2026', month: 11, year: 2026 });
  const out = await readZip(output);
  const cells = Array.from(parseXml(out.get(path)!, path).getElementsByTagNameNS(XML_NS, 'c'));
  const cell = (ref: string) => cells.find(c => c.getAttribute('r') === ref)!;
  const formula = (ref: string) => cell(ref).getElementsByTagNameNS(XML_NS, 'f')[0]?.textContent;
  const amount = (ref: string) => Math.round(Number(getCellValue(cell(ref), [])) * 100) / 100;
  assert.equal(amount('M4'), 71.20);
  assert.equal(amount('E5'), 461.62);
  assert.equal(amount('F5'), 12.20);
  assert.equal(amount('L5'), 18.95);
  assert.equal(amount('M5'), 98.34);
  assert.equal(amount('M6'), 169.54);
  assert.equal(formula('L4'), 'E4*J4%');
  assert.equal(formula('L5'), '(E5+F5)*J5%');
  assert.equal(formula('M6'), 'SUM(M4:M5)');
});
