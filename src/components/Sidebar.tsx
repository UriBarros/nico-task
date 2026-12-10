import { useMemo, useSyncExternalStore } from 'react';
import { ChevronLeft, ChevronRight, LogOut, Plus } from 'lucide-react';
import { ROTAS } from '../lib/rotas';
import { aoClicarLink, useCaminho } from '../lib/router';
import { useEstado } from '../lib/store';
import { abrirNovaTarefa, definirUi, useUi } from '../lib/ui';
import { atrasadas, daCaixa, daPessoa, deHoje } from '../lib/filtros';
import { hoje } from '../lib/datas';
import { Logo } from './Logo';
import { Avatar } from './Kit';

const TELA_ESTREITA = '(max-width: 1024px)';

/** Até 1024px a barra vira gaveta e aparece sempre inteira, mesmo com o modo mini ligado no desktop. */
function useTelaEstreita() {
  return useSyncExternalStore(
    (avisar) => {
      const mq = window.matchMedia(TELA_ESTREITA);
      mq.addEventListener('change', avisar);
      return () => mq.removeEventListener('change', avisar);
    },
    () => window.matchMedia(TELA_ESTREITA).matches,
  );
}

export function Sidebar({ aoSair }: { aoSair: () => void }) {
  const caminho = useCaminho();
  const { sidebarMini: miniPreferido, filtroPessoa } = useUi();
  // Hook sempre chamado (nunca dentro de && ou if): a ordem dos hooks não pode mudar entre renders
  const telaEstreita = useTelaEstreita();
  const sidebarMini = miniPreferido && !telaEstreita;
  const { eu, tarefas } = useEstado();

  const contagens = useMemo(() => {
    const minhas = daPessoa(tarefas, filtroPessoa, eu);
    const base = hoje();
    return {
      '/hoje': deHoje(minhas, base).length + atrasadas(minhas, base).length,
      '/inbox': daCaixa(minhas).length,
      '/todas': minhas.filter((t) => t.status !== 'done').length,
      atrasadas: atrasadas(minhas, base).length,
    };
  }, [tarefas, filtroPessoa, eu]);

  if (!eu) return null;
  const fecharMenu = () => definirUi({ menuAberto: false });
  const itens = ROTAS.filter((r) => r.menu);
  const extras = ROTAS.filter((r) => !r.menu && (!r.soCeo || eu.role === 'ceo'));

  const item = (r: (typeof ROTAS)[number]) => {
    const Icone = r.icone;
    const ativo = caminho === r.caminho;
    const n = (contagens as Record<string, number>)[r.caminho];
    const alerta = (r.caminho === '/inbox' && n > 0) || (r.caminho === '/hoje' && contagens.atrasadas > 0);
    return (
      <a
        key={r.caminho}
        href={r.caminho}
        className={`nav-item ${ativo ? 'active' : ''}`}
        aria-current={ativo ? 'page' : undefined}
        title={sidebarMini ? r.titulo : undefined}
        onClick={(e) => aoClicarLink(e, r.caminho, fecharMenu)}
      >
        <span className="nav-item-left">
          <Icone size={18} aria-hidden="true" />
          {!sidebarMini && <span>{r.titulo}</span>}
        </span>
        {n !== undefined && n > 0 && (sidebarMini ? alerta && <span className="nav-badge-dot">{n}</span> : <span className={alerta ? 'nav-badge-red' : 'nav-count'}>{n}</span>)}
      </a>
    );
  };

  return (
    <div className="sidebar-wrap">
      <button
        type="button"
        className="sb-mid-toggle"
        onClick={() => definirUi({ sidebarMini: !miniPreferido })}
        aria-label={sidebarMini ? 'Expandir barra lateral' : 'Recolher barra lateral'}
        title={sidebarMini ? 'Expandir barra lateral' : 'Recolher barra lateral'}
      >
        {sidebarMini ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
      </button>
      <aside className={`sidebar ${sidebarMini ? 'mini' : ''}`} aria-label="Navegação principal">
        <div className="brand-bar">
          <a href="/todas" className="brand-left" onClick={(e) => aoClicarLink(e, '/todas', fecharMenu)}>
            <Logo tamanho={32} />
            {!sidebarMini && (
              <span>
                <span className="brand-word">Central de Tarefas</span>
                <span className="brand-sub">Nico Task · IA</span>
              </span>
            )}
          </a>
        </div>

        {sidebarMini ? (
          <button type="button" className="sb-mini-cta" onClick={() => abrirNovaTarefa()} aria-label="Nova tarefa (N)" title="Nova tarefa (N)">
            <Plus size={18} />
          </button>
        ) : (
          <button type="button" className="btn btn-acao btn-largo" onClick={() => abrirNovaTarefa()}>
            <Plus size={16} /> Nova tarefa <kbd>N</kbd>
          </button>
        )}

        <nav className="nav-list">
          {!sidebarMini && <p className="sb-secao">Tarefas</p>}
          {itens.slice(0, 4).map(item)}
          {!sidebarMini && <p className="sb-secao">Visões</p>}
          {sidebarMini && <hr className="sb-divider" />}
          {itens.slice(4).map(item)}
          {extras.length > 0 && (sidebarMini ? <hr className="sb-divider" /> : <p className="sb-secao">Conta</p>)}
          {extras.map(item)}
        </nav>

        <div className={`sb-footer ${sidebarMini ? 'mini' : ''}`}>
          <div className="sb-eu">
            <Avatar id={eu.id} nome={eu.name} tamanho="m" />
            {!sidebarMini && (
              <span className="sb-eu-texto">
                <strong>{eu.name}</strong>
                <small>{eu.email}</small>
              </span>
            )}
          </div>
          <button type="button" className="sb-footer-btn" onClick={aoSair} title="Sair">
            <LogOut size={15} />
            {!sidebarMini && 'Sair'}
          </button>
        </div>
      </aside>
    </div>
  );
}
