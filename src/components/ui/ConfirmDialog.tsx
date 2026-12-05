import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { Modal } from './Modal';
import { Button } from './Button';

interface Opcoes {
  titulo: string;
  descricao: string;
  confirmar: string;
  destrutivo?: boolean;
}
type Confirmar = (o: Opcoes) => Promise<boolean>;

const Ctx = createContext<Confirmar | null>(null);

export const ConfirmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [opcoes, setOpcoes] = useState<Opcoes | null>(null);
  const resolver = useRef<((v: boolean) => void) | undefined>(undefined);

  const confirmar = useCallback<Confirmar>((o) => {
    setOpcoes(o);
    return new Promise((resolve) => (resolver.current = resolve));
  }, []);

  // estável: o Modal reinstala o foco quando onClose muda
  const responder = useCallback((v: boolean) => {
    resolver.current?.(v);
    resolver.current = undefined;
    setOpcoes(null);
  }, []);
  const cancelar = useCallback(() => responder(false), [responder]);

  return (
    <Ctx.Provider value={confirmar}>
      {children}
      <Modal isOpen={!!opcoes} onClose={cancelar} title={opcoes?.titulo}>
        <p className="text-text-secondary mb-6">{opcoes?.descricao}</p>
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={cancelar}>Voltar</Button>
          <Button variant={opcoes?.destrutivo ? 'danger' : 'primary'} onClick={() => responder(true)}>
            {opcoes?.confirmar}
          </Button>
        </div>
      </Modal>
    </Ctx.Provider>
  );
};

export function useConfirm(): Confirmar {
  const c = useContext(Ctx);
  if (!c) throw new Error('useConfirm deve ser usado dentro de ConfirmProvider');
  return c;
}
