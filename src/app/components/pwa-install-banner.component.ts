import { Component, OnInit, input, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';

const DISMISS_KEY = 'kk_ios_pwa_dismissed';

/**
 * Lightweight, dismissible "Add to Home Screen" guide shown only on iPhone/iPad Safari
 * when Krishna Konnect is opened in the browser (not yet installed as a standalone PWA
 * and not inside a native Capacitor app).
 */
@Component({
  selector: 'app-pwa-install-banner',
  standalone: true,
  styles: [
    `
      .pwa-banner {
        position: fixed;
        left: 12px;
        right: 12px;
        bottom: calc(env(safe-area-inset-bottom, 0px) + 14px);
        z-index: 950;
        display: flex;
        align-items: center;
        gap: 12px;
        max-width: 440px;
        margin: 0 auto;
        padding: 12px 14px;
        border-radius: 16px;
        background: rgba(15, 23, 42, 0.96);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        border: 1px solid rgba(255, 255, 255, 0.14);
        box-shadow: 0 14px 36px rgba(15, 23, 42, 0.34);
        color: #fff;
        animation: pwaSlideUp 0.28s ease-out;
      }
      .pwa-banner.with-nav {
        bottom: calc(env(safe-area-inset-bottom, 0px) + 84px);
      }
      @keyframes pwaSlideUp {
        from {
          opacity: 0;
          transform: translateY(18px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }
      .pwa-icon {
        width: 44px;
        height: 44px;
        border-radius: 10px;
        flex-shrink: 0;
        object-fit: cover;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
      }
      .pwa-text {
        flex: 1;
        min-width: 0;
      }
      .pwa-title {
        font-size: 13.5px;
        font-weight: 700;
        line-height: 1.25;
        color: #fff;
      }
      .pwa-desc {
        margin-top: 3px;
        font-size: 12px;
        line-height: 1.35;
        color: rgba(255, 255, 255, 0.85);
      }
      .pwa-share {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 18px;
        height: 18px;
        margin: 0 2px;
        vertical-align: -3px;
        color: #60a5fa;
      }
      .pwa-close {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        padding: 0;
        border: 0;
        border-radius: 50%;
        background: rgba(255, 255, 255, 0.12);
        color: rgba(255, 255, 255, 0.9);
        font-size: 18px;
        line-height: 1;
        cursor: pointer;
        flex-shrink: 0;
      }
      @media (min-width: 1024px) {
        .pwa-banner.with-nav {
          bottom: 18px;
        }
      }
    `
  ],
  template: `
    @if (visible()) {
      <aside class="pwa-banner" [class.with-nav]="hasBottomNav()" role="dialog" aria-label="Install Krishna Konnect">
        <img class="pwa-icon" src="assets/brand/apple-touch-icon.png" alt="Krishna Konnect" width="44" height="44" />
        <div class="pwa-text">
          <div class="pwa-title">Install Krishna Konnect on iPhone</div>
          <div class="pwa-desc">
            Tap
            <span class="pwa-share" aria-label="Share">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 3v12" />
                <path d="m7 8 5-5 5 5" />
                <path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
              </svg>
            </span>
            <strong>Share</strong>, then <strong>Add to Home Screen</strong>.
          </div>
        </div>
        <button class="pwa-close" type="button" (click)="dismiss()" aria-label="Dismiss install tip">&times;</button>
      </aside>
    }
  `
})
export class PwaInstallBannerComponent implements OnInit {
  hasBottomNav = input(false);
  visible = signal(false);

  ngOnInit() {
    if (typeof window === 'undefined' || Capacitor.isNativePlatform()) return;
    if (this.isStandalone()) return;
    if (!this.isIosSafari()) return;
    try {
      if (localStorage.getItem(DISMISS_KEY) === '1') return;
    } catch {
      // Ignore storage access errors in private browsing.
    }
    this.visible.set(true);
  }

  dismiss() {
    this.visible.set(false);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Ignore storage access errors.
    }
  }

  private isStandalone(): boolean {
    const nav = window.navigator as Navigator & { standalone?: boolean };
    return nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true;
  }

  private isIosSafari(): boolean {
    const ua = window.navigator.userAgent || '';
    const isIos = /iPhone|iPad|iPod/i.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
    // Chrome/Firefox/Edge on iOS use CriOS/FxiOS/EdgiOS and cannot add Web Apps reliably like Safari on older iOS.
    const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
    return isIos && isSafari;
  }
}
