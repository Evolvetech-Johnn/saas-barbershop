import crypto from 'crypto';

// sem 0/O/1/l/I: a senha é lida e digitada por gente
const ALFABETO = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function gerarSenhaTemporaria(tamanho = 14): string {
  return Array.from({ length: tamanho }, () => ALFABETO[crypto.randomInt(ALFABETO.length)]).join('');
}
