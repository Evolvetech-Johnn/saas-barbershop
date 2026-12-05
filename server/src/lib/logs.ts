// Tokens de link assinado nunca vão para o log (são a "senha" do link).
export function limparUrl(url: string): string {
  return url.replace(/([?&]t=)[^&]+/g, '$1[oculto]');
}
