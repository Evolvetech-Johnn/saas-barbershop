import React, { useEffect, useState } from 'react';
import { useTenant } from '@/context/TenantContext';
import { clienteService } from '@/services/clienteService';
import { useConfirm } from '@/components/ui/ConfirmDialog';
import { formatarDia, passouDoCiclo, ResumoCliente } from '@/utils/retorno';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ClienteCard } from '@/components/clientes/ClienteCard';
import { ClienteForm } from '@/components/clientes/ClienteForm';
import { useClientes } from '@/hooks/useClientes';
import { Cliente } from '@/types/cliente';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { Search, Plus, Users } from 'lucide-react';

export const ClientesPage: React.FC = () => {
  const [busca, setBusca] = useState('');
  const { clientes, criarCliente, atualizarCliente, excluirCliente } = useClientes();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [clienteSelecionado, setClienteSelecionado] = useState<Cliente | null>(null);

  const confirmar = useConfirm();
  const { tenant } = useTenant();
  const [resumo, setResumo] = useState<Record<string, ResumoCliente> | null>(null); // null = sem acesso ou indisponível
  const [soSumidos, setSoSumidos] = useState(false);

  useEffect(() => {
    if (!tenant) return;
    clienteService
      .getResumo(tenant.id)
      .then((lista) => setResumo(Object.fromEntries(lista.map((r) => [r.clienteId, r]))))
      .catch(() => setResumo(null));
  }, [tenant]);

  const sumidos = clientes.filter((c) => passouDoCiclo(resumo?.[c.id]));
  const clientesFiltrados = (soSumidos ? sumidos : clientes).filter((cliente) =>
    cliente.nome.toLowerCase().includes(busca.toLowerCase()) ||
    (cliente.telefone && cliente.telefone.includes(busca))
  );

  const handleOpenNew = () => {
    setClienteSelecionado(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (cliente: Cliente) => {
    setClienteSelecionado(cliente);
    setIsModalOpen(true);
  };

  const handleSave = async (data: Partial<Cliente>) => {
    if (clienteSelecionado) {
      return atualizarCliente((clienteSelecionado as any)._id || clienteSelecionado.id, data);
    } else {
      return criarCliente(data);
    }
  };

  const handleDelete = async (id: string) => {
    if (await confirmar({ titulo: 'Arquivar cliente?', descricao: 'Ele sai da lista, mas o histórico é mantido.', confirmar: 'Arquivar', destrutivo: true })) {
      excluirCliente(id);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader 
        title="Clientes" 
        description={`${clientes.length} clientes cadastrados`}
        action={
          <Button onClick={handleOpenNew} className="gap-2">
            <Plus className="w-4 h-4" /> Novo Cliente
          </Button>
        }
      />

      <div className="max-w-md relative">
        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
          <Search className="h-5 w-5 text-text-muted" />
        </div>
        <Input
          className="pl-10"
          placeholder="Buscar por nome ou telefone..."
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
      </div>

      {resumo && (
      <div className="flex gap-2" role="group" aria-label="Filtrar clientes">
        <Button size="sm" variant={soSumidos ? 'ghost' : 'secondary'} aria-pressed={!soSumidos} onClick={() => setSoSumidos(false)}>Todos</Button>
        <Button size="sm" variant={soSumidos ? 'secondary' : 'ghost'} aria-pressed={soSumidos} onClick={() => setSoSumidos(true)}>Para chamar de volta ({sumidos.length})</Button>
      </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {clientesFiltrados.map((cliente) => (
          <ClienteCard
            key={(cliente as any)._id || cliente.id}
            nome={cliente.nome}
            telefone={cliente.telefone}
            email={cliente.email}
            totalAtendimentos={resumo ? resumo[cliente.id]?.atendimentos ?? 0 : null}
            ultimoAtendimento={!resumo ? '—' : resumo[cliente.id] ? formatarDia(resumo[cliente.id].ultimo) : 'Nunca'}
            cicloDias={resumo?.[cliente.id]?.cicloDias}
            chamarDeVolta={passouDoCiclo(resumo?.[cliente.id])}
            aniversario={cliente.dataNascimento ? formatarDia(String(cliente.dataNascimento).slice(0, 10)).slice(0, 5) : undefined}
            onEdit={() => handleOpenEdit(cliente)}
            onDelete={() => handleDelete((cliente as any)._id || cliente.id)}
          />
        ))}
        {clientesFiltrados.length === 0 && (
          <div className="col-span-full">
            <EmptyState 
              icon={Users}
              title={busca || soSumidos ? "Nenhum cliente encontrado" : "Sua carteira de clientes está vazia"}
              description={soSumidos ? "Ninguém passou da hora de voltar." : busca ? "Tente buscar por outro termo." : "Cadastre seu primeiro cliente para começar."}
              actionLabel={busca || soSumidos ? undefined : "Novo Cliente"}
              onAction={busca || soSumidos ? undefined : handleOpenNew}
            />
          </div>
        )}
      </div>

      <ClienteForm
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSave}
        cliente={clienteSelecionado}
      />
    </div>
  );
};
