import type { ReactNode } from 'react';

export type FiscalTone = 'blue' | 'amber' | 'green' | 'purple' | 'neutral';
const tones: Record<FiscalTone, {base:string; selected:string}> = {
  blue: {base:'bg-[#2563EB] hover:bg-[#1D4ED8] border-[#2563EB]',selected:'bg-[#1D4ED8] border-[#93C5FD] ring-2 ring-[#1D4ED8]'},
  amber: {base:'bg-[#92400E] hover:bg-[#78350F] border-[#92400E]',selected:'bg-[#78350F] border-[#FCD34D] ring-2 ring-[#92400E]'},
  green: {base:'bg-[#047857] hover:bg-[#065F46] border-[#047857]',selected:'bg-[#065F46] border-[#6EE7B7] ring-2 ring-[#047857]'},
  purple: {base:'bg-[#6D28D9] hover:bg-[#5B21B6] border-[#6D28D9]',selected:'bg-[#5B21B6] border-[#C4B5FD] ring-2 ring-[#6D28D9]'},
  neutral: {base:'bg-slate-100 hover:bg-slate-200 border-slate-400 text-slate-900',selected:'bg-slate-800 border-slate-300 ring-2 ring-slate-800 text-white'},
};
export function fiscalChoice(tone: FiscalTone, selected: boolean) {
  return 'flex min-w-0 items-center justify-center flex-wrap gap-1 rounded-md border px-2 py-1.5 min-h-10 sm:min-h-9 text-sm sm:text-xs text-center transition-colors focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60 '+
    (selected ? tones[tone].selected+' text-white' : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100');
}
export const fiscalConfirm = 'min-h-10 sm:min-h-9 bg-[#047857] hover:bg-[#065F46] text-white disabled:bg-slate-200 disabled:text-slate-600 disabled:opacity-100';
export const fiscalBlue = 'min-h-9 bg-[#2563EB] hover:bg-[#1D4ED8] text-white border-transparent';
export const fiscalWarning = 'min-h-9 bg-[#92400E] hover:bg-[#78350F] text-white border-transparent';
export function FiscalProgress({done,total,label='Progresso da revisão'}:{done:number;total:number;label?:string}) {
  return <div className="flex flex-wrap items-center gap-3"><div className="flex items-center justify-between gap-2 text-xs text-slate-100"><span>{label}</span><span aria-live="polite" className="font-bold tabular-nums">{done} de {total}</span></div><div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total||1} aria-valuenow={done} className="h-1.5 flex-1 rounded-full bg-white/20 overflow-hidden"><div className="h-full rounded-full bg-blue-400 transition-all" style={{width:total?Math.min(100,done/total*100)+'%':'0%'}}/></div></div>;
}
export function FiscalMetric({label,children}:{label:string;children:ReactNode}) {
  return <div className="rounded-lg bg-slate-100 px-3 py-2"><p className="text-xs font-medium text-slate-600">{label}</p><p className="text-lg font-bold text-slate-900 tabular-nums break-words">{children}</p></div>;
}

export function ReviewTools({count, only, onFilter}: {
  count:number; only:boolean; onFilter:(value:boolean)=>void;
}) {
  return <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800">
    <label className="flex items-center gap-2 min-h-9 cursor-pointer">
      <input type="checkbox" className="size-4 accent-blue-700" checked={only} onChange={e=>onFilter(e.target.checked)}/> Só pendentes ({count})
    </label>
    {count > 0 && <button type="button" className="min-h-9 rounded-md border border-blue-200 hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-600 bg-white px-2 py-1.5 text-blue-800"
      onClick={e=>{
        const root = e.currentTarget.closest('[role="dialog"]');
        const rows = Array.from(root?.querySelectorAll<HTMLElement>('[data-review-pending="true"]') ?? []);
        const current = rows.findIndex(row=>row.dataset.cursor==='true');
        rows.forEach(row=>{delete row.dataset.cursor;});
        const next = rows[(current+1)%rows.length];
        if (!next) return;
        next.dataset.cursor='true';
        next.querySelector<HTMLButtonElement>('button[aria-expanded="false"][data-open-review]')?.click();
        requestAnimationFrame(()=>{
          const target = next.querySelector<HTMLElement>('[data-open-review],button[aria-pressed]:not(:disabled)') ?? next;
          target.focus({preventScroll:true});
          target.scrollIntoView({block:'center'});
        });
      }}>Próxima pendência</button>}
    {only && count===0 && <span className="text-emerald-800">Revisão concluída. Desmarque o filtro para conferir.</span>}
  </div>;
}
