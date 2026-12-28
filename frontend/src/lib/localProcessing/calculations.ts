import type { CalculationResult } from './domain';
import type { TipoPlanilha } from '../../types/solicitacao';

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateTax(
  destination: TipoPlanilha,
  input: {
    vTotal: number;
    baseCalculo: number;
    ipiDespesas: number;
    difalIpiNaBaseIcms?: boolean;
    aOri: number;
    aDst: number;
    mva?: number;
    reducao?: number | null;
    aliqSimples?: string;
    isSimples?: boolean;
    valorPago?: number;
  },
): CalculationResult {
  const { vTotal, baseCalculo, ipiDespesas, aOri, aDst } = input;

  if (
    destination === 'antecipacao_parcial'
    || destination === 'antecipacao_parcial_antecipado'
    || destination === 'antecipacao_parcial_simples'
    || destination === 'antecipacao_parcial_antecipado_simples'
  ) {
    const debito = roundCurrency(vTotal * aDst);
    const credito = roundCurrency(baseCalculo * aOri);
    const bruto = debito - credito;
    const isSimples = Boolean(input.isSimples);
    const valorDevido = isSimples && bruto > 0 ? roundCurrency(bruto * 0.8) : bruto;
    return {
      debito,
      credito,
      valorDevido,
      detalhes: {
        tipo: 'antecipacao_parcial',
        is_simples: isSimples,
        reducao: isSimples ? '20%' : '0%',
      },
    };
  }

  if (
    destination === 'antecipacao_tributaria'
    || destination === 'antecipacao_tributaria_antecipado'
  ) {
    let mva = Number(input.mva ?? 0);
    if (mva > 1) mva /= 100;
    let reducao = Number(input.reducao ?? 0);
    if (!Number.isFinite(reducao) || reducao < 0) reducao = 0;
    if (reducao > 1) reducao /= 100;
    // O valor total já inclui IPI e despesas; não duplicar o IPI na base ST.
    const baseStCheia = mva > 0 ? vTotal * (1 + mva) : vTotal;
    const baseSt = reducao > 0 ? baseStCheia * (1 - reducao) : baseStCheia;
    const debito = roundCurrency(baseSt * aDst);
    const credito = roundCurrency(baseCalculo * aOri);
    const valorPago = roundCurrency(Number(input.valorPago ?? 0));
    const valorDevido = roundCurrency((debito - credito) - valorPago);
    return {
      debito,
      credito,
      valorDevido,
      detalhes: {
        tipo: 'antecipacao_tributaria',
        mva_aplicado: mva,
        reducao_aplicada: reducao > 0 ? reducao : null,
        base_st: roundCurrency(baseSt),
        valor_pago: valorPago,
      },
    };
  }

  if (destination === 'difal' || destination === 'difal_antecipado') {
    const aliqSimples = String(input.aliqSimples ?? 'N').trim().toUpperCase();
    const dstRate = aDst > 1 ? aDst / 100 : aDst;
    const oriRate = aOri > 1 ? aOri / 100 : aOri;
    const divisor = 1 - dstRate > 0 ? 1 - dstRate : 1;
    // O valor contábil do RP-158 é o total da operação sem IPI.
    const vContabil = roundCurrency(vTotal - ipiDespesas);
    const baseCredito = input.difalIpiNaBaseIcms ? vTotal : vContabil;
    let baseSt: number;
    let debito: number;
    let credito: number;
    let valorDevido: number;

    if (aliqSimples === 'S') {
      baseSt = vTotal / divisor;
      valorDevido = roundCurrency(baseSt * (dstRate - oriRate));
      debito = roundCurrency(baseSt * dstRate);
      credito = roundCurrency(baseSt * oriRate);
    } else if (aliqSimples !== '' && aliqSimples !== 'N') {
      let creditoSimples = Number(aliqSimples.replace(',', '.'));
      if (!Number.isFinite(creditoSimples)) creditoSimples = 0;
      if (creditoSimples > 1) creditoSimples /= 100;
      baseSt = (vTotal - vContabil * creditoSimples) / divisor;
      valorDevido = roundCurrency(baseSt * (dstRate - oriRate));
      debito = roundCurrency(baseSt * dstRate);
      credito = debito - valorDevido;
    } else {
      baseSt = (vTotal - baseCredito * oriRate) / divisor;
      debito = roundCurrency(baseSt * dstRate);
      credito = roundCurrency(baseCredito * oriRate);
      valorDevido = debito - credito;
    }

    return {
      debito,
      credito,
      valorDevido,
      detalhes: {
        tipo: 'difal',
        aliq_simples: aliqSimples,
        base_st: roundCurrency(baseSt),
        diferencial_aliquota: dstRate - oriRate,
      },
    };
  }

  throw new Error(`Tipo de cálculo não suportado: ${destination}.`);
}
