import {useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {perfisApi} from '../../api/perfis';
import {queryKeys} from '../../api/queryKeys';
import {getErrorMessage} from '../../api/client';
import {Button} from '../../components/ui/Button';
import type {PerfilRegras} from '../../types/perfil';

export function BonusMemorySection({perfil}:{perfil:PerfilRegras}){
  const queryClient=useQueryClient();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState('');
  const rules=perfil.configuracoes_extras.memoria_fiscal_bonificacao??[];
  return <details className="rounded-xl border border-slate-200 bg-white p-4">
    <summary className="cursor-pointer font-semibold">Memória fiscal de classificação de bonificações · {rules.filter(r=>r.ativo).length} regras ativas</summary>
    <p className="mt-2 text-sm text-slate-600">Decisões explícitas por descrição e contexto fiscal. Regras vencidas ou conflitantes não são aplicadas automaticamente. A desativação preserva o histórico.</p>
    {error&&<p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {rules.length===0&&<p className="mt-3 text-sm text-slate-500">Nenhuma decisão salva.</p>}
    <div className="mt-3 max-h-[50dvh] space-y-2 overflow-auto">
      {rules.map(r=>{
        let description=r.assinatura;
        try{const parts=JSON.parse(r.assinatura);description='NCM '+parts[0]+' · '+parts[2];}catch{/* show raw signature */}
        return <article key={r.id} className="rounded-lg border p-3 text-sm space-y-1">
          <p className="font-semibold">{description} · {r.tributaria?'Tributária':'Parcial'}</p>
          <p>{'Empresa #'+r.empresa_id} · {r.vigencia_inicio} a {r.vigencia_fim} · {r.ativo?'Ativa':'Desativada'}</p>
          <p>{r.justificativa}</p>
          <p className="text-xs text-slate-500">Registrada por {r.criado_por_nome} em {r.criado_em}</p>
          {r.ativo&&<Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={async()=>{
            if(!window.confirm('Desativar esta regra para processamentos futuros?'))return;
            setBusy(r.id);setError('');
            try{await perfisApi.desativarMemoriaBonificacao(perfil.id,r.id);await queryClient.invalidateQueries({queryKey:queryKeys.perfis});}
            catch(e){setError(getErrorMessage(e));}finally{setBusy('');}
          }}>Desativar</Button>}
        </article>;
      })}
    </div>
  </details>;
}
