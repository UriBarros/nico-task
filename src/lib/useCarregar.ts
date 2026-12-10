import { useCallback, useEffect, useRef, useState } from 'react';
import { mensagemDeErro } from './api';

/** Leitura pontual (telas de ajustes): estado de carga, erro e recarregar. */
export function useCarregar<T>(buscar: () => Promise<T>) {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const ref = useRef(buscar);
  ref.current = buscar;
  const pedido = useRef(0);

  const recarregar = useCallback(async () => {
    const n = ++pedido.current;
    try {
      const d = await ref.current();
      if (n === pedido.current) {
        setDados(d);
        setErro(null);
      }
    } catch (e) {
      if (n === pedido.current) setErro(mensagemDeErro(e));
    }
  }, []);

  useEffect(() => {
    void recarregar();
  }, [recarregar]);

  return { dados, erro, recarregar, setDados };
}
