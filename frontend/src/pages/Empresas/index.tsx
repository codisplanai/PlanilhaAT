import React from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Building2,
  Plus,
  Search,
  Edit2,
  Trash2,
  X,
} from 'lucide-react';

import { getErrorMessage } from '../../api/client';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Modal } from '../../components/ui/Modal';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { LoadingSpinner } from '../../components/feedback/LoadingSpinner';
import { EmptyState } from '../../components/feedback/EmptyState';
import { ErrorAlert } from '../../components/feedback/ErrorAlert';
import { PageHeader } from '../../components/layout/PageHeader';
import { formatCNPJ, formatDate, formatPercent, maskCNPJ } from '../../lib/formatters';
import { UFS_BRASIL } from '../../constants/domain';
import type { User } from '../../types/auth';
import { useEmpresasPage } from './useEmpresasPage';

export const EmpresasPage: React.FC = () => {
  const outlet = useOutletContext<{ user?: User } | null>();
  const isAdmin = outlet?.user?.role === 'admin';

  const {
    empresasQuery: { isLoading, error },
    perfisQuery: { error: perfisError },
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
    openTermoModal: handleOpenTermoModal,
    closeTermoModal,
    saveTermo: handleSalvarTermo,
    isSavingTermo,
    requestDeleteEmpresa,
    confirmDeleteEmpresa,
    cancelDeleteEmpresa,
    isDeletingEmpresa,
    requestRemoverTermo,
    confirmRemoverTermo,
    cancelRemoverTermo,
    isRemovendoTermo,
    openCreateModal: handleOpenCreateModal,
    openEditModal: handleOpenEditModal,
    closeModal: handleCloseModal,
    saveEmpresa,
    fornecedoresUsoConsumo, setFornecedoresUsoConsumo,
    register,
    errors,
    isSaving,
  } = useEmpresasPage();

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Building2 className="w-5 h-5 text-blue-700" />}
        title="Empresas Clientes"
        description="Gerenciamento das empresas atendidas pelo escritório contábil e vinculação aos perfis fiscais"
        action={
          <Button onClick={handleOpenCreateModal} leftIcon={<Plus className="w-4 h-4" />}>
            Cadastrar Empresa
          </Button>
        }
      />

      {perfisError && (
        <ErrorAlert
          title="Erro ao carregar perfis"
          message={getErrorMessage(perfisError)}
        />
      )}
      {deleteError && (
        <ErrorAlert
          title="Erro ao excluir empresa"
          message={deleteError}
          onDismiss={() => setDeleteError(null)}
        />
      )}
      {removerTermoError && (
        <ErrorAlert
          title="Erro ao remover termo de acordo"
          message={removerTermoError}
          onDismiss={() => setRemoverTermoError(null)}
        />
      )}

      {/* Filters Bar */}
      <Card className="p-3.5">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
            <input
              type="text"
              aria-label="Buscar por Razão Social, CNPJ ou UF"
              placeholder="Buscar por Razão Social, CNPJ ou UF..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-8 py-2 text-base sm:text-sm min-h-[40px] bg-slate-50/70 border border-slate-200/90 rounded-lg focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-500/15 focus:border-blue-600 transition-all text-slate-900 placeholder:text-slate-400"
            />
            {searchTerm && (
              <button
                type="button"
                aria-label="Limpar busca"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 p-1 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="w-full sm:w-52">
            <select
              aria-label="Filtrar por Estado (UF)"
              value={ufFilter}
              onChange={(e) => setUfFilter(e.target.value)}
              className="w-full px-3 py-2 text-base sm:text-sm min-h-[40px] bg-slate-50/70 border border-slate-200/90 rounded-lg focus:bg-white focus:outline-none focus:ring-4 focus:ring-blue-500/15 focus:border-blue-600 text-slate-700 cursor-pointer transition-all"
            >
              <option value="">Todas as UFs</option>
              {UFS_BRASIL.map((uf) => (
                <option key={uf} value={uf}>
                  Estado: {uf}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      {/* Main Table Content */}
      {isLoading ? (
        <LoadingSpinner message="Carregando empresas cadastradas..." />
      ) : error ? (
        <ErrorAlert message={getErrorMessage(error)} />
      ) : filteredEmpresas.length === 0 ? (
        searchTerm || ufFilter ? (
          <EmptyState
            title="Nenhuma empresa encontrada"
            description="Nenhum resultado corresponde aos filtros informados. Tente ajustar o termo de busca."
            actionLabel="Limpar Filtros"
            onAction={() => {
              setSearchTerm('');
              setUfFilter('');
            }}
          />
        ) : (
          <EmptyState
            icon={<Building2 className="w-7 h-7 text-blue-700" />}
            title="Nenhuma empresa cadastrada ainda"
            description="Cadastre as empresas atendidas pela contabilidade para vincular os perfis de cálculo e processar as notas fiscais."
            actionLabel="Cadastrar Primeira Empresa"
            onAction={handleOpenCreateModal}
          />
        )
      ) : (
        <div className="bg-white border border-slate-200/80 rounded-xl shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs divide-y divide-slate-100">
              <thead className="bg-slate-50/70 text-slate-500 font-bold uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="py-3.5 px-4">Razão Social</th>
                  <th className="py-3.5 px-4 font-mono">CNPJ</th>
                  <th className="py-3.5 px-4 font-mono">Inscrição Estadual</th>
                  <th className="py-3.5 px-4 text-center">UF</th>
                  <th className="py-3.5 px-4">Perfil de Regras</th>
                  <th className="py-3.5 px-4">Termo de Acordo</th>
                  <th className="py-3.5 px-4 text-center">Status</th>
                  <th className="py-3.5 px-4">Cadastro</th>
                  <th className="py-3.5 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100/80">
                {filteredEmpresas.map((empresa) => (
                  <tr
                    key={empresa.id}
                    className="hover:bg-slate-50/70 transition-colors group"
                  >
                    <td className="py-3.5 px-4 font-semibold text-slate-900">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{empresa.razao_social}</span>
                        {empresa.optante_simples_nacional && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            Simples Nacional
                          </span>
                        )}
                        {empresa.atividade === 'industria' && (
                          <span
                            className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-teal-50 text-teal-800 border border-teal-200"
                            title="Indústria: gera apenas a planilha de DIFAL (uso/consumo e ativo)"
                          >
                            Indústria
                          </span>
                        )}
                        {empresa.a_ori_fixa_parcial != null && (
                          <span
                            className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200"
                            title="Acordo com a SEFAZ: A.ORI fixa em toda a Antecipação Parcial"
                          >
                            A.ORI Parcial {formatPercent(empresa.a_ori_fixa_parcial)}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono font-medium text-slate-600">
                      {formatCNPJ(empresa.cnpj)}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-slate-600">
                      {empresa.inscricao_estadual ? (
                        <span className="font-semibold text-slate-800">{empresa.inscricao_estadual}</span>
                      ) : (
                        <span className="text-slate-400 italic">Não informada</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <span className="inline-block font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded text-[10px] border border-slate-200">
                        {empresa.uf}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-slate-700">
                      <span className="text-blue-950 font-medium">
                        {getPerfilNome(empresa.perfil_regras_id)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      {empresa.termo_acordo ? (
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded text-[11px] border border-emerald-200">
                            {formatPercent(empresa.termo_acordo.aliquota)}
                          </span>
                          {empresa.termo_acordo.descricao && (
                            <span className="text-slate-500 text-[11px] truncate max-w-[120px]" title={empresa.termo_acordo.descricao}>
                              {empresa.termo_acordo.descricao}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenTermoModal(empresa)}
                            className="p-1 text-slate-400 hover:text-blue-700 hover:bg-blue-50 rounded cursor-pointer"
                            title="Editar termo de acordo"
                          >
                            <Edit2 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={!isAdmin}
                            onClick={() => requestRemoverTermo(empresa)}
                            className={`p-1 rounded transition-colors ${
                              isAdmin
                                ? 'text-slate-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer'
                                : 'text-slate-300 opacity-40 cursor-not-allowed'
                            }`}
                            title={isAdmin ? 'Remover termo de acordo' : 'Exclusão restrita a administradores'}
                            aria-label={isAdmin ? `Remover termo de acordo da empresa ${empresa.razao_social}` : 'Exclusão restrita a administradores'}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-slate-400 hover:text-blue-700 text-[11px] h-6 px-1.5"
                          onClick={() => handleOpenTermoModal(empresa)}
                          leftIcon={<Plus className="w-3 h-3" />}
                        >
                          Cadastrar
                        </Button>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      {empresa.ativo ? (
                        <Badge variant="success" size="sm" dot>
                          Ativa
                        </Badge>
                      ) : (
                        <Badge variant="neutral" size="sm" dot>
                          Inativa
                        </Badge>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-slate-500 text-[11px]">
                      {formatDate(empresa.criado_em)}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(empresa)}
                          className="p-1.5 text-slate-400 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                          title="Editar empresa"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!isAdmin}
                          onClick={() => requestDeleteEmpresa(empresa)}
                          className={`p-1.5 rounded-lg transition-colors ${
                            isAdmin
                              ? 'text-slate-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer'
                              : 'text-slate-300 opacity-40 cursor-not-allowed'
                          }`}
                          title={isAdmin ? 'Remover empresa' : 'Exclusão restrita a administradores'}
                          aria-label={isAdmin ? `Remover empresa ${empresa.razao_social}` : 'Exclusão restrita a administradores'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-3 bg-slate-50/50 border-t border-slate-100 text-xs text-slate-500 flex justify-between items-center">
            <span>
              Total de <strong>{filteredEmpresas.length}</strong> empresa(s) listada(s)
            </span>
          </div>
        </div>
      )}

      {/* Modal de Cadastro / Edição */}
      <Modal
        isOpen={modalOpen}
        onClose={handleCloseModal}
        title={editingEmpresa ? 'Editar Empresa' : 'Cadastrar Nova Empresa'}
        subtitle="Informe os dados cadastrais da empresa e vincule ao perfil fiscal compartilhado"
        maxWidth="xl"
      >
        {errorMessage && (
          <ErrorAlert
            title="Erro ao salvar empresa"
            message={errorMessage}
            onDismiss={() => setErrorMessage(null)}
          />
        )}

        <form onSubmit={saveEmpresa} className="space-y-4">
          <div>
            <Input
              label="Razão Social"
              placeholder="Ex: Comercial de Alimentos Bahia LTDA"
              {...register('razao_social')}
              error={errors.razao_social?.message}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-1">
              <Input
                label="CNPJ (14 dígitos)"
                placeholder="00.000.000/0000-00"
                maxLength={18}
                {...register('cnpj', {
                  onChange: (e) => {
                    e.target.value = maskCNPJ(e.target.value);
                  },
                })}
                error={errors.cnpj?.message}
              />
            </div>

            <div className="sm:col-span-1">
              <Input
                label="Inscrição Estadual (I.E.)"
                placeholder="Ex: 83592715"
                {...register('inscricao_estadual')}
                error={errors.inscricao_estadual?.message}
              />
            </div>

            <div className="sm:col-span-1">
              <Select
                label="Estado (UF)"
                options={UFS_BRASIL.map((uf) => ({ value: uf, label: uf }))}
                {...register('uf')}
                error={errors.uf?.message}
              />
            </div>
          </div>

          <div>
            <Select
              label="Perfil de Regras Fiscais Vinculado"
              placeholder="Selecione um perfil..."
              options={perfis.map((p) => ({
                value: p.id,
                label: `${p.nome} ${p.descricao ? `(${p.descricao})` : ''}`,
              }))}
              {...register('perfil_regras_id', { valueAsNumber: true })}
              error={errors.perfil_regras_id?.message}
              helperText="O perfil define as alíquotas padrão por estado e as exceções por NCM compartilhadas."
            />
          </div>

          <div>
            <Select
              label="Atividade"
              options={[
                { value: 'comercio', label: 'Comércio' },
                { value: 'industria', label: 'Indústria' },
              ]}
              {...register('atividade')}
              error={errors.atividade?.message}
              helperText="Indústria não recolhe Antecipação Parcial nem Tributária: gera apenas a DIFAL de uso/consumo e ativo imobilizado."
            />
          </div>

          <div className="p-3 bg-amber-50/70 border border-amber-200/90 rounded-lg space-y-1">
            <div className="flex items-center gap-2.5">
              <input
                type="checkbox"
                id="optante_simples_nacional"
                className="rounded-md border-amber-300 text-amber-600 focus:ring-amber-500 h-4 w-4 cursor-pointer"
                {...register('optante_simples_nacional')}
              />
              <label
                htmlFor="optante_simples_nacional"
                className="text-xs text-amber-950 font-bold cursor-pointer select-none"
              >
                Optante pelo Simples Nacional
              </label>
            </div>
            <p className="text-[11px] text-amber-800/90 pl-6.5">
              Aplica automaticamente o desconto legal de 20% no valor devido de Antecipação Parcial e utiliza os modelos oficiais do Simples Nacional (RP-154 / RP-156).
            </p>
          </div>

          <div className="p-3 bg-blue-50/60 border border-blue-200/80 rounded-lg">
            <Input
              label="A.ORI fixa na Antecipação Parcial (%)"
              placeholder="Vazio: usa a alíquota do XML"
              inputMode="decimal"
              {...register('a_ori_fixa_parcial')}
              error={errors.a_ori_fixa_parcial?.message}
              helperText="Acordo com a SEFAZ. Substitui a alíquota de origem do XML em todas as planilhas de Antecipação Parcial. Informe em percentual, ex: 12."
            />
          </div>

          <details className="rounded-lg border border-slate-200 p-3">
            <summary className="cursor-pointer font-semibold text-sm text-slate-800">
              Benefícios fiscais — bebidas alcoólicas
            </summary>
            <div className="mt-3 space-y-3">
              <p className="text-sm font-semibold text-slate-800">Decreto BA 7.799/2000 — Art. 3º-F</p>
              <p className="text-xs text-slate-600">Antecipação Parcial. Habilitação exclusiva desta empresa; não é herdada do perfil.</p>
              <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
                <input type="checkbox" {...register('beneficio_ativo')} />
                Ativar benefício fiscal
              </label>
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" {...register('beneficio_confirmado')} />
                Confirmo que a empresa possui habilitação fiscal específica para o Art. 3º-F.
              </label>
              <p className="rounded-lg bg-slate-50 p-2 text-xs text-slate-600">Carga efetiva de referência: 15,88% (27% com redução de 41,176%); FCP incluso. Confirme a habilitação, as condições de faturamento e as vedações legais aplicáveis ao período. Validação automática inicial limitada a 2026.</p>
              <details className="rounded-lg border border-slate-200 p-3">
                <summary className="cursor-pointer text-sm font-medium">Informações complementares (opcionais)</summary>
                <div className="mt-3 space-y-3">
                  <Input label="Credenciamento" maxLength={255} {...register('beneficio_credenciamento')} />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input label="Início da vigência" type="date" {...register('beneficio_inicio')} />
                    <Input label="Fim da vigência" type="date" {...register('beneficio_fim')} />
                  </div>
                  <label className="block text-sm text-slate-700">Observações
                    <textarea className="mt-1 w-full rounded-lg border border-slate-300 p-2" rows={2} maxLength={2000} {...register('beneficio_observacoes')} />
                  </label>
                </div>
              </details>
            </div>
          </details>

          <details className="rounded-lg border border-slate-200 p-3">
            <summary className="cursor-pointer font-semibold text-sm text-slate-800">
              Fornecedores de uso e consumo ({fornecedoresUsoConsumo.length})
            </summary>
            <p className="mt-2 text-xs text-slate-500">CNPJs exclusivos desta empresa. Direcionam para DIFAL os itens de NF-e interestadual que correspondem aos NCMs cadastrados (ou todos, se não houver filtro).</p>
            <div className="mt-3 space-y-3">
              {fornecedoresUsoConsumo.map((item, index) => (
                <div key={index} className="rounded-lg border border-slate-200 p-3 space-y-2">
                  <Input label="CNPJ do fornecedor" value={maskCNPJ(item.cnpj)} maxLength={18}
                    onChange={e => setFornecedoresUsoConsumo(prev => prev.map((v, i) => i === index ? { ...v, cnpj: e.target.value.replace(/\D/g, '').slice(0, 14) } : v))} />
                  <Input label="Nome (opcional)" value={item.nome} maxLength={255}
                    onChange={e => setFornecedoresUsoConsumo(prev => prev.map((v, i) => i === index ? { ...v, nome: e.target.value } : v))} />
                  <label className="block text-xs font-medium text-slate-700">
                    Modo de direcionamento
                    <select className="mt-1 block w-full rounded-lg border border-slate-300 p-2 text-sm" value={item.modo}
                      onChange={e => setFornecedoresUsoConsumo(prev => prev.map((v, i) => i === index ? { ...v, modo: e.target.value === 'automatico' ? 'automatico' : 'confirmacao' } : v))}>
                      <option value="confirmacao">Solicitar confirmação</option>
                      <option value="automatico">Direcionar automaticamente</option>
                    </select>
                  </label>
                  <div className="rounded-lg bg-slate-50 p-3 space-y-2">
                    <p className="text-sm font-semibold">NCMs de uso e consumo ({item.ncms?.length ?? 0})</p>
                    <p className="text-xs text-slate-600">4 dígitos = prefixo; 8 dígitos = código exato. Sem NCM, todos os itens do fornecedor são elegíveis.</p>
                    {(item.ncms ?? []).map((entry, ncmIndex) => (
                      <div key={ncmIndex} className="grid gap-2 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
                        <Input label="NCM (4 ou 8 dígitos)" value={entry.ncm} maxLength={8} inputMode="numeric"
                          onChange={e => setFornecedoresUsoConsumo(prev => prev.map((v, i) => i === index ? { ...v, ncms: (v.ncms ?? []).map((n, j) => j === ncmIndex ? { ...n, ncm: e.target.value.replace(/\D/g, '').slice(0, 8) } : n) } : v))} />
                        <Input label="Descrição (opcional)" value={entry.descricao ?? ''} maxLength={255}
                          onChange={e => setFornecedoresUsoConsumo(prev => prev.map((v, i) => i === index ? { ...v, ncms: (v.ncms ?? []).map((n, j) => j === ncmIndex ? { ...n, descricao: e.target.value } : n) } : v))} />
                        <Button type="button" size="sm" variant="ghost" onClick={() => setFornecedoresUsoConsumo(prev => prev.map((v, i) => i === index ? { ...v, ncms: (v.ncms ?? []).filter((_, j) => j !== ncmIndex) } : v))}>Remover NCM</Button>
                      </div>
                    ))}
                    <Button type="button" size="sm" variant="outline" disabled={(item.ncms?.length ?? 0) >= 500}
                      onClick={() => setFornecedoresUsoConsumo(prev => prev.map((v, i) => i === index ? { ...v, ncms: [...(v.ncms ?? []), { ncm: '', descricao: '' }] } : v))}>+ Adicionar NCM</Button>
                  </div>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setFornecedoresUsoConsumo(prev => prev.filter((_, i) => i !== index))}>
                    Remover fornecedor
                  </Button>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" disabled={fornecedoresUsoConsumo.length >= 500}
                onClick={() => setFornecedoresUsoConsumo(prev => [...prev, { cnpj: '', nome: '', modo: 'confirmacao' }])}>
                + Adicionar fornecedor
              </Button>
            </div>
          </details>

          <div className="pt-2 flex items-center gap-2.5">
            <input
              type="checkbox"
              id="ativo"
              className="rounded-md border-slate-300 text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer"
              {...register('ativo')}
            />
            <label htmlFor="ativo" className="text-xs text-slate-700 font-medium cursor-pointer select-none">
              Empresa ativa para geração de planilhas
            </label>
          </div>

          <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-3">
            <Button type="button" variant="outline" onClick={handleCloseModal}>
              Cancelar
            </Button>
            <Button
              type="submit"
              isLoading={isSaving}
            >
              {editingEmpresa ? 'Salvar Alterações' : 'Cadastrar Empresa'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal de Termo de Acordo */}
      <Modal
        isOpen={empresaTermo !== null}
        onClose={closeTermoModal}
        title={empresaTermo?.termo_acordo ? 'Editar Termo de Acordo' : 'Cadastrar Termo de Acordo'}
        subtitle={`Empresa: ${empresaTermo?.razao_social ?? ''}`}
      >
        {erroTermo && (
          <ErrorAlert
            title="Erro ao salvar termo de acordo"
            message={erroTermo}
            onDismiss={() => setErroTermo(null)}
          />
        )}

        <form onSubmit={handleSalvarTermo} className="space-y-4">
          <Input
            label="Alíquota"
            value={aliquotaTermo}
            onChange={(e) => setAliquotaTermo(e.target.value)}
            placeholder="12,06"
            helperText="Aceita 12,06 ou 0.1206. Alíquota de destino própria desta empresa. Vale para todas as mercadorias, exceto as que tiverem redução por produto cadastrada no perfil de regras."
            required
          />
          <Input
            label="Identificação do Termo / Legislação (opcional)"
            value={descricaoTermo}
            onChange={(e) => setDescricaoTermo(e.target.value)}
            placeholder="Termo de Acordo nº 123/2025"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={closeTermoModal}>
              Cancelar
            </Button>
            <Button type="submit" isLoading={isSavingTermo}>
              Salvar Termo
            </Button>
          </div>
        </form>
      </Modal>

      {/* Confirmação de Exclusão de Empresa */}
      <ConfirmDialog
        isOpen={Boolean(empresaParaExcluir)}
        onClose={cancelDeleteEmpresa}
        onConfirm={confirmDeleteEmpresa}
        title="Excluir Empresa"
        message={`Tem certeza de que deseja remover permanentemente a empresa "${empresaParaExcluir?.razao_social}" (${empresaParaExcluir ? formatCNPJ(empresaParaExcluir.cnpj) : ''})? Esta ação não pode ser desfeita.`}
        confirmLabel="Sim, Excluir Empresa"
        cancelLabel="Cancelar"
        variant="danger"
        isLoading={isDeletingEmpresa}
      />

      {/* Confirmação de Remoção de Termo de Acordo */}
      <ConfirmDialog
        isOpen={Boolean(termoParaRemover)}
        onClose={cancelRemoverTermo}
        onConfirm={confirmRemoverTermo}
        title="Remover Termo de Acordo"
        message={`Tem certeza de que deseja remover o termo de acordo da empresa "${termoParaRemover?.razao_social}"? A alíquota especial de destino será removida.`}
        confirmLabel="Sim, Remover Termo"
        cancelLabel="Cancelar"
        variant="danger"
        isLoading={isRemovendoTermo}
      />
    </div>
  );
};
