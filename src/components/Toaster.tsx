import { createPortal } from 'react-dom';
import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { fechar, useAvisos } from '../lib/toast';

export function Toaster() {
  const avisos = useAvisos();
  return createPortal(
    <div className="toaster" aria-live="polite" aria-atomic="false">
      {avisos.map((a) => (
        <div key={a.id} className={`toast toast-${a.tipo}`} role={a.tipo === 'erro' ? 'alert' : 'status'}>
          {a.tipo === 'ok' ? <CheckCircle2 size={16} /> : a.tipo === 'erro' ? <XCircle size={16} /> : <Info size={16} />}
          <span>{a.texto}</span>
          <button type="button" onClick={() => fechar(a.id)} aria-label="Fechar aviso">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}
