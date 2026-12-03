import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, CheckCircle2, ChevronDown, Circle, Copy, FileCheck, Percent } from 'lucide-react';
import { Button } from './ui/Button';
import { Modal } from './ui/Modal';
import { DanfeButton } from './DanfeButton';
import { useManagedTimeout } from '../hooks/useManagedTimeout';
import { formatCurrency, formatPercent } from '../lib/formatters';
import type { Convenio5291Pendencia, Convenio5291Decision } from '../types/solicitacao';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  itens: Convenio5291Pendencia[];
  xmlFiles?: File[];
  onConfirm: (decisoes: Record<string, Convenio5291Decision>) => void;
  isProcessing?: boolean;
}

function groupIdentity(item: Convenio5291Pendencia): string {
  return `${item.anexo ?? 'I'}|${item.ncm}|${item.descricao_normalizada}`;
}

export const ModalConfirmacaoConvenio5291: React.FC<Props> = ({
  isOpen,
  onClose,
  itens,
  xmlFiles,
  onConfirm,
  isProcessing = false,
}) => {
  const [decisoes, setDecisoes] = useState<Record<string, Convenio5291Decision>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimeout = useManagedTimeout();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [reviewed, setReviewed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const initial: Record<string, Convenio5291Decision> = {};
    itens.forEach((item) => {
      initial[item.decision_key] = item.sugestao_aplicar;
    });
    setDecisoes(initial);
    setExpanded({});
    setReviewed({});
  }, [itens]);

  const setDecision = (item: Convenio5291Pendencia, value: Convenio5291Decision, identical = false) => {
    const targets = identical ? itens.filter(candidate => groupIdentity(candidate) === groupIdentity(item) && (value !== 'anexo_i' || candidate.alternativa_anexo_i)) : [item];
    setReviewed(current => ({...current, ...Object.fromEntries(targets.map(candidate => [candidate.decision_key, true]))}));
    setDecisoes((current) => {
      const next = { ...current, [item.decision_key]: value };
      if (identical) {
        const identity = groupIdentity(item);
        itens.forEach((candidate) => {
          if (groupIdentity(candidate) === identity && (value !== 'anexo_i' || candidate.alternativa_anexo_i)) next[candidate.decision_key] = value;
        });
      }
      return next;
    });
  };

  const totals = useMemo(() => {
    const apply = itens.filter((item) => decisoes[item.decision_key] === true || decisoes[item.decision_key] === 'anexo_i').length;
    return { apply, normal: itens.length - apply };
  }, [decisoes, itens]);

  const copyKey = async (key: string) => {
    try {
      await navigator.clipboard.writeText(key.replace(/\D/g, ''));
      setCopiedKey(key);
      copyTimeout.schedule(() => setCopiedKey(null), 1800);
    } catch {
      // O texto continua selecionável quando a Clipboard API estiver indisponível.
    }
  };

  const ready = itens.filter(item => reviewed[item.decision_key]).length;
  const remaining = itens.length - ready;
  const choiceClass = (selected: boolean) =>
    'flex min-w-0 flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-60 ' +
    (selected ? 'border-emerald-600 bg-emerald-50/50 text-slate-900' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50');

  return (
    <Modal isOpen={isOpen} onClose={() => { if (!isProcessing) onClose(); }}
      title="Redução de base de cálculo" subtitle="Convênio ICMS 52/91" maxWidth="4xl">
      <div className="space-y-4 text-slate-800">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-medium">{itens.length} {itens.length === 1 ? 'produto para revisão' : 'produtos para revisão'}</span>
            <span aria-live="polite" className="text-slate-500">{ready} de {itens.length} concluídos</span>
          </div>
          <progress aria-label="Progresso da revisão" className="block h-1.5 w-full accent-emerald-600" value={ready} max={itens.length || 1}/>
        </div>
        <div className="max-h-[48dvh] sm:max-h-[52dvh] overflow-y-auto space-y-3 pr-1">
          {itens.map(item => {
            const selected = decisoes[item.decision_key];
            const checked = Boolean(reviewed[item.decision_key]);
            const open = Boolean(expanded[item.decision_key]);
            const identicalCount = itens.filter(candidate => groupIdentity(candidate) === groupIdentity(item) && (selected !== 'anexo_i' || candidate.alternativa_anexo_i)).length;
            const anexo = item.anexo ?? 'I';
            return <article key={item.decision_key} className="rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex-1 min-w-[160px] space-y-1">
                  <p className="text-xs text-slate-500">NF-e {item.numero_nota} · Item {item.item_numero}</p>
                  <p className="font-semibold text-base text-slate-900 break-words">{item.descricao}</p>
                  <p className="text-xs text-slate-600">{item.fornecedor || 'Fornecedor não identificado'} · NCM {item.ncm}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-xs text-slate-500">Base proposta</p>
                  <p className="font-bold text-slate-900 tabular-nums">{formatCurrency(item.base_sem_ipi)}</p>
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3 space-y-1">
                <p className="text-xs text-slate-500">Possível enquadramento fiscal</p>
                <p className="text-sm font-semibold">Convênio 52/91 · Anexo {item.alternativa_anexo_i ? 'I ou II' : anexo}{item.item_legal ? ' · Item ' + item.item_legal : ''}</p>
                {item.descricao_legal && <p className="text-xs text-slate-700">{item.descricao_legal}</p>}
                <p className="text-xs text-slate-600">Motivo da revisão: {item.motivo}</p>
                {!checked && <p className="text-xs text-slate-500">Sugestão do sistema: {selected === true ? 'Aplicar Anexo ' + anexo : selected === 'anexo_i' ? 'Aplicar Anexo I' : 'Não aplicar'}. Confirme abaixo.</p>}
              </div>
              <p className="text-sm font-medium">Aplicar a redução de base de cálculo?</p>
              <div role="group" aria-label={'Redução do item ' + item.item_numero} className="grid grid-cols-2 gap-2">
                <button type="button" disabled={isProcessing} aria-pressed={checked && selected === true}
                  onClick={() => setDecision(item,true)} className={choiceClass(checked && selected === true)}>
                  <span className="flex w-full items-center justify-between"><Percent className="h-4 w-4"/>{checked && selected === true ? <CheckCircle2 className="h-4 w-4 text-emerald-600"/> : <Circle className="h-4 w-4 text-slate-400"/>}</span>
                  <span className="text-sm font-semibold">Aplicar redução</span><span className="text-xs text-slate-500">Anexo {anexo}</span>
                </button>
                <button type="button" disabled={isProcessing} aria-pressed={checked && selected === false}
                  onClick={() => setDecision(item,false)} className={choiceClass(checked && selected === false)}>
                  <span className="flex w-full items-center justify-between"><FileCheck className="h-4 w-4"/>{checked && selected === false ? <CheckCircle2 className="h-4 w-4 text-emerald-600"/> : <Circle className="h-4 w-4 text-slate-400"/>}</span>
                  <span className="text-sm font-semibold">Não aplicar</span><span className="text-xs text-slate-500">Tratamento normal</span>
                </button>
                {item.alternativa_anexo_i && <button type="button" disabled={isProcessing} aria-pressed={checked && selected === 'anexo_i'}
                  onClick={() => setDecision(item,'anexo_i')} className={choiceClass(checked && selected === 'anexo_i') + ' col-span-2'}>
                  <span className="flex w-full items-center justify-between"><Percent className="h-4 w-4"/>{checked && selected === 'anexo_i' ? <CheckCircle2 className="h-4 w-4 text-emerald-600"/> : <Circle className="h-4 w-4 text-slate-400"/>}</span>
                  <span className="text-sm font-semibold">Aplicar Anexo I</span><span className="text-xs text-slate-500">Enquadramento alternativo disponível</span>
                </button>}
              </div>
              {identicalCount > 1 && <Button type="button" size="sm" variant="outline" disabled={isProcessing || !checked}
                onClick={() => setDecision(item,selected ?? false,true)}>Aplicar decisão aos {identicalCount} itens idênticos</Button>}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" aria-expanded={open} onClick={() => setExpanded(prev => ({...prev,[item.decision_key]:!open}))}
                  className="inline-flex items-center gap-1 rounded text-xs font-medium text-slate-600 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-blue-600">
                  <ChevronDown className={'h-4 w-4 transition-transform ' + (open ? 'rotate-180' : '')}/> Detalhes fiscais
                </button>
                <DanfeButton chaveAcesso={item.chave_acesso} numeroNota={item.numero_nota} xmlFiles={xmlFiles}/>
              </div>
              {open && <div className="rounded-lg bg-slate-50 p-3 space-y-3 text-xs text-slate-600">
                <p className="font-semibold text-slate-800">Informações do XML</p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div><span className="block">CST</span><strong>{item.cst || '—'}</strong></div>
                  <div><span className="block">Alíquota destacada</span><strong>{formatPercent(item.p_icms)}</strong></div>
                  <div><span className="block">Redução destacada</span><strong>{formatPercent(item.p_red_bc)}</strong></div>
                  <div><span className="block">Base de cálculo do XML</span><strong>{formatCurrency(item.v_bc_xml)}</strong></div>
                  {item.anexo === 'II' && <>
                    <div><span className="block">Carga efetiva na NF-e</span><strong>{item.carga_efetiva_xml != null ? formatPercent(item.carga_efetiva_xml) : 'Sem destaque'}</strong></div>
                    <div><span className="block">Origem prevista · Anexo II</span><strong>{item.carga_origem_convenio != null ? formatPercent(item.carga_origem_convenio) : '—'}</strong></div>
                    <div><span className="block">Carga interna BA · Anexo II</span><strong>{formatPercent(item.carga_interna_convenio ?? 0.056)}</strong></div>
                  </>}
                </div>
                {(item.cst20 || item.reducao_destacada || item.operacao_quatro_por_cento) && <p>{[item.cst20 && 'CST X20',item.reducao_destacada && 'Redução destacada',item.operacao_quatro_por_cento && 'Origem 4%'].filter(Boolean).join(' · ')}</p>}
                <p>CST e redução destacada pelo fornecedor não comprovam, isoladamente, o enquadramento legal.</p>
                {item.chave_acesso && <div className="flex items-center gap-2"><span className="break-all select-all">Chave: {item.chave_acesso}</span><button type="button" aria-label="Copiar chave de acesso" onClick={() => void copyKey(item.chave_acesso)} className="shrink-0 rounded p-1 hover:bg-slate-200">{copiedKey === item.chave_acesso ? <Check className="h-4 w-4 text-emerald-600"/> : <Copy className="h-4 w-4"/>}</button></div>}
                <p>Consulta do DANFE apenas pela chave pode custar R$ 0,03.</p>
              </div>}
            </article>;
          })}
        </div>
        <p className="text-xs text-slate-500">A decisão vale somente para este processamento.</p>
        <div className="border-t border-slate-200 pt-3 space-y-3">
          <p role="status" className="text-sm text-slate-600">{remaining ? remaining + (remaining === 1 ? ' item aguardando revisão' : ' itens aguardando revisão') : 'Todos os itens revisados'}</p>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-slate-500">{totals.apply} aplicar Convênio · {totals.normal} tratamento normal (inclui sugestões ainda não confirmadas)</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={isProcessing}>Cancelar</Button>
              <Button type="button" variant="primary" disabled={remaining > 0 || isProcessing} isLoading={isProcessing}
                onClick={() => onConfirm(decisoes)} leftIcon={<ArrowRight className="h-4 w-4"/>}>Confirmar e continuar</Button>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
};
