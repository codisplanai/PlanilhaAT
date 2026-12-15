import React, { useMemo, useState } from 'react';
import { Percent, ArrowRight } from 'lucide-react';
import { Modal } from './ui/Modal';
import { fiscalConfirm, fiscalBlue, fiscalWarning, FiscalProgress, ReviewTools } from './ui/FiscalModalVisuals';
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
  if (!d.defer && !/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(d.value.trim())) return undefined;
  return {mva:d.defer ? null : Number(d.value.replace(',','.')),justificativa:d.reason.trim()};
}
const rate=(v:number)=> (v<=1?v*100:v).toLocaleString('pt-BR',{maximumFractionDigits:4})+'%';
const fieldClass = 'mt-1 w-full rounded-lg border border-slate-300 p-2 disabled:bg-slate-100';

function DecisionFields({draft, update, disabled}: {draft: Draft; update:(patch:Partial<Draft>)=>void; disabled:boolean}) {
  return <div className="flex flex-wrap items-center gap-2">
    <label className="flex items-center gap-2 text-xs font-semibold">MVA (%)
      <input className={'w-28 min-h-9 rounded-md px-2 border text-base sm:text-sm font-bold tabular-nums border-blue-500 focus:ring-2 focus:ring-blue-300'} aria-invalid={!draft.defer && !!draft.value && !validMvaDecision(decision(draft))} inputMode="decimal" placeholder="Ex.: 64,39" value={draft.value} disabled={draft.defer||disabled} onChange={e=>update({value:e.target.value})}/>
    </label>
    {!draft.defer && !!draft.value && !validMvaDecision(decision(draft)) && <span role="alert" className="text-xs text-red-800">Informe de 0 a 10.000% sem separador de milhar.</span>}
    <label className="flex items-start gap-2 text-sm font-semibold rounded-lg border border-amber-300 bg-amber-50 text-amber-950 px-2 py-1.5"><input className="mt-1" type="checkbox" checked={draft.defer} disabled={disabled} onChange={e=>update({defer:e.target.checked})}/> Adiar (fora da apuração)</label>

    <details className="text-xs text-slate-600"><summary className="cursor-pointer">Justificativa opcional</summary><textarea aria-label="Justificativa opcional" className={fieldClass} maxLength={500} rows={2} disabled={disabled} value={draft.reason} onChange={e=>update({reason:e.target.value})} placeholder="Observação fiscal, se necessário"/></details>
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
  const [only,setOnly]=useState(false);
  const [editing,setEditing]=useState('');
  const doneItem=(p:MvaPending)=>validMvaDecision(decision(drafts[p.key]??empty));
  const deferred=pendencias.filter(p=>drafts[p.key]?.defer).length;
  const update=(key:string,patch:Partial<Draft>)=>{
    setEditing(key);
    setSelections(prev=>({...prev,[key]:false}));
    setDrafts(prev=>({...prev,[key]:{...(prev[key]??empty),...patch}}));
  };
  const ready=pendencias.filter(p=>validMvaDecision(decision(drafts[p.key]??empty))).length;
  const remembered=pendencias.filter(p=>remember[p.key]&&p.assinaturaMemoria&&validMvaDecision(decision(drafts[p.key]??empty))&&decision(drafts[p.key]??empty)?.mva!==null);
  const isSelected=(p:MvaPending)=>selections[p.key]??!validMvaDecision(decision(drafts[p.key]??empty));
  const selectGroup=(items:MvaPending[],checked:boolean)=>setSelections(prev=>({...prev,...Object.fromEntries(items.map(p=>[p.key,checked]))}));

  return <Modal isOpen onClose={()=>{if(!isProcessing)onClose();}} title="Revisão de MVA"
    maxWidth="4xl" fiscalHeader={{icon:<Percent className="h-4 w-4"/>,progress:<FiscalProgress done={ready} total={pendencias.length}/>}} footer={<div className="flex flex-wrap items-center justify-between gap-2"><p role="status" className=" text-sm text-slate-600">{isProcessing ? "Retomando apuração…" : ready===pendencias.length ? "Revisão concluída" : (pendencias.length-ready)+" pendente(s)"} · {ready-deferred} com MVA · {deferred} fora da apuração{remembered.length ? " · Memorizar "+remembered.length+" ("+scope+")" : ""}</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button size="sm" type="button" variant="outline" disabled={isProcessing} onClick={onClose}>Cancelar apuração</Button>
        <Button size="sm" type="button" className={fiscalConfirm} leftIcon={<ArrowRight className="h-4 w-4"/>} isLoading={isProcessing} disabled={ready!==pendencias.length||isProcessing} onClick={()=>{
          const result: Record<string,MvaDecision>={};
          for(const p of pendencias){const d=decision(drafts[p.key]??empty);if(!validMvaDecision(d))return;result[p.key]=d;}
          const rules: MvaMemoryInput[]=remembered.flatMap(p=>{const d=result[p.key];return d.mva===null||!p.assinaturaMemoria?[]:[{assinatura:p.assinaturaMemoria,mva:d.mva,justificativa:d.justificativa}];});
          onConfirm(result,rules.length?{escopo:scope,regras:rules}:undefined);
        }}>Confirmar e continuar</Button>
      </div></div>}>
    <div className="space-y-2">
        <ReviewTools count={pendencias.length-ready} only={only} onFilter={value=>{setEditing('');setOnly(value);}}/>
        <p className="text-xs text-slate-700">Em lote, confira a seleção e clique em Aplicar. Valores individuais são usados diretamente.</p>
      <div className="space-y-2">
      {groups.map((group,groupIndex)=>{
        const first=group.items[0];
        const batch=group.items.length>1;
        const gd=batchDrafts[group.key]??empty;
        const pending=group.items.filter(p=>!doneItem(p));
        if(only && !pending.length && !group.items.some(p=>p.key===editing)) return null;
        const selected=group.items.filter(p=>isSelected(p) && (!only || !doneItem(p)));
        const values=[...new Set(group.items.filter(doneItem).map(p=>drafts[p.key].defer?'Adiado':drafts[p.key].value+'%'))];
        const commonSuggestions=selected.length?selected[0].suggestions.filter(s=>selected.every(p=>p.suggestions.some(t=>t.label===s.label&&t.value===s.value))):[];
        const commonXml=selected.length&&selected[0].mvaXml!==null&&selected.every(p=>p.mvaXml===selected[0].mvaXml)?selected[0].mvaXml:null;
        const count=group.items.filter(p=>validMvaDecision(decision(drafts[p.key]??empty))).length;
        const expanded=openGroups[group.key]??(groupIndex===0 || !batch || only);
        const updateBatch=(patch:Partial<Draft>)=>setBatchDrafts(prev=>({...prev,[group.key]:{...(prev[group.key]??empty),...patch}}));
        const apply=(draft:Draft)=>{
          const decisions=batchMvaDecisions(group,selected.map(p=>p.key),decision(draft));
          if (!Object.keys(decisions).length) return;
          setDrafts(prev=>({...prev,...Object.fromEntries(Object.entries(decisions).map(([key,d])=>[key,{value:d.mva===null?'':String(d.mva),reason:d.justificativa,defer:d.mva===null}]))}));
          selectGroup(selected,false);
          setEditing('');
          setBatchDrafts(prev=>({...prev,[group.key]:empty}));
        };
        return <section tabIndex={-1} data-review-pending={pending.length>0} key={group.key} className="rounded-xl border border-slate-300 bg-white text-sm overflow-hidden">
          <button type="button" data-open-review="true" aria-label={(expanded?"Recolher":"Expandir")+" NCM "+first.ncm+" · "+(group.family||first.descricao)+" · "+count+" de "+group.items.length+" revisados"} aria-expanded={expanded} onClick={()=>setOpenGroups(prev=>({...prev,[group.key]:!expanded}))} className="w-full flex flex-wrap items-center justify-between gap-2 bg-slate-100 p-2 text-left">
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 break-words">NCM {first.ncm} · {group.family||first.descricao}</p>
              <p className="text-xs text-slate-600">MVA {first.column??'indefinida'} · Origem {rate(first.aOri)} · Destino {rate(first.aDst)}</p>
            </div>
            <span className={count===group.items.length?'text-sm text-emerald-700':'text-sm text-slate-600'}>{values.length===1 ? values[0]+" · " : values.length>1 ? "MVAs diferentes · " : ""}{count}/{group.items.length} revisados · {expanded?'Recolher':'Expandir'}</span>
          </button>
          {expanded && <div className="p-2 space-y-2">
            <p className="text-xs text-slate-600">{first.motivo}</p>
            <details className="text-xs text-slate-600"><summary className="cursor-pointer">Detalhes fiscais do grupo</summary><p className="mt-2">CEST {first.cest||'ausente'} · CFOP {first.cfop} · CRT {first.regime||'não informado'}</p></details>
            {/PMPF|preço sugerido/i.test(first.motivo)&&<p className="text-xs text-amber-800">Para PMPF ou preço sugerido, mantenha pendente se não houver MVA aplicável.</p>}
            {batch && (pending.length>0 || selected.length>0) && <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-2 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold" role="status">{selected.length ? selected.length+' selecionado(s)' : 'Selecione itens para aplicar em lote'}</p>
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={isProcessing} onClick={()=>{selectGroup(group.items,false);selectGroup(pending,true);}}>Só não revisados</Button>
                  <Button type="button" size="sm" variant="outline" disabled={isProcessing} onClick={()=>selectGroup(group.items,false)}>Limpar</Button>
                </div>
              </div>
              {selected.length>0 && <div className="flex flex-wrap items-center gap-2">
                {commonXml!==null && <Button type="button" size="sm" disabled={isProcessing} onClick={()=>apply({...gd,value:String(commonXml),defer:false})}>Aplicar XML {commonXml}% a {selected.length}</Button>}
                {commonSuggestions.map(s=><Button key={s.label+':'+s.value} type="button" size="sm" disabled={isProcessing} onClick={()=>apply({...gd,value:String(s.value),defer:false})}>Aplicar {s.label} · {s.value}% a {selected.length}</Button>)}
              <DecisionFields draft={gd} disabled={isProcessing} update={updateBatch}/>
              <Button size="sm" type="button" className={gd.defer?fiscalWarning:fiscalBlue} disabled={isProcessing||!selected.length||!validMvaDecision(decision(gd))} onClick={()=>apply(gd)}>{gd.defer?'Adiar':'Aplicar MVA a'} {selected.length} {selected.length===1?'item':'itens'}</Button></div>}


            </div>}
            {batch && group.items.some(p=>p.assinaturaMemoria&&doneItem(p)&&!drafts[p.key].defer) &&
              <Button type="button" size="sm" variant="outline" disabled={isProcessing} onClick={()=>setRemember(prev=>({...prev,...Object.fromEntries(group.items.filter(p=>p.assinaturaMemoria&&doneItem(p)&&!drafts[p.key].defer).map(p=>[p.key,true]))}))}>Memorizar MVAs válidas do grupo</Button>}
            {group.items.filter(p=>!only || !doneItem(p) || p.key===editing).map(p=>{
              const d=drafts[p.key]??empty;
              const done=validMvaDecision(decision(d));
              return <article key={p.key} className={"rounded-md border bg-white p-2 space-y-1 "+(done?"border-slate-200":"border-amber-300")}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 font-semibold text-sm">
                    {batch&&<input type="checkbox" checked={isSelected(p) && (!only || !done)} disabled={isProcessing || (only && done)} onChange={e=>setSelections(prev=>({...prev,[p.key]:e.target.checked}))}/>}
                    NF-e {p.numeroNota} · item {p.itemNumero}
                  </label>
                  <span className="min-w-0 flex-auto basis-40 break-words text-sm text-slate-800">{p.descricao}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <details className="text-xs text-slate-600"><summary className="cursor-pointer" className="py-2 text-blue-800">Chave e DANFE</summary><DanfeButton chaveAcesso={p.chaveAcesso} numeroNota={p.numeroNota} xmlFiles={xmlFiles}/><p className="break-all mt-1">{p.chaveAcesso}</p></details>
                {done&&<p className={'text-sm '+(d.defer?'text-amber-800':'text-emerald-700')}>{d.defer?'Adiado · fora da apuração':('✓ MVA '+d.value+'%')}{d.reason?' · '+d.reason:''}</p>}
                {p.assinaturaMemoria&&done&&!d.defer&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(remember[p.key])} disabled={isProcessing} onChange={e=>setRemember(prev=>({...prev,[p.key]:e.target.checked}))}/> Memorizar esta descrição</label>}
                </div>
                <details open={!batch} className="text-sm">
                  <summary className="cursor-pointer py-1.5 text-blue-800 text-xs font-semibold"> {done?'Editar decisão individual':'Revisar individualmente'}</summary>
                  <div className="pt-2 space-y-2">
                    <div className="flex flex-wrap gap-1">
                      {p.mvaXml!==null && <Button size="sm" type="button" disabled={isProcessing} onClick={()=>update(p.key,{value:String(p.mvaXml),defer:false})}>Usar XML {p.mvaXml}%</Button>}
                      {p.suggestions.map(s=><Button key={s.label+':'+s.value} size="sm" type="button" disabled={isProcessing} onClick={()=>update(p.key,{value:String(s.value),defer:false})}>{s.label} · {s.value}%</Button>)}</div>
                    <DecisionFields draft={d} update={patch=>update(p.key,patch)} disabled={isProcessing}/>
                  </div>
                </details>
              </article>;
            })}
          </div>}
        </section>;
      })}
      </div>
      {remembered.length>0&&<div className="rounded-lg border border-blue-200 p-2 space-y-2 text-sm">
        <p className="font-semibold">Salvar {remembered.length} decisões na memória fiscal</p>
        <p className="text-xs text-slate-600">Reutilização sem prazo de expiração, somente em contexto fiscal compatível. Casos condicionais exigem nova revisão. Escopo de perfil exige Administrador ou Contador Sênior.</p>
        <label className="block">Escopo<select className={fieldClass} value={scope} disabled={isProcessing} onChange={e=>setScope(e.target.value==='perfil'?'perfil':'empresa')}><option value="empresa">Somente esta empresa</option><option value="perfil">Todas as empresas deste perfil</option></select></label>
      </div>}

    </div>
  </Modal>;
};
