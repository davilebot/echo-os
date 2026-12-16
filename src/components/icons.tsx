import { cx } from './cx';

/**
 * Ícones de traço 1,6, os mesmos desenhos da ferramenta atual. Um conjunto só:
 * emoji muda de desenho a cada sistema e traz cor própria.
 */
export const ICONS = {
  calendario: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  lapis: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  inicio: 'M4 11l8-7 8 7v9h-5v-5h-6v5H4z',
  hoje: 'M5 12l4 4L19 6',
  conversas: 'M21 12a8 8 0 01-11.6 7.1L4 20.5l1.4-5.1A8 8 0 1121 12z',
  pessoas:
    'M16 19v-1.5a3.5 3.5 0 00-3.5-3.5h-5A3.5 3.5 0 004 17.5V19m13-11a3 3 0 010 6M10 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7z',
  cadencias: 'M4 20h4v-4h4v-4h4V8h4',
  funil: 'M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v11h-4z',
  resultados: 'M4 20V10m6 10V4m6 16v-7m4 7H3',
  ajustes: 'M4 6h10m4 0h2M4 12h2m4 0h10M4 18h10m4 0h2M14 4v4M6 10v4M14 16v4',
  console: 'M4 7l8-4 8 4v10l-8 4-8-4V7zm8 8a3 3 0 100-6 3 3 0 000 6z',
  busca: 'M11 18a7 7 0 100-14 7 7 0 000 14zm9 2l-4-4',
  sino: 'M6 16V11a6 6 0 0112 0v5l1.5 2h-15zM10 20.5a2 2 0 004 0',
  ligar: 'M5 4h3l2 5-2.5 1.5a11 11 0 005 5L14 13l5 2v3a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z',
  email: 'M4 6h16v12H4zM4.5 7l7.5 6 7.5-6',
  linkedin: 'M5 9v10M5 5v.01M10 19v-6a3 3 0 016 0v6M10 9v10M4 3h16a1 1 0 011 1v16a1 1 0 01-1 1H4a1 1 0 01-1-1V4a1 1 0 011-1z',
  sair: 'M15 17l5-5-5-5M20 12H9M12 4H7a2 2 0 00-2 2v12a2 2 0 002 2h5',
  fechar: 'M6 6l12 12M18 6L6 18',
  setas: 'M8 9l4-4 4 4M8 15l4 4 4-4',
  chevron: 'M9 6l6 6-6 6',
  mais: 'M12 5v14M5 12h14',
  relogio: 'M12 20.5a8.5 8.5 0 100-17 8.5 8.5 0 000 17zM12 7.5V12l3 2',
  sol: 'M12 16a4 4 0 100-8 4 4 0 000 8zM12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4l1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  auto: 'M12 20.5a8.5 8.5 0 100-17 8.5 8.5 0 000 17zM12 3.5v17M12 7h4.5M12 11h7M12 15h6.5',
  lua: 'M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z',
  nota: 'M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4',
  tarefa: 'M4 5h16v14H4zM8 12l3 3 5-6',
  voltar: 'M15 6l-6 6 6 6',
  expandir: 'M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7',
  reuniao: 'M8 11a3 3 0 100-6 3 3 0 000 6zm8 0a3 3 0 100-6 3 3 0 000 6zM3 19v-1a4 4 0 014-4h2a4 4 0 014 4v1m2-5h1a4 4 0 014 4v1',
  aviso: 'M12 9v4m0 4h.01M10.3 4.3L2.6 18a2 2 0 001.7 3h15.4a2 2 0 001.7-3L13.7 4.3a2 2 0 00-3.4 0z',
  // A alça de arrastar: seis pontos (traço curto e grosso vira ponto com a ponta redonda).
  alca: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  empresa: 'M3 21h18M5 21V5a1 1 0 011-1h7a1 1 0 011 1v16M14 21V10h4a1 1 0 011 1v10M8 8h3M8 12h3M8 16h3',
  envios: 'M21 4L10 14M21 4l-7 17-4-7-7-4z',
  servidor: 'M4 5h16v6H4zM4 13h16v6H4zM8 8h.01M8 16h.01',
  pontos: 'M5 12h.01M12 12h.01M19 12h.01',
  caixa: 'M4 13h4l1.5 3h5L16 13h4M4 13l2.5-8h11l2.5 8v6H4z',
  estrela: 'M12 4l2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z',
  espaco: 'M4 7a2 2 0 012-2h4l2 2h6a2 2 0 012 2v8a2 2 0 01-2 2H6a2 2 0 01-2-2z',
  livro: 'M12 6.5C10 5 6.5 4.6 4 5.4v13c2.5-.8 6-.4 8 1.1 2-1.5 5.5-1.9 8-1.1v-13c-2.5-.8-6-.4-8 1.1zm0 0v13',
  grafo: 'M6 7a2 2 0 100-4 2 2 0 000 4zm12 4a2 2 0 100-4 2 2 0 000 4zM8 21a2 2 0 100-4 2 2 0 000 4zM7.6 6.2l8.6 2.6M7.3 17.3l-.9-10.3m9.9 2.8L9.4 17.6',
  quadro: 'M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v6h-4z',
  lista: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  lixeira: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  tabela: 'M4 5h16v14H4zM4 10h16M4 15h16M10 5v14',
  linha: 'M4 6h8M8 12h10M6 18h7',
  pagina: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
  contrato: 'M7 3h10v18H7zM10 8h4M10 12h4M10 16h2',
  dinheiro: 'M4 7h16v10H4zM12 14.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM7 10v.01M17 14v.01',
  alvo: 'M12 20a8 8 0 100-16 8 8 0 000 16zm0-4a4 4 0 100-8 4 4 0 000 8zm0-3.5a.5.5 0 100-1 .5.5 0 000 1z',
  link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
  bloqueio: 'M6 11h12v9H6zM9 11V8a3 3 0 016 0v3',

} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className={cx('size-[18px] shrink-0', className)}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

/** A marca: a palavra em display e o arco de eco em teal. */
export function Logo() {
  return (
    <span className="flex items-center gap-2">
      <span className="font-display text-[19px] leading-none font-bold tracking-[-0.03em] text-fg">echo</span>
      <svg viewBox="0 0 28 24" aria-hidden className="h-[18px] w-[21px] shrink-0">
        <circle cx="10" cy="16" r="5" className="fill-brand-400" />
        <path d="M10 3a13 13 0 0113 13v5h-6" className="stroke-brand-400" strokeWidth={5} fill="none" />
      </svg>
    </span>
  );
}
