export class ErroApi extends Error {
  status: number;
  dados: unknown;
  constructor(status: number, mensagem: string, dados?: unknown) {
    super(mensagem);
    this.status = status;
    this.dados = dados;
  }
}

type Metodo = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** Avisado quando a sessão cai (401): o App volta para a tela de entrar. */
let aoPerderSessao: (() => void) | null = null;
export function quandoPerderSessao(fn: () => void) {
  aoPerderSessao = fn;
}

async function pedir<T>(metodo: Metodo, rota: string, corpo?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(rota, {
      method: metodo,
      credentials: 'same-origin',
      headers: corpo === undefined ? { Accept: 'application/json' } : { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
  } catch {
    throw new ErroApi(0, 'Sem conexão com o servidor. Confira a internet e tente de novo.');
  }
  let dados: any = null;
  try {
    dados = await r.json();
  } catch {
    dados = null;
  }
  if (!r.ok) {
    if (r.status === 401 && !rota.startsWith('/api/entrar') && !rota.startsWith('/api/estado')) aoPerderSessao?.();
    throw new ErroApi(r.status, dados?.error || `Erro ${r.status}`, dados);
  }
  return dados as T;
}

export const api = {
  get: <T>(rota: string) => pedir<T>('GET', rota),
  post: <T>(rota: string, corpo: unknown = {}) => pedir<T>('POST', rota, corpo),
  put: <T>(rota: string, corpo: unknown) => pedir<T>('PUT', rota, corpo),
  patch: <T>(rota: string, corpo: unknown) => pedir<T>('PATCH', rota, corpo),
  delete: <T>(rota: string) => pedir<T>('DELETE', rota),
};

export function mensagemDeErro(e: unknown): string {
  if (e instanceof ErroApi) return e.message;
  if (e instanceof Error) return e.message;
  return 'Algo deu errado.';
}
