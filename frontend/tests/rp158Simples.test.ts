import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomParserPolyfill } from './domPolyfill.ts';
import { inferRp158SimplesColumn } from '../src/lib/localProcessing/xlsx.ts';

installDomParserPolyfill();
const columns = {v_total:'E', ipi_despesas:'F', a_dst:'I', a_ori:'J'};
function sheet(code = 'RP-158', formula = 'IF(G4="N",E4,IF(G4="S",F4,0))', g = '') {
  return new DOMParser().parseFromString(
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="N1" t="inlineStr"><is><t>'+code+'</t></is></c></row>'+
    '<row r="3"><c r="G3" t="s"><v>0</v></c></row>'+
    '<row r="4"><c r="G4">'+g+'</c><c r="H4"><f>'+formula+'</f></c></row></sheetData></worksheet>',
    'application/xml');
}

test('RP-158: completa apenas o indicador comprovado no cabeçalho e na fórmula', () => {
  for (const tipo of ['difal','difal_antecipado']) {
    assert.equal(inferRp158SimplesColumn(tipo,columns,sheet(),['ALIQ. SIMPLES'],4),true);
    assert.equal(inferRp158SimplesColumn(tipo,columns,sheet(),['Alíq.Simples'],4),true);
    for (const title of ['VALOR PAGO','MVA','ALIQ. SIMPLES EXTRA','']) {
      assert.equal(inferRp158SimplesColumn(tipo,columns,sheet(),[title],4),false);
    }
  }
});

test('preserva outros layouts, fórmulas e mapeamentos explícitos', () => {
  const titles = ['ALIQ. SIMPLES'];
  for (const doc of [sheet('RP-151'),sheet('RP-158','E4+F4'),sheet('RP-158',undefined,'<f>E4</f>')]) {
    assert.equal(inferRp158SimplesColumn('difal',columns,doc,titles,4),false);
  }
  assert.equal(inferRp158SimplesColumn('antecipacao_tributaria',columns,sheet(),titles,4),false);
  assert.equal(inferRp158SimplesColumn('difal',{...columns,valor_pago:'g'},sheet(),titles,4),false);
  assert.equal(inferRp158SimplesColumn('difal',{...columns,aliq_simples:'Q'},sheet(),titles,4),false);
});
