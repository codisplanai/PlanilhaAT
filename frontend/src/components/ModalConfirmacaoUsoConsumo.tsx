import { useState } from 'react';
import { ArrowRight, ArrowRightCircle, CheckCircle2, ChevronDown, Circle, FileCheck, ListChecks } from 'lucide-react';
import { Modal } from './ui/Modal';
import { fiscalChoice, fiscalConfirm, FiscalProgress } from './ui/FiscalModalVisuals';
import { Button } from './ui/Button';
import { DanfeButton } from './DanfeButton';
import { formatCNPJ, formatCurrency } from '../lib/formatters';
import type { UsoConsumoPending } from '../types/localProcessing';

interface Props {
  notas: UsoConsumoPending[];
  xmlFiles?: File[];
  onClose: () => void;
  onConfirm: (decisions: Record<string, boolean>) => void;
  isProcessing: boolean;
}


export function ModalConfirmacaoUsoConsumo({ notas, xmlFiles, onClose, onConfirm, isProcessing }: Props) {
  const [decisions, setDecisions] = useState<Record<string, boolean>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const ready = notas.filter(note => typeof decisions[note.key] === 'boolean').length;
  const complete = ready === notas.length;
  const remaining = notas.length - ready;
  const eligibleToDifal = notas.reduce((sum, note) => sum + (decisions[note.key] === true ? note.quantidadeItens : 0), 0);
  const choose = (key: string, value: boolean) => setDecisions(prev => ({ ...prev, [key]: value }));
  const chooseAll = (value: boolean) => setDecisions(Object.fromEntries(notas.map(note => [note.key, value])));

  return <Modal isOpen onClose={() => { if (!isProcessing) onClose(); }} maxWidth="4xl" fiscalHeader={{icon:<ListChecks className="h-6 w-6"/>,progress:<FiscalProgress done={ready} total={notas.length}/>}} footer={<div className="border-t border-slate-200 pt-3 space-y-3">
        <p role="status" className="text-sm text-slate-600">{complete ? 'Todas as notas revisadas' : remaining + (remaining === 1 ? ' nota aguardando revisão' : ' notas aguardando revisão')}</p>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-slate-600">{eligibleToDifal} {eligibleToDifal === 1 ? 'item direcionado' : 'itens direcionados'} ao DIFAL</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={isProcessing} onClick={onClose}>Cancelar</Button>
            <Button type="button" variant="primary" className={fiscalConfirm} disabled={!complete || isProcessing} isLoading={isProcessing}
              leftIcon={<ArrowRight className="h-4 w-4"/>} onClick={() => onConfirm(decisions)}>Confirmar e continuar</Button>
          </div>
        </div>
      </div>} title="Confirmar uso e consumo"
    subtitle="Confirme a destinação dos itens identificados.">
    <div className="space-y-4 text-slate-800">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="font-medium">{notas.length} {notas.length === 1 ? 'nota para revisão' : 'notas para revisão'}</span>
          <span aria-live="polite" className="text-slate-500">{ready} de {notas.length} concluídas</span>
        </div>
        <progress aria-label="Progresso da revisão" className="block h-1.5 w-full accent-emerald-600" value={ready} max={notas.length || 1}/>
        {notas.length > 1 && <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="mr-auto text-xs text-slate-600">Aplicar a todas</span>
          <Button type="button" size="sm" variant="outline" disabled={isProcessing} onClick={() => chooseAll(true)}>Enviar ao DIFAL</Button>
          <Button type="button" size="sm" variant="outline" disabled={isProcessing} onClick={() => chooseAll(false)}>Manter originais</Button>
        </div>}
      </div>
      <div className="space-y-4">
        {notas.map(note => {
          const total = note.quantidadeItensNota ?? note.quantidadeItens;
          const other = Math.max(0, total - note.quantidadeItens);
          const toDifal = decisions[note.key] === true;
          const original = decisions[note.key] === false;
          const open = Boolean(expanded[note.key]);
          return <article key={note.key} className="rounded-xl border border-slate-300 bg-white p-4 sm:p-5 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-[160px] flex-1 space-y-1">
                <p className="text-sm font-semibold text-blue-800">NF-e {note.numeroNota}</p>
                <p className="text-lg sm:text-xl font-bold text-slate-900 break-words">{note.fornecedor || 'Fornecedor'}</p>
                <p className="text-xs text-slate-600">Total da NF-e: {formatCurrency(note.valorTotal)}</p>
              </div>
              <div className="shrink-0 rounded-lg bg-amber-50 border border-amber-200 p-3 text-right">
                <p className="text-xl font-bold text-slate-900 tabular-nums">{note.quantidadeItens}/{total}</p>
                <p className="text-xs text-slate-600">Itens elegíveis</p>
              </div>
            </div>
            <div className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
              <ListChecks className="mt-0.5 h-4 w-4 shrink-0 text-slate-500"/>
              <p>{other === 0 ? 'Todos os itens identificados para uso e consumo.' : note.quantidadeItens + (note.quantidadeItens === 1 ? ' item identificado pelas regras da empresa.' : ' itens identificados pelas regras da empresa.')}</p>
            </div>
            <div role="group" aria-label={'Destinação da NF-e ' + note.numeroNota} className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
              <button type="button" aria-pressed={toDifal} disabled={isProcessing} onClick={() => choose(note.key, true)} className={fiscalChoice('amber',toDifal)}>
                <span className="flex w-full items-center justify-between"><ArrowRightCircle className="h-6 w-6"/>{toDifal ? <CheckCircle2 className="h-6 w-6"/> : <Circle className="h-6 w-6 opacity-80"/>}</span>
                <span className="text-base font-bold">Enviar ao DIFAL</span>
                <span className="text-xs opacity-90">{note.quantidadeItens} {note.quantidadeItens === 1 ? 'item elegível' : 'itens elegíveis'}</span>
              </button>
              <button type="button" aria-pressed={original} disabled={isProcessing} onClick={() => choose(note.key, false)} className={fiscalChoice('neutral',original)}>
                <span className="flex w-full items-center justify-between"><FileCheck className="h-6 w-6"/>{original ? <CheckCircle2 className="h-6 w-6"/> : <Circle className="h-6 w-6 opacity-80"/>}</span>
                <span className="text-base font-bold">Manter original</span>
                <span className="text-xs opacity-90">Preservar regras fiscais</span>
              </button>
            </div>
            {other > 0 && <p className="text-xs text-slate-600">{other === 1 ? 'O outro item não será alterado.' : 'Os outros ' + other + ' itens não serão alterados.'}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" aria-expanded={open} onClick={() => setExpanded(prev => ({ ...prev, [note.key]: !open }))}
                className="inline-flex items-center gap-1 rounded text-xs font-medium text-slate-600 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-blue-600">
                <ChevronDown className={'h-4 w-4 transition-transform ' + (open ? 'rotate-180' : '')}/>
                {note.itens?.length ? (open ? 'Recolher produtos' : 'Ver ' + note.itens.length + (note.itens.length === 1 ? ' produto' : ' produtos')) : 'Detalhes da nota'}
              </button>
              <DanfeButton chaveAcesso={note.chaveAcesso} numeroNota={note.numeroNota} xmlFiles={xmlFiles}/>
            </div>
            {open && <div className="rounded-lg bg-slate-50 p-3 space-y-2 text-xs text-slate-600">
              {!!note.itens?.length && <>
                <p className="font-semibold text-slate-800">Produtos elegíveis para uso e consumo</p>
                <div className="max-h-48 space-y-2 overflow-y-auto">
                  {note.itens.map((item, i) => <div key={i} className="border-b border-slate-200/70 pb-2 last:border-0 last:pb-0">
                    <p className="font-medium text-slate-800 break-words">{item.descricao || 'Sem descrição'}</p>
                    <p>NCM {item.ncm || 'não informado'}</p>
                  </div>)}
                </div>
              </>}
              <p>Série {note.serie} · CNPJ {formatCNPJ(note.cnpj)}</p>
              {note.chaveAcesso && <p className="break-all select-all">Chave: {note.chaveAcesso}</p>}
            </div>}
          </article>;
        })}
      </div>

    </div>
  </Modal>;
}
