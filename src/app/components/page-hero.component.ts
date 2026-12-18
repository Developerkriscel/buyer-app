import { Component, input, output } from '@angular/core';
import { IonBackButton, IonIcon } from '@ionic/angular';

/**
 * A page's picture banner: a photo fading into a warm background, a round back button, an optional
 * round action button (e.g. search) and a big two-word title ("My Orders", "Our Product").
 * Without a photo it shows a big round icon instead (e.g. a headset for Support).
 *
 * size 'large' scrolls away with the page. size 'compact' is for a banner that stays in view: it is
 * lower, and with collapsed it shrinks to a slim bar with the title on one line.
 */
@Component({
  selector: 'app-page-hero',
  standalone: true,
  imports: [IonBackButton, IonIcon],
  host: {
    '[class.compact]': "size() === 'compact'",
    '[class.collapsed]': 'collapsed()'
  },
  styles: [
    `
      :host {
        position: relative;
        display: block;
        height: clamp(150px, 46vw, 210px);
        overflow: hidden;
        background: linear-gradient(100deg, #fdf6ee 0%, #f9ebe1 45%, #efd6c9 100%);
        transition: height 0.22s ease;
      }

      :host(.compact) {
        height: 128px;
      }

      :host(.collapsed) {
        height: 56px;
      }

      .hero-photo {
        position: absolute;
        top: 0;
        right: 0;
        width: 64%;
        height: 100%;
        object-fit: cover;
        -webkit-mask-image: linear-gradient(to right, transparent 0%, #000 40%);
        mask-image: linear-gradient(to right, transparent 0%, #000 40%);
        transition: width 0.22s ease;
      }

      /* Narrower in the slim bar, clear of its one-line title. */
      :host(.collapsed) .hero-photo {
        width: 56%;
      }

      /* In place of a photo: a big blue disc with the icon, a dashed ring and a small green badge. */
      .hero-art {
        position: absolute;
        top: 50%;
        right: 22px;
        display: grid;
        width: 112px;
        height: 112px;
        place-items: center;
        border-radius: 50%;
        background: radial-gradient(circle at 32% 28%, #60a5fa 0%, #2563eb 58%, #1d4ed8 100%);
        box-shadow: 0 14px 30px rgba(37, 99, 235, 0.3);
        color: #fff;
        font-size: 54px;
        transform: translateY(-50%);
      }

      .hero-art::before {
        content: '';
        position: absolute;
        inset: -13px;
        border: 2px dashed rgba(37, 99, 235, 0.28);
        border-radius: 50%;
      }

      .hero-art-badge {
        position: absolute;
        top: -4px;
        left: -10px;
        display: grid;
        width: 40px;
        height: 40px;
        place-items: center;
        border-radius: 50%;
        background: #fff;
        box-shadow: 0 6px 16px rgba(15, 23, 42, 0.12);
        color: #16a34a;
        font-size: 20px;
      }

      /* Round white buttons, blue icon; light blue when pressed or hovered. */
      .hero-back,
      .hero-action {
        position: absolute;
        top: 12px;
        z-index: 1;
        width: 42px;
        height: 42px;
        border-radius: 50%;
        box-shadow: 0 2px 10px rgba(15, 23, 42, 0.1);
        transition: top 0.22s ease;
      }

      :host(.collapsed) .hero-back,
      :host(.collapsed) .hero-action {
        top: 7px;
      }

      .hero-back {
        left: 12px;
        --background: rgba(255, 255, 255, 0.85);
        --background-hover: #dbeafe;
        --background-hover-opacity: 1;
        --background-focused: #dbeafe;
        --background-focused-opacity: 1;
        --border-radius: 50%;
        --color: #2563eb;
        --color-hover: #1d4ed8;
        --min-height: 42px;
        --min-width: 42px;
        --padding-start: 0;
        --padding-end: 0;
        --icon-font-size: 26px;
        --icon-margin-start: 0;
        --icon-margin-end: 0;
      }

      .hero-action {
        right: 12px;
        display: grid;
        place-items: center;
        padding: 0;
        border: 0;
        background: rgba(255, 255, 255, 0.85);
        color: #2563eb;
        font-size: 22px;
        cursor: pointer;
      }

      .hero-action:active,
      .hero-action:focus-visible {
        background: #dbeafe;
        color: #1d4ed8;
      }

      @media (hover: hover) {
        .hero-action:hover {
          background: #dbeafe;
          color: #1d4ed8;
        }
      }

      .hero-title {
        position: absolute;
        bottom: 16px;
        left: 18px;
        display: flex;
        flex-direction: column;
        margin: 0;
        font-size: var(--bc-fs-2xl);
        font-weight: 800;
        line-height: 1.04;
        letter-spacing: -0.02em;
        transition: opacity 0.15s ease, transform 0.22s ease;
      }

      .hero-first {
        color: #2563eb;
      }

      .hero-second {
        color: #1e3a8a;
      }

      /* A small green leaf on the first word, for fresh food. */
      .hero-leaf {
        margin-left: 3px;
        color: #16a34a;
        font-size: 15px;
        vertical-align: 14px;
        transform: rotate(-25deg);
      }

      /* The one-line title of the slim bar. */
      .hero-small {
        position: absolute;
        top: 50%;
        left: 66px;
        color: #1e3a8a;
        font-size: var(--bc-fs-lg);
        font-weight: 800;
        letter-spacing: -0.01em;
        white-space: nowrap;
        text-shadow: 0 0 10px rgba(255, 255, 255, 0.9);
        opacity: 0;
        transform: translateY(-50%);
        transition: opacity 0.15s ease;
        pointer-events: none;
      }

      .hero-small span {
        color: #2563eb;
      }

      :host(.collapsed) .hero-title {
        opacity: 0;
        transform: translateY(-10px);
      }

      :host(.collapsed) .hero-small {
        opacity: 1;
      }
    `
  ],
  template: `
    @if (image(); as photo) {
      <img class="hero-photo" [src]="photo" [style.object-position]="imagePosition()" alt="" decoding="async" />
    } @else {
      <span class="hero-art" aria-hidden="true">
        <ion-icon [name]="artIcon()" />
        <span class="hero-art-badge"><ion-icon [name]="artBadgeIcon()" /></span>
      </span>
    }
    <!-- Back to the previous page, or to backHref when the page was opened from the bottom bar. -->
    <ion-back-button class="hero-back" text="" [defaultHref]="backHref()" />
    @if (actionIcon(); as icon) {
      <button
        type="button"
        class="hero-action"
        [attr.aria-label]="actionLabel()"
        [attr.aria-expanded]="actionExpanded()"
        (click)="action.emit()"
      >
        <ion-icon [name]="icon" aria-hidden="true" />
      </button>
    }
    <h1 class="hero-title">
      <span class="hero-first">{{ first() }}<ion-icon class="hero-leaf" name="leaf" aria-hidden="true" /></span>
      <span class="hero-second">{{ second() }}</span>
    </h1>
    <span class="hero-small" aria-hidden="true"><span>{{ first() }}</span> {{ second() }}</span>
  `
})
export class PageHeroComponent {
  /** The photo, under public/: e.g. assets/banners/orders-hero.jpg. Without one, artIcon is shown. */
  image = input<string | null>(null);
  artIcon = input('headset');
  artBadgeIcon = input('chatbubbles');
  /** The title's two words, e.g. "My" (bright blue) and "Orders" (dark blue). */
  first = input.required<string>();
  second = input.required<string>();
  /** Which part of the photo stays in view, as CSS object-position. */
  imagePosition = input('center');
  size = input<'large' | 'compact'>('large');
  collapsed = input(false);
  backHref = input('/tabs/home');
  /** The round button at the top right; none without an icon. */
  actionIcon = input<string | null>(null);
  actionLabel = input('');
  actionExpanded = input<boolean | null>(null);
  action = output<void>();
}
