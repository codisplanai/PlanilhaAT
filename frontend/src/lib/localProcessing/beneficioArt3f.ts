/** Política isolada: espelha app/services/rules_engine/beneficio_art3f.py.
 * Não aplica o benefício sem validação do período e enquadramento fiscal.
 */
export const ART3F_RATE = 0.1588248;
export const ART3F_ICMS_RATE = 0.14706;
export const ART3F_FCP_RATE = 0.0117648;
export const ART3F_ORIGIN = 'beneficio_fiscal:ba_7799_art_3f';

export interface HabilitacaoArt3F {
  ativo?: boolean;
  confirmado?: boolean;
  credenciamento?: string | null;
  vigencia_inicio?: string | null;
  vigencia_fim?: string | null;
}
export interface Art3FInput {
  dataOperacao: string;
  ufDestino: string;
  interestadual: boolean;
  destino: string;
  ncm: string;
  bebidaAlcoolica?: boolean | null;
  sujeitaSt?: boolean | null;
  refrescanteMenos8?: boolean | null;
  regimeNormal: boolean;
  revenda?: boolean | null;
  legislacaoValidada?: boolean;
}
export type DecisaoArt3F =
  | { status: 'aplicar'; motivo: string; aliquota: number }
  | { status: 'normal' | 'revisar'; motivo: string };
const normal = (motivo: string): DecisaoArt3F => ({ status: 'normal', motivo });
const revisar = (motivo: string): DecisaoArt3F => ({ status: 'revisar', motivo });
function isoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
export function avaliarArt3F(h: HabilitacaoArt3F, i: Art3FInput): DecisaoArt3F {
  if (!h.ativo) return normal('beneficio_desativado');
  if (i.ufDestino.toUpperCase() !== 'BA' || !i.interestadual || !i.regimeNormal ||
      !['antecipacao_parcial', 'antecipacao_parcial_antecipado'].includes(i.destino)) return normal('fora_do_escopo');
  if (!/^\d{8}$/.test(i.ncm)) return revisar('ncm_invalido');
  if (!['2204','2205','2206','2207','2208'].includes(i.ncm.slice(0,4))) return normal('ncm_fora_do_escopo');
  if (i.bebidaAlcoolica === false || i.sujeitaSt === true || i.revenda === false) return normal('mercadoria_ou_destinacao_inelegivel');
  if (!h.confirmado) return revisar('habilitacao_nao_confirmada');
  const inicio = h.vigencia_inicio, fim = h.vigencia_fim;
  if (!isoDate(i.dataOperacao) || (inicio && !isoDate(inicio)) || (fim && !isoDate(fim)) ||
      (inicio && fim && inicio > fim)) return revisar('vigencia_invalida');
  if ((inicio && i.dataOperacao < inicio) || (fim && i.dataOperacao > fim)) return normal('fora_da_vigencia');
  if (!i.legislacaoValidada) return revisar('legislacao_do_periodo_nao_validada');
  if (i.bebidaAlcoolica !== true || i.sujeitaSt !== false || i.revenda !== true) return revisar('enquadramento_incompleto');
  if (i.ncm.startsWith('22089')) {
    if (i.refrescanteMenos8 === true) return normal('excecao_refrescante');
    if (i.refrescanteMenos8 == null) return revisar('teor_alcoolico_ou_tipo_incerto');
  }
  return {status:'aplicar', motivo: ART3F_ORIGIN, aliquota: ART3F_RATE};
}


export function avaliarItemArt3F(h: HabilitacaoArt3F, i: {
  dataOperacao: string; ufDestino: string; interestadual: boolean; destino: string;
  ncm: string; descricao: string; descricaoConfiavel: boolean; origemXml: boolean;
  cst?: string; valorSt?: number; anexo: ReadonlyArray<{ ncm: string }>; regimeNormal: boolean;
}): DecisaoArt3F {
  if (!h.ativo || !['antecipacao_parcial','antecipacao_parcial_antecipado'].includes(i.destino)
      || !i.interestadual || i.ufDestino !== 'BA' || !i.regimeNormal) return normal('fora_do_escopo');
  if (!['2204','2205','2206','2207','2208'].includes(i.ncm.slice(0,4))) return normal('ncm_fora_do_escopo');
  const texto = i.descricaoConfiavel && i.origemXml
    ? i.descricao.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim()
    : '';
  const palavras = new Set(texto.split(' '));
  const tem = (tokens: string[]) => tokens.some(t => palavras.has(t));
  let bebida: boolean | null = null;
  if (tem(['COMBUSTIVEL','DESINFETANTE','HIGIENIZADOR','SANITIZANTE']) || texto.includes('SEM ALCOOL')) bebida = false;
  else if (!i.ncm.startsWith('2207') && tem(['VINHO','VINHOS','ESPUMANTE','CHAMPAGNE','VERMUTE','SIDRA',
    'HIDROMEL','COQUETEL','COQ','WHISKY','WHISKEY','VODKA','GIN','CACHACA','AGUARDENTE','RUM',
    'TEQUILA','LICOR','CONHAQUE','BRANDY','SAQUE'])) bebida = true;
  if (tem(['ICE','REFRESCANTE']) || texto.includes('BX CA') || texto.includes('BAIXO TEOR')) bebida = null;
  const entradas = i.anexo.filter(e => e.ncm);
  const stIncerto = !entradas.length || !i.origemXml || !['00','20'].includes(i.cst ?? '')
    || (i.valorSt ?? 0) > 0 || entradas.some(e => i.ncm.startsWith(e.ncm));
  return avaliarArt3F(h, {...i, bebidaAlcoolica: bebida, sujeitaSt: stIncerto ? null : false,
    revenda: true, legislacaoValidada: i.dataOperacao.startsWith('2026-')});
}
