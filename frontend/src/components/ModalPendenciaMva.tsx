import React, { useMemo, useState } from 'react';
import { Percent, ArrowRight } from 'lucide-react';
import { Modal } from './ui/Modal';
import { fiscalConfirm, fiscalBlue, fiscalWarning, FiscalProgress } from './ui/FiscalModalVisuals';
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
    <label className="block text-base font-semibold">MVA a aplicar (%)
      <input className={fieldClass+' min-h-14 text-2xl font-bold tabular-nums border-blue-500 focus:ring-2 focus:ring-blue-300'} inputMode="decimal" placeholder="Ex.: 64,39" value={draft.value} disabled={draft.defer||disabled} onChange={e=>update({value:e.target.value})}/>
    </label>
    <label className="flex items-start gap-2 text-sm font-semibold rounded-lg border border-amber-300 bg-amber-50 text-amber-950 p-3"><input className="mt-1" type="checkbox" checked={draft.defer} disabled={disabled} onChange={e=>update({defer:e.target.checked})}/> Manter pendente</label>
    {draft.defer&&<p className="text-xs text-amber-800">O item ficará fora da apuração.</p>}
    <details className="text-xs text-slate-600"><summary className="cursor-pointer">Adicionar justificativa (opcional)</summary><textarea aria-label="Justificativa opcional" className={fieldClass} maxLength={500} rows={2} disabled={disabled} value={draft.reason} onChange={e=>update({reason:e.target.value})} placeholder="Observação fiscal, se necessário"/></details>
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
  const update=(key:string,patch:Partial<Draft>)=>setDrafts(prev=>({...prev,[key]:{...(prev[key]??empty),...patch}}));
  const ready=pendencias.filter(p=>validMvaDecision(decision(drafts[p.key]??empty))).length;
  const remembered=pendencias.filter(p=>remember[p.key]&&p.assinaturaMemoria&&validMvaDecision(decision(drafts[p.key]??empty))&&decision(drafts[p.key]??empty)?.mva!==null);
  const isSelected=(p:MvaPending)=>selections[p.key]??!validMvaDecision(decision(drafts[p.key]??empty));
  const selectGroup=(items:MvaPending[],checked:boolean)=>setSelections(prev=>({...prev,...Object.fromEntries(items.map(p=>[p.key,checked]))}));

  return <Modal isOpen onClose={()=>{if(!isProcessing)onClose();}} title="Revisão de MVA"
    subtitle="Confirme o percentual dos produtos abaixo." maxWidth="4xl" fiscalHeader={{icon:<Percent className="h-6 w-6"/>,progress:<FiscalProgress done={ready} total={pendencias.length}/>}} footer={<div className="space-y-3"><p role="status" className="border-t border-slate-200 pt-3 text-sm text-slate-600">{ready===pendencias.length?"Todos os itens revisados":(pendencias.length-ready)+" itens aguardando revisão"}</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" disabled={isProcessing} onClick={onClose}>Cancelar apuração</Button>
        <Button type="button" className={fiscalConfirm} leftIcon={<ArrowRight className="h-4 w-4"/>} isLoading={isProcessing} disabled={ready!==pendencias.length||isProcessing} onClick={()=>{
          const result: Record<string,MvaDecision>={};
          for(const p of pendencias){const d=decision(drafts[p.key]??empty);if(!validMvaDecision(d))return;result[p.key]=d;}
          const rules: MvaMemoryInput[]=remembered.flatMap(p=>{const d=result[p.key];return d.mva===null||!p.assinaturaMemoria?[]:[{assinatura:p.assinaturaMemoria,mva:d.mva,justificativa:d.justificativa}];});
          onConfirm(result,rules.length?{escopo:scope,regras:rules}:undefined);
        }}>Confirmar e continuar</Button>
      </div></div>}>
    <div className="space-y-4">
      <div className="space-y-1 text-sm text-slate-700">
        <p className="text-xs text-slate-600">Confira os produtos antes de aplicar uma decisão em lote.</p>
      </div>
      <div className="space-y-4">
      {groups.map((group,groupIndex)=>{
        const first=group.items[0];
        const batch=group.items.length>1;
        const gd=batchDrafts[group.key]??empty;
        const selected=group.items.filter(isSelected);
        const commonSuggestions=selected.length?first.suggestions.filter(s=>selected.every(p=>p.suggestions.some(t=>t.label===s.label&&t.value===s.value))):[];
        const commonXml=selected.length&&selected[0].mvaXml!==null&&selected.every(p=>p.mvaXml===selected[0].mvaXml)?selected[0].mvaXml:null;
        const count=group.items.filter(p=>validMvaDecision(decision(drafts[p.key]??empty))).length;
        const expanded=openGroups[group.key]??groupIndex===0;
        const updateBatch=(patch:Partial<Draft>)=>setBatchDrafts(prev=>({...prev,[group.key]:{...(prev[group.key]??empty),...patch}}));
        const apply=()=>{
          const decisions=batchMvaDecisions(group,selected.map(p=>p.key),decision(gd));
          if (!Object.keys(decisions).length) return;
          setDrafts(prev=>({...prev,...Object.fromEntries(Object.entries(decisions).map(([key,d])=>[key,{value:d.mva===null?'':String(d.mva),reason:d.justificativa,defer:d.mva===null}]))}));
          selectGroup(selected,false);
        };
        return <section key={group.key} className="rounded-xl border border-slate-300 bg-white shadow-sm overflow-hidden">
          <button type="button" aria-expanded={expanded} onClick={()=>setOpenGroups(prev=>({...prev,[group.key]:!expanded}))} className="w-full flex flex-wrap items-center justify-between gap-2 bg-slate-100 p-4 text-left">
            <div className="min-w-0">
              <p className="text-lg font-bold text-slate-900">NCM {first.ncm} · {group.family||first.descricao}</p>
              <p className="text-xs text-slate-600">MVA {first.column??'indefinida'} · Origem {rate(first.aOri)} · Destino {rate(first.aDst)}</p>
            </div>
            <span className={count===group.items.length?'text-sm text-emerald-700':'text-sm text-slate-600'}>{count}/{group.items.length} revisados · {expanded?'Recolher':'Expandir'}</span>
          </button>
          {expanded && <div className="p-3 space-y-3">
            <p className="text-xs text-slate-600">{first.motivo}</p>
            <details className="text-xs text-slate-600"><summary className="cursor-pointer">Detalhes fiscais do grupo</summary><p className="mt-2">CEST {first.cest||'ausente'} · CFOP {first.cfop} · CRT {first.regime||'não informado'}</p></details>
            {/PMPF|preço sugerido/i.test(first.motivo)&&<p className="text-xs text-amber-800">Para PMPF ou preço sugerido, mantenha pendente se não houver MVA aplicável.</p>}
            {batch && <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-sm">Decisão para {selected.length} de {group.items.length} itens selecionados</p>
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={isProcessing} onClick={()=>selectGroup(group.items,true)}>Selecionar todos</Button>
                  <Button type="button" size="sm" variant="outline" disabled={isProcessing} onClick={()=>selectGroup(group.items,false)}>Limpar</Button>
                </div>
              </div>
              {(commonXml!==null||commonSuggestions.length>0)&&<div className="rounded-lg border border-blue-200 bg-blue-50 p-4 space-y-2"><p className="text-sm font-semibold text-blue-900">Sugestões para conferência</p>
                  {commonXml!==null&&<div className="flex flex-wrap items-center justify-between gap-2"><span className="text-2xl font-bold text-blue-900">XML: {commonXml}%</span><Button type="button" size="sm" variant="primary" className={fiscalBlue} disabled={isProcessing} onClick={()=>updateBatch({value:String(commonXml),defer:false})}>Usar MVA</Button></div>}
                  {commonSuggestions.map(s=><div key={s.label+':'+s.value} className="space-y-1"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-2xl font-bold text-blue-900 tabular-nums">{s.value}%</span><Button type="button" size="sm" variant="primary" className={fiscalBlue} disabled={isProcessing} onClick={()=>updateBatch({value:String(s.value),defer:false})}>Usar MVA</Button></div><p className="text-xs text-slate-600">{s.label}</p></div>)}</div>}
              <DecisionFields draft={gd} disabled={isProcessing} update={updateBatch}/>
              <Button type="button" className={gd.defer?fiscalWarning:fiscalBlue} disabled={isProcessing||!selected.length||!validMvaDecision(decision(gd))} onClick={apply}>{gd.defer?'Manter pendentes':'Aplicar MVA a'} {selected.length} {selected.length===1?'item':'itens'}</Button>
              <Button type="button" size="sm" variant="outline" disabled={isProcessing} onClick={()=>setRemember(prev=>({...prev,...Object.fromEntries(group.items.filter(p=>p.assinaturaMemoria&&validMvaDecision(decision(drafts[p.key]??empty))&&!drafts[p.key]?.defer).map(p=>[p.key,true]))}))}>Salvar decisões válidas na memória fiscal</Button>
              <p className="text-xs text-slate-600">A decisão é copiada para cada item selecionado. Você ainda pode editar qualquer item antes de confirmar.</p>
            </div>}
            {group.items.map(p=>{
              const d=drafts[p.key]??empty;
              const done=validMvaDecision(decision(d));
              return <article key={p.key} className="rounded-lg border border-slate-300 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 font-semibold text-sm">
                    {batch&&<input type="checkbox" checked={isSelected(p)} disabled={isProcessing} onChange={e=>setSelections(prev=>({...prev,[p.key]:e.target.checked}))}/>}
                    NF-e {p.numeroNota} · item {p.itemNumero}
                  </label>
                  <DanfeButton chaveAcesso={p.chaveAcesso} numeroNota={p.numeroNota} xmlFiles={xmlFiles}/>
                </div>
                <p className="text-base font-bold text-slate-900">{p.descricao}</p>
                <details className="text-xs text-slate-600"><summary className="cursor-pointer">Detalhes da nota</summary><p className="break-all mt-1">{p.chaveAcesso}</p></details>
                {done&&<p className={'text-sm '+(d.defer?'text-amber-800':'text-emerald-700')}>{d.defer?'Manter pendente':('MVA '+d.value+'%')}{d.reason?' · '+d.reason:''}</p>}
                {p.assinaturaMemoria&&done&&!d.defer&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(remember[p.key])} disabled={isProcessing} onChange={e=>setRemember(prev=>({...prev,[p.key]:e.target.checked}))}/> Salvar esta descrição exata na memória fiscal</label>}
                <details open={!batch} className="text-sm">
                  <summary className="cursor-pointer text-blue-700 font-medium"> {done?'Editar decisão individual':'Revisar individualmente'}</summary>
                  <div className="pt-2 space-y-2">
{(p.mvaXml!==null||p.suggestions.length>0)&&<div className="rounded-lg border border-blue-200 bg-blue-50 p-4 space-y-2"><p className="text-sm font-semibold text-blue-900">Sugestões para conferência</p>
                  {p.mvaXml!==null&&<div className="flex flex-wrap items-center justify-between gap-2"><span className="text-2xl font-bold text-blue-900">XML: {p.mvaXml}%</span><Button type="button" size="sm" variant="primary" className={fiscalBlue} disabled={isProcessing} onClick={()=>update(p.key,{value:String(p.mvaXml),defer:false})}>Usar MVA</Button></div>}
                  {p.suggestions.map(s=><div key={s.label+':'+s.value} className="space-y-1"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-2xl font-bold text-blue-900 tabular-nums">{s.value}%</span><Button type="button" size="sm" variant="primary" className={fiscalBlue} disabled={isProcessing} onClick={()=>update(p.key,{value:String(s.value),defer:false})}>Usar MVA</Button></div><p className="text-xs text-slate-600">{s.label}</p></div>)}</div>}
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
        <p className="text-xs text-slate-600">Reutilização sem prazo de expiração, somente em contexto fiscal compatível. Casos condicionais exigem nova revisão. Escopo de perfil exige Administrador ou Contador Sênior.</p>
        <label className="block">Escopo<select className={fieldClass} value={scope} disabled={isProcessing} onChange={e=>setScope(e.target.value==='perfil'?'perfil':'empresa')}><option value="empresa">Somente esta empresa</option><option value="perfil">Todas as empresas deste perfil</option></select></label>
      </div>}

    </div>
  </Modal>;
};
