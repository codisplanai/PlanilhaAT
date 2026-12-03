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
import { DanfeButton } from './DanfeButton';
import { Button } from './ui/Button';
import { formatCurrency } from '../lib/formatters';
import { useManagedTimeout } from '../hooks/useManagedTimeout';
import { initialBonusDecisions } from '../lib/bonusDecisions';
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
  useEffect(() => { setExpandedDetails({}); }, [notas]);

  const totalParaRevenda = linhas.filter(({key}) => decisoes[key] === true).length;
  const totalNaoRevenda = linhas.filter(({key}) => decisoes[key] === false).length;
  const totalRevisados = linhas.filter(({item,key}) =>
    typeof decisoes[key] === 'boolean' &&
    (industria || !decisoes[key] || item?.classificacao !== 'revisar' ||
      typeof stDecisions[key + ':st'] === 'boolean')
  ).length;
  const restantes = linhas.length - totalRevisados;
  const choiceClass = (selected: boolean) =>
    'flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-60 ' +
    (selected ? 'border-emerald-600 bg-emerald-50/50 text-slate-900' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50');
  const cfopLabel = (cfop: string) => ['2910','6910'].includes(cfop) ? 'Bonificação' :
    ['2911','6911'].includes(cfop) ? 'Amostra grátis' : ['2949','6949'].includes(cfop) ? 'Outras saídas' : 'Mercadoria';

  return (
    <Modal isOpen={isOpen} onClose={() => { if (!isProcessing) onClose(); }}
      title={textos.titulo} subtitle={textos.subtitulo} maxWidth="4xl">
      <div className="space-y-4 text-slate-800">
        {copyError && <p role="status" className="text-xs text-amber-800">{copyError}</p>}
        <div className="space-y-2">
          <div className="flex flex-wrap justify-between gap-2 text-sm">
            <span className="font-medium">Revisão dos itens</span>
            <span aria-live="polite" className="text-slate-500">{totalRevisados} de {linhas.length} concluídos</span>
          </div>
          <progress aria-label="Progresso da revisão" className="block h-1.5 w-full accent-emerald-600" value={totalRevisados} max={linhas.length || 1}/>
          {linhas.length > 1 && <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs text-slate-500 mr-auto">Aplicar a todos</span>
            <Button size="sm" type="button" variant="outline" disabled={isProcessing} onClick={() => handleSetAll(true)}>{textos.opcaoTrue}</Button>
            <Button size="sm" type="button" variant="outline" disabled={isProcessing} onClick={() => handleSetAll(false)}>{textos.opcaoFalse}</Button>
          </div>}
        </div>
        <div className="max-h-[48dvh] sm:max-h-[52dvh] overflow-y-auto space-y-3 pr-1">
          {linhas.map(({nota,item,key}) => {
            const isRevenda = decisoes[key] === true;
            const isConsumo = decisoes[key] === false;
            const cfops = item ? [item.cfop] : nota.cfops;
            const needsSt = !industria && isRevenda && item?.classificacao === 'revisar';
            const st = stDecisions[key + ':st'];
            const detailOpen = Boolean(expandedDetails[key]);
            return <article key={key} className="rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex flex-wrap justify-between gap-3">
                <div className="flex-1 min-w-[160px] space-y-1">
                  <p className="text-xs text-slate-500">NF-e {nota.numero_nota}{cfops.length === 1 ? ' · ' + cfopLabel(String(cfops[0])) : ''}{item ? ' · Item ' + item.numero : ''}</p>
                  <p className="text-sm sm:text-base font-semibold text-slate-900 break-words">{item?.descricao || ('NF-e ' + nota.numero_nota)}</p>
                  <p className="text-xs text-slate-600">{nota.nome_emitente || 'Fornecedor'}</p>
                  <p className="text-xs text-slate-500">{item ? 'NCM ' + item.ncm + ' · ' : ''}CFOP {cfops.join(', ')}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-xs text-slate-500">{item ? 'Valor do item' : 'Valor da nota'}</p>
                  <p className="font-bold text-slate-900 tabular-nums">{formatCurrency(item?.valor ?? nota.valor_total)}</p>
                </div>
              </div>
              <div className="border-t border-slate-100 pt-3 space-y-2">
                <p className="text-sm font-medium">Qual a destinação da mercadoria?</p>
                <div role="group" aria-label="Destinação da mercadoria" className="grid grid-cols-2 gap-2">
                  <button type="button" aria-pressed={isRevenda} disabled={isProcessing} onClick={() => handleToggle(key,true)} className={choiceClass(isRevenda)}>
                    <span className="flex w-full items-center justify-between">
                      {industria ? <Package className="h-4 w-4"/> : <ShoppingCart className="h-4 w-4"/>}
                      {isRevenda ? <CheckCircle2 className="h-4 w-4 text-emerald-600"/> : <Circle className="h-4 w-4 text-slate-400"/>}
                    </span>
                    <span className="text-sm font-semibold">{textos.opcaoTrue}</span>
                    <span className="text-xs text-slate-500">{industria ? 'Fora da apuração' : 'Parcial ou Tributária'}</span>
                  </button>
                  <button type="button" aria-pressed={isConsumo} disabled={isProcessing} onClick={() => handleToggle(key,false)} className={choiceClass(isConsumo)}>
                    <span className="flex w-full items-center justify-between"><Building2 className="h-4 w-4"/>{isConsumo ? <CheckCircle2 className="h-4 w-4 text-emerald-600"/> : <Circle className="h-4 w-4 text-slate-400"/>}</span>
                    <span className="text-sm font-semibold">{textos.opcaoFalse}</span><span className="text-xs text-slate-500">DIFAL</span>
                  </button>
                </div>
              </div>
              {needsSt && <div className="rounded-lg bg-slate-50 p-3 space-y-2">
                <p className="text-sm font-medium">Confirme o enquadramento fiscal</p>
                <div role="group" aria-label="Enquadramento fiscal" className="grid grid-cols-2 gap-2">
                  {[false,true].map(value => <button key={String(value)} type="button" aria-pressed={st === value} disabled={isProcessing}
                    onClick={() => setStDecisions(prev => ({...prev,[key + ':st']:value}))}
                    className={'rounded-lg border px-2 py-2.5 text-sm font-medium focus-visible:ring-2 focus-visible:ring-blue-600 ' + (st === value ? 'border-emerald-600 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-700')}>
                    {value ? 'Tributária' : 'Parcial'}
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
                <DanfeButton chaveAcesso={nota.chave_acesso} numeroNota={nota.numero_nota} xmlFiles={xmlFiles}/>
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
          })}
        </div>
        {memoryInvalid && <p role="status" className="text-xs text-amber-800">Informe justificativa fiscal e vigência válida para salvar a memória.</p>}
        <div className="border-t border-slate-200 pt-3 space-y-3">
          <p role="status" className="text-sm text-slate-600">{restantes ? restantes + (restantes === 1 ? ' item aguardando revisão' : ' itens aguardando revisão') : 'Todos os itens revisados'}{faltamRevisoes ? ' — confirme o enquadramento fiscal.' : ''}</p>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-slate-500">{totalParaRevenda} {textos.resumoTrue} · {totalNaoRevenda} {textos.resumoFalse}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={isProcessing} onClick={onClose}>Cancelar</Button>
              <Button type="button" variant="primary" disabled={restantes > 0 || faltamRevisoes || memoryInvalid || isProcessing} isLoading={isProcessing}
                onClick={() => onConfirm({...decisoes,...stDecisions},memorias)} leftIcon={<ArrowRight className="w-4 h-4"/>}>Confirmar e continuar</Button>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
};
