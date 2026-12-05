import React from 'react';

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { erro: boolean }> {
  state = { erro: false };

  static getDerivedStateFromError() {
    return { erro: true };
  }

  render() {
    if (!this.state.erro) return this.props.children;
    return (
      <div role="alert" className="min-h-screen bg-background flex flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-2xl font-serif font-bold text-text-primary">Algo deu errado nesta tela</h1>
        <p className="text-text-secondary max-w-sm">Recarregue a página. Se continuar, avise o suporte.</p>
        <button onClick={() => window.location.reload()} className="min-h-[44px] px-4 rounded-md bg-accent text-background font-medium">
          Recarregar
        </button>
      </div>
    );
  }
}
