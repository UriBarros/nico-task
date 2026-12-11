import { useMemo, useSyncExternalStore } from 'react';
import { ChevronLeft, ChevronRight, LogOut, Plus } from 'lucide-react';
import { MENU, type ItemMenu } from '../lib/rotas';
import { aoClicarLink, useCaminho } from '../lib/router';
import { useEstado } from '../lib/store';
import { abrirNovaTarefa, definirUi, useUi } from '../lib/ui';
import { atrasadas, daPessoa, deHoje } from '../lib/filtros';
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

  // Selo de Tarefas: atrasadas em vermelho; sem atraso, quantas são para hoje
  const contagens = useMemo(() => {
    const minhas = daPessoa(tarefas, filtroPessoa, eu);
    const base = hoje();
    return { hoje: deHoje(minhas, base).length, atrasadas: atrasadas(minhas, base).length };
  }, [tarefas, filtroPessoa, eu]);

  if (!eu) return null;
  const fecharMenu = () => definirUi({ menuAberto: false });
  const principais = MENU.filter((m) => !m.soCeo);
  const gestao = eu.role === 'ceo' ? MENU.filter((m) => m.soCeo) : [];

  const item = (r: ItemMenu) => {
    const Icone = r.icone;
    const ativo = r.caminhos.includes(caminho);
    const alerta = r.id === 'tarefas' && contagens.atrasadas > 0;
    const n = r.id === 'tarefas' ? (alerta ? contagens.atrasadas : contagens.hoje) : undefined;
    return (
      <a
        key={r.id}
        href={r.destino}
        className={`nav-item ${ativo ? 'active' : ''}`}
        aria-current={ativo ? 'page' : undefined}
        title={sidebarMini ? r.titulo : alerta ? `${n} atrasada${n === 1 ? '' : 's'}` : undefined}
        onClick={(e) => aoClicarLink(e, r.destino, fecharMenu)}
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
            <Logo tamanho={sidebarMini ? 36 : 46} />
            {!sidebarMini && (
              <span>
                <span className="brand-word">to-do</span>
                <span className="brand-sub">Task.ia</span>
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
          {principais.map(item)}
          {gestao.length > 0 && (sidebarMini ? <hr className="sb-divider" /> : <p className="sb-secao">Gestão</p>)}
          {gestao.map(item)}
        </nav>

        <div className={`sb-footer ${sidebarMini ? 'mini' : ''}`}>
          <a
            href="/perfil"
            className={`sb-eu ${caminho === '/perfil' ? 'ativo' : ''}`}
            title="Meu perfil"
            aria-current={caminho === '/perfil' ? 'page' : undefined}
            onClick={(e) => aoClicarLink(e, '/perfil', fecharMenu)}
          >
            <Avatar id={eu.id} nome={eu.name} tamanho="m" />
            {!sidebarMini && (
              <span className="sb-eu-texto">
                <strong>{eu.name}</strong>
                <small>Meu perfil</small>
              </span>
            )}
          </a>
          <button type="button" className="sb-footer-btn" onClick={aoSair} title="Sair">
            <LogOut size={15} />
            {!sidebarMini && 'Sair'}
          </button>
        </div>
      </aside>
    </div>
  );
}
