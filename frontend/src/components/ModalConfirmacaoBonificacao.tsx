import React, { useState, useEffect } from 'react';
import {
  ChevronDown,
  ArrowRight,
  Copy,
  Check,
  Package,
} from 'lucide-react';
import { Modal } from './ui/Modal';
import { fiscalConfirm, FiscalProgress } from './ui/FiscalModalVisuals';
import { DanfeButton } from './DanfeButton';
import { Button } from './ui/Button';
import { formatCurrency } from '../lib/formatters';
import { useManagedTimeout } from '../hooks/useManagedTimeout';
import { initialBonusDecisions } from '../lib/bonusDecisions';
import { groupDestinationLines, applyGroupDecision } from '../lib/destinationGroups';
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

  const [remember, setRemember] = useState<Record<string, boolean>>({});
  const [pendingOnly, setPendingOnly] = useState(false);
  const [bySupplier, setBySupplier] = useState(false);
  const [expandedDetails, setExpandedDetails] = useState<Record<string, boolean>>({});
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const list = React.useRef<HTMLDivElement>(null);
  useEffect(() => {
    setRemember({});
    setStDecisions({});
    setExpandedDetails({});
    setExpandedGroups({});
    setPendingOnly(false);
    setBySupplier(false);
  }, [notas, industria]);

  type Line = typeof linhas[number];
  type Choice = 'Parcial' | 'Tributária' | 'DIFAL' | 'Revenda' | 'Ignorar';
  function selected({key, item}: Line): Choice | undefined {
    if (decisoes[key] === false) return 'DIFAL';
    if (decisoes[key] !== true) return undefined;
    if (industria) return 'Ignorar';
    if (item?.classificacao !== 'revisar') return 'Revenda';
    const st = stDecisions[key + ':st'];
    return typeof st === 'boolean' ? (st ? 'Tributária' : 'Parcial') : undefined;
  }
  const pending = linhas.filter(line => !selected(line));
  const restantes = pending.length;
  const totalRevisados = linhas.length - restantes;
  function choose(lines: Line[], choice: Choice) {
    setDecisoes(prev => applyGroupDecision(prev, lines, choice !== 'DIFAL'));
    if (choice === 'Parcial' || choice === 'Tributária') {
      setStDecisions(prev => applyGroupDecision(prev, lines, choice === 'Tributária', ':st'));
    } else {
      setStDecisions(prev => {
        const next = {...prev};
        lines.forEach(({key}) => { delete next[key + ':st']; });
        return next;
      });
    }
    setRemember(prev => {
      const next = {...prev};
      lines.forEach(({key}) => { delete next[key]; });
      return next;
    });
  }
  const memorias: BonusMemoryInput[] = linhas.flatMap(({item,key}) => {
    if (!remember[key] || !decisoes[key] || !item?.assinatura_memoria || !item.data_emissao ||
        typeof stDecisions[key+':st'] !== 'boolean') return [];
    const inicio = item.data_emissao.slice(0,10);
    return [{assinatura:item.assinatura_memoria, tributaria:stDecisions[key+':st'],
      justificativa:'Classificação confirmada na revisão de mercadorias',
      vigencia_inicio:inicio, vigencia_fim:inicio.slice(0,4)+'-12-31'}];
  });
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

  const totalParaRevenda = linhas.filter(({key}) => decisoes[key] === true).length;
  const totalNaoRevenda = linhas.filter(({key}) => decisoes[key] === false).length;
  const cfopLabel = (cfop: string) => ['2910','6910'].includes(cfop) ? 'Bonificação' :
    ['2911','6911'].includes(cfop) ? 'Amostra grátis' : ['2949','6949'].includes(cfop) ? 'Outras saídas' : 'Mercadoria';

  const grouped = new Map<string, Line[]>();
  for (const group of groupDestinationLines(linhas)) {
    const {nota,item,key} = group[0];
    const cnpj = nota.cnpj_emitente?.replace(/\D/g,'');
    const ncm = item?.ncm?.replace(/\D/g,'');
    const id = bySupplier && cnpj?.length === 14 && item && ncm?.length === 8 &&
      ncm !== '00000000' && nota.chave_acesso?.replace(/\D/g,'').length === 44
      ? JSON.stringify([cnpj,ncm,item.cfop,item.cest,item.classificacao,item.motivo,
          nota.tem_credito,nota.sugestao_revenda,item.data_emissao?.slice(0,4)])
      : key;
    grouped.set(id, [...(grouped.get(id) ?? []), ...group]);
  }
  const colors = {
    Parcial:'bg-emerald-700', Tributária:'bg-violet-700', DIFAL:'bg-amber-800',
    Revenda:'bg-blue-700', Ignorar:'bg-slate-700',
  };
  function controls(lines: Line[], bulk = false) {
    const choices: Choice[] = industria ? ['Ignorar','DIFAL'] :
      lines[0]?.item?.classificacao === 'revisar' ? ['Parcial','Tributária','DIFAL'] : ['Revenda','DIFAL'];
    return <div role="group" aria-label={bulk ? 'Aplicar aos pendentes' : 'Destinação'} className="flex flex-wrap gap-1">
      {choices.map(choice => {
        const active = !bulk && lines.every(line => selected(line) === choice);
        return <button type="button" key={choice} disabled={isProcessing} aria-pressed={active}
          className={'inline-flex items-center gap-1 rounded-md border px-2 min-h-9 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-blue-600 ' +
            (active ? colors[choice]+' text-white border-transparent' : 'bg-white border-slate-300 text-slate-800 hover:bg-blue-50')}
          onClick={() => choose(lines,choice)}>{active && <Check size={14}/>}{choice}</button>;
      })}
    </div>;
  }
  function row(lines: Line[], child = false): React.ReactNode {
    const {nota,item,key} = lines[0];
    const many = lines.length > 1;
    const open = many ? expandedGroups[key] : expandedDetails[key];
    const toggle = many ? setExpandedGroups : setExpandedDetails;
    const detailOpen = !many && open;
    const isRevenda = decisoes[key] === true;
    const missing = lines.filter(line => !selected(line)).length;
    const mixed = lines.some(line => selected(line) !== selected(lines[0]));
    const numbers = [...new Set(lines.map(line => line.nota.numero_nota))];
    const names = new Set(lines.map(line => line.item?.descricao));
    const eligible = lines.filter(line => line.item?.assinatura_memoria && line.item.data_emissao &&
      ['Parcial','Tributária'].includes(selected(line) ?? ''));
    return <article key={key} data-pending={!!missing && !child} tabIndex={-1}
      className={'rounded-lg border p-2 text-xs focus:ring-2 focus:ring-blue-600 '+(missing ? 'border-amber-400 bg-amber-50' : 'border-slate-200 bg-white')}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-expanded={!!open} onClick={() => toggle(prev => ({...prev,[key]:!open}))}
          className="flex min-w-0 basis-60 grow items-center gap-1 text-left">
          <ChevronDown size={16} className={'shrink-0 '+(open?'rotate-180':'')}/>
          <span className="min-w-0">
            <strong className="block text-blue-900">{numbers.length > 1 ? numbers.length+' NF-e' : 'NF-e '+nota.numero_nota}
              {many ? ' · '+lines.length+' itens' : item ? ' · Item '+item.numero : ''} · {cfopLabel(String(item?.cfop ?? nota.cfops[0]))}</strong>
            <span className="block truncate font-semibold">{names.size > 1 ? nota.nome_emitente : item?.descricao || nota.nome_emitente}</span>
            <span className="block truncate text-slate-600">{item && 'NCM '+item.ncm+' · '}CFOP {item?.cfop ?? nota.cfops.join(', ')} {names.size === 1 && nota.nome_emitente}</span>
          </span>
        </button>
        <strong className="tabular-nums">{formatCurrency(lines.reduce((sum,line) => sum+(line.item?.valor ?? line.nota.valor_total),0))}</strong>
        {controls(lines)}
      </div>
      {missing > 0 && <span className="font-semibold text-amber-900">{missing} pendente(s) · {item?.motivo || 'Escolha a destinação'}</span>}
      {mixed && <p>Decisões diferentes. Abra o grupo para conferir.</p>}
      {!industria && isRevenda && !mixed && item?.classificacao && item.classificacao !== 'revisar' &&
        <p>Perfil · {item.classificacao === 'tributaria' ? 'Tributária' : 'Parcial'}</p>}
      {!!eligible.length && !mixed && <label className="inline-flex items-center gap-1 pt-1 text-slate-700">
        <input type="checkbox" disabled={isProcessing} checked={eligible.every(line => remember[line.key])}
          onChange={event => {
            const checked = event.target.checked;
            setRemember(prev => applyGroupDecision(prev,eligible,checked));
          }}/> Memorizar para esta empresa até dezembro de {item?.data_emissao?.slice(0,4)} ({eligible.length})
      </label>}
      {open && many && <div className="mt-2 space-y-1 border-l-2 pl-2">{lines.map(line => row([line],true))}</div>}
      {detailOpen && <DanfeButton chaveAcesso={nota.chave_acesso} numeroNota={nota.numero_nota} xmlFiles={xmlFiles}/>}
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

    </article>;
  }
  function nextPending() {
    const rows = Array.from(list.current?.querySelectorAll<HTMLElement>('[data-pending=true]') ?? []);
    const index = rows.findIndex(el => el.dataset.current === 'true');
    rows.forEach(el => { delete el.dataset.current; });
    const target = rows[(index+1)%rows.length];
    if (target) {
      target.dataset.current = 'true';
      target.focus();
      target.scrollIntoView({block:'center'});
    }
  }
  return <Modal isOpen={isOpen} onClose={() => { if (!isProcessing) onClose(); }}
    title={textos.titulo} maxWidth="4xl" fiscalHeader={{icon:<Package size={22}/>,progress:<FiscalProgress done={totalRevisados} total={linhas.length}/>}}
    footer={<div className="flex flex-wrap items-center gap-2">
      <div role="status" className="mr-auto text-xs text-slate-700">
        <strong className="block">{isProcessing ? 'Processando…' : restantes ? restantes+' pendente(s) de classificação' : 'Todos os itens revisados'}</strong>
        {totalParaRevenda} {textos.resumoTrue} · {totalNaoRevenda} DIFAL
      </div>
      {!!restantes && <button type="button" className="text-sm font-semibold text-blue-800" onClick={nextPending}>Próxima pendência</button>}
      <Button size="sm" variant="outline" type="button" disabled={isProcessing} onClick={onClose}>Cancelar</Button>
      <Button size="sm" type="button" variant="primary" className={fiscalConfirm} disabled={!!restantes || isProcessing} isLoading={isProcessing}
        onClick={() => onConfirm({...decisoes,...stDecisions},memorias)} leftIcon={<ArrowRight size={16}/>}>Confirmar e continuar</Button>
    </div>}>
    <div ref={list} className="space-y-2 text-slate-800">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 bg-white py-2 text-xs">
        <label><input type="checkbox" checked={pendingOnly} onChange={e => setPendingOnly(e.target.checked)}/> Só pendentes</label>
        <label><input type="checkbox" checked={bySupplier} onChange={e => setBySupplier(e.target.checked)}/> Agrupar por fornecedor e NCM</label>
        {!!restantes && pending.every(line => decisoes[line.key] === true) && <><strong>Aplicar aos {restantes} pendentes</strong>{controls(pending,true)}</>}
      </div>
      <p className="text-xs text-slate-600">{industria ? textos.subtitulo : 'Parcial e Tributária = revenda · DIFAL = uso e consumo'} · Clique na nota para ver detalhes e DANFE.</p>
      {copyError && <p role="status">{copyError}</p>}
      {pendingOnly && !restantes && <p>Revisão concluída. Desmarque “Só pendentes” para conferir as decisões.</p>}
      {Array.from(grouped.values()).map(group => pendingOnly ? group.filter(line => !selected(line)) : group)
        .filter(group => group.length).map(group => row(group))}
    </div>
  </Modal>;
};
