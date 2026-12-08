import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { getErrorMessage } from '../../api/client';
import { empresasApi } from '../../api/empresas';
import { queryKeys } from '../../api/queryKeys';
import { matchesEmpresaSearch } from '../../lib/empresaFilter';
import { formatCNPJ, formatPercentInput, parsePercentInput } from '../../lib/formatters';
import type { Empresa, EmpresaCreate, FornecedorUsoConsumo } from '../../types/empresa';
import { useEmpresasQuery, usePerfisQuery } from '../../hooks/useApiQueries';

const empresaSchema = z.object({
  razao_social: z.string().min(2, 'Razão Social deve ter pelo menos 2 caracteres'),
  cnpj: z
    .string()
    .min(14, 'CNPJ deve conter 14 dígitos')
    .refine(
      (value) => value.replace(/\D/g, '').length === 14,
      'CNPJ deve ter exatamente 14 dígitos numéricos',
    ),
  inscricao_estadual: z.string().optional(),
  uf: z.string().length(2, 'Selecione o estado (UF)'),
  perfil_regras_id: z.number().min(1, 'Selecione um perfil de regras'),
  optante_simples_nacional: z.boolean(),
  atividade: z.enum(['comercio', 'industria']),
  a_ori_fixa_parcial: z
    .string()
    .refine(
      (value) => !Number.isNaN(parsePercentInput(value)),
      'Informe um percentual entre 0 e 100 (ex: 12) ou deixe vazio',
    ),
  beneficio_ativo: z.boolean(),
  beneficio_confirmado: z.boolean(),
  beneficio_credenciamento: z.string().max(255),
  beneficio_inicio: z.string(),
  beneficio_fim: z.string(),
  beneficio_observacoes: z.string().max(2000),
  ativo: z.boolean(),
});

type EmpresaFormData = z.infer<typeof empresaSchema>;

const EMPTY_FORM: EmpresaFormData = {
  razao_social: '',
  cnpj: '',
  inscricao_estadual: '',
  uf: 'BA',
  perfil_regras_id: 1,
  optante_simples_nacional: false,
  atividade: 'comercio',
  a_ori_fixa_parcial: '',
  beneficio_ativo: false,
  beneficio_confirmado: false,
  beneficio_credenciamento: '',
  beneficio_inicio: '',
  beneficio_fim: '',
  beneficio_observacoes: '',
  ativo: true,
};

export function useEmpresasPage() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [ufFilter, setUfFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [fornecedoresUsoConsumo, setFornecedoresUsoConsumo] = useState<FornecedorUsoConsumo[]>([]);
  const [editingEmpresa, setEditingEmpresa] = useState<Empresa | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [empresaParaExcluir, setEmpresaParaExcluir] = useState<Empresa | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [termoParaRemover, setTermoParaRemover] = useState<Empresa | null>(null);
  const [removerTermoError, setRemoverTermoError] = useState<string | null>(null);
  const [empresaTermo, setEmpresaTermo] = useState<Empresa | null>(null);
  const [aliquotaTermo, setAliquotaTermo] = useState('');
  const [descricaoTermo, setDescricaoTermo] = useState('');
  const [erroTermo, setErroTermo] = useState<string | null>(null);

  const empresasQuery = useEmpresasQuery();
  const perfisQuery = usePerfisQuery();
  const empresas = empresasQuery.data ?? [];
  const perfis = perfisQuery.data ?? [];

  const form = useForm<EmpresaFormData>({
    resolver: zodResolver(empresaSchema),
    defaultValues: EMPTY_FORM,
  });

  const closeModal = () => {
    setModalOpen(false);
    setEditingEmpresa(null);
    setErrorMessage(null);
  };

  const mutationCallbacks = {
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.empresas });
      closeModal();
    },
    onError: (error: unknown) => setErrorMessage(getErrorMessage(error)),
  };

  const createMutation = useMutation({
    mutationFn: (payload: EmpresaCreate) => empresasApi.criar(payload),
    ...mutationCallbacks,
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: EmpresaCreate }) =>
      empresasApi.atualizar(id, payload),
    ...mutationCallbacks,
  });
  const deleteMutation = useMutation({
    mutationFn: (id: number) => empresasApi.deletar(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.empresas });
      setEmpresaParaExcluir(null);
      setDeleteError(null);
    },
    onError: (error) => setDeleteError(getErrorMessage(error)),
  });

  const definirTermoAcordo = useMutation({
    mutationFn: ({
      empresaId,
      aliquota,
      descricao,
    }: {
      empresaId: number;
      aliquota: number;
      descricao?: string | null;
    }) => empresasApi.definirTermoAcordo(empresaId, { aliquota, descricao }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.empresas });
    },
  });

  const removerTermoAcordo = useMutation({
    mutationFn: (empresaId: number) => empresasApi.removerTermoAcordo(empresaId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.empresas });
      setTermoParaRemover(null);
      setRemoverTermoError(null);
    },
    onError: (error) => setRemoverTermoError(getErrorMessage(error)),
  });

  const openCreateModal = () => {
    setFornecedoresUsoConsumo([]);
    setEditingEmpresa(null);
    setErrorMessage(null);
    form.reset({ ...EMPTY_FORM, perfil_regras_id: perfis[0]?.id || 1 });
    setModalOpen(true);
  };

  const openEditModal = (empresa: Empresa) => {
    setFornecedoresUsoConsumo((empresa.fornecedores_uso_consumo ?? []).map(item => ({ ...item })));
    setEditingEmpresa(empresa);
    setErrorMessage(null);
    form.reset({
      razao_social: empresa.razao_social,
      cnpj: formatCNPJ(empresa.cnpj),
      inscricao_estadual: empresa.inscricao_estadual || '',
      uf: empresa.uf,
      perfil_regras_id: empresa.perfil_regras_id,
      optante_simples_nacional: Boolean(empresa.optante_simples_nacional),
      atividade: empresa.atividade ?? 'comercio',
      a_ori_fixa_parcial: formatPercentInput(empresa.a_ori_fixa_parcial),
      beneficio_ativo: empresa.beneficio_art3f?.ativo ?? false,
      beneficio_confirmado: empresa.beneficio_art3f?.confirmado ?? false,
      beneficio_credenciamento: empresa.beneficio_art3f?.credenciamento ?? '',
      beneficio_inicio: empresa.beneficio_art3f?.vigencia_inicio ?? '',
      beneficio_fim: empresa.beneficio_art3f?.vigencia_fim ?? '',
      beneficio_observacoes: empresa.beneficio_art3f?.observacoes ?? '',
      ativo: empresa.ativo,
    });
    setModalOpen(true);
  };

  const saveEmpresa = form.handleSubmit(async (data) => {
    setErrorMessage(null);
    const fornecedores = fornecedoresUsoConsumo.map(item => ({
      ...item, cnpj: item.cnpj.replace(/\D/g, ''), nome: item.nome.trim(),
      ncms: (item.ncms ?? []).map(n => ({ ncm: n.ncm.trim(), descricao: (n.descricao ?? '').trim() })),
    }));
    if (fornecedores.some(item => item.cnpj.length !== 14)) {
      setErrorMessage('Informe o CNPJ completo de cada fornecedor de uso e consumo.');
      return;
    }
    if (new Set(fornecedores.map(item => item.cnpj)).size !== fornecedores.length) {
      setErrorMessage('Não é permitido cadastrar o mesmo fornecedor duas vezes.');
      return;
    }
    if (fornecedores.some(item => item.ncms.some(n => !/^(?:[0-9]{4}|[0-9]{8})$/.test(n.ncm)))) {
      setErrorMessage('Informe NCMs de exatamente 4 ou 8 dígitos ou remova os campos vazios.');
      return;
    }
    if (fornecedores.some(item => new Set(item.ncms.map(n => n.ncm)).size !== item.ncms.length)) {
      setErrorMessage('Não é permitido repetir o mesmo NCM em um fornecedor.');
      return;
    }
    if (data.beneficio_ativo && !data.beneficio_confirmado) {
      setErrorMessage('Confirme a habilitação fiscal antes de ativar o benefício de bebidas.');
      return;
    }
    if (data.beneficio_inicio && data.beneficio_fim && data.beneficio_inicio > data.beneficio_fim) {
      setErrorMessage('O início da vigência do benefício não pode ser posterior ao fim.');
      return;
    }
    if (data.beneficio_ativo && (data.uf !== 'BA' || data.optante_simples_nacional || data.atividade !== 'comercio')) {
      setErrorMessage('O benefício de bebidas está restrito a empresas comerciais da Bahia em regime normal nesta implementação.');
      return;
    }
    const payload: EmpresaCreate = {
      beneficio_art3f: {
        ativo: data.beneficio_ativo,
        confirmado: data.beneficio_ativo && data.beneficio_confirmado,
        credenciamento: data.beneficio_credenciamento.trim() || null,
        vigencia_inicio: data.beneficio_inicio || null,
        vigencia_fim: data.beneficio_fim || null,
        observacoes: data.beneficio_observacoes.trim() || null,
      },
      fornecedores_uso_consumo: fornecedores,
      razao_social: data.razao_social.trim(),
      cnpj: data.cnpj.replace(/\D/g, ''),
      inscricao_estadual:
        data.inscricao_estadual?.trim() || (editingEmpresa ? null : undefined),
      uf: data.uf,
      perfil_regras_id: Number(data.perfil_regras_id),
      optante_simples_nacional: Boolean(data.optante_simples_nacional),
      atividade: data.atividade,
      a_ori_fixa_parcial: parsePercentInput(data.a_ori_fixa_parcial),
      ativo: data.ativo,
    };
    try {
      if (editingEmpresa) {
        await updateMutation.mutateAsync({ id: editingEmpresa.id, payload });
      } else {
        await createMutation.mutateAsync(payload);
      }
    } catch {
      // A mutation mantém o erro visível no modal.
    }
  });

  const requestDeleteEmpresa = (empresa: Empresa) => {
    setDeleteError(null);
    setEmpresaParaExcluir(empresa);
  };

  const confirmDeleteEmpresa = () => {
    if (empresaParaExcluir) {
      deleteMutation.mutate(empresaParaExcluir.id);
    }
  };

  const cancelDeleteEmpresa = () => {
    setEmpresaParaExcluir(null);
    setDeleteError(null);
  };

  const requestRemoverTermo = (empresa: Empresa) => {
    setRemoverTermoError(null);
    setTermoParaRemover(empresa);
  };

  const confirmRemoverTermo = () => {
    if (termoParaRemover) {
      removerTermoAcordo.mutate(termoParaRemover.id);
    }
  };

  const cancelRemoverTermo = () => {
    setTermoParaRemover(null);
    setRemoverTermoError(null);
  };

  const openTermoModal = (empresa: Empresa) => {
    setEmpresaTermo(empresa);
    setErroTermo(null);
    if (empresa.termo_acordo) {
      setAliquotaTermo((Number(empresa.termo_acordo.aliquota) * 100).toFixed(2));
      setDescricaoTermo(empresa.termo_acordo.descricao || '');
    } else {
      setAliquotaTermo('');
      setDescricaoTermo('');
    }
  };

  const closeTermoModal = () => {
    setEmpresaTermo(null);
  };

  const saveTermo = (event: FormEvent) => {
    event.preventDefault();
    if (!empresaTermo) return;
    const aliqNum = Number(aliquotaTermo.replace(',', '.'));
    if (isNaN(aliqNum) || aliqNum <= 0) {
      setErroTermo('Informe uma alíquota válida.');
      return;
    }
    definirTermoAcordo.mutate(
      {
        empresaId: empresaTermo.id,
        aliquota: aliqNum,
        descricao: descricaoTermo.trim() || null,
      },
      {
        onSuccess: () => {
          setEmpresaTermo(null);
        },
        onError: (err) => {
          setErroTermo(getErrorMessage(err));
        },
      },
    );
  };

  const filteredEmpresas = empresas.filter(
    (empresa) => matchesEmpresaSearch(empresa, searchTerm) && (!ufFilter || empresa.uf === ufFilter),
  );

  const getPerfilNome = (id: number) =>
    perfis.find((perfil) => perfil.id === id)?.nome || `Perfil #${id}`;

  return {
    empresasQuery,
    perfisQuery,
    perfis,
    filteredEmpresas,
    getPerfilNome,
    searchTerm,
    setSearchTerm,
    ufFilter,
    setUfFilter,
    modalOpen,
    editingEmpresa,
    errorMessage,
    setErrorMessage,
    empresaParaExcluir,
    deleteError,
    setDeleteError,
    termoParaRemover,
    removerTermoError,
    setRemoverTermoError,
    empresaTermo,
    aliquotaTermo,
    setAliquotaTermo,
    descricaoTermo,
    setDescricaoTermo,
    erroTermo,
    setErroTermo,
    openTermoModal,
    closeTermoModal,
    saveTermo,
    isSavingTermo: definirTermoAcordo.isPending,
    requestDeleteEmpresa,
    confirmDeleteEmpresa,
    cancelDeleteEmpresa,
    isDeletingEmpresa: deleteMutation.isPending,
    requestRemoverTermo,
    confirmRemoverTermo,
    cancelRemoverTermo,
    isRemovendoTermo: removerTermoAcordo.isPending,
    openCreateModal,
    openEditModal,
    closeModal,
    saveEmpresa,
    definirTermoAcordo,
    removerTermoAcordo,
    fornecedoresUsoConsumo, setFornecedoresUsoConsumo,
    register: form.register,
    errors: form.formState.errors,
    isSaving:
      form.formState.isSubmitting
      || createMutation.isPending
      || updateMutation.isPending,
  };
}
