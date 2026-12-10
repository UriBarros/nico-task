import { useSyncExternalStore, type MouseEvent as EventoMouse } from 'react';

const ouvintes = new Set<() => void>();
const emitir = () => ouvintes.forEach((f) => f());
window.addEventListener('popstate', emitir);

export function navegar(caminho: string, { substituir = false } = {}) {
  if (caminho === location.pathname + location.search) return;
  if (substituir) history.replaceState({}, '', caminho);
  else history.pushState({}, '', caminho);
  window.scrollTo({ top: 0 });
  emitir();
}

export function useCaminho() {
  return useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => ouvintes.delete(f);
    },
    () => location.pathname,
  );
}

/** Para <a href> internos: navega sem recarregar, mas mantém ctrl/cmd+clique abrindo aba nova. */
export function aoClicarLink(e: EventoMouse<HTMLAnchorElement>, caminho: string, depois?: () => void) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  navegar(caminho);
  depois?.();
}
