import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateTax } from '../src/lib/localProcessing/calculations.ts';
import { calculateSeparateFcp } from '../src/lib/localProcessing/fcp.ts';

test('AT e FCP usam o valor total com IPI uma única vez', () => {
  for (const destination of ['antecipacao_tributaria', 'antecipacao_tributaria_antecipado'] as const) {
    for (const [mva, baseSt, icms, fcp] of [[60, 1760, 370, 35.2], [0, 1100, 205, 22]]) {
      const common = { vTotal: 1100, baseCalculo: 1000, ipiDespesas: 100, mva, reducao: null };
      const principal = calculateTax(destination, { ...common, aOri: 0.07, aDst: 0.25 });
      const adicional = calculateSeparateFcp({ ...common, destination, fcpAliquota: 0.02 });
      assert.equal(principal.detalhes.base_st, baseSt);
      assert.equal(adicional.detalhes.base_st, baseSt);
      assert.equal(principal.valorDevido, icms);
      assert.equal(adicional.credito, 0);
      assert.equal(adicional.valorDevido, fcp);
    }
  }
});
