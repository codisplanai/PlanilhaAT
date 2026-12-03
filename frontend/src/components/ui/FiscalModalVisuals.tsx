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
  return 'flex min-w-0 flex-col items-start gap-2 rounded-xl border-2 p-3 sm:p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-300 disabled:opacity-60 disabled:cursor-not-allowed '+(tone==='neutral'?'':'text-white ')+(selected?tones[tone].selected:tones[tone].base);
}
export const fiscalConfirm = 'min-h-11 bg-[#047857] hover:bg-[#065F46] text-white disabled:bg-slate-200 disabled:text-slate-600 disabled:opacity-100';
export const fiscalBlue = 'min-h-10 bg-[#2563EB] hover:bg-[#1D4ED8] text-white border-transparent';
export const fiscalWarning = 'min-h-10 bg-[#92400E] hover:bg-[#78350F] text-white border-transparent';
export function FiscalProgress({done,total,label='Progresso da revisão'}:{done:number;total:number;label?:string}) {
  return <div className="space-y-2"><div className="flex items-center justify-between gap-2 text-sm text-slate-100"><span>{label}</span><span aria-live="polite" className="font-bold tabular-nums">{done} de {total}</span></div><div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total||1} aria-valuenow={done} className="h-2 rounded-full bg-white/20 overflow-hidden"><div className="h-full rounded-full bg-blue-400 transition-all" style={{width:total?Math.min(100,done/total*100)+'%':'0%'}}/></div></div>;
}
export function FiscalMetric({label,children}:{label:string;children:ReactNode}) {
  return <div className="rounded-lg bg-slate-100 px-3 py-2"><p className="text-xs font-medium text-slate-600">{label}</p><p className="text-lg font-bold text-slate-900 tabular-nums break-words">{children}</p></div>;
}
