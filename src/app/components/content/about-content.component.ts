import { Component, computed, input } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import type { AboutBlock } from '../../core/api.service';
import { mediaUrl } from '../../core/media-url';

type Part = { kind: 'text' | 'image'; block: AboutBlock } | { kind: 'facts'; facts: AboutBlock[] };

/**
 * The About us section of Home, from the blocks an admin manages: text (a heading and paragraphs), photos and
 * highlights (an icon, a big line and a small line). A first photo sits beside the text on wide screens; the
 * highlights next to each other form one row. The Admin Panel shows the same component as its preview.
 */
@Component({
  selector: 'app-about-content',
  standalone: true,
  imports: [IonIcon],
  template: `
    <section class="about-section" aria-labelledby="about-title">
      @if (heading()) {
        <div class="about-heading">
          <h2 id="about-title">{{ heading() }}</h2>
        </div>
      }
      <article class="about-card" [class.with-photo]="!!lead()">
        @if (lead(); as photo) {
          <img class="about-photo" [src]="media(photo.imageUrl)" [alt]="photo.title || ''" loading="lazy" decoding="async" />
        }
        @if (parts().length) {
          <div class="about-copy">
            @for (part of parts(); track $index) {
              @switch (part.kind) {
                @case ('text') {
                  @if (part.block.title) {
                    <h3>{{ part.block.title }}</h3>
                  }
                  @for (paragraph of paragraphs(part.block.body); track $index) {
                    <p>{{ paragraph }}</p>
                  }
                }
                @case ('image') {
                  <img class="about-photo inline" [src]="media(part.block.imageUrl)" [alt]="part.block.title || ''" loading="lazy" decoding="async" />
                }
                @case ('facts') {
                  <ul class="about-facts" [style.--facts]="columns(part.facts.length)">
                    @for (fact of part.facts; track fact.id) {
                      <li>
                        <ion-icon [name]="fact.icon || 'checkmark-circle-outline'" aria-hidden="true" />
                        <strong>{{ fact.title }}</strong>
                        @if (fact.body) {
                          <span>{{ fact.body }}</span>
                        }
                      </li>
                    }
                  </ul>
                }
              }
            }
          </div>
        }
      </article>
    </section>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      /* The page can set --about-top, e.g. when About us opens the page. */
      .about-section {
        margin-top: var(--about-top, 24px);
      }
      /* Like the other section headings on Home. */
      .about-heading {
        display: flex;
        align-items: center;
        justify-content: center;
        margin-bottom: 12px;
        text-align: center;
      }
      .about-heading h2 {
        margin: 2px 0 0;
        color: #0f172a;
        font-family: 'Trajan Pro', 'trajan-pro', 'Cinzel', 'Times New Roman', serif;
        font-size: var(--bc-fs-lg);
        font-weight: 700;
        letter-spacing: 0.04em;
        line-height: 1.2;
        text-align: center;
      }
      .about-card {
        overflow: hidden;
        padding: 12px 12px 16px;
        border: 1px solid #dbeafe;
        border-radius: 24px;
        background:
          radial-gradient(circle at 100% 100%, rgba(37, 99, 235, 0.22), transparent 55%),
          linear-gradient(165deg, #eff6ff 0%, #dbeafe 55%, #bfdbfe 100%);
        box-shadow: 0 8px 24px rgba(37, 99, 235, 0.12);
        text-align: center;
      }
      .about-photo {
        display: block;
        width: 100%;
        aspect-ratio: 4 / 3;
        border-radius: 18px;
        object-fit: cover;
        background: #e2e8f0;
      }
      .about-photo.inline {
        margin-top: 16px;
        aspect-ratio: 16 / 9;
      }
      .about-copy h3 {
        margin: 16px 8px 8px;
        color: #1e3a8a;
        font-size: var(--bc-fs-xl);
        font-weight: 800;
        line-height: 1.25;
        /* Even lines, so a word like "2005" never sits alone. */
        text-wrap: balance;
      }
      .about-copy p {
        margin: 0 6px;
        color: #334155;
        font-size: var(--bc-fs-md);
        line-height: 1.55;
        text-wrap: pretty;
        white-space: pre-line;
      }
      .about-copy p + p {
        margin-top: 10px;
      }
      /* Text without a heading still keeps its distance from what is above it. */
      .about-copy > p:first-child,
      .about-facts + p,
      .about-photo.inline + p {
        margin-top: 16px;
      }
      .about-card:not(.with-photo) .about-copy > :first-child {
        margin-top: 4px;
      }
      .about-facts {
        display: grid;
        grid-template-columns: repeat(var(--facts, 3), minmax(0, 1fr));
        gap: 8px;
        margin: 16px 0 0;
        padding: 0;
        list-style: none;
      }
      .about-facts li {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 2px;
        padding: 10px 4px;
        border: 1px solid rgba(255, 255, 255, 0.9);
        border-radius: 14px;
        background: rgba(255, 255, 255, 0.72);
        text-align: center;
        overflow-wrap: break-word;
      }
      .about-facts ion-icon {
        box-sizing: content-box;
        width: 20px;
        height: 20px;
        margin-bottom: 6px;
        padding: 9px;
        border-radius: 12px;
        color: #1d4ed8;
        font-size: 20px;
        background: #dbeafe;
        box-shadow: 0 4px 10px rgba(29, 78, 216, 0.14);
        will-change: transform;
        animation: af-float 2.8s ease-in-out infinite;
      }
      .about-facts li:nth-child(4n + 2) ion-icon {
        color: #c2410c;
        background: #ffedd5;
        box-shadow: 0 4px 10px rgba(194, 65, 12, 0.14);
        animation: af-pulse 2.4s ease-in-out infinite;
      }
      .about-facts li:nth-child(4n + 3) ion-icon {
        color: #047857;
        background: #d1fae5;
        box-shadow: 0 4px 10px rgba(4, 120, 87, 0.14);
        animation: af-pin-bounce 2.2s ease-in-out infinite;
      }
      .about-facts li:nth-child(4n + 4) ion-icon {
        color: #6d28d9;
        background: #ede9fe;
        box-shadow: 0 4px 10px rgba(109, 40, 217, 0.14);
        animation: af-float 3s ease-in-out infinite;
      }
      @keyframes af-float {
        0%, 100% { transform: translateY(0) rotate(0deg); }
        50% { transform: translateY(-4px) rotate(-5deg); }
      }
      @keyframes af-pulse {
        0%, 100% { transform: scale(1) rotate(0deg); }
        25% { transform: scale(1.12) rotate(6deg); }
        50% { transform: scale(1) rotate(-4deg); }
        75% { transform: scale(1.08) rotate(3deg); }
      }
      @keyframes af-pin-bounce {
        0%, 60%, 100% { transform: translateY(0); }
        20% { transform: translateY(-6px); }
        40% { transform: translateY(-2px); }
      }
      @media (prefers-reduced-motion: reduce) {
        .about-facts ion-icon {
          animation: none !important;
        }
      }
      .about-facts strong {
        color: #0f172a;
        font-size: var(--bc-fs-sm);
        font-weight: 700;
      }
      .about-facts span {
        color: #475569;
        font-size: 11px;
        line-height: 1.3;
        white-space: pre-line;
      }
      /* Wide screens: the first photo beside the text. */
      @media (min-width: 720px) {
        .about-card.with-photo {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
          gap: 20px;
          align-items: center;
          padding: 14px;
        }
        .about-card.with-photo .about-copy > h3:first-child {
          margin-top: 4px;
        }
      }
    `
  ]
})
export class AboutContentComponent {
  heading = input('');
  blocks = input<AboutBlock[]>([]);

  /** A photo first in the list goes beside the text. */
  lead = computed(() => {
    const first = this.blocks()[0];
    return first?.kind === 'image' && first.imageUrl ? first : null;
  });

  /** The rest in order; highlights next to each other share one row. */
  parts = computed<Part[]>(() => {
    const parts: Part[] = [];
    for (const block of this.blocks().slice(this.lead() ? 1 : 0)) {
      if (block.kind === 'fact') {
        const last = parts[parts.length - 1];
        if (last?.kind === 'facts') last.facts.push(block);
        else parts.push({ kind: 'facts', facts: [block] });
      } else if (block.kind === 'image') {
        if (block.imageUrl) parts.push({ kind: 'image', block });
      } else if (block.title || block.body) {
        parts.push({ kind: 'text', block });
      }
    }
    return parts;
  });

  media = mediaUrl;

  paragraphs(body: string) {
    return (body || '')
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);
  }

  columns(count: number) {
    return Math.min(Math.max(count, 1), 3);
  }
}
