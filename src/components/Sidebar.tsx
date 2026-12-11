import { useMemo, useRef, useSyncExternalStore } from 'react';
import { Camera, ChevronLeft, ChevronRight, LogOut, Plus } from 'lucide-react';
import { MENU, type ItemMenu } from '../lib/rotas';
import { aoClicarLink, useCaminho } from '../lib/router';
import { useEstado } from '../lib/store';
import { abrirNovaTarefa, definirUi, useUi } from '../lib/ui';
import { atrasadas, daPessoa, deHoje } from '../lib/filtros';
import { hoje } from '../lib/datas';
import { Logo } from './Logo';
import { Avatar } from './Kit';
import { trocarMinhaFoto } from '../lib/foto';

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
  const { sidebarMini: miniPreferido, filtroPessoa, filtroCliente } = useUi();
  // Hook sempre chamado (nunca dentro de && ou if): a ordem dos hooks não pode mudar entre renders
  const telaEstreita = useTelaEstreita();
  const sidebarMini = miniPreferido && !telaEstreita;
  const { eu, tarefas, pessoas } = useEstado();
  const entradaFoto = useRef<HTMLInputElement>(null);

  // Selo de Tarefas: atrasadas em vermelho; sem atraso, quantas são para hoje
  const contagens = useMemo(() => {
    const minhas = daPessoa(tarefas, filtroPessoa, eu, filtroCliente);
    const base = hoje();
    return { hoje: deHoje(minhas, base).length, atrasadas: atrasadas(minhas, base).length };
  }, [tarefas, filtroPessoa, filtroCliente, eu]);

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
          <a href="/dashboard" className="brand-left" onClick={(e) => aoClicarLink(e, '/dashboard', fecharMenu)}>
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
          <button type="button" className="sb-mini-cta" onClick={() => abrirNovaTarefa()} aria-label="Nova tarefa" title="Nova tarefa">
            <Plus size={18} />
          </button>
        ) : (
          <button type="button" className="btn btn-acao btn-largo" onClick={() => abrirNovaTarefa()}>
            <Plus size={16} /> Nova tarefa
          </button>
        )}

        <nav className="nav-list">
          {principais.map(item)}
          {gestao.length > 0 && (sidebarMini ? <hr className="sb-divider" /> : <p className="sb-secao">Gestão</p>)}
          {gestao.map(item)}
        </nav>

        <div className={`sb-footer ${sidebarMini ? 'mini' : ''}`}>
          <div className={`sb-eu-linha ${pessoas.find((p) => p.id === eu.id)?.foto ? 'com-foto' : ''}`}>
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
          {/* Atalho para a foto: sem foto fica sempre à vista; com foto, aparece ao passar o mouse */}
          <button
            type="button"
            className="sb-foto-btn"
            onClick={() => entradaFoto.current?.click()}
            aria-label="Trocar foto de perfil"
            title="Trocar foto de perfil"
          >
            <Camera size={11} aria-hidden="true" />
          </button>
          <input
            ref={entradaFoto}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(e) => {
              void trocarMinhaFoto(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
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
