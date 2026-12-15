import { useState } from 'react';
import { ArrowRight, ListChecks } from 'lucide-react';
import { Modal } from './ui/Modal';
import { Button } from './ui/Button';
import { fiscalChoice, fiscalConfirm, FiscalProgress, ReviewTools } from './ui/FiscalModalVisuals';
import { DanfeButton } from './DanfeButton';
import type { Art3FDecision, Art3FPending } from '../types/localProcessing';

const motivos: Record<string, string> = {
  enquadramento_incompleto: 'A descrição não permite confirmar o enquadramento fiscal ou a ausência de ST.',
  teor_alcoolico_ou_tipo_incerto: 'O tipo da bebida ou teor alcoólico exige verificação.',
  legislacao_do_periodo_nao_validada: 'O catálogo legal utilizado ainda não foi validado para esta competência.',
  habilitacao_nao_confirmada: 'A empresa precisa de habilitação específica confirmada.',
  vigencia_invalida: 'A vigência informada precisa ser corrigida.',
  credito_ou_base_incompativel: 'O crédito de origem, a base de cálculo ou a A.ORI fixa precisam de conferência.',
  ncm_invalido: 'O código NCM não é válido.',
};

interface Props {
  itens: Art3FPending[];
  xmlFiles?: File[];
  onClose: () => void;
  onConfirm: (decisoes: Record<string, Art3FDecision>) => void;
  isProcessing: boolean;
}

export function ModalRevisaoArt3F({itens, xmlFiles, onClose, onConfirm, isProcessing}: Props) {
  const [only,setOnly] = useState(false);
  const [decisoes, setDecisoes] = useState<Record<string, Art3FDecision>>({});
  const done = itens.filter(i => i.permiteDecisao && decisoes[i.key]).length;
  const complete = done === itens.length;
  return <Modal isOpen onClose={() => { if (!isProcessing) onClose(); }} maxWidth="4xl"
    title="Revisar benefício de bebidas" subtitle="Decreto BA 7.799/2000 — Art. 3º-F"
    fiscalHeader={{icon: <ListChecks className="h-4 w-4"/>, progress: <FiscalProgress done={done} total={itens.length}/>}}
    footer={<div className="space-y-2 ">
      <p role="status" className="text-xs text-slate-700">{complete ? 'Todos os itens revisados' : (itens.length-done)+' pendente(s)'}{itens.some(i=>!i.permiteDecisao) && ' · Corrija os documentos dos itens impeditivos.'}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" type="button" variant="outline" disabled={isProcessing} onClick={onClose}>Cancelar</Button>
        <Button size="sm" type="button" variant="primary" className={fiscalConfirm} disabled={!complete || isProcessing}
          isLoading={isProcessing} leftIcon={<ArrowRight className="h-4 w-4"/>} onClick={() => onConfirm(decisoes)}>Confirmar e continuar</Button>
      </div>
    </div>}>
    <div className="space-y-2">
    <ReviewTools count={itens.length-done} only={only} onFilter={setOnly}/>
      {itens.filter(i=>!only || !i.permiteDecisao || !decisoes[i.key]).map(item => <article tabIndex={-1} data-review-pending={!item.permiteDecisao || !decisoes[item.key]} key={item.key} className="rounded-xl border border-slate-300 bg-white p-2 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold text-blue-800">NF-e {item.numeroNota} · Item {item.itemNumero}</p>
          <DanfeButton chaveAcesso={item.chaveAcesso} numeroNota={item.numeroNota} xmlFiles={xmlFiles}/>
        </div>
        <p className="text-sm font-bold text-slate-900 break-words">{item.descricao || 'Descrição indisponível'}</p>
        <p className="text-xs text-slate-600 break-all">NCM {item.ncm} · CEST {item.cest || 'não informado'}</p><details className="text-xs break-all"><summary className="cursor-pointer">Chave de acesso</summary>{item.chaveAcesso}</details>
        <p className="rounded-lg bg-amber-50 border border-amber-200 p-2 text-sm text-amber-950">{motivos[item.motivo] || item.motivo}</p>
        {item.permiteDecisao ? <>
          <p className="text-xs text-slate-700">Confirme o enquadramento legal. O benefício inclui o FCP.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="group" aria-label={'Enquadramento do item ' + item.itemNumero}>
            <button type="button" aria-pressed={decisoes[item.key] === 'aplicar'} disabled={isProcessing}
              className={fiscalChoice('amber', decisoes[item.key] === 'aplicar')}
              onClick={() => setDecisoes(prev => ({...prev, [item.key]:'aplicar'}))}>
              <strong>{decisoes[item.key] === 'aplicar' && '✓ '}Bebida elegível · revenda sem ST</strong>
            </button>
            <button type="button" aria-pressed={decisoes[item.key] === 'normal'} disabled={isProcessing}
              className={fiscalChoice('neutral', decisoes[item.key] === 'normal')}
              onClick={() => setDecisoes(prev => ({...prev, [item.key]:'normal'}))}>
              <strong>{decisoes[item.key] === 'normal' && '✓ '}Não elegível · manter regra original</strong>
            </button>
          </div>
        </> : <p className="text-sm font-medium text-slate-700">Pendência impeditiva. Cancele e corrija os documentos, classificação ou configurações antes de retomar.</p>}
      </article>)}
    </div>
  </Modal>;
}
