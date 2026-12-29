import assert from 'node:assert/strict';
import test from 'node:test';
import { extractCreditRateFromInfCpl } from '../src/lib/localProcessing/xml.ts';

test('lê o percentual de crédito fiscal antes da estimativa de tributos', () => {
  const info = 'Nao Gera Direito a Credito Fiscal de IPI,ISS III - Permite o aproveitamento de Credito Fiscal ICMS Referente percentual aliquota 2,40% conforme ART 123 de LC 123/2006 Total aproximado de tributos: R$ 16,20 (33,13%)';
  assert.equal(extractCreditRateFromInfCpl(info), 0.024);
  assert.equal(extractCreditRateFromInfCpl('Alíquota para crédito de ICMS 3,50%'), 0.035);
  assert.equal(extractCreditRateFromInfCpl('Total aproximado de tributos: R$ 16,20 (33,13%)'), null);
});

test('separa o crédito em reais da alíquota declarada pelo Simples', () => {
  const prefix = 'PERMITE O APROVEITAMENTO DE CREDITO DE ICMS NO VALOR DE R$ 238,57, ';
  const info = prefix + 'CORRESPONDENTE AO PERCENTUAL DE 2,48% NOS TERMOS DO ART.23 DA LC 123/2006.';
  assert.equal(extractCreditRateFromInfCpl(info), 0.0248);
  assert.equal(extractCreditRateFromInfCpl('Não  ' + info), null);
  assert.equal(extractCreditRateFromInfCpl(prefix + 'Tributos aproximados 33,13%'), null);
  assert.equal(extractCreditRateFromInfCpl(prefix + 'equivalente à alíquota de 3.15%'), 0.0315);
});
