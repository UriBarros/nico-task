import { useSyncExternalStore } from 'react';

export interface Aviso {
  id: number;
  tipo: 'ok' | 'erro' | 'info';
  texto: string;
}

let avisos: Aviso[] = [];
let proximo = 1;
const ouvintes = new Set<() => void>();
const emitir = () => ouvintes.forEach((f) => f());

function mostrar(tipo: Aviso['tipo'], texto: string, ms = 3200) {
  const id = proximo++;
  avisos = [...avisos.slice(-3), { id, tipo, texto }];
  emitir();
  setTimeout(() => fechar(id), ms);
}

export function fechar(id: number) {
  avisos = avisos.filter((a) => a.id !== id);
  emitir();
}

export const toast = {
  ok: (t: string) => mostrar('ok', t),
  erro: (t: string) => mostrar('erro', t, 5200),
  info: (t: string) => mostrar('info', t),
};

export function useAvisos() {
  return useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => ouvintes.delete(f);
    },
    () => avisos,
  );
}
