import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-lot',
  template: `
    <svg viewBox="0 0 320 300" role="img" aria-label="A brass tram bell on a bracket">
      <defs>
        <linearGradient id="brass" x1="0" x2="1"><stop stop-color="#ffe27a" /><stop offset=".45" stop-color="#ffcf3f" /><stop offset="1" stop-color="#e88b1c" /></linearGradient>
      </defs>
      <ellipse cx="172" cy="282" rx="116" ry="12" fill="#b3005c" />
      <path d="M150 8h40v34h-40z" fill="#2c0018" /><path d="M96 0h148v18H96z" fill="#2c0018" />
      <path d="M170 38c62 0 84 48 88 104 3 46 12 62 34 84H48c22-22 31-38 34-84 4-56 26-104 88-104z" fill="url(#brass)" />
      <path d="M170 38c62 0 84 48 88 104 3 46 12 62 34 84h-62c-16-26-14-60-18-98-4-42-16-78-42-90z" fill="#d9761a" opacity=".5" />
      <path d="M112 92c-8 18-10 40-12 64" fill="none" stroke="#fff6cf" stroke-width="9" stroke-linecap="round" />
      <path d="M40 222h260a10 10 0 0 1 0 20H40a10 10 0 0 1 0-20z" fill="#ffcf3f" /><path d="M200 222h100a10 10 0 0 1 0 20H200z" fill="#e88b1c" />
      <circle cx="170" cy="256" r="18" fill="#2c0018" />
      <text x="170" y="182" text-anchor="middle" font-size="58" font-weight="850" fill="#a14a08">14</text>
    </svg>
  `,
  styles: `:host, svg { display: block; } svg { width: 100%; height: auto; }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Lot {}
