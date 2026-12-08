import test from 'node:test';
import assert from 'node:assert/strict';
import { avaliarArt3F, ART3F_RATE, ART3F_ICMS_RATE, ART3F_FCP_RATE, type Art3FInput } from '../src/lib/localProcessing/beneficioArt3f.ts';

const base: Art3FInput = { dataOperacao:'2026-04-09', ufDestino:'BA', interestadual:true,
  destino:'antecipacao_parcial', ncm:'22060090', bebidaAlcoolica:true, sujeitaSt:false,
  regimeNormal:true, revenda:true, legislacaoValidada:true };
const h = {ativo:true, confirmado:true};
test('carga integral e caso de referência', () => {
  const d = avaliarArt3F(h, base);
  assert.equal(d.status, 'aplicar');
  assert.equal(ART3F_RATE, 0.1588248);
  assert.ok(Math.abs(ART3F_ICMS_RATE + ART3F_FCP_RATE - ART3F_RATE) < 1e-12);
  assert.equal(Math.round((11225.10 * ART3F_RATE - 737.80)*100)/100, 1045.02);
});
test('escopo e revisão fiscal', () => {
  const cases: Array<[Partial<Art3FInput>,string]> = [
    [{ncm:'22029900'},'normal'], [{ncm:'22030000'},'normal'],
    [{ncm:'22072019',bebidaAlcoolica:false},'normal'],
    [{ncm:'22072019',bebidaAlcoolica:null},'revisar'],
    [{ncm:'22089000',refrescanteMenos8:true},'normal'],
    [{ncm:'22089000',refrescanteMenos8:null},'revisar'],
    [{ncm:'22089000',refrescanteMenos8:false},'aplicar'],
    [{sujeitaSt:true},'normal'], [{sujeitaSt:null},'revisar'],
    [{interestadual:false},'normal'], [{destino:'difal'},'normal'],
    [{destino:'antecipacao_tributaria'},'normal'], [{regimeNormal:false},'normal'],
    [{revenda:null},'revisar'], [{legislacaoValidada:false},'revisar'],
    [{ncm:'2206'},'revisar']
  ];
  for (const [alteracoes, esperado] of cases) assert.equal(avaliarArt3F(h,{...base,...alteracoes}).status,esperado);
});
test('habilitação opcional e vigência', () => {
  assert.equal(avaliarArt3F({},base).status,'normal');
  assert.equal(avaliarArt3F({ativo:true},base).status,'revisar');
  assert.equal(avaliarArt3F(h,base).status,'aplicar');
  assert.equal(avaliarArt3F({...h,vigencia_inicio:'2026-05-01'},base).status,'normal');
  assert.equal(avaliarArt3F({...h,vigencia_fim:'2026-03-31'},base).status,'normal');
  assert.equal(avaliarArt3F({...h,vigencia_inicio:'2026-05-01',vigencia_fim:'2026-04-01'},base).status,'revisar');
});
