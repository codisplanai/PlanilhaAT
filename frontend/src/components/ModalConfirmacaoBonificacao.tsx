import React, { useState, useEffect } from 'react';
import {
  ChevronDown,
  ShoppingCart,
  ArrowRight,
  Copy,
  Check,
  CheckCircle2,
  Circle,
  Package,
  Building2,
} from 'lucide-react';
import { Modal } from './ui/Modal';
import { fiscalChoice, fiscalConfirm, FiscalProgress, FiscalMetric } from './ui/FiscalModalVisuals';
import { DanfeButton } from './DanfeButton';
import { Button } from './ui/Button';
import { formatCurrency } from '../lib/formatters';
import { useManagedTimeout } from '../hooks/useManagedTimeout';
import { initialBonusDecisions } from '../lib/bonusDecisions';
import { groupDestinationLines, applyGroupDecision, uniformGroupDecision } from '../lib/destinationGroups';
import type { BonusMemoryInput } from '../types/perfil';
import type { NotaBonificacaoPendencia, ItemBonificacaoPendencia } from '../types/solicitacao';

export interface ModalConfirmacaoBonificacaoProps {
  isOpen: boolean;
  onClose: () => void;
  notas: NotaBonificacaoPendencia[];
  xmlFiles?: File[];
  onConfirm: (decisoes: Record<string, boolean>, memoria?: BonusMemoryInput[]) => void;
  isProcessing?: boolean;
  /** Empresa industrial: escolhe entre uso/consumo (DIFAL) e ignorar. */
  industria?: boolean;
}

export const ModalConfirmacaoBonificacao: React.FC<ModalConfirmacaoBonificacaoProps> = ({
  isOpen,
  onClose,
  notas,
  xmlFiles,
  onConfirm,
  isProcessing = false,
  industria = false,
}) => {
  // Contrato da decisão: true = não é uso/consumo (revenda; na indústria, ignorar),
  // false = uso/consumo (DIFAL).
  const textos = industria
    ? {
      titulo: 'Destinação de mercadorias — indústria',
      subtitulo: 'Confirme os itens de uso, consumo ou ativo (DIFAL).',
      opcaoTrue: 'Ignorar',
      opcaoFalse: 'Uso e consumo',
      todasTrue: 'Marcar todas como Ignorar',
      todasFalse: 'Marcar todas como Uso e consumo',
      resumoTrue: 'ignorada(s)',
      resumoFalse: 'para uso/consumo (DIFAL)',
    }
    : {
      titulo: 'Destinação de mercadorias',
      subtitulo: 'Confirme a finalidade dos produtos recebidos.',
      opcaoTrue: 'Revenda',
      opcaoFalse: 'Uso e consumo',
      todasTrue: 'Marcar todas como Revenda',
      todasFalse: 'Marcar todas como Uso e consumo',
      resumoTrue: 'para revenda',
      resumoFalse: 'para uso/consumo (DIFAL)',
    };
  const [decisoes, setDecisoes] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const copyFeedbackTimeout = useManagedTimeout();

  // Inicializa decisões com as sugestões inteligentes detectadas
  useEffect(() => {
    if (notas && notas.length > 0) {
      setDecisoes(initialBonusDecisions(notas, industria));
    }
  }, [notas, industria]);

  const linhas = notas.flatMap<{ nota: NotaBonificacaoPendencia; item?: ItemBonificacaoPendencia; key: string }>(nota => nota.itens?.length
    ? nota.itens.map(item => ({ nota, item, key: (nota.chave_acesso || nota.numero_nota) + ':' + item.numero }))
    : [{ nota, key: nota.chave_acesso || nota.numero_nota }]);

  const [stDecisions, setStDecisions] = useState<Record<string, boolean>>({});
  const [memoryDrafts, setMemoryDrafts] = useState<Record<string,{justificativa:string;vigencia_fim:string}>>({});
  useEffect(() => { setStDecisions({}); setMemoryDrafts({}); }, [notas]);
  const memorias = linhas.flatMap(({item,key}) => {
    const draft = memoryDrafts[key];
    if (!decisoes[key] || industria || item?.classificacao !== 'revisar' || !draft || !item.assinatura_memoria || !item.data_emissao || typeof stDecisions[key+':st'] !== 'boolean') return [];
    return [{assinatura:item.assinatura_memoria,tributaria:stDecisions[key+':st'],justificativa:draft.justificativa.trim(),vigencia_inicio:item.data_emissao,vigencia_fim:draft.vigencia_fim}];
  });
  const memoryInvalid = memorias.some(r=>r.justificativa.length<5 || r.vigencia_fim<r.vigencia_inicio || r.vigencia_fim.slice(0,4)!==r.vigencia_inicio.slice(0,4));
  const faltamRevisoes = !industria && linhas.some(({ item, key }) =>
    decisoes[key] && item?.classificacao === 'revisar' && typeof stDecisions[key + ':st'] !== 'boolean');

  const handleToggle = (key: string, value: boolean) => {
    setDecisoes((prev) => ({ ...prev, [key]: value }));
  };

  const handleSetAll = (value: boolean) => {
    const updated: Record<string, boolean> = {};
    linhas.forEach(({ key }) => { updated[key] = value; });
    setDecisoes(updated);
  };

  const handleCopyChave = async (chave: string) => {
    if (!chave) return;
    try {
      // Indisponível fora de contexto seguro ou sem permissão: sem o try, a
      // promessa rejeitada virava um erro não tratado no console.
      await navigator.clipboard.writeText(chave);
      setCopiedKey(chave);
      copyFeedbackTimeout.schedule(() => setCopiedKey(null), 2000);
    } catch {
      setCopyError('Não foi possível copiar a chave de acesso. Selecione o texto e copie manualmente.');
      copyFeedbackTimeout.schedule(() => setCopyError(null), 4000);
    }
  };

  const [expandedDetails, setExpandedDetails] = useState<Record<string, boolean>>({});
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  useEffect(() => { setExpandedDetails({}); setExpandedGroups({}); }, [notas]);
  const grupos = groupDestinationLines(linhas);

  const totalParaRevenda = linhas.filter(({key}) => decisoes[key] === true).length;
  const totalNaoRevenda = linhas.filter(({key}) => decisoes[key] === false).length;
  const totalRevisados = linhas.filter(({item,key}) =>
    typeof decisoes[key] === 'boolean' &&
    (industria || !decisoes[key] || item?.classificacao !== 'revisar' ||
      typeof stDecisions[key + ':st'] === 'boolean')
  ).length;
  const restantes = linhas.length - totalRevisados;
  const cfopLabel = (cfop: string) => ['2910','6910'].includes(cfop) ? 'Bonificação' :
    ['2911','6911'].includes(cfop) ? 'Amostra grátis' : ['2949','6949'].includes(cfop) ? 'Outras saídas' : 'Mercadoria';

  const renderLinha = ({nota,item,key}: typeof linhas[number], insideGroup = false) => {
            const isRevenda = decisoes[key] === true;
            const isConsumo = decisoes[key] === false;
            const cfops = item ? [item.cfop] : nota.cfops;
            const needsSt = !industria && isRevenda && item?.classificacao === 'revisar';
            const st = stDecisions[key + ':st'];
            const detailOpen = Boolean(expandedDetails[key]);
            return <article key={key} className="rounded-xl border border-slate-300 bg-white p-4 sm:p-5 space-y-4 shadow-sm">
              <div className="flex flex-wrap justify-between gap-3">
                <div className="flex-1 min-w-[160px] space-y-1">
                  <p className="text-sm font-semibold text-blue-800">NF-e {nota.numero_nota}{cfops.length === 1 ? ' · ' + cfopLabel(String(cfops[0])) : ''}{item ? ' · Item ' + item.numero : ''}</p>
                  <p className="text-lg sm:text-xl font-bold text-slate-900 break-words">{item?.descricao || ('NF-e ' + nota.numero_nota)}</p>
                  <p className="text-xs text-slate-600">{nota.nome_emitente || 'Fornecedor'}</p>
                  <div className="flex flex-wrap gap-2">{item && <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-800">NCM {item.ncm}</span>}<span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-800">CFOP {cfops.join(', ')}</span></div>
                </div>
                <FiscalMetric label={item ? "Valor do item" : "Valor da nota"}>{formatCurrency(item?.valor ?? nota.valor_total)}</FiscalMetric>
              </div>
              <div className="border-t border-slate-100 pt-3 space-y-2">
                <p className="text-base font-semibold">Qual a destinação da mercadoria?</p>
                <div role="group" aria-label="Destinação da mercadoria" className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
                  <button type="button" aria-pressed={isRevenda} disabled={isProcessing} onClick={() => handleToggle(key,true)} className={fiscalChoice(industria?'neutral':'blue',isRevenda)}>
                    <span className="flex w-full items-center justify-between">
                      {industria ? <Package className="h-6 w-6"/> : <ShoppingCart className="h-6 w-6"/>}
                      {isRevenda ? <CheckCircle2 className="h-6 w-6"/> : <Circle className="h-6 w-6 opacity-80"/>}
                    </span>
                    <span className="text-base font-bold">{textos.opcaoTrue}</span>
                    <span className="text-xs opacity-90">{industria ? 'Fora da apuração' : 'Parcial ou Tributária'}</span>
                  </button>
                  <button type="button" aria-pressed={isConsumo} disabled={isProcessing} onClick={() => handleToggle(key,false)} className={fiscalChoice('amber',isConsumo)}>
                    <span className="flex w-full items-center justify-between"><Building2 className="h-6 w-6"/>{isConsumo ? <CheckCircle2 className="h-6 w-6"/> : <Circle className="h-6 w-6 opacity-80"/>}</span>
                    <span className="text-base font-bold">{textos.opcaoFalse}</span><span className="text-xs opacity-90">DIFAL</span>
                  </button>
                </div>
              </div>
              {needsSt && <div className="rounded-lg bg-slate-50 p-3 space-y-2">
                <p className="text-base font-semibold">Confirme o enquadramento fiscal</p>
                <div role="group" aria-label="Enquadramento fiscal" className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
                  {[false,true].map(value => <button key={String(value)} type="button" aria-pressed={st === value} disabled={isProcessing}
                    onClick={() => setStDecisions(prev => ({...prev,[key + ':st']:value}))}
                    className={fiscalChoice(value?'purple':'green',st === value)}>
                    <span className="flex w-full justify-between items-center"><span className="text-xs font-medium opacity-90">Antecipação</span>{st===value?<CheckCircle2 className="h-5 w-5"/>:<Circle className="h-5 w-5"/>}</span>
                    <span className="font-bold text-base">{value ? 'Tributária' : 'Parcial'}</span>
                  </button>)}
                </div>
                <p className="text-xs text-slate-600">{item?.motivo}</p>
              </div>}
              {!industria && isRevenda && item?.classificacao && item.classificacao !== 'revisar' &&
                <p className="text-xs text-slate-600">Indicação fiscal: {item.classificacao === 'tributaria' ? 'Tributária' : 'Parcial'} (conforme regras do perfil)</p>}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" aria-expanded={detailOpen} onClick={() => setExpandedDetails(prev => ({...prev,[key]:!detailOpen}))}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 rounded focus-visible:ring-2 focus-visible:ring-blue-600">
                  <ChevronDown className={'h-4 w-4 transition-transform ' + (detailOpen ? 'rotate-180' : '')}/> Detalhes fiscais
                </button>
                {!insideGroup && <DanfeButton chaveAcesso={nota.chave_acesso} numeroNota={nota.numero_nota} xmlFiles={xmlFiles}/>}
              </div>
              {detailOpen && <div className="rounded-lg bg-slate-50 p-3 space-y-2 text-xs text-slate-600">
                <p>{nota.serie ? 'Série ' + nota.serie + ' · ' : ''}{nota.tem_credito ? 'Crédito destacado' : 'Sem crédito destacado'}</p>
                {item && <p>CEST: {item.cest || 'não informado'}</p>}
                {nota.cnpj_emitente && <p>CNPJ: {nota.cnpj_emitente}</p>}
                {nota.chave_acesso && <div className="flex items-center gap-2"><span className="break-all select-all">Chave: {nota.chave_acesso}</span>
                  <button type="button" aria-label="Copiar chave de acesso" onClick={() => handleCopyChave(nota.chave_acesso)} className="shrink-0 rounded p-1 hover:bg-slate-200">
                    {copiedKey === nota.chave_acesso ? <Check className="h-4 w-4 text-emerald-600"/> : <Copy className="h-4 w-4"/>}
                  </button>
                </div>}
                <p>Sugestão do sistema: {nota.motivo_sugestao}</p>
                {!industria && isRevenda && item?.classificacao !== 'revisar' && item?.motivo && <p>{item.motivo}</p>}
                <p>O XML é enviado somente ao solicitar o DANFE. Consulta pela chave pode custar R$ 0,03.</p>
              </div>}
              {!industria && isRevenda && item && <fieldset disabled={isProcessing}>
                        {item.classificacao === 'revisar' && item.assinatura_memoria && item.data_emissao && typeof stDecisions[key+':st'] === 'boolean' && <div className="mt-2 rounded-lg border border-slate-200 p-2 space-y-2">
                          <label className="flex items-center gap-2 font-medium">
                            <input type="checkbox" checked={Boolean(memoryDrafts[key])} onChange={e=>{const checked=e.target.checked;setMemoryDrafts(prev=>{const next={...prev};if(checked)next[key]={justificativa:'',vigencia_fim:item.data_emissao!.slice(0,4)+'-12-31'};else delete next[key];return next;});}}/>
                            Salvar decisão para esta empresa
                          </label>
                          {memoryDrafts[key] && <>
                            <label className="block">Justificativa fiscal
                              <textarea className="block w-full rounded border p-2" maxLength={500} value={memoryDrafts[key].justificativa} onChange={e=>{const value=e.target.value;setMemoryDrafts(prev=>({...prev,[key]:{...prev[key],justificativa:value}}));}}/>
                            </label>
                            <label className="block">Vigência até
                              <input type="date" className="block rounded border p-2" min={item.data_emissao} max={item.data_emissao.slice(0,4)+'-12-31'} value={memoryDrafts[key].vigencia_fim} onChange={e=>{const value=e.target.value;setMemoryDrafts(prev=>({...prev,[key]:{...prev[key],vigencia_fim:value}}));}}/>
                            </label>
                          </>}
                        </div>}
              </fieldset>}
            </article>;
  };

  return (
    <Modal isOpen={isOpen} onClose={() => { if (!isProcessing) onClose(); }}
      title={textos.titulo} subtitle={textos.subtitulo} maxWidth="4xl" fiscalHeader={{icon:<Package className="h-6 w-6"/>,progress:<FiscalProgress done={totalRevisados} total={linhas.length}/>}} footer={<div className="border-t border-slate-200 pt-3 space-y-3">
          <p role="status" className="text-sm text-slate-600">{restantes ? restantes + (restantes === 1 ? ' item aguardando revisão' : ' itens aguardando revisão') : 'Todos os itens revisados'}{faltamRevisoes ? ' — confirme o enquadramento fiscal.' : ''}</p>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-slate-600">{totalParaRevenda} {textos.resumoTrue} · {totalNaoRevenda} {textos.resumoFalse}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={isProcessing} onClick={onClose}>Cancelar</Button>
              <Button type="button" variant="primary" className={fiscalConfirm} disabled={restantes > 0 || faltamRevisoes || memoryInvalid || isProcessing} isLoading={isProcessing}
                onClick={() => onConfirm({...decisoes,...stDecisions},memorias)} leftIcon={<ArrowRight className="w-4 h-4"/>}>Confirmar e continuar</Button>
            </div>
          </div>
        </div>}>
      <div className="space-y-4 text-slate-800">
        {copyError && <p role="status" className="text-xs text-amber-800">{copyError}</p>}
        <div className="space-y-2">
          {linhas.length > 1 && <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs text-slate-600 mr-auto">Aplicar a todos</span>
            <Button size="sm" type="button" variant="outline" disabled={isProcessing} onClick={() => handleSetAll(true)}>{textos.opcaoTrue}</Button>
            <Button size="sm" type="button" variant="outline" disabled={isProcessing} onClick={() => handleSetAll(false)}>{textos.opcaoFalse}</Button>
          </div>}
        </div>
        <div className="space-y-4">
          {grupos.map(group => {
            const first = group[0];
            if (group.length === 1) return renderLinha(first);
            const { nota, item, key } = first;
            const choice = uniformGroupDecision(decisoes, group);
            const st = uniformGroupDecision(stDecisions, group, ':st');
            const open = Boolean(expandedGroups[key]);
            const names = [...new Set(group.map(line => line.item?.descricao).filter(Boolean))];
            const groupReady = group.filter(line => typeof decisoes[line.key] === 'boolean' &&
              (industria || !decisoes[line.key] || line.item?.classificacao !== 'revisar' ||
                typeof stDecisions[line.key + ':st'] === 'boolean')).length;
            return <article key={key} className="rounded-xl border border-slate-300 bg-white p-4 sm:p-5 space-y-4 shadow-sm">
              <div className="flex flex-wrap justify-between gap-3">
                <div className="flex-1 min-w-[160px] space-y-1">
                  <p className="text-sm font-semibold text-blue-800">NF-e {nota.numero_nota} · {cfopLabel(String(item?.cfop))}</p>
                  <p className="text-lg sm:text-xl font-bold text-slate-900 break-words">{names.length === 1 ? names[0] : 'Produtos do mesmo NCM'}</p>
                  <p className="text-xs text-slate-600">{nota.nome_emitente || 'Fornecedor'}</p>
                  <div className="flex flex-wrap gap-2">
                    <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold">NCM {item?.ncm}</span>
                    <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold">CFOP {item?.cfop}</span>
                    <span className="rounded-md bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-800">{group.length} itens agrupados</span>
                  </div>
                </div>
                <FiscalMetric label="Valor agrupado">{formatCurrency(group.reduce((sum, line) => sum + (line.item?.valor ?? 0), 0))}</FiscalMetric>
              </div>
              <div className="border-t border-slate-100 pt-3 space-y-2">
                <p className="text-base font-semibold">Qual a destinação das mercadorias deste grupo?</p>
                <div role="group" aria-label="Destinação do grupo" className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
                  <button type="button" aria-pressed={choice === true} disabled={isProcessing} onClick={() => setDecisoes(prev => applyGroupDecision(prev, group, true))} className={fiscalChoice(industria?'neutral':'blue',choice === true)}>
                    <span className="flex w-full items-center justify-between">{industria ? <Package className="h-6 w-6"/> : <ShoppingCart className="h-6 w-6"/>}{choice === true ? <CheckCircle2 className="h-6 w-6"/> : <Circle className="h-6 w-6 opacity-80"/>}</span>
                    <span className="text-base font-bold">{textos.opcaoTrue}</span><span className="text-xs opacity-90">{industria ? 'Fora da apuração' : 'Parcial ou Tributária'}</span>
                  </button>
                  <button type="button" aria-pressed={choice === false} disabled={isProcessing} onClick={() => setDecisoes(prev => applyGroupDecision(prev, group, false))} className={fiscalChoice('amber',choice === false)}>
                    <span className="flex w-full items-center justify-between"><Building2 className="h-6 w-6"/>{choice === false ? <CheckCircle2 className="h-6 w-6"/> : <Circle className="h-6 w-6 opacity-80"/>}</span>
                    <span className="text-base font-bold">{textos.opcaoFalse}</span><span className="text-xs opacity-90">DIFAL</span>
                  </button>
                </div>
                {choice === undefined && <p className="text-xs text-amber-800">Destinações diferentes ou pendentes — confira os itens individualmente.</p>}
              </div>
              {!industria && choice === true && item?.classificacao === 'revisar' && <div className="rounded-lg bg-slate-50 p-3 space-y-2">
                <p className="font-semibold">Confirme o enquadramento fiscal do grupo</p>
                <div role="group" aria-label="Enquadramento fiscal do grupo" className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
                  {[false,true].map(value => <button key={String(value)} type="button" aria-pressed={st === value} disabled={isProcessing} onClick={() => setStDecisions(prev => applyGroupDecision(prev, group, value, ':st'))} className={fiscalChoice(value?'purple':'green',st === value)}>
                    <span className="flex w-full justify-between items-center"><span className="text-xs font-medium">Antecipação</span>{st === value ? <CheckCircle2 className="h-5 w-5"/> : <Circle className="h-5 w-5"/>}</span>
                    <span className="font-bold">{value ? 'Tributária' : 'Parcial'}</span>
                  </button>)}
                </div><p className="text-xs text-slate-600">{item.motivo}</p>
              </div>}
              {!industria && choice === true && item?.classificacao && item.classificacao !== 'revisar' &&
                <p className="text-xs text-slate-600">Indicação fiscal: {item.classificacao === 'tributaria' ? 'Tributária' : 'Parcial'} (conforme regras do perfil)</p>}
              <p className="text-xs text-slate-600">{groupReady} de {group.length} itens revisados</p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" aria-expanded={open} onClick={() => setExpandedGroups(prev => ({...prev,[key]:!open}))} className="inline-flex items-center gap-1 text-sm font-medium text-blue-800 hover:text-blue-950 rounded focus-visible:ring-2 focus-visible:ring-blue-600">
                  <ChevronDown className={'h-4 w-4 transition-transform ' + (open ? 'rotate-180' : '')}/>{open ? 'Recolher itens' : 'Ver e classificar os ' + group.length + ' itens individualmente'}
                </button>
                <DanfeButton chaveAcesso={nota.chave_acesso} numeroNota={nota.numero_nota} xmlFiles={xmlFiles}/>
              </div>
              {open && <div className="space-y-3 border-t border-slate-200 pt-3">{group.map(line => renderLinha(line, true))}</div>}
            </article>;
          })}
        </div>
        {memoryInvalid && <p role="status" className="text-xs text-amber-800">Informe justificativa fiscal e vigência válida para salvar a memória.</p>}

      </div>
    </Modal>
  );
};
