export const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';

/** Erro da API: `message` é a mensagem de negócio devolvida pelo backend (sempre segura de mostrar). */
export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

export const apiRequest = async <T>(
  endpoint: string,
  options: RequestInit = {},
  tenantId?: string
): Promise<T> => {
  const url = `${API_BASE_URL}${endpoint}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (tenantId) {
    headers['x-tenant-id'] = tenantId;
  }

  const token = localStorage.getItem('authToken');
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(body?.error || `Falha na requisição (${response.status}).`, response.status);
  }

  return response.json();
};
