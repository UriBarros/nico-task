import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Menu, Moon, Search, Sun, X } from 'lucide-react';
import type { Eu } from './types';
import { api, quandoPerderSessao } from './lib/api';
import { carregarTudo, definirEu, limparTudo, manterAtualizado, useEstado } from './lib/store';
import { abrirNovaTarefa, definirUi, fecharNovaTarefa, fecharTarefa, lerUi, reiniciarUiDaSessao, useUi } from './lib/ui';
import { navegar, useCaminho } from './lib/router';
import { ROTAS_ANTIGAS, grupoDe, rotaDe } from './lib/rotas';
import { dataLonga, definirFuso, hoje } from './lib/datas';
import { primeiroNome } from './lib/rotulos';
import { AuthTela } from './components/AuthTela';
import { Sidebar } from './components/Sidebar';
import { TaskDrawer } from './components/TaskDrawer';
import { NovaTarefa } from './components/NovaTarefa';
import { Toaster } from './components/Toaster';
import { ID_NOVA_TAREFA } from './components/AddTaskInline';
import { Logo } from './components/Logo';
import { PaginaPrioridades, PaginaTarefas } from './components/AbasDaPagina';
import { DashboardView } from './views/DashboardView';
import { EquipeView } from './views/EquipeView';
import { AjustesView } from './views/AjustesView';
import { PerfilView } from './views/PerfilView';
import { NicoView } from './views/NicoView';
import { ReuniaoView } from './views/ReuniaoView';

// Título da aba do navegador: fixo, não muda com a tela aberta
const TITULO_APP = 'to-do | Task.IA';

type Boot = { fase: 'carregando' } | { fase: 'fora'; primeiraConta: boolean } | { fase: 'dentro' } | { fase: 'erro'; msg: string };

export default function App() {
  const [boot, setBoot] = useState<Boot>({ fase: 'carregando' });

  const iniciar = useCallback(async () => {
    try {
      const e = await api.get<{ pessoa: Eu | null; precisaPrimeiraConta: boolean; fuso: string }>('/api/estado');
      definirFuso(e.fuso);
      if (e.pessoa) {
        definirEu(e.pessoa);
        setBoot({ fase: 'dentro' });
        void carregarTudo();
      } else {
        setBoot({ fase: 'fora', primeiraConta: e.precisaPrimeiraConta });
      }
    } catch {
      setBoot({ fase: 'erro', msg: 'Não consegui falar com o servidor do to-do.' });
    }
  }, []);

  useEffect(() => {
    void iniciar();
    quandoPerderSessao(() => {
      limparTudo();
      reiniciarUiDaSessao();
      setBoot({ fase: 'fora', primeiraConta: false });
    });
  }, [iniciar]);

  if (boot.fase === 'carregando') {
    return (
      <div className="tela-cheia">
        <Logo tamanho={40} />
      </div>
    );
  }
  if (boot.fase === 'erro') {
    return (
      <div className="tela-cheia">
        <p>{boot.msg}</p>
        <button type="button" className="btn" onClick={() => void iniciar()}>
          Tentar de novo
        </button>
      </div>
    );
  }
  if (boot.fase === 'fora') {
    document.title = TITULO_APP;
    return (
      <>
        <AuthTela
          primeiraConta={boot.primeiraConta}
          aoEntrar={(eu) => {
            definirEu(eu);
            setBoot({ fase: 'dentro' });
            void carregarTudo();
            if (location.pathname === '/' || location.pathname === '/auth') navegar('/dashboard', { substituir: true });
          }}
        />
        <Toaster />
      </>
    );
  }
  return (
    <>
      <LimiteDeErro telaCheia>
      <Shell
        aoSair={async () => {
          try {
            await api.post('/api/sair');
          } catch {
            /* sai mesmo assim */
          }
          limparTudo();
          reiniciarUiDaSessao();
          setBoot({ fase: 'fora', primeiraConta: false });
          navegar('/dashboard', { substituir: true });
        }}
      />
      </LimiteDeErro>
      <Toaster />
    </>
  );
}

function Shell({ aoSair }: { aoSair: () => void }) {
  const caminho = useCaminho();
  const { eu, pessoas, clientes, carregado } = useEstado();
  const { menuAberto, sidebarMini, tema, busca, filtroPessoa, filtroCliente } = useUi();
  const clientesAtivos = clientes.filter((c) => c.active);
  const buscaRef = useRef<HTMLInputElement>(null);

  // "/" vai para "Todas"; rota de Diretor aberta por gestor volta para "Todas"
  const rota = rotaDe(caminho);
  const grupo = grupoDe(caminho);
  useEffect(() => {
    const antiga = ROTAS_ANTIGAS[caminho];
    if (antiga) {
      // /kanban e /calendario viraram visões dentro de Tarefas
      definirUi({ visaoTarefas: antiga.visao });
      navegar(antiga.caminho, { substituir: true });
    } else if (caminho === '/' || caminho === '/auth' || (rota?.soCeo && eu?.role !== 'ceo')) navegar('/dashboard', { substituir: true });
  }, [caminho, rota, eu]);

  useEffect(() => manterAtualizado(), []);

  // Filtro de pessoa que sumiu (desativada) volta para "todos"
  useEffect(() => {
    if (filtroPessoa !== 'todos' && pessoas.length && !pessoas.some((p) => p.id === filtroPessoa)) definirUi({ filtroPessoa: 'todos' });
  }, [filtroPessoa, pessoas]);

  // Cliente do filtro foi apagado ou desativado: volta para todos
  useEffect(() => {
    if (carregado && filtroCliente !== 'todos' && filtroCliente !== 'sem' && !clientesAtivos.some((c) => c.id === filtroCliente)) {
      definirUi({ filtroCliente: 'todos' });
    }
  }, [carregado, filtroCliente, clientesAtivos]);

  // Atalhos: N = nova tarefa, / = busca, Esc = fecha
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement;
      const digitando = alvo.closest('input, textarea, select, [contenteditable="true"]');
      const camadaAberta = document.querySelector('.modal-fundo, .popover');
      if (e.key === 'Escape') {
        if (camadaAberta) return;
        const ui = lerUi();
        if (ui.tarefaAberta) fecharTarefa();
        else if (ui.novaTarefa.aberta) fecharNovaTarefa();
        else if (ui.menuAberto) definirUi({ menuAberto: false });
        return;
      }
      if (digitando || camadaAberta || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        const campo = document.getElementById(ID_NOVA_TAREFA) as HTMLInputElement | null;
        if (campo && !lerUi().tarefaAberta) campo.focus();
        else abrirNovaTarefa();
      } else if (e.key === '/') {
        e.preventDefault();
        buscaRef.current?.focus();
      }
    };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, []);

  if (!eu) return null;
  const ativos = pessoas.filter((p) => p.active);

  return (
    <div className={`app-shell ${sidebarMini ? 'sidebar-mini' : ''} ${menuAberto ? 'menu-aberto' : ''}`}>
      <button type="button" className="menu-fundo" aria-label="Fechar menu" tabIndex={-1} onClick={() => definirUi({ menuAberto: false })} />
      <Sidebar aoSair={aoSair} />
      <main className="main-area">
        <header className="moldura">
          <div className="topbar-left">
            <button type="button" className="topbar-menu-btn" onClick={() => definirUi({ menuAberto: true })} aria-label="Abrir menu">
              <Menu size={18} />
            </button>
            <div className="titulo-bloco">
              <h1 className="titulo-tela">{grupo?.titulo ?? rota?.titulo ?? (ROTAS_ANTIGAS[caminho] ? '' : 'Página não encontrada')}</h1>
              <p className="subtitulo-tela">{caminho === '/hoje' ? dataLonga(hoje()) : rota?.descricao}</p>
            </div>
          </div>
          <div className="moldura-acoes">
            <label className="busca">
              <Search size={16} aria-hidden="true" />
              <input
                ref={buscaRef}
                id="busca"
                type="search"
                placeholder="Buscar tarefa ou #código"
                value={busca}
                onChange={(e) => definirUi({ busca: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    definirUi({ busca: '' });
                    (e.target as HTMLInputElement).blur();
                  }
                }}
                aria-label="Buscar tarefas (atalho /)"
              />
              {busca ? (
                <button type="button" className="busca-limpar" onClick={() => definirUi({ busca: '' })} aria-label="Limpar busca">
                  <X size={14} />
                </button>
              ) : (
                <kbd>/</kbd>
              )}
            </label>
            {eu.role === 'ceo' && ativos.length > 1 && (
              <select
                className="filtro-pessoa"
                value={filtroPessoa}
                onChange={(e) => definirUi({ filtroPessoa: e.target.value })}
                aria-label="Ver tarefas de"
              >
                <option value="todos">Toda a equipe</option>
                {ativos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id === eu.id ? 'Só as minhas' : primeiroNome(p.name)}
                  </option>
                ))}
              </select>
            )}
            {clientesAtivos.length > 0 && (
              <select
                className={`filtro-pessoa ${filtroCliente !== 'todos' ? 'filtro-ativo' : ''}`}
                value={filtroCliente}
                onChange={(e) => definirUi({ filtroCliente: e.target.value })}
                aria-label="Ver demandas do cliente"
              >
                <option value="todos">Todos os clientes</option>
                {clientesAtivos.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value="sem">Sem cliente</option>
              </select>
            )}
            <div className="topbar-theme-pill" role="group" aria-label="Tema">
              <button type="button" className={`topbar-theme-btn ${tema === 'light' ? 'on' : ''}`} onClick={() => definirUi({ tema: 'light' })} aria-label="Tema claro" aria-pressed={tema === 'light'}>
                <Sun size={15} />
              </button>
              <button type="button" className={`topbar-theme-btn ${tema === 'dark' ? 'on' : ''}`} onClick={() => definirUi({ tema: 'dark' })} aria-label="Tema escuro" aria-pressed={tema === 'dark'}>
                <Moon size={15} />
              </button>
            </div>
          </div>
        </header>
        <div className="miolo">
          <LimiteDeErro key={caminho}>
            <Tela caminho={caminho} />
          </LimiteDeErro>
        </div>
      </main>
      <TaskDrawer />
      <NovaTarefa />
    </div>
  );
}

/** Coluna central de cada tela: listas e formulários mais estreitos (leitura), quadros mais largos. */
function Tela({ caminho }: { caminho: string }) {
  switch (caminho) {
    case '/hoje':
      return <PaginaTarefas modo="hoje" />;
    case '/inbox':
      return <PaginaTarefas modo="inbox" />;
    case '/proximos':
      return <PaginaTarefas modo="proximos" />;
    case '/todas':
    case '/':
      return <PaginaTarefas modo="todas" />;
    case '/kanban':
    case '/calendario':
      return null; // redireciona para Tarefas com a visão certa
    case '/produtividade':
    case '/triade':
      return <PaginaPrioridades />;
    case '/dashboard':
      return <DashboardView />;
    case '/nico':
      return <NicoView />;
    case '/reuniao':
      return <ReuniaoView />;
    case '/equipe':
      return <EquipeView />;
    case '/ajustes':
      return <AjustesView />;
    case '/perfil':
      return <PerfilView />;
    default:
      return (
        <div className="vazio">
          <strong>Página não encontrada</strong>
          <p>O endereço {caminho} não existe.</p>
          <button type="button" className="btn" onClick={() => navegar('/todas')}>
            Ir para Todas as tarefas
          </button>
        </div>
      );
  }
}

class LimiteDeErro extends Component<{ children: ReactNode; telaCheia?: boolean }, { erro: Error | null }> {
  state = { erro: null as Error | null };
  static getDerivedStateFromError(erro: Error) {
    return { erro };
  }
  componentDidCatch(erro: Error) {
    console.error('[tela]', erro);
  }
  render() {
    if (this.state.erro) {
      return (
        <div className={this.props.telaCheia ? 'tela-cheia' : 'vazio'}>
          <strong>Esta tela deu erro</strong>
          <p>Recarregue a página. Se continuar, avise quem cuida do sistema.</p>
          <button type="button" className="btn" onClick={() => location.reload()}>
            Recarregar
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
