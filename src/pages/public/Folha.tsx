import React from 'react';
import { Link } from 'react-router-dom';

/** Moldura simples das páginas públicas que não pertencem a uma barbearia. */
export const Folha: React.FC<{ titulo: string; children: React.ReactNode }> = ({ titulo, children }) => (
  <div className="min-h-screen bg-background px-4 py-10">
    <main className="max-w-2xl mx-auto bg-surface-1 border border-border-subtle rounded-2xl p-6 sm:p-8">
      <h1 className="text-2xl sm:text-3xl font-serif font-bold text-text-primary mb-6">{titulo}</h1>
      <div className="space-y-4 text-text-secondary leading-relaxed">{children}</div>
      <nav className="mt-8 pt-4 border-t border-border-subtle flex gap-4 text-sm">
        <Link to="/" className="underline text-text-secondary">Início</Link>
        <Link to="/termos" className="underline text-text-secondary">Termos</Link>
        <Link to="/privacidade" className="underline text-text-secondary">Privacidade</Link>
      </nav>
    </main>
  </div>
);
