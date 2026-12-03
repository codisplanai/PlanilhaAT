import { apiClient } from './client';
import { createCrudApi } from './crud';
import type {
  CopiarRegrasPayload,
  CopiarRegrasResultado,
  PerfilRegras,
  PerfilRegrasCreate,
  PerfilRegrasUpdate,
  MvaMemoryBatch,
  BonusMemoryInput,
} from '../types/perfil';

const perfilCrud = createCrudApi<PerfilRegras, PerfilRegrasCreate, PerfilRegrasUpdate>('/perfis-regras');

export const perfisApi = {
  ...perfilCrud,
  salvarMemoriaBonificacao: async (id:number,payload:{empresa_id:number;regras:BonusMemoryInput[]}):Promise<PerfilRegras> => (await apiClient.post<PerfilRegras>(`/perfis-regras/${id}/memoria-bonificacao`,payload)).data,
  desativarMemoriaBonificacao: async (id:number,regra:string):Promise<PerfilRegras> => (await apiClient.post<PerfilRegras>(`/perfis-regras/${id}/memoria-bonificacao/${encodeURIComponent(regra)}/desativar`)).data,
  salvarMemoriaMva: async (id:number,payload:MvaMemoryBatch):Promise<PerfilRegras> => (await apiClient.post<PerfilRegras>(`/perfis-regras/${id}/memoria-mva`,payload)).data,
  desativarMemoriaMva: async (id:number,regra:string):Promise<PerfilRegras> => (await apiClient.post<PerfilRegras>(`/perfis-regras/${id}/memoria-mva/${encodeURIComponent(regra)}/desativar`)).data,
  duplicar: async (id: number, nome: string): Promise<PerfilRegras> => {
    const { data } = await apiClient.post<PerfilRegras>(`/perfis-regras/${id}/duplicar`, { nome });
    return data;
  },
  copiarRegras: async (id: number, payload: CopiarRegrasPayload): Promise<CopiarRegrasResultado> => {
    const { data } = await apiClient.post<CopiarRegrasResultado>(`/perfis-regras/${id}/copiar-regras`, payload);
    return data;
  },
  listar: async (): Promise<PerfilRegras[]> => {
    const { data } = await apiClient.get<PerfilRegras[]>('/perfis-regras');
    return data;
  },
};
