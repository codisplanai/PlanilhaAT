import { useState } from 'react';
import { FileSpreadsheet, TriangleAlert } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { fiscalConfirm, fiscalWarning } from '../../components/ui/FiscalModalVisuals';
import { DifalEntryReviewRequired } from '../../lib/localProcessing/processor';
import { RecipientReviewRequired } from '../../lib/localProcessing/preAnalysis';
import {
  mappedEntryRecords, suggestEntryColumns,
  type EntryField, type EntryMapping, type EntryMappingRequired, type EntrySheetData,
} from '../../lib/localProcessing/xlsx';

interface Props {
  review: EntryMappingRequired | RecipientReviewRequired | DifalEntryReviewRequired;
  company: string;
  cnpj: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (mapping?: EntryMapping, dates?: Record<string, string | null>) => void;
}

function documentLabel(value: string) {
  return value.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') || 'Não informado';
}

export function FiscalInputReview(props: Props) {
  const { review, company, cnpj, busy, onCancel, onConfirm } = props;
  if (review instanceof DifalEntryReviewRequired) return <DifalEntryReview {...props} review={review} />;
  if (!(review instanceof RecipientReviewRequired)) {
    return <EntryReview {...props} sheets={review.sheets} />;
  }
  return (
    <Modal isOpen onClose={onCancel} maxWidth="2xl" title="Destinatário diferente da empresa"
      subtitle={company + ' · ' + documentLabel(cnpj)} fiscalHeader={{ icon: <TriangleAlert /> }}
      footer={<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" disabled={busy} onClick={onCancel}>Voltar e corrigir arquivos</Button>
        {review.canContinue && <Button className={fiscalWarning} disabled={busy} onClick={() => onConfirm()}>
          Ignorar e continuar
        </Button>}
      </div>}>
      <p className="mb-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
        {review.canContinue
          ? 'Ao continuar, as notas abaixo ficarão fora da apuração e aparecerão no relatório de notas desconsideradas.'
          : 'Nenhuma nota de entrada corresponde ao CNPJ selecionado. Confira a empresa e os arquivos antes de tentar novamente.'}
      </p>
      <h4 className="mb-2 text-sm font-bold text-slate-900">Notas com divergência ({review.issues.length})</h4>
      <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
        {review.issues.map((issue) => (
          <li key={issue.id} className="p-3 text-sm text-slate-900">
            <div className="flex flex-wrap justify-between gap-1">
              <strong>NF-e {issue.number}{issue.series && ' · Série ' + issue.series}</strong>
              <span className="tabular-nums">{documentLabel(issue.recipient)}</span>
            </div>
            <p className="mt-1 break-all text-xs text-slate-600">{issue.filename}</p>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

const fields: [EntryField, string][] = [
  ['numero', 'Número da nota *'], ['data', 'Data de entrada ou escrituração *'],
  ['cnpj', 'CNPJ do emitente'], ['chave', 'Chave de acesso'], ['serie', 'Série'], ['cfop', 'CFOP'],
];
const control = 'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm font-normal text-slate-900 focus:ring-2 focus:ring-blue-600';

function initialRow(sheet: EntrySheetData) {
  let best = 0;
  let score = -1;
  let count = 0;
  for (const [row, values] of sheet.rows) {
    if (count++ >= 100) break;
    const points = Object.keys(suggestEntryColumns(values)).length * 100 + Math.min(values.size, 99);
    if (points > score) { best = row; score = points; }
  }
  return best;
}

function EntryReview({ sheets, busy, onCancel, onConfirm }: Props & { sheets: EntrySheetData[] }) {
  const [sheet, setSheet] = useState(sheets[0]);
  const [row, setRow] = useState(() => initialRow(sheet));
  const [columns, setColumns] = useState(() => suggestEntryColumns(sheet.rows.get(row) ?? new Map()));
  const [error, setError] = useState('');
  const header = sheet.rows.get(row);
  const changeHeader = (next: EntrySheetData, index: number) => {
    setSheet(next);
    setRow(index);
    setColumns(suggestEntryColumns(next.rows.get(index) ?? new Map()));
    setError('');
  };
  const confirm = () => {
    const mapping = { sheet: sheet.name, row, columns };
    try {
      const records = mappedEntryRecords(sheet, mapping);
      if (!records.some((record) => record.dataEntrada)) {
        setError('Nenhuma linha tem número e data válidos. Confira as colunas escolhidas.');
        return;
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Confira as colunas escolhidas.');
      return;
    }
    onConfirm(mapping);
  };
  const sample: Map<string, string>[] = [];
  for (const [index, values] of sheet.rows) {
    if (index > row && values.size) sample.push(values);
    if (sample.length === 3) break;
  }
  return (
    <Modal isOpen onClose={onCancel} maxWidth="2xl" title="Identifique as colunas da planilha"
      subtitle="Confira a aba e a linha dos títulos. As escolhas valem apenas para esta apuração."
      fiscalHeader={{ icon: <FileSpreadsheet /> }}
      footer={<div className="space-y-2">
        {error && <p role="alert" className="text-sm font-medium text-red-800">{error}</p>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" disabled={busy} onClick={onCancel}>Voltar e corrigir arquivos</Button>
          <Button className={fiscalConfirm} disabled={busy || !header || !columns.numero || !columns.data}
            onClick={confirm}>Usar colunas e continuar</Button>
        </div>
      </div>}>
      <div className="space-y-3 text-sm font-semibold text-slate-800">
        <div className="grid grid-cols-2 gap-3">
          <label>Aba<select className={control} value={sheet.name} onChange={(event) => {
            const next = sheets[event.target.selectedIndex];
            changeHeader(next, initialRow(next));
          }}>{sheets.map(({ name }) => <option key={name}>{name}</option>)}</select></label>
          <label>Linha do cabeçalho<input className={control} type="number" min={1} value={row || ''}
            onChange={(event) => changeHeader(sheet, Number(event.target.value))} /></label>
        </div>
        {!header && <p role="alert" className="text-red-800">Essa linha não contém títulos. Escolha outra linha.</p>}
        <p className="rounded-lg bg-blue-50 p-2 font-normal text-blue-950">
          Selecione os dois campos com *. Para cruzar os dados com os XMLs, indique também a chave de acesso ou o CNPJ do emitente.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {fields.map(([field, label]) => <label key={field} className="min-w-0">{label}
            <select className={control} value={columns[field] ?? ''} onChange={(event) => {
              setColumns({ ...columns, [field]: event.target.value });
              setError('');
            }}>
              <option value="">Selecionar coluna</option>
              {header && [...header].map(([col, title]) => (
                <option key={col} value={col}>{col} · {title || 'Sem título'}</option>
              ))}
            </select>
          </label>)}
        </div>
        {!columns.chave && !columns.cnpj && <p className="text-amber-900">
          Sem chave ou CNPJ, o sistema não vinculará datas apenas pelo número da nota.
        </p>}
        {columns.numero && columns.data && <div className="rounded-lg border border-slate-200 bg-white p-3">
          <h4 className="mb-1 font-bold">Prévia dos valores originais</h4>
          {sample.map((values, i) => <div className="grid grid-cols-2 gap-2 break-all font-normal" key={i}>
            <span>NF-e {values.get(columns.numero ?? '') || '—'}</span>
            <span>{values.get(columns.data ?? '') || '—'}</span>
          </div>)}
        </div>}
      </div>
    </Modal>
  );
}


function DifalEntryReview({ review, busy, onCancel, onConfirm }: Props & { review: DifalEntryReviewRequired }) {
  const [dates, setDates] = useState<Record<string, string>>({});
  const dateLabel = (value: string) => value.split('-').reverse().join('/');
  const invalid = review.notes.some(note => dates[note.key] && dates[note.key] < note.issued);
  return (
    <Modal isOpen onClose={onCancel} maxWidth="2xl" title="Confirme as datas de entrada"
      subtitle="NF-e sem registro de entrada na apuração" fiscalHeader={{ icon: <FileSpreadsheet /> }}
      footer={<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" disabled={busy} onClick={onCancel}>Voltar e corrigir arquivos</Button>
        <Button className={fiscalConfirm} disabled={busy || invalid} onClick={() =>
          onConfirm(undefined, Object.fromEntries(review.notes.map(note => [note.key, dates[note.key] || null])))}>
          Continuar apuração
        </Button>
      </div>}>
      <p className="mb-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950">
        Informe apenas as datas de entrada já confirmadas. Notas sem data permanecerão na planilha de DIFAL antecipado.
        As datas preenchidas valem somente para esta solicitação.
      </p>
      <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white max-h-96 overflow-auto">
        {review.notes.map(note => <li key={note.key} className="flex flex-wrap items-center justify-between gap-3 p-3">
          <div><strong>NF-e {note.number}</strong><p className="text-sm text-slate-600">Emissão {dateLabel(note.issued)}</p>
            <p className="text-xs text-slate-500">Chave final {note.key.slice(-12)}</p></div>
          <label className="text-sm font-medium text-slate-800">Data de entrada
            <input type="date" min={note.issued} value={dates[note.key] ?? ''}
              className="block rounded-md border border-slate-300 p-2 mt-1"
              onChange={event => setDates(previous => ({ ...previous, [note.key]: event.target.value }))} />
          </label>
        </li>)}
      </ul>
      {invalid && <p role="alert" className="mt-2 text-sm text-red-700">A data de entrada não pode ser anterior à emissão.</p>}
    </Modal>
  );
}
