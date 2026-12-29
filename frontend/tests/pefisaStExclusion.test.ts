import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldExcludeStItemFromTributaria as exclude } from '../src/lib/localProcessing/stTributariaExclusion.ts';

test('Pefisa Alimentos exclui da AT apenas itens com ST destacada no XML', () => {
  const empresa = 'Pefisa Alimentos Ltda.';
  const nota = { rawMetadata: { icms_st_xml: 103018.32 } };
  const pago = { vIcmsSt: 103018.32 };
  assert.equal(exclude(empresa, nota, pago), true);
  assert.equal(exclude(empresa, nota, { vIcmsSt: 0 }), false);
  assert.equal(exclude(empresa, { rawMetadata: {} }, pago), false);
  assert.equal(exclude('VM DISTRIBUIDORA DE ALIMENTOS', nota, pago), false);
  assert.equal(exclude('CASA VIP', nota, pago), true);
});
