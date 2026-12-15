import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  Check,
  Copy,
  FileArchive,
  FileCode,
  ArrowRight,
  FileWarning,
  Trash2,
  Truck,
  Upload,
} from 'lucide-react';
import { Modal } from './ui/Modal';
import { fiscalConfirm, fiscalWarning, fiscalBlue } from './ui/FiscalModalVisuals';
import { Button } from './ui/Button';
import { formatCurrency } from '../lib/formatters';
import { mergeCteAttachedFiles } from '../lib/cteAttachment';
import { useManagedTimeout } from '../hooks/useManagedTimeout';
import type { CteSemNfePendencia } from '../types/solicitacao';

const MAX_FILE_BYTES = 20 * 1024 * 1024;

function isXmlOrZip(file: File): boolean {
  const name = file.name.toLowerCase();
  return name.endsWith('.xml') || name.endsWith('.zip');
}

export interface ModalPendenciaCteNfeProps {
  isOpen: boolean;
  onClose: () => void;
  pendencias: CteSemNfePendencia[];
  onAttachFiles: (files: File[]) => void;
  onIgnorePending: () => void;
  isProcessing?: boolean;
  feedbackMessage?: string | null;
  onClearFeedback?: () => void;
}

export const ModalPendenciaCteNfe: React.FC<ModalPendenciaCteNfeProps> = ({
  isOpen,
  onClose,
  pendencias,
  onAttachFiles,
  onIgnorePending,
  isProcessing = false,
  feedbackMessage = null,
  onClearFeedback,
}) => {
  const [attachedFiles, setAttachedFiles] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [confirmIgnore, setConfirmIgnore] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyFeedbackTimeout = useManagedTimeout();

  useEffect(() => {
    if (!isOpen) {
      setAttachedFiles([]);
      setFileError(null);
      setDragOver(false);
      setExpanded({});
      setConfirmIgnore(false);
    }
  }, [isOpen, pendencias]);

  const addFiles = (incoming: File[]) => {
    if (isProcessing || incoming.length === 0) return;
    setConfirmIgnore(false);
    const valid = incoming.filter(
      (file) => isXmlOrZip(file) && file.size > 0 && file.size <= MAX_FILE_BYTES,
    );
    const { merged, added, duplicateCount } = mergeCteAttachedFiles(attachedFiles, valid);
    if (added.length > 0) {
      setAttachedFiles(merged);
      onClearFeedback?.();
    }
    if (valid.length < incoming.length) {
      setFileError('Use apenas arquivos .xml ou .zip não vazios (até 20 MB por arquivo).');
    } else if (added.length === 0 && duplicateCount > 0) {
      setFileError('O(s) arquivo(s) selecionado(s) já foi(ram) adicionado(s) à lista.');
    } else {
      setFileError(null);
    }
  };

  const handleCopyChave = async (chave: string) => {
    if (!chave) return;
    try {
      await navigator.clipboard.writeText(chave);
      setCopiedKey(chave);
      copyFeedbackTimeout.schedule(() => setCopiedKey(null), 2000);
    } catch {
      // O texto continua selecionável quando a Clipboard API estiver indisponível.
    }
  };

  const totalMissingNfes = pendencias.reduce((sum, item) => sum + item.nfes_faltantes.length, 0);

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => { if (!isProcessing) onClose(); }}
      title="Notas fiscais faltantes"
      subtitle="Anexe os XMLs necessários para calcular o frete."
      maxWidth="4xl" fiscalHeader={{icon:<Truck className="h-4 w-4"/>}} footer={<div className=" space-y-2">
          <p role="status" className="text-xs font-semibold text-slate-700">{isProcessing ? 'Conferindo documentos…' : attachedFiles.length ? attachedFiles.length+' arquivo(s) para conferir' : 'Anexe o XML ou ZIP para continuar, ou confirme a exclusão dos fretes pendentes.'}</p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button size="sm" type="button" variant="outline" className="border-amber-700 text-amber-900 hover:bg-amber-50" disabled={isProcessing} onClick={() => setConfirmIgnore(prev => !prev)}>Continuar sem os fretes pendentes</Button>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" type="button" variant="outline" disabled={isProcessing} onClick={onClose}>Cancelar</Button>
              <Button size="sm" type="button" variant="primary" className={fiscalConfirm} disabled={attachedFiles.length === 0 || isProcessing || confirmIgnore} isLoading={isProcessing}
                leftIcon={<ArrowRight className="h-4 w-4"/>} onClick={() => onAttachFiles(attachedFiles)}>Anexar e continuar</Button>
            </div>
          </div>
          {confirmIgnore && <div className="rounded-lg border border-amber-200 p-2 space-y-2">
            <p className="flex items-center gap-2 text-sm font-semibold"><AlertTriangle className="h-4 w-4 text-amber-600"/> Continuar sem os fretes pendentes?</p>
            <p className="text-xs text-slate-600">{pendencias.length === 1 ? 'O CT-e pendente ficará' : 'Os '+pendencias.length+' CT-es pendentes ficarão'} fora da apuração por falta das NF-es vinculadas.</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" size="sm" variant="outline" disabled={isProcessing} onClick={() => setConfirmIgnore(false)}>Voltar</Button>
              <Button type="button" size="sm" className={fiscalWarning} disabled={isProcessing} onClick={() => {setConfirmIgnore(false);onIgnorePending();}}>Continuar sem os fretes</Button>
            </div>
          </div>}
        </div>}
    >
      <div className="space-y-2 text-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <strong>{pendencias.length} frete(s) · {totalMissingNfes} vínculo(s) de NF-e faltante(s)</strong>
          <Button type="button" size="sm" disabled={isProcessing} onClick={()=>document.getElementById('cte-missing-nfe-input')?.click()}>Anexar XML ou ZIP</Button>
        </div>
        <div className="space-y-2">
          {pendencias.map(cte => {
            const key = cte.cte_chave_acesso || cte.cte_numero;
            const open = Boolean(expanded[key]);
            return <article key={key} className="rounded-xl border border-slate-300 bg-white p-2 space-y-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0"><Truck className="mt-0.5 h-5 w-5 shrink-0 text-slate-500"/>
                  <div className="min-w-0"><p className="text-sm font-bold text-blue-900">CT-e {cte.cte_numero}</p><p className="text-xs text-slate-600 break-words">{cte.nome_emitente || 'Transportadora'}</p></div>
                </div>
                <div className="text-right"><p className="text-xs text-slate-600">Valor do frete</p><p className="font-bold tabular-nums">{formatCurrency(cte.valor_total)}</p></div>
              </div>
              <div className="border-t border-slate-100 pt-3 space-y-2">
                <p className="text-xs text-slate-600">{cte.nfes_faltantes.length === 1 ? 'Nota fiscal necessária' : 'Notas fiscais necessárias'}</p>
                {cte.nfes_faltantes.map(nfe => <div key={nfe.chave_acesso} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/60 p-2">
                  <div className="flex items-center gap-2"><FileWarning className="h-4 w-4 text-amber-600 shrink-0"/><div><p className="text-sm font-semibold">NF-e {nfe.numero_nota || '—'}</p><p className="text-xs text-amber-800">XML não localizado</p></div></div>
                  <Button type="button" size="sm" variant="primary" className={fiscalBlue} onClick={() => void handleCopyChave(nfe.chave_acesso)} leftIcon={copiedKey === nfe.chave_acesso ? <Check className="h-4 w-4 text-emerald-600"/> : <Copy className="h-4 w-4"/>}>{copiedKey === nfe.chave_acesso ? 'Copiada' : 'Copiar chave'}</Button>
                </div>)}
              </div>
              <button type="button" aria-expanded={open} onClick={() => setExpanded(prev => ({...prev,[key]:!open}))} className="inline-flex items-center gap-1 rounded text-xs font-medium text-slate-600 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-blue-600"><ChevronDown className={'h-4 w-4 transition-transform '+(open?'rotate-180':'')}/> Detalhes dos documentos</button>
              {open && <div className="rounded-lg bg-slate-50 p-2 space-y-2 text-xs text-slate-600">
                <p>Série CT-e: {cte.cte_serie || '—'} · CNPJ: {cte.cnpj_emitente || '—'}</p>
                {cte.nfes_faltantes.map(nfe => <div key={nfe.chave_acesso}><p>NF-e {nfe.numero_nota || '—'} · Série {nfe.serie || '—'}</p><p className="break-all select-all font-mono">{nfe.chave_acesso}</p></div>)}
              </div>}
            </article>;
          })}
        </div>

        {/* Upload Complementar */}
        <div className="space-y-2.5">
          <p className="text-sm font-semibold">Anexar documentos</p>
          <input
            id="cte-missing-nfe-input"
            type="file"
            multiple
            disabled={isProcessing}
            accept=".xml,text/xml,.zip,application/zip,application/x-zip-compressed"
            onChange={(event) => {
              addFiles(Array.from(event.target.files ?? []));
              event.target.value = '';
            }}
            className="hidden"
          />
          <div
            role="button"
            tabIndex={isProcessing ? -1 : 0}
            aria-disabled={isProcessing}
            aria-label="Selecionar XMLs ou ZIP das NF-es originárias"
            onClick={() => { if (!isProcessing) document.getElementById('cte-missing-nfe-input')?.click(); }}
            onKeyDown={(e) => {
              if (!isProcessing && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                document.getElementById('cte-missing-nfe-input')?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (!isProcessing) setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              addFiles(Array.from(e.dataTransfer.files));
            }}
            className={`border-2 border-dashed rounded-xl p-2 text-center transition-all cursor-pointer ${
              dragOver
                ? 'border-blue-500 bg-blue-50/70'
                : 'border-blue-500 bg-blue-50 hover:border-blue-700 hover:bg-blue-100'
            }`}
          >
            <div className="flex flex-col items-center gap-1">
              <Upload className="w-5 h-5 text-blue-700 mb-1" />
              <p className="text-sm font-bold text-blue-900">Selecionar XML ou ZIP</p>
              <p className="text-xs text-slate-600">Ou arraste os arquivos para esta área · Até 20 MB por arquivo</p>
            </div>
          </div>

          {feedbackMessage && (
            <div
              role="status"
              className="text-xs font-medium text-amber-900 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>{feedbackMessage}</span>
            </div>
          )}

          {fileError && (
            <p role="alert" className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {fileError}
            </p>
          )}

          {attachedFiles.length > 0 && (
            <div className="max-h-32 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 bg-slate-50/40">
              {attachedFiles.map((file, idx) => {
                const isZip = file.name.toLowerCase().endsWith('.zip');
                return (
                  <div
                    key={`${file.name}-${file.size}-${file.lastModified}`}
                    className="px-3 py-2 flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-2 overflow-hidden">
                      {isZip ? (
                        <FileArchive className="w-4 h-4 text-amber-600 shrink-0" />
                      ) : (
                        <FileCode className="w-4 h-4 text-blue-600 shrink-0" />
                      )}
                      <span className="font-medium text-slate-800 truncate">{file.name}</span>
                    </div>
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => setAttachedFiles((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remover ${file.name}`}
                      className="text-slate-400 hover:text-rose-600 p-1 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <p className="text-xs text-slate-600">Notas de outra competência serão utilizadas somente para cálculo e rateio do frete.</p>

      </div>
    </Modal>
  );
};
