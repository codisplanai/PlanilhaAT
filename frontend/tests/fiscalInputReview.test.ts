import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExtractedNote } from '../src/lib/localProcessing/domain.ts';
import { assertNotesDestinatarioBelongsToCompany, RecipientReviewRequired } from '../src/lib/localProcessing/preAnalysis.ts';
import { matchEntryDate, mergeEntryXml } from '../src/lib/localProcessing/sources.ts';
import { EntryMappingRequired, parseEntrySheet, suggestEntryColumns } from '../src/lib/localProcessing/xlsx.ts';

const company = '12345678000195';
const other = '12345678000276';
const note = (numeroNota: string, cnpjDestinatario = company) => ({
  numeroNota, cnpjDestinatario, serie: '1', dataEmissao: '2026-11-10', cnpjEmitente: '11222333000181',
  chaveAcesso: numeroNota.padStart(44, '1'), filename: numeroNota + '.xml', rawMetadata: {}, itens: [],
} as ExtractedNote);
const check = (notes: ExtractedNote[], approved = new Set<string>(), refs = new Set<string>()) =>
  assertNotesDestinatarioBelongsToCompany(notes, company, '2026-11-01', '2026-11-30', refs, approved);

test('reúne todas as divergências e exige nova decisão para novos XMLs', () => {
  const valid = note('10', '12.345.678/0001-95');
  const invalid = [note('71686', other), note('20', '')];
  const batch = [valid, ...invalid];
  const approved = new Set<string>();
  assert.throws(() => check(batch), (error) => {
    assert.ok(error instanceof RecipientReviewRequired);
    assert.equal(error.canContinue, true);
    assert.deepEqual(error.issues.map((issue) => issue.number), ['71686', '20']);
    for (const issue of error.issues) approved.add(issue.id);
    return true;
  });
  assert.deepEqual([...check(batch, approved)], invalid);
  assert.deepEqual([...check(structuredClone(batch), approved)], invalid);
  assert.throws(() => check([...batch, note('21', other)], approved), RecipientReviewRequired);
  assert.throws(() => check(invalid, approved), (error) => error instanceof RecipientReviewRequired && !error.canContinue);
});

test('emissão própria e nota de apoio a CT-e fora do período permanecem excepcionadas', () => {
  const own = { ...note('12', other), cnpjEmitente: company };
  const support = { ...note('13', other), dataEmissao: '2026-10-15' };
  const refs = new Set([support.chaveAcesso]);
  assert.equal(check([own, support], new Set(), refs).size, 0);
  assert.throws(() => check([own, support]), (error) => error instanceof RecipientReviewRequired && !error.canContinue);
  assert.throws(() => check([{ ...support, dataEmissao: '2026-11-01' }], new Set(), refs), RecipientReviewRequired);
});

test('SPED não mascara o destinatário do XML nem incorpora itens de outra chave', () => {
  const sped = note('80');
  const xml = note('80', other);
  assert.equal(mergeEntryXml(sped, { ...xml, chaveAcesso: '9'.repeat(44) }), false);
  assert.equal(sped.cnpjDestinatario, company);
  assert.equal(mergeEntryXml(sped, xml), true);
  assert.throws(() => check([sped]), RecipientReviewRequired);
});

const bytes = (s: string) => new TextEncoder().encode(s).buffer;
test('reconhece cabeçalho tardio e prioriza entrada sobre data genérica', async () => {
  const data = bytes('Relatório\n'.repeat(39) +
    'Nº da Nota Fiscal;Data;Dt. de Entrada;Fornecedor;CNPJ do fornecedor;Série;CFOP\n' +
    '00042;01/11/2026;12/11/2026;Loja;11.222.333/0001-81;1;2556');
  const rows = await parseEntrySheet(data);
  assert.equal(matchEntryDate(note('42'), rows), '2026-11-12');
  assert.equal(rows[0].cfopNormalizado, '2556');
});

test('mapeamento manual permite títulos desconhecidos sem perder os campos auxiliares', async () => {
  const data = bytes('Resumo\nDoc interno\tRegistro\tSérie\tCNPJ\tCFOP\n42\t12/11/2026\t1\t11222333000181\t2407');
  await assert.rejects(parseEntrySheet(data), (error) => {
    assert.ok(error instanceof EntryMappingRequired);
    assert.deepEqual(suggestEntryColumns(error.sheets[0].rows.get(2)!), { serie: 'C', cnpj: 'D', cfop: 'E' });
    return true;
  });
  const mapping = { sheet: 'Planilha', row: 2, columns: { numero: 'A', data: 'B', serie: 'C', cnpj: 'D', cfop: 'E' } };
  const rows = await parseEntrySheet(data, mapping);
  assert.equal(matchEntryDate(note('42'), rows), '2026-11-12');
  assert.equal(rows[0].cfopNormalizado, '2407');
  await assert.rejects(parseEntrySheet(data, { ...mapping, columns: { numero: 'A', data: 'A' } }), /distintas/);
  await assert.rejects(parseEntrySheet(data), EntryMappingRequired);
});

test('não confunde data de emissão com entrada nem tenta mapear XLS binário', async () => {
  await assert.rejects(parseEntrySheet(bytes('NF-e;Data de emissão\n42;10/11/2026')), EntryMappingRequired);
  await assert.rejects(parseEntrySheet(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]).buffer), /BIFF8/);
});
