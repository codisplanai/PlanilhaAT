import React, { useMemo, useState } from 'react';
import { Modal } from './ui/Modal';
import { Button } from './ui/Button';
import { DanfeButton } from './DanfeButton';
import { batchMvaDecisions, groupMvaPendencies, validMvaDecision } from '../lib/localProcessing/mvaReview';
import type { MvaDecision, MvaPending } from '../types/localProcessing';
import type { MvaMemoryInput } from '../types/perfil';

interface Props {
  pendencias: MvaPending[];
  xmlFiles: File[];
  onClose: () => void;
  onConfirm: (decisions: Record<string,MvaDecision>, memory?: {escopo:'empresa'|'perfil';regras:MvaMemoryInput[]}) => void;
  isProcessing: boolean;
}
type Draft = { value: string; reason: string; defer: boolean };
const empty: Draft = {value:'',reason:'',defer:false};
function decision(d: Draft): MvaDecision | undefined {
  if (!d.defer && !d.value.trim()) return undefined;
  return {mva:d.defer ? null : Number(d.value.replace(',','.')),justificativa:d.reason.trim()};
}
const rate=(v:number)=> (v<=1?v*100:v).toLocaleString('pt-BR',{maximumFractionDigits:4})+'%';
const fieldClass = 'mt-1 w-full rounded-lg border border-slate-300 p-2 disabled:bg-slate-100';

function DecisionFields({draft, update, disabled}: {draft: Draft; update:(patch:Partial<Draft>)=>void; disabled:boolean}) {
  return <div className="space-y-2">
    <label className="block text-sm font-medium">MVA em percentual
      <input className={fieldClass} inputMode="decimal" placeholder="Ex.: 90,15" value={draft.value} disabled={draft.defer||disabled} onChange={e=>update({value:e.target.value})}/>
    </label>
    <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={draft.defer} disabled={disabled} onChange={e=>update({defer:e.target.checked})}/> Manter pendente (item ficará fora da apuração)</label>
    <label className="block text-sm font-medium">Justificativa fiscal obrigatória
      <textarea className={fieldClass} maxLength={500} rows={2} disabled={disabled} value={draft.reason} onChange={e=>update({reason:e.target.value})} placeholder="Fundamento fiscal (mínimo de 5 caracteres)"/>
    </label>
  </div>;
}

export const ModalPendenciaMva: React.FC<Props> = ({pendencias,xmlFiles,onClose,onConfirm,isProcessing})=>{
  const groups=useMemo(()=>groupMvaPendencies(pendencias),[pendencias]);
  const [drafts,setDrafts]=useState<Record<string,Draft>>({});
  const [batchDrafts,setBatchDrafts]=useState<Record<string,Draft>>({});
  const [selections,setSelections]=useState<Record<string,boolean>>({});
  const [openGroups,setOpenGroups]=useState<Record<string,boolean>>({});
  const [remember,setRemember]=useState<Record<string,boolean>>({});
  const [scope,setScope]=useState<'empresa'|'perfil'>('empresa');
  const [start,setStart]=useState('');
  const [end,setEnd]=useState('');
  const update=(key:string,patch:Partial<Draft>)=>setDrafts(prev=>({...prev,[key]:{...(prev[key]??empty),...patch}}));
  const ready=pendencias.filter(p=>validMvaDecision(decision(drafts[p.key]??empty))).length;
  const remembered=pendencias.filter(p=>remember[p.key]&&p.assinaturaMemoria&&validMvaDecision(decision(drafts[p.key]??empty))&&decision(drafts[p.key]??empty)?.mva!==null);
  const memoryDatesValid=!remembered.length||Boolean(start&&end&&start<=end);
  const isSelected=(p:MvaPending)=>selections[p.key]??!validMvaDecision(decision(drafts[p.key]??empty));
  const selectGroup=(items:MvaPending[],checked:boolean)=>setSelections(prev=>({...prev,...Object.fromEntries(items.map(p=>[p.key,checked]))}));

  return <Modal isOpen onClose={()=>{if(!isProcessing)onClose();}} title="Revisão de MVA em lote"
    subtitle="Revise grupos compatíveis, aplique uma decisão aos itens selecionados ou trate exceções individualmente." maxWidth="4xl">
    <div className="space-y-4">
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
        <div className="flex flex-wrap justify-between gap-2 font-semibold"><span>{ready} de {pendencias.length} itens revisados</span><span>{groups.length} grupos</span></div>
        <progress className="mt-2 h-2 w-full accent-blue-600" value={ready} max={pendencias.length||1}/>
        <p className="mt-2">O agrupamento é uma sugestão, não um enquadramento fiscal automático. Confira cada descrição, legislação, regime e vigência. Para PMPF ou preço sugerido, mantenha pendente em vez de inventar uma MVA.</p>
      </div>
      <div className="max-h-[55dvh] overflow-y-auto space-y-3 pr-1">
      {groups.map((group,groupIndex)=>{
        const first=group.items[0];
        const batch=group.items.length>1;
        const gd=batchDrafts[group.key]??empty;
        const selected=group.items.filter(isSelected);
        const count=group.items.filter(p=>validMvaDecision(decision(drafts[p.key]??empty))).length;
        const expanded=openGroups[group.key]??groupIndex===0;
        const apply=()=>{
          const decisions=batchMvaDecisions(group,selected.map(p=>p.key),decision(gd));
          if (!Object.keys(decisions).length) return;
          setDrafts(prev=>({...prev,...Object.fromEntries(Object.entries(decisions).map(([key,d])=>[key,{value:d.mva===null?'':String(d.mva),reason:d.justificativa,defer:d.mva===null}]))}));
          selectGroup(selected,false);
        };
        return <section key={group.key} className="rounded-xl border border-slate-200 overflow-hidden">
          <button type="button" aria-expanded={expanded} onClick={()=>setOpenGroups(prev=>({...prev,[group.key]:!expanded}))} className="w-full flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3 text-left">
            <div className="min-w-0">
              <p className="font-semibold">NCM {first.ncm} · {group.family||first.descricao}</p>
              <p className="text-xs text-slate-600">CEST {first.cest||'ausente'} · CFOP {first.cfop} · origem {rate(first.aOri)} · destino {rate(first.aDst)} · MVA {first.column??'indefinida'} · CRT {first.regime||'não informado'}</p>
            </div>
            <span className={count===group.items.length?'text-sm text-emerald-700':'text-sm text-slate-600'}>{count}/{group.items.length} revisados · {expanded?'Recolher':'Expandir'}</span>
          </button>
          {expanded && <div className="p-3 space-y-3">
            <p className="text-sm text-amber-800">{first.motivo}</p>
            {batch && <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-sm">Decisão para {selected.length} de {group.items.length} itens selecionados</p>
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={isProcessing} onClick={()=>selectGroup(group.items,true)}>Selecionar todos</Button>
                  <Button type="button" size="sm" variant="outline" disabled={isProcessing} onClick={()=>selectGroup(group.items,false)}>Limpar</Button>
                </div>
              </div>
              <DecisionFields draft={gd} disabled={isProcessing} update={patch=>setBatchDrafts(prev=>({...prev,[group.key]:{...(prev[group.key]??empty),...patch}}))}/>
              <Button type="button" disabled={isProcessing||!selected.length||!validMvaDecision(decision(gd))} onClick={apply}>{gd.defer?'Manter pendentes':'Aplicar MVA a'} {selected.length} {selected.length===1?'item':'itens'}</Button>
              <Button type="button" size="sm" variant="outline" disabled={isProcessing} onClick={()=>setRemember(prev=>({...prev,...Object.fromEntries(group.items.filter(p=>p.assinaturaMemoria&&validMvaDecision(decision(drafts[p.key]??empty))&&!drafts[p.key]?.defer).map(p=>[p.key,true]))}))}>Marcar decisões válidas deste grupo para salvar</Button>
              <p className="text-xs text-slate-600">A decisão é copiada para cada item selecionado. Você ainda pode editar qualquer item antes de confirmar.</p>
            </div>}
            {group.items.map(p=>{
              const d=drafts[p.key]??empty;
              const done=validMvaDecision(decision(d));
              return <article key={p.key} className="rounded-lg border border-slate-200 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 font-semibold text-sm">
                    {batch&&<input type="checkbox" checked={isSelected(p)} disabled={isProcessing} onChange={e=>setSelections(prev=>({...prev,[p.key]:e.target.checked}))}/>}
                    NF-e {p.numeroNota} · item {p.itemNumero}
                  </label>
                  <DanfeButton chaveAcesso={p.chaveAcesso} numeroNota={p.numeroNota} xmlFiles={xmlFiles}/>
                </div>
                <p className="text-sm">{p.descricao}</p>
                <p className="text-xs break-all text-slate-500">{p.chaveAcesso}</p>
                {done&&<p className="text-sm text-emerald-700">{d.defer?'Manter pendente':('MVA '+d.value+'%')} · {d.reason}</p>}
                {p.assinaturaMemoria&&done&&!d.defer&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(remember[p.key])} disabled={isProcessing} onChange={e=>setRemember(prev=>({...prev,[p.key]:e.target.checked}))}/> Salvar esta descrição exata na memória fiscal</label>}
                <details open={!batch} className="text-sm">
                  <summary className="cursor-pointer text-blue-700 font-medium"> {done?'Editar decisão individual':'Revisar individualmente'}</summary>
                  <div className="pt-2 space-y-2">
                    <div className="flex flex-wrap gap-2">
                      {p.mvaXml!==null && <Button type="button" variant="outline" disabled={isProcessing} onClick={()=>update(p.key,{value:String(p.mvaXml),defer:false})}>XML: {p.mvaXml}%</Button>}
                      {p.suggestions.map(s=><Button key={s.label} type="button" variant="outline" disabled={isProcessing} onClick={()=>update(p.key,{value:String(s.value),defer:false})}>{s.label}: {s.value}%</Button>)}
                    </div>
                    <DecisionFields draft={d} update={patch=>update(p.key,patch)} disabled={isProcessing}/>
                  </div>
                </details>
              </article>;
            })}
          </div>}
        </section>;
      })}
      </div>
      {remembered.length>0&&<div className="rounded-lg border border-blue-200 p-3 space-y-2 text-sm">
        <p className="font-semibold">Salvar {remembered.length} decisões na memória fiscal</p>
        <p>Somente NCM ausente do Anexo com correspondência exata e vigência poderá ser reutilizado automaticamente. Casos condicionais e outras bases exigem nova conferência. O escopo de perfil exige Administrador ou Contador Sênior.</p>
        <label className="block">Escopo<select className={fieldClass} value={scope} disabled={isProcessing} onChange={e=>setScope(e.target.value==='perfil'?'perfil':'empresa')}><option value="empresa">Somente esta empresa</option><option value="perfil">Todas as empresas deste perfil</option></select></label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2"><label>Vigência inicial<input type="date" className={fieldClass} value={start} disabled={isProcessing} onChange={e=>setStart(e.target.value)}/></label><label>Vigência final<input type="date" className={fieldClass} value={end} min={start} disabled={isProcessing} onChange={e=>setEnd(e.target.value)}/></label></div>
      </div>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" disabled={isProcessing} onClick={onClose}>Cancelar apuração</Button>
        <Button type="button" isLoading={isProcessing} disabled={ready!==pendencias.length||isProcessing||!memoryDatesValid} onClick={()=>{
          const result: Record<string,MvaDecision>={};
          for(const p of pendencias){const d=decision(drafts[p.key]??empty);if(!validMvaDecision(d))return;result[p.key]=d;}
          const rules: MvaMemoryInput[]=remembered.flatMap(p=>{const d=result[p.key];return d.mva===null||!p.assinaturaMemoria?[]:[{assinatura:p.assinaturaMemoria,mva:d.mva,justificativa:d.justificativa,vigencia_inicio:start,vigencia_fim:end}];});
          onConfirm(result,rules.length?{escopo:scope,regras:rules}:undefined);
        }}>Confirmar e reprocessar</Button>
      </div>
    </div>
  </Modal>;
};
