import { useState } from 'react';
import { ArrowRight, ListChecks } from 'lucide-react';
import { Modal } from './ui/Modal';
import { Button } from './ui/Button';
import { fiscalChoice, fiscalConfirm, FiscalProgress } from './ui/FiscalModalVisuals';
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
  const [decisoes, setDecisoes] = useState<Record<string, Art3FDecision>>({});
  const done = itens.filter(i => i.permiteDecisao && decisoes[i.key]).length;
  const complete = done === itens.length;
  return <Modal isOpen onClose={() => { if (!isProcessing) onClose(); }} maxWidth="4xl"
    title="Revisar benefício de bebidas" subtitle="Decreto BA 7.799/2000 — Art. 3º-F"
    fiscalHeader={{icon: <ListChecks className="h-6 w-6"/>, progress: <FiscalProgress done={done} total={itens.length}/>}}
    footer={<div className="space-y-3 border-t border-slate-200 pt-3">
      <p role="status" className="text-sm text-slate-700">{done}/{itens.length} itens revisados. Nenhuma planilha será gerada enquanto houver pendências.</p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={isProcessing} onClick={onClose}>Cancelar</Button>
        <Button type="button" variant="primary" className={fiscalConfirm} disabled={!complete || isProcessing}
          isLoading={isProcessing} leftIcon={<ArrowRight className="h-4 w-4"/>} onClick={() => onConfirm(decisoes)}>Confirmar e continuar</Button>
      </div>
    </div>}>
    <div className="space-y-4">
      {itens.map(item => <article key={item.key} className="rounded-xl border border-slate-300 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold text-blue-800">NF-e {item.numeroNota} · Item {item.itemNumero}</p>
          <DanfeButton chaveAcesso={item.chaveAcesso} numeroNota={item.numeroNota} xmlFiles={xmlFiles}/>
        </div>
        <p className="text-base font-bold text-slate-900 break-words">{item.descricao || 'Descrição indisponível'}</p>
        <p className="text-xs text-slate-600 break-all">NCM {item.ncm} · CEST {item.cest || 'não informado'} · Chave {item.chaveAcesso}</p>
        <p className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-sm text-amber-950">{motivos[item.motivo] || item.motivo}</p>
        {item.permiteDecisao ? <>
          <p className="text-sm text-slate-700">Confirme somente após verificar o produto e sua classificação legal. O benefício inclui o FCP.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="group" aria-label={'Enquadramento do item ' + item.itemNumero}>
            <button type="button" aria-pressed={decisoes[item.key] === 'aplicar'} disabled={isProcessing}
              className={fiscalChoice('amber', decisoes[item.key] === 'aplicar')}
              onClick={() => setDecisoes(prev => ({...prev, [item.key]:'aplicar'}))}>
              <span className="font-bold">Bebida elegível</span><span className="text-xs">Confirmo revenda de bebida alcoólica enquadrada, sem ST.</span>
            </button>
            <button type="button" aria-pressed={decisoes[item.key] === 'normal'} disabled={isProcessing}
              className={fiscalChoice('neutral', decisoes[item.key] === 'normal')}
              onClick={() => setDecisoes(prev => ({...prev, [item.key]:'normal'}))}>
              <span className="font-bold">Não elegível</span><span className="text-xs">Confirmo que o item não tem direito ao benefício; manter regra original.</span>
            </button>
          </div>
        </> : <p className="text-sm font-medium text-slate-700">Pendência impeditiva. Cancele e corrija os documentos, classificação ou configurações antes de retomar.</p>}
      </article>)}
    </div>
  </Modal>;
}
