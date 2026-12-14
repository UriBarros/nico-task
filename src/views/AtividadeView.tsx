import { useCallback, useEffect, useMemo, useState } from 'react';
import { ListChecks, MapPin, MessageCircle } from 'lucide-react';
import type { ItemAtividade } from '../types';
import { api, mensagemDeErro } from '../lib/api';
import { useEstado } from '../lib/store';
import { abrirTarefa, useUi } from '../lib/ui';
import { dataLonga, diaDe, hoje, horaDe, somarDias } from '../lib/datas';
import { Avatar, Carregando, Vazio } from '../components/Kit';

// Estrutura dominante: linha do tempo agrupada por dia, do mais novo para o mais velho.
// Por quê: a pergunta é "o que aconteceu e quem fez", e isso se lê em ordem de tempo.

type Periodo = 'hoje' | '7' | '30';
type Tipo = 'tudo' | 'tarefas' | 'visitas';

const PERIODOS: { id: Periodo; nome: string }[] = [
  { id: 'hoje', nome: 'Hoje' },
  { id: '7', nome: '7 dias' },
  { id: '30', nome: '30 dias' },
];
const TIPOS: { id: Tipo; nome: string }[] = [
  { id: 'tudo', nome: 'Tudo' },
  { id: 'tarefas', nome: 'Tarefas' },
  { id: 'visitas', nome: 'Visitas' },
];

export function AtividadeView() {
  const { eu } = useEstado();
  const { filtroPessoa, filtroCliente } = useUi();
  const [periodo, setPeriodo] = useState<Periodo>('7');
  const [tipo, setTipo] = useState<Tipo>('tudo');
  const [dados, setDados] = useState<{ itens: ItemAtividade[]; cortado: boolean } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const base = hoje();
  const de = periodo === 'hoje' ? base : somarDias(base, -(Number(periodo) - 1));

  const carregar = useCallback(async () => {
    try {
      const q = new URLSearchParams({ de, ate: base, tipo, pessoa: filtroPessoa, cliente: filtroCliente });
      setDados(await api.get<{ itens: ItemAtividade[]; cortado: boolean }>(`/api/atividade?${q}`));
      setErro(null);
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  }, [de, base, tipo, filtroPessoa, filtroCliente]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const porDia = useMemo(() => {
    const grupos: { dia: string; itens: ItemAtividade[] }[] = [];
    for (const i of dados?.itens ?? []) {
      const dia = diaDe(i.created_at);
      const ultimo = grupos[grupos.length - 1];
      if (ultimo?.dia === dia) ultimo.itens.push(i);
      else grupos.push({ dia, itens: [i] });
    }
    return grupos;
  }, [dados]);

  if (!eu) return null;

  const tituloDia = (d: string) => (d === base ? 'Hoje' : d === somarDias(base, -1) ? 'Ontem' : dataLonga(d));

  return (
    <div className="atividade">
      <div className="atividade-barra">
        <div className="segmentado" role="group" aria-label="Período">
          {PERIODOS.map((p) => (
            <button key={p.id} type="button" className={`segmento ${periodo === p.id ? 'on' : ''}`} aria-pressed={periodo === p.id} onClick={() => setPeriodo(p.id)}>
              {p.nome}
            </button>
          ))}
        </div>
        <div className="segmentado" role="group" aria-label="Tipo">
          {TIPOS.map((t) => (
            <button key={t.id} type="button" className={`segmento ${tipo === t.id ? 'on' : ''}`} aria-pressed={tipo === t.id} onClick={() => setTipo(t.id)}>
              {t.nome}
            </button>
          ))}
        </div>
      </div>

      {erro && <p className="erro-form">{erro}</p>}
      {!dados && !erro ? (
        <Carregando />
      ) : porDia.length === 0 ? (
        <Vazio
          titulo="Nada registrado neste período"
          texto="Aqui aparece o que a equipe faz: tarefas criadas, concluídas e excluídas, comentários, visitas marcadas, feitas e mudadas."
        />
      ) : (
        porDia.map((g) => (
          <section key={g.dia} className="atividade-dia">
            <h2>
              {tituloDia(g.dia)} <span className="num">{g.itens.length}</span>
            </h2>
            <ol className="atividade-lista">
              {g.itens.map((i) => {
                const Icone = i.entity === 'task' ? ListChecks : MapPin;
                const conteudo = (
                  <>
                    <span className="atividade-hora num">{horaDe(i.created_at)}</span>
                    {i.author_id ? <Avatar id={i.author_id} nome={i.author_name ?? '?'} /> : <span className="atividade-sem-autor" />}
                    <span className="atividade-texto">
                      <strong>{i.author_name ?? 'Alguém'}</strong> {i.texto}
                      {i.source === 'whatsapp' && (
                        <span className="chip atividade-canal">
                          <MessageCircle size={12} aria-hidden="true" /> pelo WhatsApp
                        </span>
                      )}
                    </span>
                    <Icone size={15} className="atividade-icone" aria-label={i.entity === 'task' ? 'Tarefa' : 'Visita'} />
                  </>
                );
                return (
                  <li key={i.id}>
                    {i.task_id ? (
                      <button type="button" className="atividade-item clicavel" onClick={() => abrirTarefa(i.task_id!)} title="Abrir a tarefa">
                        {conteudo}
                      </button>
                    ) : (
                      <div className="atividade-item">{conteudo}</div>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
        ))
      )}
      {dados?.cortado && <p className="campo-ajuda">Mostrando as 500 mais recentes. Escolha um período menor ou filtre por pessoa para ver o resto.</p>}
    </div>
  );
}
