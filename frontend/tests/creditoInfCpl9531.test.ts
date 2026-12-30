import assert from 'node:assert/strict';
import test from 'node:test';
import { extractCreditRateFromInfCpl } from '../src/lib/localProcessing/xml.ts';

const frase = 'NAO GERA DIREITO A CREDITO FISCAL DE IPI. PERMITE O APROVEITAMENTO DO CREDITO DE ICMS NO VALOR DE R$ 193.25, CORRESPONDENTE A\nALIQ. DE 3.14% NOS TERMOS DO ART. 23 DA LC 123/2006';

test('NF 9531 identifica o percentual de crédito mesmo após a negativa de IPI', () => {
  for (const termo of ['ALIQ.', 'ALIQ', 'ALÍQUOTA']) {
    for (const artigo of ['DO', 'DE']) {
      const texto = frase.replace('ALIQ.', termo).replace('DO CREDITO', artigo + ' CREDITO');
      assert.equal(extractCreditRateFromInfCpl(texto), 0.0314);
      assert.equal(extractCreditRateFromInfCpl(texto.replace('3.14', '3,14')), 0.0314);
    }
  }
});

test('não assume crédito negado, ausente ou inválido', () => {
  for (const negativa of ['NÃO PERMITE', 'NÃO SE PERMITE']) {
    assert.equal(extractCreditRateFromInfCpl(frase.replace('PERMITE', negativa)), null);
  }
  assert.equal(extractCreditRateFromInfCpl('ALIQ. DE 7%'), null);
  assert.equal(extractCreditRateFromInfCpl(frase.replace('3.14%', '101%')), null);
  assert.equal(extractCreditRateFromInfCpl(frase.replace('3.14%', '')), null);
});
