import React from 'react';
import { Link } from 'react-router-dom';
import { Folha } from './Folha';

export const NaoEncontradaPage: React.FC = () => (
  <Folha titulo="Página não encontrada">
    <p>O endereço não existe ou mudou.</p>
    <p><Link className="underline" to="/">Voltar ao início</Link></p>
  </Folha>
);
