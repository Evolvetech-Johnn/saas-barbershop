// O que a vitrine pode prometer depende do que está LIGADO em produção (lido no build).
export const EMAIL_ATIVO = import.meta.env.VITE_EMAIL_ATIVO === 'yes';
/** WhatsApp comercial, só dígitos com DDI (ex.: 5543999999999). Vazio = sem botão de contato. */
export const CONTATO_WHATSAPP = (import.meta.env.VITE_CONTATO_WHATSAPP || '').replace(/\D/g, '');
