/** "1.234,56" | "1234.56" | "R$ 10" -> centavos inteiros; null se não for um valor válido e >= 0. */
export function paraCentavos(texto: string): number | null {
  let s = texto.replace(/R\$|\s/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

export const formatarCentavos = (c: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(c / 100);
