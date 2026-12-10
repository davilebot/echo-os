import Link from 'next/link';
import type {
  AnchorHTMLAttributes,
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';

import { cx } from './cx';
import { Icon, type IconName } from './icons';

export { cx };

/**
 * Peças base, no design system Echo × Apple (docs/DESIGN.md).
 *
 * Nada aqui usa hook: o arquivo serve a componentes de servidor e de cliente.
 * As peças com estado (folha modal, aviso com desfazer, ⌘K) moram em arquivos
 * próprios marcados com 'use client'.
 *
 * Tamanhos de botão, campo e texto são os da Echo (38, 32, 28 de altura). A
 * validação da ferramenta atual ensinou que aumentá-los não dá acabamento, dá
 * zoom: o respiro vem só de espaço.
 */

/* =============================================================================
   Botões
   ========================================================================== */

type Variant = 'primary' | 'secondary' | 'subtle' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

/*
 * O principal é o bloco de chumbo com texto teal, a assinatura da Echo. No
 * escuro ele inverte pelos papéis (`bg-pri`), sem variante própria.
 */
const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-pri text-pri-fg shadow-[inset_0_1px_0_rgb(255_255_255/0.08),0_1px_2px_rgb(20_23_27/0.18)] hover:bg-pri-hover disabled:opacity-40',
  secondary: 'bg-surface text-fg-2 shadow-xs ring-1 ring-line hover:bg-hover hover:text-fg disabled:opacity-50',
  subtle: 'bg-selected text-fg-2 hover:bg-fill hover:text-fg disabled:opacity-50',
  ghost: 'text-fg-2 hover:bg-fill-soft hover:text-fg disabled:opacity-50',
  danger: 'bg-surface text-bad ring-1 ring-bad/25 hover:bg-bad-soft disabled:opacity-50',
};

const SIZES: Record<Size, string> = {
  sm: 'h-8 gap-1.5 px-3 text-[13px] rounded-ctl',
  md: 'h-9.5 gap-2 px-3.5 text-[13.5px] rounded-ctl',
  lg: 'h-11 gap-2 px-5 text-sm rounded-xl',
};

const BASE =
  'inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap select-none cursor-pointer ' +
  'transition-[background-color,color,transform,box-shadow] duration-150 ease-out active:scale-[0.985] ' +
  'disabled:cursor-not-allowed disabled:active:scale-100 [&_svg]:size-4';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  /** Cápsula: só para a ação que a tela existe para fazer. Uma por tela. */
  capsule?: boolean;
  /** Atalho mostrado dentro do botão, como tecla. */
  shortcut?: string;
};

function buttonClass(variant: Variant, size: Size, capsule?: boolean, shortcut?: boolean) {
  return cx(BASE, SIZES[size], VARIANTS[variant], capsule && '!rounded-full', capsule && shortcut && 'pr-2');
}

export function Button({ variant = 'primary', size = 'md', capsule, shortcut, className, children, type = 'button', ...props }: ButtonProps) {
  return (
    <button type={type} {...props} className={cx(buttonClass(variant, size, capsule, Boolean(shortcut)), className)}>
      {children}
      {shortcut ? <Kbd tone="onDark">{shortcut}</Kbd> : null}
    </button>
  );
}

export function ButtonLink({
  variant = 'primary',
  size = 'md',
  capsule,
  className,
  href,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; variant?: Variant; size?: Size; capsule?: boolean }) {
  return <Link href={href} {...props} className={cx(buttonClass(variant, size, capsule), className)} />;
}

/** Botão redondo só de ícone. `glass` é o botão de ferramenta da barra (Apple). */
export function IconButton({
  label,
  icon,
  glass,
  badge,
  className,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & { label: string; icon: IconName; glass?: boolean; badge?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      aria-label={label}
      title={label}
      className={cx(
        'relative grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-fg-2 transition-colors hover:text-fg',
        glass ? 'glass' : 'bg-surface shadow-xs ring-1 ring-line',
        className,
      )}
    >
      <Icon name={icon} />
      {badge ? <span className="absolute top-2 right-2 size-[7px] rounded-full bg-accent-mark ring-2 ring-surface" /> : null}
    </button>
  );
}

export function Kbd({ children, tone }: { children: ReactNode; tone?: 'onDark' }) {
  return (
    <kbd
      className={cx(
        'inline-grid h-5 min-w-5 place-items-center rounded-[5px] px-1.5 font-sans text-[10.5px] font-medium',
        tone === 'onDark' ? 'bg-white/10 text-current opacity-80' : 'bg-surface text-fg-3 ring-1 ring-line',
      )}
    >
      {children}
    </kbd>
  );
}

/* =============================================================================
   Estrutura de página
   ========================================================================== */

/**
 * Cabeçalho da tela: gruda no topo, com o título grande da Apple. O limite com
 * o conteúdo não é um traço: é um desfoque curto quando a lista passa por baixo.
 */
export function PageHeader({ eyebrow, title, actions }: { eyebrow?: ReactNode; title: ReactNode; actions?: ReactNode }) {
  return (
    <header
      className={cx(
        'sticky top-0 z-30 px-5 pt-6 pb-4 md:px-12 md:pt-10 md:pb-6',
        'bg-canvas md:bg-canvas/80 md:backdrop-blur-xl md:backdrop-saturate-150',
        "after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-3.5 after:bg-linear-to-b after:from-canvas/70 after:to-transparent after:content-['']",
      )}
    >
      {/* Mesma largura do conteúdo: o título alinha com o que vem embaixo. */}
      <div className="mx-auto flex w-full max-w-[1180px] flex-wrap items-end gap-x-8 gap-y-4">
        {/* A base de 15rem faz as ações descerem no celular em vez de passarem por cima do título. */}
        <div className="min-w-0 flex-1 basis-60">
          {eyebrow ? <div className="caps">{eyebrow}</div> : null}
          <h1 className="mt-1.5 font-display text-[28px] leading-tight font-bold tracking-[-0.035em] text-balance md:text-[34px]">{title}</h1>
        </div>
        {/* No celular as ações descem para a linha de baixo em vez de esmagar o título. */}
        {actions ? <div className="flex min-w-0 flex-wrap items-center gap-3">{actions}</div> : null}
      </div>
    </header>
  );
}

export function PageBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('mx-auto grid w-full max-w-[1180px] gap-6 px-5 pt-4 pb-36 md:px-12', className)}>{children}</div>;
}

/* =============================================================================
   Superfícies
   ========================================================================== */

export function Card({
  title,
  actions,
  footer,
  padded = true,
  className,
  children,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  /** `false` para conteúdo que vai até a borda: listas, tabelas. */
  padded?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cx('overflow-hidden rounded-card bg-surface shadow-surface', className)}>
      {title ? (
        <header className="flex items-center justify-between gap-4 border-b border-line-soft px-6 py-5 md:px-7">
          <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      <div className={cx(padded && 'p-6 md:p-7')}>{children}</div>
      {footer ? <footer className="border-t border-line-soft bg-sunken/60 px-6 py-4 md:px-7 text-[12.5px] text-fg-3">{footer}</footer> : null}
    </section>
  );
}

/**
 * Estado vazio que ensina: diz o que vai aparecer aqui e qual é o primeiro
 * passo. Nunca uma tela em branco.
 */
export function EmptyState({ icon, title, description, action }: { icon?: IconName; title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-card bg-surface px-8 py-20 text-center shadow-surface">
      {icon ? (
        <div className="mb-5 grid size-11 place-items-center rounded-full bg-surface text-fg-2 shadow-[0_0_0_1px_var(--line),0_1px_2px_rgb(20_23_27/0.06),0_3px_8px_-3px_rgb(20_23_27/0.1)]">
          <Icon name={icon} />
        </div>
      ) : null}
      <p className="text-[15px] font-medium">{title}</p>
      {description ? <p className="mt-2 max-w-md text-[13px] leading-relaxed text-pretty text-fg-3">{description}</p> : null}
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx('skeleton', className)} />;
}

/* =============================================================================
   Campos
   ========================================================================== */

export function Field({ label, hint, error, htmlFor, children }: { label: string; hint?: string; error?: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="grid gap-2">
      <label htmlFor={htmlFor} className="text-[12.5px] font-medium text-fg-2">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-[12px] text-bad">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[12px] text-fg-3">{hint}</p>
      ) : null}
    </div>
  );
}

/* O campo é "afundado" (mais escuro que o entorno): recebe conteúdo. */
const CONTROL =
  'w-full rounded-ctl bg-sunken px-3.5 text-[14px] text-fg ring-1 ring-line ring-inset placeholder:text-fg-4 ' +
  'transition-shadow focus:ring-brand-600 focus:shadow-[0_0_0_3px_rgb(20_216_192/0.18)] disabled:opacity-50';

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(CONTROL, 'h-10', className)} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx(CONTROL, 'min-h-24 py-2.5 leading-relaxed', className)} />;
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} className={cx(CONTROL, 'h-10 cursor-pointer appearance-none pr-8', className)}
      style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%236b7480' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M8 9l4-4 4 4M8 15l4 4 4-4'/%3E%3C/svg%3E")`, backgroundRepeat: 'no-repeat', backgroundPosition: 'right 10px center', backgroundSize: '12px' }}>
      {children}
    </select>
  );
}

/* =============================================================================
   Sinalização
   ========================================================================== */

export type BadgeTone = 'gray' | 'brand' | 'red' | 'amber' | 'green' | 'blue' | 'lilac';

const BADGES: Record<BadgeTone, string> = {
  gray: 'bg-fill text-fg-2',
  brand: 'bg-accent-soft text-accent',
  red: 'bg-bad-soft text-bad',
  amber: 'bg-warn-soft text-warn',
  green: 'bg-ok-soft text-ok',
  blue: 'bg-blue-soft text-blue',
  lilac: 'bg-lilac-soft text-lilac',
};

export function Badge({ tone = 'gray', dot, pulse, children, className }: { tone?: BadgeTone; dot?: boolean; pulse?: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={cx('inline-flex h-6 items-center gap-1.5 rounded-full px-3 text-[11.5px] font-medium whitespace-nowrap', BADGES[tone], className)}>
      {dot ? <span aria-hidden className={cx('size-1.5 rounded-full bg-current', pulse && 'animate-[breathe_2s_ease-in-out_infinite]')} /> : null}
      {children}
    </span>
  );
}

/**
 * Barra de progresso do dia: feito (teal), na fila (teal claro), o resto até a
 * meta (vazio) e o traço de onde deveria estar pelo horário.
 */
export function ProgressBar({ done, pending = 0, total, marker, label }: { done: number; pending?: number; total: number; marker?: number; label: string }) {
  const pct = (n: number) => `${Math.min(100, Math.max(0, (n / Math.max(total, 1)) * 100))}%`;
  return (
    <div role="img" aria-label={label} className="relative h-2 rounded-full bg-selected">
      {pending > 0 ? <span className="absolute inset-y-0 left-0 rounded-full bg-pending" style={{ width: pct(done + pending) }} /> : null}
      <span className="absolute inset-y-0 left-0 rounded-full bg-accent-mark" style={{ width: pct(done) }} />
      {marker !== undefined ? <span className="absolute -inset-y-1.5 w-0.5 rounded-full bg-fg" style={{ left: pct(marker) }} /> : null}
    </div>
  );
}

/** Controle segmentado (Apple): alternar vistas da mesma coisa. */
export function SegmentedControl<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string }>; onChange?: (value: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-ctl bg-fill-soft p-[3px]">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange?.(option.value)}
          className={cx(
            'h-7 cursor-pointer rounded-[7px] px-3 text-[12.5px] font-medium whitespace-nowrap transition-colors',
            option.value === value ? 'bg-surface text-fg shadow-xs ring-1 ring-line' : 'text-fg-3 hover:text-fg-2',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/* =============================================================================
   Domínio
   ========================================================================== */

export type TrailStep = { by: 'pessoa' | 'robo'; state: 'feito' | 'agora' | 'respondeu' | 'depois' };

/**
 * O trilho da cadência: a régua de uma pessoa numa linha. Círculo é o que a
 * pessoa faz, quadrado é o que o robô faz; cheio é feito, anel teal é agora.
 */
export function Trail({ steps, label }: { steps: TrailStep[]; label: string }) {
  return (
    <span role="img" aria-label={label} className="flex items-center gap-[5px]">
      {steps.map((step, index) => (
        <i
          key={index}
          className={cx(
            'size-2 shrink-0',
            step.by === 'robo' ? 'rounded-[2px]' : 'rounded-full',
            step.state === 'feito' && 'bg-fg-2',
            step.state === 'respondeu' && 'bg-blue-mark',
            step.state === 'agora' && 'bg-accent-mark shadow-[0_0_0_2px_var(--surface),0_0_0_3.5px_var(--accent-mark)]',
            step.state === 'depois' && 'shadow-[inset_0_0_0_1.5px_var(--color-slate-300)]',
          )}
        />
      ))}
    </span>
  );
}

/**
 * Uma etapa da fila: cartão próprio, com a faixa do título dentro dele. O
 * número dá a ordem de trabalho; a etapa atual leva o número em chumbo e teal.
 */
export function StageCard({ index, title, count, current, extra, children }: { index: number; title: string; count: number; current?: boolean; extra?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="overflow-hidden rounded-card bg-surface shadow-surface">
      <div className="flex items-center gap-3 border-b border-line-soft bg-sunken px-5 py-3.5">
        <span className={cx('grid size-5 place-items-center rounded-full text-[11px] font-semibold', current ? 'bg-pri text-pri-fg' : 'bg-fill text-fg-2')}>{index}</span>
        <b className="text-[14px] font-semibold">{title}</b>
        <span className="text-[12px] font-semibold text-fg-3 tabular-nums">{count}</span>
        {extra}
      </div>
      <div className="p-2">{children}</div>
    </section>
  );
}

/** Ícone do canal: círculo neutro com sombra curta. A cor fica para o estado. */
export function ChannelIcon({ icon, label }: { icon: IconName; label: string }) {
  return (
    <span title={label} className="grid size-8 shrink-0 place-items-center rounded-full bg-surface text-fg-2 shadow-[0_0_0_1px_var(--line),0_1px_2px_rgb(20_23_27/0.06),0_3px_8px_-3px_rgb(20_23_27/0.1)]">
      <Icon name={icon} className="size-4" />
    </span>
  );
}
