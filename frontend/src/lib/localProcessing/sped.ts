import type { EntrySheetRecord, ExtractedItem, ExtractedNote } from './domain';
import { IBGE_UF_MAP } from './domain.ts';
import { parseSpedTaxCode } from './interstateRate.ts';

function digits(value: string | undefined): string {
  return String(value ?? '').replace(/\D/g, '');
}

function decimal(value: string | undefined): number {
  const raw = String(value ?? '').trim();
  if (!raw) return 0;
  const normalized = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
  const result = Number(normalized);
  return Number.isFinite(result) ? result : 0;
}

function parseSpedDate(value: string | undefined): string | null {
  const clean = digits(value);
  if (clean.length !== 8) return null;
  const day = clean.slice(0, 2);
  const month = clean.slice(2, 4);
  const year = clean.slice(4, 8);
  const iso = `${year}-${month}-${day}`;
  const date = new Date(`${iso}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : iso;
}

interface Participant {
  cnpj: string;
  nome: string;
  uf: string;
}

interface ItemRegistry {
  ncm: string;
  cest: string;
  descricao: string;
}

interface C100State {
  modelo: string;
  indEmit: string;
  codPart: string;
  serie: string;
  numeroNota: string;
  chaveAcesso: string;
  dataEmissao: string;
  dataEntrada: string | null;
  vTotalNota: number;
  vBcNota: number;
  vIcmsNota: number;
  vStNota: number;
  vIpiNota: number;
  vDespesasNota: number;
  vDescNota: number;
}

interface C190State {
  cfop: string;
  aOri: number;
  vOpr: number;
  baseCalculo: number;
  vIcms: number;
  vIpi: number;
  cstIcms: string;
}

export interface SpedParseResult {
  notes: ExtractedNote[];
  cteEntryRecords: EntrySheetRecord[];
  companyInfo: {
    nome: string;
    cnpj: string;
    uf: string;
    ie: string;
  };
}

export function parseSped(text: string, filename: string): SpedParseResult {
  const lines = text.split(/\r?\n/);
  if (lines.length === 0) throw new Error('O arquivo SPED Fiscal fornecido está vazio.');

  let destCnpj = '';
  let destUf = '';
  let destIe = '';
  let destNome = '';
  const participants = new Map<string, Participant>();
  const itemRegistry = new Map<string, ItemRegistry>();
  const notes: ExtractedNote[] = [];
  const cteEntryRecords: EntrySheetRecord[] = [];

  let current: C100State | null = null;
  let currentItems: ExtractedItem[] = [];
  let currentC190: C190State[] = [];

  const finalize = () => {
    if (!current) return;

    if (currentItems.length === 0 && currentC190.length > 0) {
      currentItems = currentC190.map((row, index) => {
        const aOri = row.aOri > 1 ? row.aOri / 100 : row.aOri;
        const taxCode = parseSpedTaxCode(row.cstIcms);
        return {
          itemNumero: index + 1,
          ncm: '00000000',
          cest: '',
          cfop: row.cfop,
          descricao: `Item Analítico C190 #${index + 1} (CFOP ${row.cfop})`,
          descricaoConfiavel: false,
          vItem: row.vOpr,
          vOprC190: row.vOpr,
          vTotal: row.vOpr + row.vIpi,
          baseCalculo: row.baseCalculo,
          baseCalculoXml: row.baseCalculo,
          baseSemIpi: Math.max(0, row.vOpr),
          ipiDespesas: row.vIpi,
          vIpi: row.vIpi,
          aOri,
          vIcms: row.vIcms,
          origemMercadoria: taxCode.origemMercadoria,
          csosn: taxCode.csosn,
          cstIcms: row.cstIcms,
          pRedBC: 0,
        };
      });
    }

    if (currentItems.length === 0) {
      currentItems = [{
        itemNumero: 1,
        ncm: '00000000',
        cest: '',
        cfop: '',
        descricao: `NF-e ${current.numeroNota} (Consolidado SPED)`,
        descricaoConfiavel: false,
        vItem: current.vTotalNota,
        vTotal: current.vTotalNota,
        baseCalculo: (current.vDescNota > 0 && current.vBcNota > Math.max(0, current.vTotalNota - current.vIpiNota))
          ? Math.max(0, Math.min(current.vBcNota - current.vDescNota, current.vTotalNota - current.vIpiNota))
          : current.vBcNota,
        baseCalculoXml: current.vBcNota,
        baseSemIpi: Math.max(0, current.vTotalNota - current.vIpiNota),
        ipiDespesas: current.vIpiNota,
        vIpi: current.vIpiNota,
        vDesc: current.vDescNota,
        aOri: 0,
        vIcms: current.vIcmsNota,
        origemMercadoria: '',
        cstIcms: '',
        pRedBC: 0,
        vIcmsSt: current.vStNota > 0 ? current.vStNota : 0,
      }];
    }

    const isEmissaoPropria = current.indEmit === '0';
    const participant = participants.get(current.codPart);
    const cnpjEmitente = isEmissaoPropria ? destCnpj : (participant?.cnpj ?? '');
    const emitNome = isEmissaoPropria ? destNome : (participant?.nome ?? '');
    let ufEmitente = isEmissaoPropria ? destUf : (participant?.uf ?? '');
    if (!ufEmitente && current.chaveAcesso.length >= 2) {
      ufEmitente = IBGE_UF_MAP[current.chaveAcesso.slice(0, 2)] ?? '';
    }

    notes.push({
      filename,
      chaveAcesso: current.chaveAcesso,
      numeroNota: current.numeroNota,
      serie: current.serie,
      cnpjEmitente,
      ufEmitente,
      cnpjDestinatario: destCnpj,
      ufDestinatario: destUf,
      dataEmissao: `${current.dataEmissao}T00:00:00`,
      dataEntrada: current.dataEntrada,
      vTotalNota: current.vTotalNota,
      vBcNota: current.vBcNota,
      vIcmsNota: current.vIcmsNota,
      vDescNota: current.vDescNota,
      vStNota: current.vStNota,
      origemExtracao: 'sped',
      rawMetadata: {
        origem: 'sped_fiscal',
        modelo_sped: current.modelo,
        ind_emit: current.indEmit,
        cod_part: current.codPart,
        qtd_itens: currentItems.length,
        dest_ie: destIe,
        dest_nome: destNome,
        emit_nome: emitNome,
        fornecedor_simples_nacional: currentItems.some((item) => Boolean(item.csosn)),
      },
      itens: currentItems,
    });

    current = null;
    currentItems = [];
    currentC190 = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith('|')) continue;
    const fields = line.split('|');
    if (fields.length < 3) continue;
    const reg = (fields[1] ?? '').trim().toUpperCase();

    if (reg === '0000') {
      destNome = (fields[6] ?? '').trim();
      destCnpj = digits((fields[7] ?? '').trim() || (fields[8] ?? '').trim());
      const rawUf = (fields[9] ?? '').trim().toUpperCase();
      destUf = IBGE_UF_MAP[rawUf] ?? rawUf;
      destIe = (fields[10] ?? '').trim();
      continue;
    }

    if (reg === '0150') {
      const codPart = (fields[2] ?? '').trim();
      const nome = (fields[3] ?? '').trim();
      const cnpj = digits((fields[5] ?? '').trim() || (fields[6] ?? '').trim());
      let uf = '';
      const codMun = digits((fields[8] ?? '').trim());
      if (codMun.length >= 2) uf = IBGE_UF_MAP[codMun.slice(0, 2)] ?? '';
      if (!uf) {
        const possibleUf = (fields[7] ?? '').trim().toUpperCase();
        if (/^[A-Z]{2}$/.test(possibleUf)) uf = possibleUf;
      }
      participants.set(codPart, { cnpj, nome, uf });
      continue;
    }

    if (reg === '0200') {
      const codItem = (fields[2] ?? '').trim();
      itemRegistry.set(codItem, {
        descricao: (fields[3] ?? '').trim(),
        ncm: digits((fields[8] ?? '').trim()),
        cest: digits((fields[13] ?? '').trim()),
      });
      continue;
    }

    if (reg === 'C100') {
      finalize();
      const indOper = (fields[2] ?? '0').trim();
      const codSit = (fields[6] ?? '00').trim();
      if (indOper !== '0' || !['00', '01'].includes(codSit)) continue;

      const indEmit = (fields[3] ?? '1').trim();
      const numeroNota = (fields[8] ?? '').trim();
      const dataEmissao = parseSpedDate(fields[10]);
      if (!dataEmissao) {
        throw new Error(`O documento SPED nº "${numeroNota || '(sem número)'}" possui data de emissão inválida.`);
      }
      const vTotal = decimal(fields[12]);
      const vFrete = decimal(fields[18]);
      const vSeg = decimal(fields[19]);
      const vOut = decimal(fields[20]);

      current = {
        modelo: (fields[5] ?? '').trim(),
        indEmit,
        codPart: (fields[4] ?? '').trim(),
        serie: (fields[7] ?? '1').trim(),
        numeroNota,
        chaveAcesso: digits((fields[9] ?? '').trim()),
        dataEmissao,
        dataEntrada: parseSpedDate(fields[11]),
        vTotalNota: vTotal,
        vBcNota: decimal(fields[21]),
        vIcmsNota: decimal(fields[22]),
        vStNota: decimal(fields[24]),
        vIpiNota: decimal(fields[25]),
        vDespesasNota: vFrete + vSeg + vOut,
        vDescNota: decimal(fields[14]),
      };
      currentItems = [];
      currentC190 = [];
      continue;
    }

    if (reg === 'C170' && current) {
      const rawItem = Number.parseInt((fields[2] ?? '').trim(), 10);
      const codItem = (fields[3] ?? '').trim();
      const registry = itemRegistry.get(codItem);
      const vItem = decimal(fields[7]);
      const vDesc = decimal(fields[8]);
      const cstIcms = (fields[10] ?? '').trim();
      const cfop = (fields[11] ?? '').trim();
      const vBcIcms = decimal(fields[13]);
      const aliqIcms = decimal(fields[14]);
      const vIcms = decimal(fields[15]);
      const vIcmsSt = decimal(fields[18]);
      const vIpi = decimal(fields[24]);
      const vBcPis = decimal(fields[26]);
      const aOri = aliqIcms > 1 ? aliqIcms / 100 : aliqIcms;
      const taxCode = parseSpedTaxCode(cstIcms);
      let vTotal = vItem + vIpi - vDesc;
      if (vTotal <= 0 && vItem > 0) vTotal = vItem;

      let baseCalculo: number;
      if (vBcIcms > 0) {
        const baseLiquidaMax = Math.max(0, vTotal - vIpi);
        if (vDesc > 0 && vBcIcms > baseLiquidaMax) {
          baseCalculo = Math.max(0, Math.min(vBcIcms - vDesc, baseLiquidaMax));
        } else {
          baseCalculo = vBcIcms;
        }
      } else if (vBcPis > 0 && vBcPis < vTotal) {
        baseCalculo = vBcPis;
      } else {
        baseCalculo = vTotal - vIpi;
      }
      const ipiDespesas = vIpi;

      currentItems.push({
        itemNumero: Number.isFinite(rawItem) ? rawItem : currentItems.length + 1,
        ncm: registry?.ncm || '00000000',
        cest: registry?.cest || '',
        cfop,
        descricao: registry?.descricao || `Item ${codItem}`,
        descricaoConfiavel: true,
        vItem,
        vTotal,
        baseCalculo,
        baseCalculoXml: vBcIcms,
        baseSemIpi: Math.max(0, vTotal - vIpi),
        ipiDespesas,
        vIpi,
        vDesc,
        aOri,
        vIcms,
        origemMercadoria: taxCode.origemMercadoria,
        csosn: taxCode.csosn,
        cstIcms,
        pRedBC: 0,
        vIcmsSt: vIcmsSt > 0 ? vIcmsSt : 0,
      });
      continue;
    }

    if (reg === 'C190' && current) {
      const cstIcms = (fields[2] ?? '').trim();
      const cfop = (fields[3] ?? '').trim();
      const aliq = decimal(fields[4]);
      const vOpr = decimal(fields[5]);
      const vBcIcms = decimal(fields[6]);
      const vIcms = decimal(fields[7]);
      const vIpi = decimal(fields[11]);
      currentC190.push({
        cfop,
        aOri: aliq,
        vOpr,
        baseCalculo: vBcIcms > 0 ? vBcIcms : vOpr - vIpi,
        vIcms,
        vIpi,
        cstIcms,
      });
      continue;
    }

    if (reg === 'D100') {
      const indOper = (fields[2] ?? '').trim();
      const codSit = (fields[6] ?? '00').trim();
      if (indOper !== '0' || !['00', '01'].includes(codSit)) continue;
      const indEmit = (fields[3] ?? '1').trim();
      const codPart = (fields[4] ?? '').trim();
      const serie = (fields[7] ?? '').trim();
      const numDoc = (fields[9] ?? '').trim();
      const chvCte = digits(fields[10]);
      const dataEntrada = parseSpedDate(fields[12]) ?? parseSpedDate(fields[11]);
      const cnpjEmit = indEmit === '0' ? destCnpj : (participants.get(codPart)?.cnpj ?? '');
      if (!chvCte && !numDoc) continue;
      cteEntryRecords.push({
        numeroNormalizado: numDoc.replace(/^0+(?=\d)/, ''),
        serieNormalizada: serie,
        cnpjEmitenteNormalizado: cnpjEmit,
        chaveAcessoNormalizada: chvCte,
        dataEntrada,
        cfopNormalizado: '',
      });
    }
  }

  finalize();
  // Quando um C100 não tem C170 (apenas C190), reaproveita a evidência
  // de Simples encontrada em outras notas do MESMO CNPJ, como no backend.
  const simpleCnpjs = new Set(notes
    .filter((note) => note.rawMetadata.fornecedor_simples_nacional === true)
    .map((note) => note.cnpjEmitente)
    .filter(Boolean));
  for (const note of notes) {
    if (simpleCnpjs.has(note.cnpjEmitente)) {
      note.rawMetadata.fornecedor_simples_nacional = true;
    }
  }
  if (notes.length === 0 && cteEntryRecords.length === 0) {
    throw new Error('Nenhum documento fiscal de entrada (Registro C100, IND_OPER=0) válido foi encontrado no SPED Fiscal.');
  }

  return {
    notes,
    cteEntryRecords,
    companyInfo: { nome: destNome, cnpj: destCnpj, uf: destUf, ie: destIe },
  };
}
