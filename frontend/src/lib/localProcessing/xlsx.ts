import type { EntrySheetRecord } from './domain';
import { roundCurrency } from './calculations.ts';
import { decodeUtf8OrWindows1252 } from './domain.ts';
import type { LocalOutputRow, LocalTemplateDescriptor } from '../../types/localProcessing';
import { readZip, writeZip } from './zip.ts';

export const XML_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const CONTENT_TYPES_NS = 'http://schemas.openxmlformats.org/package/2006/content-types';
const WORKSHEET_REL_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet';
const WORKSHEET_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml';
const TOTAL_ROW_LABELS = new Set(['TOTAL', 'TOTAL:', 'TOTALIZADOR', 'TOTALIZADOR:', 'TOTAIS', 'TOTAIS:']);

function decode(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes);
}

function encode(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

export function parseXml(bytes: Uint8Array, label: string): XMLDocument {
  const doc = new DOMParser().parseFromString(decode(bytes), 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error(`XLSX inválido: ${label} não pôde ser lido.`);
  return doc;
}

export function serializeXml(doc: XMLDocument): Uint8Array {
  return encode(new XMLSerializer().serializeToString(doc));
}

function cleanCellText(value: unknown): string {
  return String(value ?? '').replace(/^['"]+|['"]+$/g, '').trim();
}

function digits(value: unknown): string {
  return cleanCellText(value).replace(/\D/g, '');
}

function normalizeNumber(value: unknown): string {
  const raw = cleanCellText(value);
  if (!raw) return '';
  const digitsOnly = raw.replace(/\.0$/, '').replace(/\D/g, '');
  return digitsOnly.replace(/^0+(?=\d)/, '');
}

function normalizeSeries(value: unknown): string {
  return cleanCellText(value).replace(/\.0$/, '');
}

function normalizeCfop(value: unknown): string {
  return digits(value).slice(-4);
}

// Uma data fiscal é civil. Não interprete DD/MM/AAAA pelo fuso ou idioma do navegador.
export function parseDateString(value: string): string | null {
  const raw = value.trim().replace(/[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/, '');
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(raw);
  const br = raw.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/);
  const date = iso ? raw : br
    ? `${br[3].length === 2 ? '20' : ''}${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}`
    : '';
  if (!date) return null;
  const time = Date.parse(date + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date ? date : null;
}

export function excelDateOffset(entries: Map<string, Uint8Array>): number {
  const raw = entries.get('xl/workbook.xml');
  if (!raw) return 0;
  const properties = parseXml(raw, 'workbook.xml').getElementsByTagNameNS(XML_NS, 'workbookPr')[0];
  return /^(1|true)$/i.test(properties?.getAttribute('date1904') ?? '') ? 1462 : 0;
}

export function excelSerialToIso(value: number): string | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const epoch = Date.UTC(1899, 11, 30);
  const date = new Date(epoch + Math.round(value) * 86400000);
  return date.toISOString().slice(0, 10);
}

export function isoToExcelSerial(value: string): number {
  const datePart = parseDateString(value);
  if (!datePart) throw new Error('Data inválida na planilha. Confira o dia, o mês e o ano.');
  const time = Date.parse(`${datePart}T00:00:00Z`);
  return (time - Date.UTC(1899, 11, 30)) / 86400000;
}

export function columnLetters(ref: string): string {
  return (ref.match(/^[A-Z]+/i)?.[0] ?? '').toUpperCase();
}

export function columnNumber(letters: string): number {
  let result = 0;
  for (const char of letters.toUpperCase()) result = result * 26 + char.charCodeAt(0) - 64;
  return result;
}

export function cellRef(column: string, row: number): string {
  return `${column.toUpperCase()}${row}`;
}

export function getSharedStrings(entries: Map<string, Uint8Array>): string[] {
  const raw = entries.get('xl/sharedStrings.xml');
  if (!raw) return [];
  const doc = parseXml(raw, 'sharedStrings.xml');
  return Array.from(doc.getElementsByTagNameNS(XML_NS, 'si')).map((si) =>
    Array.from(si.getElementsByTagNameNS(XML_NS, 't')).map((node) => node.textContent ?? '').join(''),
  );
}

export function getCellValue(cell: Element, sharedStrings: string[]): string {
  const type = cell.getAttribute('t');
  if (type === 'inlineStr') {
    return Array.from(cell.getElementsByTagNameNS(XML_NS, 't'))
      .map((node) => node.textContent ?? '')
      .join('');
  }
  const raw = cell.getElementsByTagNameNS(XML_NS, 'v')[0]?.textContent ?? '';
  if (type === 's') {
    const index = Number.parseInt(raw, 10);
    return Number.isFinite(index) ? sharedStrings[index] ?? '' : '';
  }
  if (type === 'b') return raw === '1' ? 'TRUE' : 'FALSE';
  return raw;
}

export interface SheetDescriptor {
  name: string;
  path: string;
  hidden?: boolean;
  active?: boolean;
}

export function workbookSheets(entries: Map<string, Uint8Array>): SheetDescriptor[] {
  const workbookRaw = entries.get('xl/workbook.xml');
  const relsRaw = entries.get('xl/_rels/workbook.xml.rels');
  if (!workbookRaw || !relsRaw) throw new Error('XLSX inválido: workbook ou relacionamentos ausentes.');

  const workbook = parseXml(workbookRaw, 'workbook.xml');
  const rels = parseXml(relsRaw, 'workbook.xml.rels');
  const relMap = new Map<string, string>();
  for (const rel of Array.from(rels.documentElement.children)) {
    const id = rel.getAttribute('Id') ?? '';
    const target = rel.getAttribute('Target') ?? '';
    if (id && target) {
      const normalized = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
      relMap.set(id, normalized.replace(/\\/g, '/'));
    }
  }

  const workbookView = workbook.getElementsByTagNameNS(XML_NS, 'workbookView')[0];
  const activeTabAttr = workbookView?.getAttribute('activeTab');
  const activeTabIndex = activeTabAttr ? Number.parseInt(activeTabAttr, 10) : 0;

  return Array.from(workbook.getElementsByTagNameNS(XML_NS, 'sheet')).map((sheet, index) => {
    const id = sheet.getAttributeNS(REL_NS, 'id') || sheet.getAttribute('r:id') || '';
    const state = sheet.getAttribute('state') ?? '';
    const isHidden = state === 'hidden' || state === 'veryHidden';
    return {
      name: sheet.getAttribute('name') ?? '',
      path: relMap.get(id) ?? '',
      hidden: isHidden,
      active: index === activeTabIndex,
    };
  }).filter((sheet) => Boolean(sheet.path));
}

function rowsFromWorksheet(entries: Map<string, Uint8Array>, sheetPath: string): Map<number, Map<string, string>> {
  const raw = entries.get(sheetPath);
  if (!raw) throw new Error(`XLSX inválido: aba ausente (${sheetPath}).`);
  const doc = parseXml(raw, sheetPath);
  const shared = getSharedStrings(entries);
  const result = new Map<number, Map<string, string>>();
  for (const row of Array.from(doc.getElementsByTagNameNS(XML_NS, 'row'))) {
    const rowIndex = Number.parseInt(row.getAttribute('r') ?? '', 10);
    if (!Number.isFinite(rowIndex)) continue;
    const values = new Map<string, string>();
    for (const cell of Array.from(row.getElementsByTagNameNS(XML_NS, 'c'))) {
      const ref = cell.getAttribute('r') ?? '';
      const column = columnLetters(ref);
      if (column) values.set(column, getCellValue(cell, shared));
    }
    result.set(rowIndex, values);
  }
  return result;
}

export type EntryField = 'numero' | 'data' | 'serie' | 'cnpj' | 'chave' | 'cfop';
export type EntryColumns = Partial<Record<EntryField, string>>;
export interface EntryMapping { sheet: string; row: number; columns: EntryColumns }
export interface EntrySheetData { name: string; dateOffset?: number; rows: Map<number, Map<string, string>> }

export class EntryMappingRequired extends Error {
  sheets: EntrySheetData[];
  constructor(sheets: EntrySheetData[]) {
    super('A planilha contábil precisa conter as colunas de número da nota e data de entrada/escrituração.');
    this.sheets = sheets;
  }
}

const aliases: Record<EntryField, string[]> = {
  numero: [
    'número nota', 'numero nota', 'nº nota', 'num nota', 'n. fiscal', 'nota fiscal',
    'nº documento', 'numero documento', 'num documento', 'documento', 'nº doc', 'num doc',
    'nf', 'nfe', 'nf-e', 'nr. nota', 'nr nota', 'nota',
    'número da nota', 'número da nota fiscal', 'número nota fiscal', 'nº da nota', 'nº nota fiscal', 'nº da nota fiscal', 'nº da nf-e', 'nº da nf',
    'número da nf', 'número nf', 'nº nf', 'nº nf-e', 'número da nf-e', 'número nf-e', 'nº do documento', 'número do documento', 'nro nota', 'nro nf',
  ],
  data: [
    'dt.escritur.', 'dt.escritur', 'data escrituração', 'data escrituracao',
    'data entrada', 'dt.entrada', 'dt entrada', 'data de entrada',
    'data entrada/saída', 'data entrada/saida', 'dt. entrada/saída', 'dt entrada/saida',
    'data movimento', 'data mov.', 'data mov', 'dt. movimento', 'dt movimento',
    'data da entrada', 'data de lancamento', 'data lancamento', 'dt. lancamento', 'data',
    'data de escrituração', 'dt escrituração', 'dt de entrada', 'dt entr', 'dt ent',
    'data entrada/escrituração', 'data de entrada/escrituração', 'data de entrada/saída', 'dt e/s', 'dt ent/sai',
  ],
  serie: ['série', 'serie', 'ser'],
  cnpj: [
    'terceiro', 'cnpj do emitente', 'cnpj do fornecedor', 'cnpj fornecedor', 'cnpj/cpf fornecedor', 'cnpj emitente', 'cnpj/cpf', 'cpf/cnpj',
    'cnpj', 'cpf', 'emitente', 'fornecedor', 'cnpj/cpf do emitente',
  ],
  chave: [
    'chave da nota fiscal eletrônica', 'chave da nota fiscal eletronica',
    'chave da nfe', 'chave de acesso da nf-e', 'chave de acesso nf-e', 'chave nfe', 'chave de acesso', 'chave eletronica', 'chave eletrônica',
    'chave de acesso nfe', 'chave nfe / cte', 'chave',
  ],
  cfop: ['cfop', 'c.f.o.p.', 'cód. fiscal', 'cod. fiscal', 'código fiscal', 'natureza da operação', 'natureza'],
};

function headerToken(value: string): string {
  return cleanCellText(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]/g, '');
}

const headerFields = new Map<string, EntryField>();
for (const field of Object.keys(aliases) as EntryField[]) {
  for (const alias of aliases[field]) headerFields.set(headerToken(alias), field);
}

export function suggestEntryColumns(values: Map<string, string>): EntryColumns {
  const columns: EntryColumns = {};
  for (const [column, value] of values) {
    const token = headerToken(value);
    const field = headerFields.get(token) ?? (token.includes('cfop') ? 'cfop' : undefined);
    if (!field) continue;
    // Títulos explícitos devem prevalecer sobre "Data" e nomes de fornecedores.
    const previous = headerToken(values.get(columns[field] ?? '') ?? '');
    if (!columns[field]
      || (field === 'data' && previous === 'data')
      || (field === 'cnpj' && !previous.includes('cnpj') && token.includes('cnpj'))) {
      columns[field] = column;
    }
  }
  return columns;
}

function delimitedSheet(text: string): EntrySheetData {
  const lines = text.split(/\r?\n/);
  const sample = lines.filter((line) => line.trim()).slice(0, 100);
  const delimiter = ['\t', ';', ','].find((sep) => sample.some((line) => line.includes(sep))) ?? '\t';
  const rows: EntrySheetData['rows'] = new Map();
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    const values = new Map<string, string>();
    line.split(delimiter).forEach((value, index) => {
      let column = '';
      for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
        column = String.fromCharCode(65 + (n - 1) % 26) + column;
      }
      values.set(column, cleanCellText(value));
    });
    rows.set(i + 1, values);
  });
  return { name: 'Planilha', rows };
}

export function mappedEntryRecords(sheet: EntrySheetData, mapping: EntryMapping): EntrySheetRecord[] {
  const { row, columns } = mapping;
  const header = sheet.rows.get(row);
  const selected = Object.values(columns).filter(Boolean);
  if (mapping.sheet !== sheet.name || !header || !columns.numero || !columns.data
    || selected.some((col) => !header.has(col)) || new Set(selected).size !== selected.length) {
    throw new Error('Escolha colunas distintas para o número da nota, a data de entrada e os demais campos.');
  }
  const records: EntrySheetRecord[] = [];
  for (const [index, values] of sheet.rows) {
    if (index <= row) continue;
    const get = (field: EntryField) => cleanCellText(values.get(columns[field] ?? ''));
    const numeroNormalizado = normalizeNumber(get('numero'));
    if (!numeroNormalizado) continue;
    const raw = get('data');
    const serial = Number(raw);
    const dataEntrada = parseDateString(raw) ?? (serial >= 1 && serial < 2958466 ? excelSerialToIso(Math.floor(serial) + (sheet.dateOffset ?? 0)) : null);
    records.push({
      numeroNormalizado,
      serieNormalizada: normalizeSeries(get('serie')),
      cnpjEmitenteNormalizado: digits(get('cnpj')),
      chaveAcessoNormalizada: digits(get('chave')),
      dataEntrada,
      cfopNormalizado: normalizeCfop(get('cfop')),
    });
  }
  return records;
}

export async function parseEntrySheet(buffer: ArrayBuffer, mapping?: EntryMapping): Promise<EntrySheetRecord[]> {
  const bytes = new Uint8Array(buffer);
  const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  const isBiff8 = bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;

  if (isBiff8) {
    throw new Error(
      'A planilha contábil está no formato binário legado do Excel (.xls BIFF8). ' +
      'Por favor, abra-a no Excel e salve como Pasta de Trabalho do Excel (.xlsx), ou exporte em formato de texto (.tsv / .txt).'
    );
  }

  const entries = isZip ? await readZip(buffer) : null;
  const sheets = entries ? workbookSheets(entries) : [{ name: 'Planilha', path: '' }];
  const dateOffset = entries ? excelDateOffset(entries) : 0;
  const candidates: EntrySheetData[] = [];
  for (const sheet of sheets) {
    if (mapping && sheet.name !== mapping.sheet) continue;
    let data: EntrySheetData;
    try {
      data = entries ? { name: sheet.name, dateOffset, rows: rowsFromWorksheet(entries, sheet.path) }
        : delimitedSheet(decodeUtf8OrWindows1252(bytes));
    } catch (error) {
      if (mapping) throw error;
      continue;
    }
    if (mapping) return mappedEntryRecords(data, mapping);
    if (!data.rows.size) continue;
    candidates.push(data);
    let count = 0;
    for (const [row, values] of data.rows) {
      if (![...values.values()].some((value) => value.trim())) continue;
      if (++count > 100) break;
      const columns = suggestEntryColumns(values);
      if (columns.numero && columns.data) {
        return mappedEntryRecords(data, { sheet: data.name, row, columns });
      }
    }
  }
  if (!candidates.length) throw new Error('A planilha auxiliar não contém abas legíveis com dados.');
  throw new EntryMappingRequired(candidates);
}

export function worksheetForTemplate(
  entries: Map<string, Uint8Array>,
  mapping: LocalTemplateDescriptor['mapeamento_campos'],
  competencia: { month: number; year: number },
): SheetDescriptor {
  const sheets = workbookSheets(entries);
  if (sheets.length === 0) throw new Error('O template não contém abas.');

  if (mapping.sheet_name && mapping.sheet_name.toLowerCase() !== 'auto') {
    const selected = sheets.find((sheet) => sheet.name.trim().toUpperCase() === mapping.sheet_name?.trim().toUpperCase());
    if (!selected) throw new Error(`A aba "${mapping.sheet_name}" declarada no mapeamento não existe no template.`);
    return selected;
  }

  const monthNames = [
    'JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO',
    'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO',
  ];
  const candidates = [
    monthNames[competencia.month - 1],
    `${String(competencia.month).padStart(2, '0')}-${competencia.year}`,
    `${String(competencia.month).padStart(2, '0')}/${competencia.year}`,
    `${String(competencia.month).padStart(2, '0')}_${competencia.year}`,
    `${String(competencia.month).padStart(2, '0')}-${competencia.year} FCP`,
    String(competencia.month),
    String(competencia.month).padStart(2, '0'),
  ].map((value) => value.toUpperCase());

  // Prioriza abas visíveis do template; se todas forem ocultas, usa o conjunto total como último recurso
  const visibleSheets = sheets.filter((sheet) => !sheet.hidden);
  const candidatePool = visibleSheets.length > 0 ? visibleSheets : sheets;

  const matched =
    candidatePool.find((sheet) => candidates.includes(sheet.name.trim().toUpperCase()))
    ?? candidatePool.find((sheet) => sheet.name.trim().toUpperCase().startsWith(`${String(competencia.month).padStart(2, '0')}-${competencia.year}`));

  if (matched) return matched;

  // Se nenhuma corresponder ao mês/ano, seleciona a aba ativa no Excel (se visível)
  const activeSheet = candidatePool.find((sheet) => sheet.active);
  if (activeSheet) return activeSheet;

  return candidatePool[0] ?? sheets[0];
}

const SINGLE_PERIOD_SHEET_TYPES = new Set<LocalTemplateDescriptor['tipo']>([
  'antecipacao_parcial',
  'antecipacao_parcial_antecipado',
  'antecipacao_parcial_simples',
  'antecipacao_parcial_antecipado_simples',
  'antecipacao_tributaria',
  'antecipacao_tributaria_antecipado',
  'difal',
  'difal_antecipado',
  'controle_imposto_pago_entrada',
]);

function keepOnlyPeriodSheetsVisible(
  entries: Map<string, Uint8Array>,
  visibleSheetNames: string[],
  activeSheetName: string,
): void {
  const workbookRaw = entries.get('xl/workbook.xml');
  if (!workbookRaw) throw new Error('XLSX inválido: workbook.xml ausente.');

  const workbook = parseXml(workbookRaw, 'workbook.xml');
  const sheets = Array.from(workbook.getElementsByTagNameNS(XML_NS, 'sheet'));
  const visibleSet = new Set(visibleSheetNames);
  const activeIndex = sheets.findIndex((sheet) => (sheet.getAttribute('name') ?? '') === activeSheetName);
  if (activeIndex < 0) throw new Error(`A aba selecionada "${activeSheetName}" não existe no workbook.`);

  for (const sheet of sheets) {
    const name = sheet.getAttribute('name') ?? '';
    if (visibleSet.has(name)) {
      sheet.removeAttribute('state');
    } else if (sheet.getAttribute('state') !== 'veryHidden') {
      sheet.setAttribute('state', 'hidden');
    }
  }

  for (const view of Array.from(workbook.getElementsByTagNameNS(XML_NS, 'workbookView'))) {
    view.setAttribute('activeTab', String(activeIndex));
    view.setAttribute('firstSheet', String(activeIndex));
  }

  entries.set('xl/workbook.xml', serializeXml(workbook));
}

function createXmlElement(doc: XMLDocument, fallbackNs: string, tagName: string): Element {
  const ns = doc.documentElement.namespaceURI || fallbackNs;
  return doc.createElementNS(ns, tagName);
}

function setRelationId(element: Element, rid: string): void {
  if (typeof element.setAttributeNS === 'function') {
    element.setAttributeNS(REL_NS, 'r:id', rid);
  } else {
    element.setAttribute('r:id', rid);
  }
}

function shouldRenameToCompetence(title: string): boolean {
  const stripped = title.trim();
  return (
    /^\d{2}[-_./]\d{4}/.test(stripped) ||
    /^\d{1,2}$/.test(stripped) ||
    ['sheet1', 'planilha1', 'sheet'].includes(stripped.toLowerCase())
  );
}

function formatFcpFallbackTitle(originalTitle: string): string {
  return originalTitle.length > 27 ? `${originalTitle.slice(0, 27)} FCP` : `${originalTitle} FCP`;
}

function uniqueHiddenBackupName(usedLower: Set<string>, originalName: string): string {
  for (let i = 1; i < 1000; i += 1) {
    const suffix = i === 1 ? ' (orig)' : ` (${i})`;
    const candidate = `${originalName.slice(0, Math.max(0, 31 - suffix.length))}${suffix}`;
    if (!usedLower.has(candidate.toLowerCase())) {
      usedLower.add(candidate.toLowerCase());
      return candidate;
    }
  }
  return `orig_${Date.now()}`.slice(0, 31);
}

function nextWorksheetFileName(entries: Map<string, Uint8Array>): string {
  let maxIndex = 0;
  for (const key of entries.keys()) {
    const match = key.match(/^xl\/worksheets\/sheet(\d+)\.xml$/i);
    if (match) {
      maxIndex = Math.max(maxIndex, Number.parseInt(match[1], 10));
    }
  }
  let candidate = maxIndex + 1;
  while (entries.has(`xl/worksheets/sheet${candidate}.xml`)) {
    candidate += 1;
  }
  return `sheet${candidate}.xml`;
}

function registerWorkbookRelationship(entries: Map<string, Uint8Array>, target: string, type: string): string {
  const relsPath = 'xl/_rels/workbook.xml.rels';
  const relsRaw = entries.get(relsPath);
  if (!relsRaw) throw new Error('XLSX inválido: xl/_rels/workbook.xml.rels ausente.');

  const relsDoc = parseXml(relsRaw, 'workbook.xml.rels');
  const existingIds = new Set<string>();
  let maxRid = 0;
  for (const rel of Array.from(relsDoc.documentElement.children)) {
    const id = rel.getAttribute('Id') ?? '';
    if (id && rel.getAttribute('Type') === type && rel.getAttribute('Target') === target) return id;
    if (id) existingIds.add(id);
    const match = id.match(/^rId(\d+)$/);
    if (match) maxRid = Math.max(maxRid, Number.parseInt(match[1], 10));
  }

  let nextRidNum = maxRid + 1;
  while (existingIds.has(`rId${nextRidNum}`)) nextRidNum += 1;
  const nextRid = `rId${nextRidNum}`;

  const relEl = createXmlElement(relsDoc, PKG_REL_NS, 'Relationship');
  relEl.setAttribute('Id', nextRid);
  relEl.setAttribute('Type', type);
  relEl.setAttribute('Target', target);
  relsDoc.documentElement.appendChild(relEl);
  entries.set(relsPath, serializeXml(relsDoc));
  return nextRid;
}

function registerPartContentType(entries: Map<string, Uint8Array>, sheetPath: string, contentType: string): void {
  const contentTypesRaw = entries.get('[Content_Types].xml');
  if (!contentTypesRaw) return;
  const doc = parseXml(contentTypesRaw, '[Content_Types].xml');
  const partName = `/${sheetPath}`;
  const alreadyExists = Array.from(doc.documentElement.children).some(
    (child) => child.localName === 'Override' && child.getAttribute('PartName') === partName,
  );
  if (alreadyExists) return;

  const overrideEl = createXmlElement(doc, CONTENT_TYPES_NS, 'Override');
  overrideEl.setAttribute('PartName', partName);
  overrideEl.setAttribute('ContentType', contentType);
  doc.documentElement.appendChild(overrideEl);
  entries.set('[Content_Types].xml', serializeXml(doc));
}

function isTotalsRow(row: Element, sharedStrings: string[]): boolean {
  for (const cell of Array.from(row.getElementsByTagNameNS(XML_NS, 'c'))) {
    const formula = (cell.getElementsByTagNameNS(XML_NS, 'f')[0]?.textContent ?? '').trim().toUpperCase();
    if (formula && (formula.includes('SUM(') || formula.includes('SOMA(') || formula.includes('SUBTOTAL('))) {
      return true;
    }
    const text = getCellValue(cell, sharedStrings).trim().toUpperCase();
    if (TOTAL_ROW_LABELS.has(text)) return true;
    if (text.startsWith('=') && (text.includes('SUM(') || text.includes('SOMA(') || text.includes('SUBTOTAL('))) {
      return true;
    }
  }
  return false;
}

function clearResidualRows(
  sheetData: Element,
  startCleanupRow: number,
  clearableColumns: Set<string>,
  sharedStrings: string[],
): void {
  if (clearableColumns.size === 0) return;
  const residualRows = Array.from(sheetData.getElementsByTagNameNS(XML_NS, 'row'))
    .map((row) => ({ row, rowIndex: Number.parseInt(row.getAttribute('r') ?? '', 10) }))
    .filter((entry) => Number.isFinite(entry.rowIndex) && entry.rowIndex >= startCleanupRow)
    .sort((a, b) => a.rowIndex - b.rowIndex);

  for (const { row } of residualRows) {
    if (isTotalsRow(row, sharedStrings)) break;
    for (const cell of Array.from(row.getElementsByTagNameNS(XML_NS, 'c'))) {
      const col = columnLetters(cell.getAttribute('r') ?? '');
      if (!col || !clearableColumns.has(col)) continue;
      if (cell.getElementsByTagNameNS(XML_NS, 'f')[0]) continue;
      clearCellValue(cell);
      cell.removeAttribute('t');
    }
  }
}

// Excel's built-in short date format (14) depends on the viewer's locale.
export function createBrazilianDateFormatter(entries: Map<string, Uint8Array>): (cell: Element) => void {
  const raw = entries.get('xl/styles.xml');
  // Estilos são opcionais no XLSX. Crie e registre a parte se estiver ausente.
  const doc = parseXml(raw ?? encode(`<styleSheet xmlns="${XML_NS}"><fonts count="1"><font/></fonts>
    <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
    <borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0"/></cellStyleXfs>
    <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`), 'styles.xml');
  const root = doc.documentElement;
  let cellXfs = doc.getElementsByTagNameNS(XML_NS, 'cellXfs')[0];
  if (!cellXfs) {
    cellXfs = createSpreadsheetElement(doc, 'cellXfs');
    const next = Array.from(root.children).find((el) =>
      ['cellStyles', 'dxfs', 'tableStyles', 'colors', 'extLst'].includes(el.localName));
    if (next) root.insertBefore(cellXfs, next);
    else root.appendChild(cellXfs);
  }
  const defaultOnly = !cellXfs.children.length;
  if (defaultOnly) {
    const base = createSpreadsheetElement(doc, 'xf');
    base.setAttribute('numFmtId', '0');
    cellXfs.appendChild(base);
    cellXfs.setAttribute('count', '1');
  }
  if (!raw) {
    registerWorkbookRelationship(entries, 'styles.xml', REL_NS + '/styles');
    registerPartContentType(entries, 'xl/styles.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml');
    entries.set('xl/styles.xml', serializeXml(doc));
  }
  let numFmts = doc.getElementsByTagNameNS(XML_NS, 'numFmts')[0];
  if (!numFmts) {
    numFmts = createSpreadsheetElement(doc, 'numFmts');
    root.insertBefore(numFmts, root.children[0] ?? null);
  }
  const formats = Array.from(numFmts.getElementsByTagNameNS(XML_NS, 'numFmt'));
  // Barras literais mesmo quando o computador usa outro separador de data.
  const code = 'dd\\/mm\\/yyyy';
  let formatId = formats.find((fmt) => fmt.getAttribute('formatCode') === code
    && Number(fmt.getAttribute('numFmtId')) >= 164)?.getAttribute('numFmtId');
  if (!formatId) {
    const occupied = new Set(formats.map((fmt) => Number(fmt.getAttribute('numFmtId'))));
    for (const xf of Array.from(doc.getElementsByTagNameNS(XML_NS, 'xf'))) {
      occupied.add(Number(xf.getAttribute('numFmtId')));
    }
    let id = 164;
    while (occupied.has(id)) id++;
    formatId = String(id);
    const fmt = createSpreadsheetElement(doc, 'numFmt');
    fmt.setAttribute('numFmtId', formatId);
    fmt.setAttribute('formatCode', code);
    numFmts.appendChild(fmt);
    numFmts.setAttribute('count', String(formats.length + 1));
  }
  const originalStyles = Array.from(cellXfs.getElementsByTagNameNS(XML_NS, 'xf'));
  const cache = new Map<string, string>();
  return (cell: Element) => {
    const originalId = defaultOnly ? '0' : cell.getAttribute('s') ?? '0';
    let styleId = cache.get(originalId);
    if (styleId === undefined) {
      const source = originalStyles[Number(originalId)];
      if (!source) throw new Error('Estilo de célula de data inválido no template.');
      if (source.getAttribute('numFmtId') === formatId && source.getAttribute('applyNumberFormat') === '1') {
        styleId = originalId;
      } else {
        // Clone the full style: never change shared styles, borders, alignment or protection.
        const xf = source.cloneNode(true) as Element;
        xf.setAttribute('numFmtId', formatId);
        xf.setAttribute('applyNumberFormat', '1');
        styleId = String(cellXfs.children.length);
        cellXfs.appendChild(xf);
        cellXfs.setAttribute('count', String(cellXfs.children.length));
      }
      cache.set(originalId, styleId);
      entries.set('xl/styles.xml', serializeXml(doc));
    }
    cell.setAttribute('s', styleId);
  };
}

export function writeFiscalDate(
  doc: XMLDocument, cell: Element, value: string | number | null,
  formatDate: (cell: Element) => void, dateOffset: number,
): void {
  if (cell.getElementsByTagNameNS(XML_NS, 'f')[0]) {
    formatDate(cell);
    return;
  }
  if (value == null || value === '') {
    clearCellValue(cell);
    cell.removeAttribute('t');
    formatDate(cell);
    return;
  }
  const serial = typeof value === 'number' ? Math.floor(value) : isoToExcelSerial(value) - dateOffset;
  if (!Number.isFinite(serial)) throw new Error('Data inválida na planilha.');
  clearCellValue(cell);
  cell.setAttribute('t', 'n');
  const v = createSpreadsheetElement(doc, 'v');
  v.textContent = String(serial);
  cell.appendChild(v);
  formatDate(cell);
}

function dueDateColumn(
  doc: XMLDocument, sharedStrings: string[], startRow: number, mapping: Record<string, string>,
): string | undefined {
  const header = Array.from(doc.getElementsByTagNameNS(XML_NS, 'row'))
    .find(row => Number(row.getAttribute('r')) === startRow - 1);
  if (!header) return;
  const matches = Array.from(header.getElementsByTagNameNS(XML_NS, 'c'))
    .filter(cell => /^(?:(?:data|dt)(?:de)?)?venc(?:to|imento)?(?:do)?(?:dae)?$/.test(
      headerToken(getCellValue(cell, sharedStrings)),
    ));
  if (matches.length !== 1) return;
  const column = columnLetters(matches[0].getAttribute('r') ?? '');
  if (column && !Object.values(mapping).some(value => value.toUpperCase() === column)) return column;
}

function invoiceDueDate(row: LocalOutputRow): string | null {
  // O gerador também recebe linhas de frete (CT-e), sem vencimento de NF-e.
  const model = row.chave_acesso?.slice(20, 22);
  if (!row.numero_nota || model === '57' || model === '67' || /^CT-e\s/i.test(row.descricao ?? '')) return null;
  const issued = parseDateString(row.data_emissao ?? '');
  if (!issued) return null;
  const [year, month] = issued.split('-').map(Number);
  // Em Date.UTC o mês começa em zero. O mês da emissão em base 1 aponta para o seguinte.
  return new Date(Date.UTC(year, month, 25)).toISOString().slice(0, 10);
}

// Atualiza o resultado armazenado das fórmulas conhecidas do RP-158.
// O Excel continua recalculando as fórmulas se o usuário alterar os valores.
function refreshRp158Results(
  doc: XMLDocument, sharedStrings: string[], rows: LocalOutputRow[], start: number,
): void {
  const cells = new Map(Array.from(doc.getElementsByTagNameNS(XML_NS, 'c'))
    .map(cell => [cell.getAttribute('r') ?? '', cell]));
  const formula = (ref: string) => cells.get(ref)?.getElementsByTagNameNS(XML_NS, 'f')[0];
  const normalized = (value: string) => value.replace(/[\s$]/g, '').toUpperCase();
  const matches = (ref: string, expression: string) =>
    normalized(formula(ref)?.textContent ?? '') === normalized(expression);
  function cache(ref: string, value: number) {
    const cell = cells.get(ref);
    if (!cell || !formula(ref) || !Number.isFinite(value)) return;
    let result = cell.getElementsByTagNameNS(XML_NS, 'v')[0];
    if (!result) {
      result = createSpreadsheetElement(doc, 'v');
      cell.appendChild(result);
    }
    cell.setAttribute('t', 'n');
    result.textContent = String(value);
  }
  function raw(ref: string) {
    const cell = cells.get(ref);
    return cell ? getCellValue(cell, sharedStrings) : '';
  }
  function expressions(n: number): Record<string, string> {
    const e = 'E' + n, f = 'F' + n, g = 'G' + n, h = 'H' + n;
    const i = 'I' + n, j = 'J' + n, k = 'K' + n, l = 'L' + n, m = 'M' + n;
    return {
      H: `IF(${g}="",0,(IF(${g}="N",((${e}+${f})-(${e}*${j}%))/(1-(${i}/100)),IF(${g}="S",((${e}+${f})/(1-(${i}/100))),IF(${g}>0,((${e}+${f})-(${e}*${g}))/(1-(${i}/100)))))))`,
      K: `${h}*${i}%`,
      L: `${e}*${j}%`,
      M: `IF(${g}="",0,IF(${g}="S",${h}*((${i}-${j})%),IF(${g}="N",${k}-${l},IF(${g}>0,${h}*((${i}-${j})%)))))`,
      O: `${m}-N${n}`,
    };
  }
  // O Excel salva H/K/L/M/O como fórmulas compartilhadas. Expandir somente
  // grupos verticais reconhecidos integralmente, para permitir a edição de uma linha.
  const groups = new Map<string, string[]>();
  for (const [ref] of cells) {
    const node = formula(ref);
    const si = node?.getAttribute('si');
    if (node?.getAttribute('t') === 'shared' && si != null) {
      const members = groups.get(si) ?? [];
      members.push(ref);
      groups.set(si, members);
    }
  }
  for (const members of groups.values()) {
    const anchor = members.find(ref => formula(ref)?.getAttribute('ref'));
    if (!anchor) continue;
    const col = columnLetters(anchor), first = Number(anchor.slice(col.length));
    const expected = expressions(first)[col];
    const bounds = formula(anchor)?.getAttribute('ref')?.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
    if (!expected || first < start || !bounds || bounds[1] !== col || bounds[3] !== col
      || Number(bounds[2]) !== first || !matches(anchor, expected)
      || members.length !== Number(bounds[4]) - first + 1
      || members.some(ref => columnLetters(ref) !== col || Number(ref.slice(col.length)) < first
        || Number(ref.slice(col.length)) > Number(bounds[4]))) continue;
    for (const ref of members) {
      const node = formula(ref)!;
      node.textContent = expressions(Number(ref.slice(col.length)))[col];
      for (const attr of ['t', 'si', 'ref']) node.removeAttribute(attr);
    }
  }
  const results = new Map<number, Record<string, number>>();
  for (const [index, row] of rows.entries()) {
    const n = start + index;
    const e = 'E' + n, f = 'F' + n, g = 'G' + n, h = 'H' + n;
    const i = 'I' + n, j = 'J' + n, k = 'K' + n, l = 'L' + n, m = 'M' + n;
    const paid = 'N' + n, diff = 'O' + n;
    const { H: baseFormula, M: dueFormula } = expressions(n);
    // Não tocar em layouts ou fórmulas diferentes, mesmo que usem as mesmas colunas.
    if (!matches(h, baseFormula) || !matches(k, `${h}*${i}%`)
      || !matches(l, `${e}*${j}%`) || !matches(m, dueFormula) || !matches(diff, `${m}-${paid}`)) {
      if (row.difal_ipi_na_base_icms) throw new Error('Modelo RP-158 sem fórmula compatível para o crédito com IPI.');
      continue;
    }
    const flag = raw(g).trim().toUpperCase();
    const contabil = Number(raw(e)), ipi = Number(raw(f));
    const destino = Number(raw(i)) / 100, origem = Number(raw(j)) / 100;
    const valorPago = Number(raw(paid));
    const incluiIpi = row.difal_ipi_na_base_icms === true && flag === 'N';
    const baseCredito = incluiIpi ? contabil + ipi : contabil;
    if (incluiIpi) {
      // Altera somente os dois precedentes de crédito desta linha; IPI continua em F.
      formula(h)!.textContent = baseFormula.replace(`${e}*${j}%`, `(${e}+${f})*${j}%`);
      formula(l)!.textContent = `(${e}+${f})*${j}%`;
    }
    const percentual = Number(flag);
    const base = flag === '' ? 0 : (contabil + ipi - (flag === 'N' ? baseCredito * origem
      : flag === 'S' ? 0 : contabil * percentual)) / (1 - destino);
    const debito = base * destino;
    const credito = baseCredito * origem;
    const devido = flag === '' ? 0 : flag === 'N' ? debito - credito : base * (destino - origem);
    const values = { E: contabil, F: ipi, H: base, K: debito, L: credito, M: devido, N: valorPago, O: devido - valorPago };
    for (const col of ['H', 'K', 'L', 'M', 'O'] as const) cache(col + n, values[col]);
    results.set(n, values);
  }
  // Só atualizar totalizadores se todas as linhas preenchidas forem reconhecidas.
  if (results.size !== rows.length) return;
  for (const [ref] of cells) {
    const total = normalized(formula(ref)?.textContent ?? '').match(/^SUM\(([EFHKLMNO])(\d+):\1(\d+)\)$/);
    if (!total || total[2] !== String(start) || Number(total[3]) < start + rows.length - 1
        || Number(ref.slice(1)) <= Number(total[3])) continue;
    cache(ref, Array.from(results.values()).reduce((sum, values) => sum + (values[total[1]] ?? 0), 0));
  }
}

function fillWorksheetDoc(params: {
  doc: XMLDocument;
  sharedStrings: string[];
  rows: LocalOutputRow[];
  headerCell: string;
  header: TemplateHeaderInfo;
  startRow: number;
  columnsMapping: Record<string, string>;
  percentageFormat: string;
  formatDate: (cell: Element) => void;
  dateOffset: number;
}): void {
  const { doc, sharedStrings, rows, headerCell, header, startRow, columnsMapping, percentageFormat, formatDate } = params;
  const sheetData = doc.getElementsByTagNameNS(XML_NS, 'sheetData')[0];
  if (!sheetData) throw new Error('Template sem área de dados.');

  const dueColumn = dueDateColumn(doc, sharedStrings, startRow, columnsMapping);
  const headerRowIndex = Number.parseInt(headerCell.replace(/^[A-Z]+/i, ''), 10);
  const headerRow = ensureRow(doc, sheetData, headerRowIndex);
  writeCell(doc, ensureCell(doc, headerRow, headerCell.toUpperCase()), 'header', headerText(header), 'decimal');

  rows.forEach((source, index) => {
    const rowIndex = startRow + index;
    const row = ensureRow(doc, sheetData, rowIndex);
    if (dueColumn) {
      const cell = ensureCell(doc, row, cellRef(dueColumn, rowIndex));
      writeFiscalDate(doc, cell, invoiceDueDate(source), formatDate, params.dateOffset);
    }
    const sourceRecord = { ...source } as unknown as Record<string, unknown>;
    if (columnsMapping.mva && columnsMapping.reducao && columnsMapping.red) {
      const reduction = source.reducao;
      const applied = typeof reduction === 'number' && Number.isFinite(reduction) && reduction > 0;
      sourceRecord.reducao = applied ? reduction : null;
      sourceRecord.red = applied ? 'S' : 'N';
    }
    const writtenColumns = new Set<string>();
    for (const [field, rawColumn] of Object.entries(columnsMapping)) {
      const column = rawColumn.toUpperCase();
      const value = sourceRecord[field] ?? (field === 'item_index' ? index + 1 : undefined);
      if (field === 'data_entrada' || field === 'data_emissao') {
        if (writtenColumns.has(column)) continue;
        const cell = ensureCell(doc, row, cellRef(column, rowIndex));
        const date = value == null ? null : typeof value === 'number' ? value : String(value);
        writeFiscalDate(doc, cell, date, formatDate, params.dateOffset);
        if (date != null && date !== '') writtenColumns.add(column);
        continue;
      }
      if (value == null) {
        if (field !== 'item_index' && !writtenColumns.has(column)) {
          const ref = cellRef(column, rowIndex);
          const existingCell = Array.from(row.getElementsByTagNameNS(XML_NS, 'c')).find(
            (candidate) => candidate.getAttribute('r') === ref,
          );
          if (existingCell && !existingCell.getElementsByTagNameNS(XML_NS, 'f')[0]) {
            clearCellValue(existingCell);
            existingCell.removeAttribute('t');
          }
        }
        continue;
      }
      const cell = ensureCell(doc, row, cellRef(column, rowIndex));
      writeCell(doc, cell, field, value, percentageFormat);
      writtenColumns.add(column);
    }
  });

  const clearableColumns = new Set(
    Object.entries(columnsMapping)
      .filter(([field]) => field !== 'item_index')
      .map(([, column]) => column.toUpperCase()),
  );
  if (dueColumn) clearableColumns.add(dueColumn);
  clearResidualRows(sheetData, startRow + rows.length, clearableColumns, sharedStrings);
}

export function createSpreadsheetElement(doc: XMLDocument, name: string): Element {
  return doc.createElementNS(XML_NS, name);
}

export function ensureRow(doc: XMLDocument, sheetData: Element, rowIndex: number): Element {
  const existing = Array.from(sheetData.getElementsByTagNameNS(XML_NS, 'row'))
    .find((row) => Number(row.getAttribute('r')) === rowIndex);
  if (existing) return existing;

  const row = createSpreadsheetElement(doc, 'row');
  row.setAttribute('r', String(rowIndex));
  const next = Array.from(sheetData.children).find((candidate) => Number(candidate.getAttribute('r')) > rowIndex);
  if (next) sheetData.insertBefore(row, next);
  else sheetData.appendChild(row);
  return row;
}

export function ensureCell(doc: XMLDocument, row: Element, ref: string): Element {
  const existing = Array.from(row.getElementsByTagNameNS(XML_NS, 'c')).find((cell) => cell.getAttribute('r') === ref);
  if (existing) return existing;

  const cell = createSpreadsheetElement(doc, 'c');
  cell.setAttribute('r', ref);
  const targetColumn = columnNumber(columnLetters(ref));
  const next = Array.from(row.getElementsByTagNameNS(XML_NS, 'c')).find(
    (candidate) => columnNumber(columnLetters(candidate.getAttribute('r') ?? '')) > targetColumn,
  );
  if (next) row.insertBefore(cell, next);
  else row.appendChild(cell);
  return cell;
}

export function clearCellValue(cell: Element): void {
  for (const childNode of Array.from(cell.children)) {
    if (['v', 'is', 'f'].includes(childNode.localName)) cell.removeChild(childNode);
  }
}

export function enableWorkbookAutoRecalc(entries: Map<string, Uint8Array>): void {
  const calcRaw = entries.get('xl/workbook.xml');
  if (!calcRaw) return;
  const workbook = parseXml(calcRaw, 'workbook.xml');
  let calcPr = workbook.getElementsByTagNameNS(XML_NS, 'calcPr')[0];
  if (!calcPr) {
    calcPr = createSpreadsheetElement(workbook, 'calcPr');
    workbook.documentElement.appendChild(calcPr);
  }
  calcPr.setAttribute('fullCalcOnLoad', '1');
  calcPr.setAttribute('forceFullCalc', '1');
  calcPr.setAttribute('calcMode', 'auto');
  entries.set('xl/workbook.xml', serializeXml(workbook));
}

function writeCell(doc: XMLDocument, cell: Element, field: string, value: unknown, percentageFormat: string): void {
  const formula = cell.getElementsByTagNameNS(XML_NS, 'f')[0];
  if (formula) {
    if (field === 'base_calculo') return;
    throw new Error(`O template contém fórmula em ${cell.getAttribute('r')} e ela não pode ser sobrescrita pelo campo ${field}.`);
  }

  clearCellValue(cell);
  if (value == null) return;

  const percentageFields = new Set(['a_dst', 'a_ori', 'mva', 'reducao']);
  let normalized = value;
  if (percentageFields.has(field) && percentageFormat === 'percent_number' && typeof normalized === 'number' && normalized <= 1) {
    // A.DST pode ter cinco ou mais casas percentuais (benefícios de BC reduzida).
    // Mantém a precisão da taxa sem alterar a formatação ou fórmulas do modelo.
    const scale = field === 'a_dst' ? 1000000 : 10000;
    normalized = Math.round((normalized * 100 + Number.EPSILON) * scale) / scale;
  }

  if (typeof normalized === 'number') {
    cell.setAttribute('t', 'n');
    const v = createSpreadsheetElement(doc, 'v');
    v.textContent = Number.isFinite(normalized) ? String(normalized) : '0';
    cell.appendChild(v);
    return;
  }

  cell.setAttribute('t', 'inlineStr');
  const is = createSpreadsheetElement(doc, 'is');
  const t = createSpreadsheetElement(doc, 't');
  t.setAttribute('xml:space', 'preserve');
  const raw = String(normalized);
  t.textContent = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  is.appendChild(t);
  cell.appendChild(is);
}

export interface TemplateHeaderInfo {
  razaoSocial: string;
  ie?: string | null;
  competencia: string;
  month: number;
  year: number;
}

function headerText(info: TemplateHeaderInfo): string {
  const ie = String(info.ie ?? '').trim();
  if (ie) {
    return `                  Empresa -${info.razaoSocial}                                       IE: ${ie}                             COMP.  ${info.competencia}`;
  }
  return `                  Empresa -${info.razaoSocial}                                                                    COMP.  ${info.competencia}`;
}

function updateWorkbookSheets(params: {
  entries: Map<string, Uint8Array>;
  originalMainName: string;
  mainSheetName: string;
  fcpSheetName: string | null;
  fcpRid: string | null;
  restrictVisibility: boolean;
}): void {
  const { entries, originalMainName, mainSheetName, fcpSheetName, fcpRid, restrictVisibility } = params;
  const workbookRaw = entries.get('xl/workbook.xml');
  if (!workbookRaw) throw new Error('XLSX inválido: workbook.xml ausente.');

  const workbook = parseXml(workbookRaw, 'workbook.xml');
  const sheetsEl = workbook.getElementsByTagNameNS(XML_NS, 'sheets')[0];
  const sheetElements = Array.from(workbook.getElementsByTagNameNS(XML_NS, 'sheet'));
  const mainSheetEl = sheetElements.find((sheet) => (sheet.getAttribute('name') ?? '') === originalMainName);
  if (!mainSheetEl) throw new Error(`A aba selecionada "${originalMainName}" não existe no workbook.`);

  // Evita colisao quando uma aba legada oculta ja usa o nome alvo (ex.: "12-2025 FCP").
  const reservedLower = new Set([mainSheetName.toLowerCase()]);
  if (fcpSheetName) reservedLower.add(fcpSheetName.toLowerCase());
  const usedLower = new Set(reservedLower);
  for (const sheet of sheetElements) {
    if (sheet === mainSheetEl) continue;
    const currentName = sheet.getAttribute('name') ?? '';
    if (currentName) usedLower.add(currentName.toLowerCase());
  }
  for (const sheet of sheetElements) {
    if (sheet === mainSheetEl) continue;
    const currentName = sheet.getAttribute('name') ?? '';
    if (reservedLower.has(currentName.toLowerCase())) {
      sheet.setAttribute('name', uniqueHiddenBackupName(usedLower, currentName));
    }
  }

  mainSheetEl.setAttribute('name', mainSheetName);

  if (fcpSheetName && fcpRid) {
    if (!sheetsEl) throw new Error('XLSX inválido: elemento <sheets> ausente em workbook.xml.');
    const maxSheetId = sheetElements.reduce(
      (max, sheet) => Math.max(max, Number.parseInt(sheet.getAttribute('sheetId') ?? '0', 10) || 0),
      0,
    );
    const fcpSheetEl = createSpreadsheetElement(workbook, 'sheet');
    fcpSheetEl.setAttribute('name', fcpSheetName);
    fcpSheetEl.setAttribute('sheetId', String(maxSheetId + 1));
    setRelationId(fcpSheetEl, fcpRid);
    sheetsEl.appendChild(fcpSheetEl);
  }

  entries.set('xl/workbook.xml', serializeXml(workbook));

  if (restrictVisibility) {
    keepOnlyPeriodSheetsVisible(
      entries,
      fcpSheetName ? [mainSheetName, fcpSheetName] : [mainSheetName],
      mainSheetName,
    );
  }
}

/** Só completa o cadastro ausente nos modelos RP-158 que comprovam a função de G. */
export function inferRp158SimplesColumn(
  tipo: string,
  columns: Record<string, string>,
  sheet: XMLDocument,
  strings: string[],
  start: number,
): boolean {
  if ((tipo !== 'difal' && tipo !== 'difal_antecipado') || columns.aliq_simples
    || Object.values(columns).some(column => column.trim().toUpperCase() === 'G')
    || columns.v_total !== 'E' || columns.ipi_despesas !== 'F'
    || columns.a_dst !== 'I' || columns.a_ori !== 'J') return false;

  const header = 'G' + (start - 1);
  const base = 'H' + start;
  let code = false;
  let title = false;
  let formula = false;
  for (const cell of Array.from(sheet.getElementsByTagNameNS(XML_NS, 'c'))) {
    const ref = cell.getAttribute('r') ?? '';
    if (ref === 'N1') code = /\bRP-158\b/i.test(getCellValue(cell, strings));
    if (ref === header) {
      const normalized = getCellValue(cell, strings).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      title = /^ALIQ\.?\s*SIMPLES$/i.test(normalized.trim());
    }
    if (ref === base) {
      const expression = (cell.getElementsByTagNameNS(XML_NS, 'f')[0]?.textContent ?? '')
        .replace(/[\s$]/g, '').toUpperCase();
      formula = expression.includes('G' + start + '="N"') && expression.includes('G' + start + '="S"');
    }
    if (/^G\d+$/.test(ref) && Number(ref.slice(1)) >= start
      && cell.getElementsByTagNameNS(XML_NS, 'f').length) return false;
  }
  return code && title && formula;
}

function removeRealSymbols(entries: Map<string, Uint8Array>): void {
  const raw = entries.get('xl/styles.xml');
  if (!raw) return;
  const doc = parseXml(raw, 'styles.xml');
  const formats = Array.from(doc.getElementsByTagNameNS(XML_NS, 'numFmt'));
  const styles = Array.from(doc.getElementsByTagNameNS(XML_NS, 'xf'));
  const used = new Set([...formats, ...styles].map(el => Number(el.getAttribute('numFmtId'))));
  // Built-in currency/accounting styles use the viewer's regional currency.
  const replacements = new Map([[5, 37], [6, 38], [7, 39], [8, 40], [42, 41], [44, 43]]);
  let changed = false;
  let next = 164;
  for (const fmt of formats) {
    const id = Number(fmt.getAttribute('numFmtId'));
    const code = fmt.getAttribute('formatCode') ?? '';
    const clean = code.replace(/(?:"R\$ *"|\[\$R\$(?:-[^\]]+)?\]|\\?R\\?\$)(?:\\ )?/g, '');
    replacements.delete(id);
    if (clean === code) continue;
    fmt.setAttribute('formatCode', clean);
    // Some templates redefine reserved ID 44. Excel may ignore that override.
    if (id < 164) {
      while (used.has(next)) next++;
      replacements.set(id, next);
      fmt.setAttribute('numFmtId', String(next++));
    }
    changed = true;
  }
  for (const style of styles) {
    const replacement = replacements.get(Number(style.getAttribute('numFmtId')));
    if (replacement === undefined) continue;
    style.setAttribute('numFmtId', String(replacement));
    changed = true;
  }
  if (changed) entries.set('xl/styles.xml', serializeXml(doc));
}

export async function fillTemplateLocally(
  templateBytes: ArrayBuffer,
  template: LocalTemplateDescriptor,
  rows: LocalOutputRow[],
  header: TemplateHeaderInfo,
  fcpRows?: LocalOutputRow[],
): Promise<ArrayBuffer> {
  const entries = await readZip(templateBytes);
  const selected = worksheetForTemplate(entries, template.mapeamento_campos, {
    month: header.month,
    year: header.year,
  });
  const raw = entries.get(selected.path);
  if (!raw) throw new Error(`Aba de template não encontrada: ${selected.name}.`);

  // Snapshot dos bytes originais antes de preencher a aba principal (domPolyfill nao tem cloneNode).
  const originalSheetBytes = raw.slice();
  const selectedFileName = selected.path.split('/').pop() ?? '';
  const selectedRelsPath = selectedFileName ? `xl/worksheets/_rels/${selectedFileName}.rels` : '';
  const originalRelsBytes = selectedRelsPath ? entries.get(selectedRelsPath)?.slice() : undefined;

  const headerCell = template.mapeamento_campos.header_cell
    || String(template.mapeamento_campos.extra_options?.header_cell ?? '')
    || 'A2';
  const startRow = template.mapeamento_campos.start_row || 4;
  const percentageFormat = template.mapeamento_campos.aliquota_format
    || String(template.mapeamento_campos.extra_options?.aliquota_format ?? 'decimal');

  const columnsMapping: Record<string, string> = { ...template.mapeamento_campos.columns };
  if (
    template.tipo === 'antecipacao_tributaria'
    || template.tipo === 'antecipacao_tributaria_antecipado'
  ) {
    if (!columnsMapping.reducao) columnsMapping.reducao = 'I';
    if (!columnsMapping.valor_pago) columnsMapping.valor_pago = 'S';
  }

  const sharedStrings = getSharedStrings(entries);
  const formatDate = createBrazilianDateFormatter(entries);
  const dateOffset = excelDateOffset(entries);
  const mainDoc = parseXml(originalSheetBytes, selected.path);
  // Some registered layouts omit RED. from the mapping. Only infer it from an
  // actual matching header, never overwrite an occupied or unrelated column.
  if ((template.tipo === 'antecipacao_tributaria' || template.tipo === 'antecipacao_tributaria_antecipado')
      && columnsMapping.reducao && !columnsMapping.red) {
    const used = new Set(Object.values(columnsMapping).map(c=>c.toUpperCase()));
    const headers = Array.from(mainDoc.getElementsByTagNameNS(XML_NS,'c')).filter(cell => {
      const ref = cell.getAttribute('r') ?? '';
      const match = /^([A-Z]+)(\d+)$/.exec(ref);
      return match && Number(match[2]) === startRow - 1 && !used.has(match[1])
        && /^RED\.?$/i.test(getCellValue(cell,sharedStrings).trim());
    });
    if (headers.length === 1) columnsMapping.red = headers[0].getAttribute('r')!.replace(/\d+$/,'');
  }
  if (inferRp158SimplesColumn(template.tipo, columnsMapping, mainDoc, sharedStrings, startRow)) {
    columnsMapping.aliq_simples = 'G';
  }
  // RP-158: E (valor contábil sem IPI), F (IPI); H é fórmula protegida.
  // Manter v_total bruto nos registros e adaptar somente a entrada desse layout.
  const rp158 = (template.tipo === 'difal' || template.tipo === 'difal_antecipado')
    && columnsMapping.v_total === 'E' && columnsMapping.ipi_despesas === 'F'
    && columnsMapping.aliq_simples === 'G' && columnsMapping.a_dst === 'I' && columnsMapping.a_ori === 'J';
  const exportRows = rp158 ? rows.map(row => ({ ...row, v_total: roundCurrency(row.v_total - (row.ipi_despesas ?? 0)) })) : rows;
  fillWorksheetDoc({
    doc: mainDoc,
    sharedStrings,
    rows: exportRows,
    headerCell,
    header,
    startRow,
    columnsMapping,
    percentageFormat,
    formatDate,
    dateOffset,
  });
  if (rp158) refreshRp158Results(mainDoc, sharedStrings, exportRows, startRow);
  entries.set(selected.path, serializeXml(mainDoc));

  const hasFcp = Boolean(fcpRows && fcpRows.length > 0);
  let fcpRid: string | null = null;
  if (hasFcp && fcpRows) {
    const fcpFileName = nextWorksheetFileName(entries);
    const fcpSheetPath = `xl/worksheets/${fcpFileName}`;
    const fcpDoc = parseXml(originalSheetBytes, fcpSheetPath);
    for (const view of Array.from(fcpDoc.getElementsByTagNameNS(XML_NS, 'sheetView'))) {
      view.removeAttribute('tabSelected');
    }
    fcpDoc.getElementsByTagNameNS(XML_NS, 'sheetPr')[0]?.removeAttribute('codeName');

    fillWorksheetDoc({
      doc: fcpDoc,
      sharedStrings,
      rows: fcpRows,
      headerCell,
      header,
      startRow,
      columnsMapping,
      percentageFormat,
      formatDate,
      dateOffset,
    });
    entries.set(fcpSheetPath, serializeXml(fcpDoc));

    if (originalRelsBytes) {
      entries.set(`xl/worksheets/_rels/${fcpFileName}.rels`, originalRelsBytes);
    }
    fcpRid = registerWorkbookRelationship(entries, `worksheets/${fcpFileName}`, WORKSHEET_REL_TYPE);
    registerPartContentType(entries, fcpSheetPath, WORKSHEET_CONTENT_TYPE);
  }

  const hasValidCompetence =
    Number.isInteger(header.month) && header.month >= 1 && header.month <= 12
    && Number.isInteger(header.year) && header.year > 0;
  const competenceTitle = hasValidCompetence
    ? `${String(header.month).padStart(2, '0')}-${header.year}`
    : null;
  const mainSheetName =
    competenceTitle && shouldRenameToCompetence(selected.name)
      ? competenceTitle
      : selected.name;
  const fcpSheetName = hasFcp
    ? (competenceTitle ? `${competenceTitle} FCP` : formatFcpFallbackTitle(selected.name))
    : null;

  updateWorkbookSheets({
    entries,
    originalMainName: selected.name,
    mainSheetName,
    fcpSheetName,
    fcpRid,
    restrictVisibility: SINGLE_PERIOD_SHEET_TYPES.has(template.tipo),
  });

  enableWorkbookAutoRecalc(entries);
  removeRealSymbols(entries);

  return writeZip(entries);
}
