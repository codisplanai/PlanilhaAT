import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupDestinationLines, applyGroupDecision, uniformGroupDecision } from '../src/lib/destinationGroups.ts';
import type { DestinationLine } from '../src/lib/destinationGroups.ts';

const key = '1'.repeat(44);
function line(numero: number, ncm = '44219900', access = key, cfop = '6949', classificacao: 'parcial' | 'tributaria' | 'revisar' = 'parcial'): DestinationLine {
  return { key: access + ':' + numero, nota: { chave_acesso: access, numero_nota: '508423', cfops: [cfop], valor_total: 27, tem_credito: false, sugestao_revenda: true, motivo_sugestao: '' },
    item: { numero, descricao: 'CEPO COM SUPORTE', ncm, cfop, cest: '', valor: 13.5, classificacao } };
}
test('groups identical NCM of the same invoice for all review CFOPs', () => {
  for (const cfop of ['6949', '6910', '6911', '2949', '2910', '2911', '6102']) {
    const lines = [line(1, '44219900', key, cfop), line(2, '4421.99.00', key, cfop)];
    assert.deepEqual(groupDestinationLines(lines), [lines]);
    assert.equal(lines.reduce((s,l) => s + l.item!.valor, 0), 27);
  }
});
test('does not merge different NCM, invoices, CFOP, or fiscal classification', () => {
  assert.equal(groupDestinationLines([line(1),line(2,'44219000'),line(3,'44219900','2'.repeat(44)),line(4,'44219900',key,'6910'),line(5,'44219900',key,'6949','tributaria')]).length, 5);
});
test('does not merge unknown or incomplete invoice/NCM', () => {
  assert.equal(groupDestinationLines([line(1,'4421'),line(2,'4421'),line(3,'44219900',''),line(4,'44219900',''),line(5,'00000000'),line(6,'00000000')]).length, 6);
});
test('group decision retains per-item keys, other decisions, and individual overrides', () => {
  const group = [line(1),line(2)];
  const batch = applyGroupDecision({ other: false },group,true);
  assert.deepEqual(batch, { other: false, [group[0].key]: true, [group[1].key]: true });
  assert.equal(uniformGroupDecision(batch,group),true);
  assert.equal(uniformGroupDecision({...batch,[group[1].key]:false},group),undefined);
  const st = applyGroupDecision(batch,group,false,':st');
  assert.equal(uniformGroupDecision(st,group,':st'),false);
  assert.equal(uniformGroupDecision(st,group),true);
});
