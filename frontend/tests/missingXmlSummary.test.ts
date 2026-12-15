import test from 'node:test';
import assert from 'node:assert/strict';
import { missingXmlSummary } from '../src/lib/localProcessing/missingXmlSummary.ts';

const note = (number: string, date: string, xml = false) => ({
  numeroNota: number, dataEmissao: date, origemExtracao: 'sped',
  chaveAcesso: number, rawMetadata: { modelo_sped: '55', xml_conciliado: xml },
});
const row = (n: ReturnType<typeof note>) => ({
  numero_nota: n.numeroNota, data_emissao: n.dataEmissao, chave_acesso: n.chaveAcesso,
});
const outputs = [{tipo:'difal'}, {tipo:'parcial'}];
const start = '2026-11-01';

test('entrega agrupa notas únicas pelo mês de emissão, sem duplicar linhas ou destinos', () => {
  const notes = Array.from({length:53}, (_, i) => note(String(i+1), i<20 ? '2026-09-30' : '2026-10-14'));
  const rows = notes.map(row).reverse();
  assert.equal(missingXmlSummary(notes, outputs, {difal:[...rows,...rows], parcial:rows}, start),
    '20 notas em setembro e 33 notas em outubro');
});

test('não avisa sem arquivo, com XML conciliado, nota excluída ou documento de outro modelo', () => {
  const n = note('1',start);
  const matched = note('2',start,true);
  const other = {...note('3',start), rawMetadata:{modelo_sped:'01',xml_conciliado:false}};
  assert.equal(missingXmlSummary([n], [], {difal:[row(n)]}, start),'');
  assert.equal(missingXmlSummary([n,matched,other], outputs, {difal:[row(matched),row(other)],controle:[row(n)]}, start),'');
});

test('distingue anos, singular e XML complementar', () => {
  const a = note('1','2025-12-31');
  const b = note('2','2026-01-02');
  const rows = {difal:[row(b),row(a)]};
  assert.equal(missingXmlSummary([a,b], outputs, rows, start),'1 nota em dezembro de 2025 e 1 nota em janeiro de 2026');
  assert.equal(missingXmlSummary([note('1',a.dataEmissao,true),b], outputs, rows, start),'1 nota em janeiro');
});
