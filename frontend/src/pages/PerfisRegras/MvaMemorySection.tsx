import {useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {perfisApi} from '../../api/perfis';
import {queryKeys} from '../../api/queryKeys';
import {getErrorMessage} from '../../api/client';
import {Button} from '../../components/ui/Button';
import type {PerfilRegras} from '../../types/perfil';

export function MvaMemorySection({perfil}:{perfil:PerfilRegras}){
  const queryClient=useQueryClient();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState('');
  const rules=perfil.configuracoes_extras.memoria_fiscal_mva??[];
  return <details className="rounded-xl border border-slate-200 bg-white p-4">
    <summary className="cursor-pointer font-semibold">Memória fiscal de MVA · {rules.filter(r=>r.ativo).length} regras ativas</summary>
    <p className="mt-2 text-sm text-slate-600">Decisões explícitas por descrição e contexto fiscal. Regras vencidas, conflitantes ou condicionais não são aplicadas automaticamente. A desativação preserva o histórico.</p>
    {error&&<p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {rules.length===0&&<p className="mt-3 text-sm text-slate-500">Nenhuma decisão salva.</p>}
    <div className="mt-3 max-h-[50dvh] space-y-2 overflow-auto">
      {rules.map(r=>{
        let description=r.assinatura;
        try{const parts=JSON.parse(r.assinatura);description='NCM '+parts[0]+' · '+parts[2];}catch{/* show raw signature */}
        return <article key={r.id} className="rounded-lg border p-3 text-sm space-y-1">
          <p className="font-semibold">{description} · MVA {r.mva}%</p>
          <p>{r.empresa_id===null?'Todo o perfil':'Empresa #'+r.empresa_id} · {r.vigencia_inicio||r.vigencia_fim ? (r.vigencia_inicio||'Sem início')+' a '+(r.vigencia_fim||'Sem expiração') : 'Sem prazo de expiração'} · {r.ativo?'Ativa':'Desativada'}</p>
          <p>{r.justificativa}</p>
          <p className="text-xs text-slate-500">Registrada por {r.criado_por_nome} em {r.criado_em}</p>
          {r.ativo&&<Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={async()=>{
            if(!window.confirm('Desativar esta regra para processamentos futuros?'))return;
            setBusy(r.id);setError('');
            try{await perfisApi.desativarMemoriaMva(perfil.id,r.id);await queryClient.invalidateQueries({queryKey:queryKeys.perfis});}
            catch(e){setError(getErrorMessage(e));}finally{setBusy('');}
          }}>Desativar</Button>}
        </article>;
      })}
    </div>
  </details>;
}
