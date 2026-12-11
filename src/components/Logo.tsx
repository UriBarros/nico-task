/**
 * Marca do to-do: uma caixinha de tarefa com dois olhinhos em pílula.
 * Forma sólida, inclinada, sem boca: o "rosto" é só o olhar. Animado por CSS (`.logo-*` em styles.css):
 * flutua, balança de leve, pisca, olha para o lado e, de tempos em tempos, fecha os olhos em "^ ^",
 * como quem acabou de concluir uma tarefa. Cores só pelos tokens `--logo-*` (monocromática).
 */
export function Logo({ tamanho = 32, animado = true, sombra = true }: { tamanho?: number; animado?: boolean; sombra?: boolean }) {
  return (
    <svg
      width={tamanho}
      height={tamanho}
      viewBox="0 0 100 100"
      aria-hidden="true"
      className={`logo ${animado ? 'logo-animado' : ''}`}
    >
      {sombra && <ellipse className="logo-sombra" cx="50" cy="94" rx="28" ry="3.2" />}
      <g className="logo-corpo">
        <g className="logo-giro">
          {/* A caixinha (o "checkbox" do to-do) */}
          <rect className="logo-caixa" x="16" y="14" width="68" height="68" rx="22" />
          <g className="logo-olhar">
            <g className="logo-olhos-abertos">
              <rect className="logo-olho" x="36" y="41" width="9" height="20" rx="4.5" />
              <rect className="logo-olho" x="55" y="41" width="9" height="20" rx="4.5" />
            </g>
            {/* Tarefa concluída: os olhos viram "^ ^" */}
            <g className="logo-olhos-felizes">
              <path className="logo-olho-feliz" d="M35.5 55 Q40.5 45 45.5 55" />
              <path className="logo-olho-feliz" d="M54.5 55 Q59.5 45 64.5 55" />
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}
