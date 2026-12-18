import { Directive, computed, inject, input } from '@angular/core';
import { NavController } from '@ionic/angular';

/** Where an Admin Panel link goes: a page of the app (/tabs/catalog?brand=LOF) or a web address. */
export function resolveContentLink(url: string | null | undefined, fallback: string) {
  const value = (url || '').trim() || fallback;
  if (/^https?:\/\//i.test(value)) return { page: null, web: value };
  const page = value.replace(/^#(?=\/)/, '');
  return { page: page.startsWith('/') ? page : `/${page}`, web: null };
}

/**
 * Makes a card or button follow the link an admin set: a page of the app opens in the app (with its query, such as
 * ?brand=LOF), a web address opens in a new tab or the phone's browser. Without a link it goes to `fallback`.
 * In the Admin Panel's preview (`inert`) it shows where it goes but stays put.
 */
@Directive({
  selector: 'a[appContentLink]',
  standalone: true,
  host: {
    '[attr.href]': 'href()',
    '[attr.target]': 'target().web ? "_blank" : null',
    '[attr.rel]': 'target().web ? "noopener noreferrer" : null',
    '(click)': 'follow($event)'
  }
})
export class ContentLinkDirective {
  private nav = inject(NavController);
  link = input<string | null | undefined>(null, { alias: 'appContentLink' });
  fallback = input('/tabs/home');
  inert = input(false);

  target = computed(() => resolveContentLink(this.link(), this.fallback()));
  // The app uses hash routes, so a page's address is #/page.
  href = computed(() => this.target().web ?? `#${this.target().page}`);

  follow(event: MouseEvent) {
    if (this.inert()) {
      event.preventDefault();
      return;
    }
    const page = this.target().page;
    // Web addresses, and a page opened in a new tab with Ctrl or the middle button, are left to the browser.
    if (!page || event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    void this.nav.navigateForward(page);
  }
}
