import { useId } from 'react';
import type { SocialNetwork } from '../types.ts';

/**
 * Marca de cada rede (Instagram e LinkedIn) para a gestão reconhecer a conta de relance.
 * Desenho simplificado em SVG (24×24), nas cores oficiais de cada rede.
 */

/** Ícone colorido: quadrado arredondado com o fundo da rede e o símbolo em branco. */
export function NetworkMark({ network, size = 20 }: { network: SocialNetwork; size?: number }) {
  const id = useId().replace(/:/g, '');
  if (network === 'INSTAGRAM') {
    return (
      <svg className="netmark" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <defs>
          <radialGradient id={`ig${id}`} cx="0.3" cy="1.07" r="1.3">
            <stop offset="0" stopColor="#fdf497" />
            <stop offset="0.08" stopColor="#fdf497" />
            <stop offset="0.45" stopColor="#fd5949" />
            <stop offset="0.6" stopColor="#d6249f" />
            <stop offset="0.9" stopColor="#285aeb" />
          </radialGradient>
        </defs>
        <rect width="24" height="24" rx="6" fill={`url(#ig${id})`} />
        <InstagramGlyph />
      </svg>
    );
  }
  return (
    <svg className="netmark" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect width="24" height="24" rx="5" fill="#0a66c2" />
      <LinkedInGlyph />
    </svg>
  );
}

/** Só o símbolo, em branco (vai sobre o fundo da rede). */
export function InstagramGlyph() {
  return (
    <g fill="none" stroke="#fff" strokeWidth="1.9">
      <rect x="5" y="5" width="14" height="14" rx="4.2" />
      <circle cx="12" cy="12" r="3.3" />
      <circle cx="16.3" cy="7.7" r="0.6" fill="#fff" stroke="none" />
    </g>
  );
}

export function LinkedInGlyph() {
  return (
    <g fill="#fff">
      <circle cx="7.4" cy="7.3" r="1.65" />
      <rect x="6" y="9.6" width="2.8" height="8.6" rx="0.3" />
      <path d="M10.9 9.6h2.7v1.2c.45-.8 1.45-1.45 2.9-1.45 2.75 0 3.35 1.8 3.35 4.1v4.75h-2.8v-4.2c0-1.05-.15-2.05-1.5-2.05-1.35 0-1.8.95-1.8 2.05v4.2h-2.85z" />
    </g>
  );
}

/** Nome da rede com o ícone na frente. */
export function NetworkLabel({ network, name, size = 16 }: { network: SocialNetwork; name: string; size?: number }) {
  return (
    <span className="netlabel">
      <NetworkMark network={network} size={size} />
      {name}
    </span>
  );
}
