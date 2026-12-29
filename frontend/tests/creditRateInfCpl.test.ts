import assert from 'node:assert/strict';
import test from 'node:test';
import { extractCreditRateFromInfCpl } from '../src/lib/localProcessing/xml.ts';

test('lê o percentual de crédito fiscal antes da estimativa de tributos', () => {
  const info = 'Nao Gera Direito a Credito Fiscal de IPI,ISS III - Permite o aproveitamento de Credito Fiscal ICMS Referente percentual aliquota 2,40% conforme ART 123 de LC 123/2006 Total aproximado de tributos: R$ 16,20 (33,13%)';
  assert.equal(extractCreditRateFromInfCpl(info), 0.024);
  assert.equal(extractCreditRateFromInfCpl('Alíquota para crédito de ICMS 3,50%'), 0.035);
  assert.equal(extractCreditRateFromInfCpl('Total aproximado de tributos: R$ 16,20 (33,13%)'), null);
});
