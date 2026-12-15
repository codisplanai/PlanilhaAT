// Somente para a entrega local. Nenhuma chave ou lista de documentos vai para a API.
interface Note {
  origemExtracao: string;
  rawMetadata: { [key: string]: unknown };
  chaveAcesso?: string | null;
  numeroNota: string;
  serie?: string | null;
  cnpjEmitente?: string | null;
  dataEmissao: string;
}
interface Row {
  chave_acesso?: string | null;
  numero_nota: string;
  serie?: string | null;
  cnpj_emitente?: string | null;
  data_emissao: string;
}

function identity(key: string | null | undefined, number: string, series: string | null | undefined,
  issuer: string | null | undefined, date: string) {
  return key || JSON.stringify([issuer, series, number.replace(/\*+$/, ''), date.slice(0, 10)]);
}

const months = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export function missingXmlSummary<T extends string>(
  notes: readonly Note[],
  outputs: readonly {tipo: T}[],
  rows: Partial<Record<T, readonly Row[]>>,
  periodStart: string,
): string {
  if (!outputs.length) return '';
  const missing = new Map<string, string>();
  for (const note of notes) {
    if (note.origemExtracao !== 'sped' || note.rawMetadata.xml_conciliado === true) continue;
    if ((note.rawMetadata.modelo_sped || note.chaveAcesso?.slice(20, 22)) !== '55') continue;
    const id = identity(note.chaveAcesso, note.numeroNota, note.serie, note.cnpjEmitente, note.dataEmissao);
    missing.set(id, note.dataEmissao.slice(0, 7));
  }
  if (!missing.size) return '';
  const counts = new Map<string, number>();
  for (const {tipo} of outputs) {
    for (const row of rows[tipo] ?? []) {
      const id = identity(row.chave_acesso, row.numero_nota, row.serie, row.cnpj_emitente, row.data_emissao);
      const month = missing.get(id);
      if (!month) continue;
      missing.delete(id);
      counts.set(month, (counts.get(month) ?? 0) + 1);
    }
  }
  const includeYear = [...counts.keys()].some(month => month.slice(0, 4) !== periodStart.slice(0, 4));
  const parts = [...counts.keys()].sort().map(month => {
    const n = counts.get(month);
    const label = months[Number(month.slice(5)) - 1];
    return n + (n === 1 ? ' nota' : ' notas') + ' em ' + label + (includeYear ? ' de ' + month.slice(0, 4) : '');
  });
  if (!parts.length) return '';
  const last = parts.pop();
  return (parts.length ? parts.join(', ') + ' e ' : '') + last;
}
