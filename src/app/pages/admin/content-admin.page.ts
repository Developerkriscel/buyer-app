import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AlertController, IonIcon, IonSpinner, ToastController } from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  addOutline,
  arrowDownOutline,
  arrowUpOutline,
  closeOutline,
  cloudUploadOutline,
  createOutline,
  imageOutline,
  refreshOutline,
  searchOutline,
  starOutline,
  trashOutline
} from 'ionicons/icons';
import { AboutContentComponent } from '../../components/content/about-content.component';
import { FilterTabsComponent } from '../../components/filter-tabs.component';
import { OfferCardComponent, type OfferCardData } from '../../components/content/offer-card.component';
import { ApiService, type AboutBlock } from '../../core/api.service';
import { categoryIcon, categoryTone } from '../../core/category-icons';
import { mediaUrl } from '../../core/media-url';
import { APP_PAGES, checkDraft, type Draft, type FieldDef, type SectionDef, sectionFor, statusOf } from './content-sections';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const PROMOTION_LABELS: Record<string, string> = {
  seasonal: 'Seasonal sale',
  flash: 'Flash sale',
  clearance: 'Clearance',
  festival: 'Festive sale',
  upcoming: 'Coming soon'
};

type Candidate = { id: number; name: string; sku: string; imageUrl: string; price: number | null; categoryName: string | null };

/**
 * One section of the Admin Panel (catalog, brands, About us, promotions, featured products or exclusive offers),
 * chosen by the route: its items in order with their status, and an editor with a live preview. Saving publishes:
 * buyers see the change the next time their Home or catalog loads.
 */
@Component({
  selector: 'app-content-admin',
  standalone: true,
  imports: [IonIcon, IonSpinner, AboutContentComponent, OfferCardComponent, FilterTabsComponent],
  // The website's own card styles, so the preview looks the way buyers will see it.
  styleUrls: ['../home/home-tiles.scss', '../home/home-promo.scss', '../home/home-product.scss', './content-admin.page.scss'],
  template: `
    @let s = section();
    <header class="ca-head">
      <div>
        <p class="ca-eyebrow">App content · {{ s.where }}</p>
        <h1>{{ s.title }}</h1>
        <p class="ca-intro">{{ s.intro }}</p>
      </div>
      <button type="button" class="ca-btn primary" (click)="startAdd()" [disabled]="loading()">
        <ion-icon name="add-outline" aria-hidden="true" />{{ s.addLabel }}
      </button>
    </header>

    @if (s.key === 'about') {
      <form class="ca-card ca-heading-form" (submit)="saveHeading($event)" novalidate>
        <label for="about-heading">Section heading</label>
        <div class="ca-inline">
          <input
            id="about-heading"
            type="text"
            maxlength="80"
            [value]="headingDraft()"
            (input)="headingDraft.set($any($event.target).value); headingError.set('')"
            [attr.aria-invalid]="!!headingError()"
            aria-describedby="about-heading-help"
          />
          <button type="submit" class="ca-btn primary" [disabled]="headingSaving() || headingDraft() === heading()">
            {{ headingSaving() ? 'Saving…' : 'Save heading' }}
          </button>
        </div>
        @if (headingError()) {
          <small class="ca-error" role="alert">{{ headingError() }}</small>
        } @else {
          <small id="about-heading-help" class="ca-hint">The title above the About us card on Home.</small>
        }
      </form>
    }

    <section class="ca-card" aria-labelledby="ca-list-title">
      <div class="ca-list-head">
        <h2 id="ca-list-title">{{ s.title }} <span class="ca-count">{{ summaryText() }}</span></h2>
        @if (s.searchable) {
          <label class="ca-search">
            <ion-icon name="search-outline" aria-hidden="true" />
            <span class="sr-only">Search {{ s.title.toLowerCase() }}</span>
            <input type="search" placeholder="Search" [value]="query()" (input)="query.set($any($event.target).value)" />
          </label>
        }
      </div>
      <!-- Brands: one tab per category, as in the catalog. A tab shows the brands buyers see in that category. -->
      @if (s.key === 'brands' && categoryTabs().length) {
        <app-filter-tabs
          class="inline ca-category-tabs"
          label="Brands by category"
          allLabel="All Categories"
          [items]="categoryTabs()"
          [selectedId]="categoryTab()?.id ?? null"
          (picked)="categoryFilter.set($event?.category ?? null)"
        />
      }
      @if (query().trim()) {
        <p class="ca-note">Clear the search to change the order.</p>
      } @else if (categoryFilter()) {
        <p class="ca-note">Brands in {{ categoryFilter() }}, in the order buyers see them. Choose All Categories to change the order.</p>
      }

      @if (loading()) {
        <div class="ca-state"><ion-spinner name="crescent" /> Loading…</div>
      } @else if (loadError()) {
        <div class="ca-state error">
          <p>{{ loadError() }}</p>
          <button type="button" class="ca-btn" (click)="load()"><ion-icon name="refresh-outline" aria-hidden="true" />Try again</button>
        </div>
      } @else {
        <ul class="ca-list">
          @for (item of visibleItems(); track item['id']) {
            @let status = statusOf(s, item);
            @let thumb = s.thumb(item);
            <li class="ca-row" [class.off]="!item['active']">
              <span class="ca-thumb" [class]="thumb.image ? '' : thumb.tone || 'tone-blue'">
                @if (media(thumb.image); as src) {
                  <img [src]="src" alt="" loading="lazy" />
                } @else {
                  <ion-icon [name]="thumb.icon || 'image-outline'" aria-hidden="true" />
                }
              </span>
              <span class="ca-text">
                <strong>{{ s.name(item) || 'Untitled' }}</strong>
                <small>{{ s.detail(item) }}</small>
              </span>
              <span class="ca-badge" [attr.data-tone]="status.tone">{{ status.label }}</span>
              <span class="ca-actions">
                <label class="ca-switch" [title]="item['active'] ? 'Shown to buyers' : 'Hidden from buyers'">
                  <input
                    type="checkbox"
                    role="switch"
                    [checked]="!!item['active']"
                    [disabled]="busy().has(item['id'])"
                    (change)="toggle(item, $any($event.target))"
                    [attr.aria-label]="'Show ' + s.name(item) + ' to buyers'"
                  />
                  <span aria-hidden="true"></span>
                </label>
                <button
                  type="button"
                  class="ca-icon-btn"
                  (click)="move(item, -1)"
                  [disabled]="!canMove(item, -1)"
                  [attr.aria-label]="'Move ' + s.name(item) + ' up'"
                >
                  <ion-icon name="arrow-up-outline" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="ca-icon-btn"
                  (click)="move(item, 1)"
                  [disabled]="!canMove(item, 1)"
                  [attr.aria-label]="'Move ' + s.name(item) + ' down'"
                >
                  <ion-icon name="arrow-down-outline" aria-hidden="true" />
                </button>
                <button type="button" class="ca-btn" (click)="startEdit(item)" [attr.aria-label]="'Edit ' + s.name(item)">
                  <ion-icon name="create-outline" aria-hidden="true" />Edit
                </button>
                <button type="button" class="ca-btn danger" (click)="remove(item)" [attr.aria-label]="(s.key === 'featured' ? 'Remove ' : 'Delete ') + s.name(item)">
                  <ion-icon name="trash-outline" aria-hidden="true" />{{ s.key === 'featured' ? 'Remove' : 'Delete' }}
                </button>
              </span>
            </li>
          } @empty {
            <li class="ca-empty">
              {{
                query().trim()
                  ? 'Nothing matches your search.'
                  : categoryFilter()
                    ? 'No brand has products in ' + categoryFilter() + ' yet. A brand shows in a category once its products are there.'
                    : 'Nothing here yet. Use “' + s.addLabel + '” to add the first one.'
              }}
            </li>
          }
        </ul>
      }
    </section>
    <p class="sr-only" aria-live="polite">{{ announcement() }}</p>

    <!-- Featured products: choose a product from the catalog. -->
    @if (pickerOpen()) {
      <div class="ca-overlay" (click)="closePicker()">
        <section class="ca-dialog narrow" role="dialog" aria-modal="true" aria-labelledby="ca-picker-title" (click)="$event.stopPropagation()" (keydown.escape)="closePicker()">
          <header class="ca-dialog-head">
            <h2 id="ca-picker-title">Add a featured product</h2>
            <button type="button" class="ca-icon-btn" (click)="closePicker()" aria-label="Close"><ion-icon name="close-outline" aria-hidden="true" /></button>
          </header>
          <div class="ca-dialog-body single">
            <label class="ca-search wide">
              <ion-icon name="search-outline" aria-hidden="true" />
              <span class="sr-only">Search the catalog</span>
              <input #pickerSearch type="search" placeholder="Search the catalog by name or SKU" [value]="pickerQuery()" (input)="searchCandidates($any($event.target).value)" />
            </label>
            @if (pickerLoading()) {
              <div class="ca-state"><ion-spinner name="crescent" /> Searching…</div>
            } @else {
              <ul class="ca-list compact">
                @for (product of candidates(); track product.id) {
                  <li class="ca-row">
                    <span class="ca-thumb tone-amber">
                      @if (media(product.imageUrl); as src) {
                        <img [src]="src" alt="" loading="lazy" />
                      } @else {
                        <ion-icon name="cube-outline" aria-hidden="true" />
                      }
                    </span>
                    <span class="ca-text">
                      <strong>{{ product.name }}</strong>
                      <small>{{ product.sku }}{{ product.categoryName ? ' · ' + product.categoryName : '' }}</small>
                    </span>
                    <span class="ca-actions">
                      <button type="button" class="ca-btn primary" (click)="feature(product)" [disabled]="busy().has(product.id)" [attr.aria-label]="'Feature ' + product.name">
                        <ion-icon name="star-outline" aria-hidden="true" />Feature
                      </button>
                    </span>
                  </li>
                } @empty {
                  <li class="ca-empty">No products match, or they are all featured already.</li>
                }
              </ul>
            }
          </div>
        </section>
      </div>
    }

    <!-- The editor, with its preview. -->
    @if (editor(); as ed) {
      @let d = draft();
      <div class="ca-overlay" (click)="close()">
        <section class="ca-dialog" role="dialog" aria-modal="true" aria-labelledby="ca-editor-title" (click)="$event.stopPropagation()" (keydown.escape)="close()">
          <header class="ca-dialog-head">
            <h2 id="ca-editor-title">{{ ed.mode === 'create' ? s.addLabel : 'Edit ' + s.singular }}</h2>
            <button type="button" class="ca-icon-btn" (click)="close()" aria-label="Close without saving"><ion-icon name="close-outline" aria-hidden="true" /></button>
          </header>
          <div class="ca-dialog-body">
            <form id="ca-form" class="ca-form" (submit)="save($event)" novalidate>
              @for (field of visibleFields(); track field.key + field.label) {
                @let error = errors()[field.key];
                <div class="ca-field" [class.half]="field.half" [class.invalid]="!!error">
                  @switch (field.type) {
                    @case ('toggle') {
                      <label class="ca-check">
                        <span class="ca-switch">
                          <input type="checkbox" role="switch" [id]="'f-' + field.key" [checked]="!!d[field.key]" (change)="set(field.key, $any($event.target).checked)" />
                          <span aria-hidden="true"></span>
                        </span>
                        <span>{{ field.label }}</span>
                      </label>
                    }
                    @case ('image') {
                      <span class="ca-label" [id]="'l-' + field.key">{{ field.label }}{{ field.required ? ' *' : '' }}</span>
                      <div class="ca-image" [attr.aria-labelledby]="'l-' + field.key" role="group">
                        <span class="ca-image-box">
                          @if (media(d[field.key]); as src) {
                            <img [src]="src" alt="Chosen picture" />
                          } @else {
                            <ion-icon name="image-outline" aria-hidden="true" />
                          }
                          @if (uploading() === field.key) {
                            <span class="ca-image-busy"><ion-spinner name="crescent" /></span>
                          }
                        </span>
                        <span class="ca-image-actions">
                          <label class="ca-btn" [class.disabled]="uploading()">
                            <ion-icon name="cloud-upload-outline" aria-hidden="true" />{{ d[field.key] ? 'Replace picture' : 'Upload picture' }}
                            <input
                              class="sr-only"
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              [disabled]="!!uploading()"
                              (change)="upload(field, $event)"
                              [attr.aria-describedby]="'h-' + field.key"
                            />
                          </label>
                          @if (d[field.key]) {
                            <button type="button" class="ca-btn" (click)="set(field.key, '')">Remove</button>
                          }
                        </span>
                      </div>
                    }
                    @case ('icon') {
                      <span class="ca-label" [id]="'l-' + field.key">{{ field.label }}</span>
                      <div class="ca-icons" role="radiogroup" [attr.aria-labelledby]="'l-' + field.key">
                        @for (icon of icons(); track icon) {
                          <button
                            type="button"
                            role="radio"
                            class="ca-icon-choice"
                            [class.selected]="d[field.key] === icon"
                            [attr.aria-checked]="d[field.key] === icon"
                            [attr.aria-label]="icon.replace('-outline', '').replace('-', ' ')"
                            (click)="set(field.key, icon)"
                          >
                            <ion-icon [name]="icon" aria-hidden="true" />
                          </button>
                        }
                      </div>
                    }
                    @default {
                      <label class="ca-label" [for]="'f-' + field.key">{{ field.label }}{{ field.required ? ' *' : '' }}</label>
                      @switch (field.type) {
                        @case ('text') {
                          <textarea
                            [id]="'f-' + field.key"
                            rows="4"
                            [value]="d[field.key] ?? ''"
                            [attr.maxlength]="field.max"
                            [placeholder]="field.placeholder || ''"
                            (input)="set(field.key, $any($event.target).value)"
                            [attr.aria-invalid]="!!error"
                            [attr.aria-describedby]="'h-' + field.key"
                          ></textarea>
                        }
                        @case ('select') {
                          <select [id]="'f-' + field.key" (change)="set(field.key, $any($event.target).value)" [attr.aria-describedby]="'h-' + field.key">
                            @for (option of field.options; track option.value) {
                              <option [value]="option.value" [selected]="d[field.key] === option.value">{{ option.label }}</option>
                            }
                          </select>
                        }
                        @case ('date') {
                          <input [id]="'f-' + field.key" type="date" [value]="d[field.key] ?? ''" (input)="set(field.key, $any($event.target).value)" [attr.aria-invalid]="!!error" [attr.aria-describedby]="'h-' + field.key" />
                        }
                        @case ('number') {
                          <input
                            [id]="'f-' + field.key"
                            type="number"
                            inputmode="decimal"
                            step="any"
                            [attr.min]="field.min"
                            [value]="d[field.key] ?? ''"
                            (input)="set(field.key, $any($event.target).value)"
                            [attr.aria-invalid]="!!error"
                            [attr.aria-describedby]="'h-' + field.key"
                          />
                        }
                        @default {
                          <input
                            [id]="'f-' + field.key"
                            type="text"
                            [attr.list]="field.type === 'link' ? 'ca-pages' : null"
                            [value]="d[field.key] ?? ''"
                            [attr.maxlength]="field.type === 'link' ? 300 : field.max"
                            [placeholder]="field.placeholder || (field.type === 'link' ? '/tabs/catalog or https://…' : '')"
                            (input)="set(field.key, $any($event.target).value)"
                            [attr.aria-invalid]="!!error"
                            [attr.aria-describedby]="'h-' + field.key"
                          />
                        }
                      }
                    }
                  }
                  @if (error) {
                    <small class="ca-error" role="alert" [id]="'h-' + field.key">{{ error }}</small>
                  } @else if (field.hint) {
                    <small class="ca-hint" [id]="'h-' + field.key">{{ field.hint }}</small>
                  } @else if (field.max && (field.type === 'line' || field.type === 'text')) {
                    <small class="ca-hint" [id]="'h-' + field.key">{{ (d[field.key] || '').length }} / {{ field.max }}</small>
                  }
                </div>
              }
              <datalist id="ca-pages">
                @for (page of appPages; track page.value) {
                  <option [value]="page.value">{{ page.label }}</option>
                }
              </datalist>
            </form>

            <aside class="ca-preview" aria-labelledby="ca-preview-title">
              <h3 id="ca-preview-title">Preview</h3>
              <p class="ca-hint">How buyers will see it. Nothing changes in the app until you save.</p>
              @if (!d['active']) {
                <p class="ca-preview-off">Switched off: buyers won’t see this.</p>
              } @else if (previewStatus(); as status) {
                @if (status.label !== 'Live' && status.label !== 'On') {
                  <p class="ca-preview-off">{{ status.label }}: buyers see it only between its dates.</p>
                }
              }
              <div class="ca-preview-stage" [class]="'pv-' + s.preview">
                @switch (s.preview) {
                  @case ('category') {
                    <p class="pv-caption">Home › Categories</p>
                    <div class="pv-tiles">
                      <span class="department-card">
                        @if (media(d['imageUrl']); as picture) {
                          <span class="department-art brand-photo"><img [src]="picture" alt="" /></span>
                        } @else {
                          <span class="department-art" [class]="tone(d['name'])"><ion-icon [name]="iconFor(d['name'])" /></span>
                        }
                        <span class="department-name">{{ d['name'] || 'Name' }}</span>
                      </span>
                    </div>
                    @if (d['description']) {
                      <p class="pv-desc">{{ d['description'] }}</p>
                    }
                  }
                  @case ('brand') {
                    <p class="pv-caption">Home › Our Brands</p>
                    <div class="pv-tiles">
                      <span class="department-card brand-card">
                        @if (media(d['logoUrl']); as logo) {
                          <span class="department-art brand-photo"><img [src]="logo" alt="" /></span>
                        } @else {
                          <span class="department-art" [class]="tone(d['name'])"><ion-icon [name]="d['icon'] || 'pricetag-outline'" /></span>
                        }
                        <span class="department-name brand-name">{{ d['name'] || 'Brand' }}</span>
                      </span>
                    </div>
                    @if (d['description']) {
                      <p class="pv-desc">{{ d['description'] }}</p>
                    }
                    <p class="pv-caption">Catalog › the brand tab, in these categories</p>
                    @if (brandCategoriesKnown()) {
                      @if (d['departments']?.length) {
                        <ul class="pv-chips">
                          @for (name of d['departments']; track name) {
                            <li>{{ name }}</li>
                          }
                        </ul>
                      } @else {
                        <p class="pv-desc">None yet: no product names contain “{{ d['matchText'] || d['name'] }}”.</p>
                      }
                    } @else {
                      <p class="pv-desc">Save to see the categories of its products.</p>
                    }
                  }
                  @case ('about') {
                    <app-about-content [heading]="headingDraft()" [blocks]="aboutPreview()" />
                  }
                  @case ('promotion') {
                    @let art = d['imageUrl'] ? 'photo' : d['kind'] === 'upcoming' ? 'calendar' : 'cards';
                    <div class="promo-card" [attr.data-tone]="d['kind'] === 'upcoming' ? 'indigo' : 'blue'">
                      <div class="promo-copy">
                        <p class="promo-kicker">{{ promotionLabel(d['kind']) }}</p>
                        <h2>{{ d['title'] || 'Promotion title' }}</h2>
                        @if (d['description']) {
                          <p class="promo-subtitle">{{ d['description'] }}</p>
                        }
                        <span class="promo-cta">{{ (d['buttonText'] || '').trim() || (d['kind'] === 'upcoming' ? 'PREVIEW' : 'VIEW SALE') }} <ion-icon name="arrow-forward-outline" /></span>
                      </div>
                      <div class="promo-art" [class.has-photo]="art === 'photo'" aria-hidden="true">
                        @if (art === 'photo') {
                          <img [src]="media(d['imageUrl'])" alt="" />
                        } @else {
                          <div class="art-orbit orbit-one"></div>
                          <div class="art-orbit orbit-two"></div>
                          @if (art === 'calendar') {
                            <div class="art-calendar">
                              <span class="cal-month">{{ month(d['startDate']) }}</span>
                              <b class="cal-day">{{ dayOfMonth(d['startDate']) }}</b>
                              <span class="cal-note">STARTS</span>
                            </div>
                            <span class="art-sticker">EARLY<br />ACCESS</span>
                          } @else {
                            <div class="art-card card-back"><ion-icon name="bag-handle-outline" /></div>
                            <div class="art-card card-front">
                              <span>BC</span>
                              <ion-icon name="sparkles-outline" />
                            </div>
                            <span class="art-sticker">FRESH<br />PICKS</span>
                          }
                        }
                      </div>
                    </div>
                    <p class="pv-caption">The button opens {{ linkLabel(d['linkUrl'], 'the sale’s page') }}.</p>
                  }
                  @case ('product') {
                    <p class="pv-caption">Home › Featured products</p>
                    <div class="pv-products">
                      <div class="shop-product">
                        <div class="product-art" [class]="'product-tone-' + ((d['id'] || 0) % 4)" [class.has-product-image]="!!media(d['imageUrl'])">
                          <span class="product-tag">{{ d['availability'] || 'IN DEMAND' }}</span>
                          @if (media(d['imageUrl']); as src) {
                            <img class="product-photo" [src]="src" [alt]="d['name']" />
                          } @else {
                            <ion-icon name="cube-outline" />
                            <span class="product-initials">{{ initials(d['name']) }}</span>
                          }
                        </div>
                        <div class="product-info">
                          <strong>{{ d['name'] || 'Product name' }}</strong>
                          @if (d['showPrice'] && d['price']) {
                            <span class="product-price">₹{{ money(d['price']) }}</span>
                          }
                        </div>
                      </div>
                    </div>
                  }
                  @case ('offer') {
                    <p class="pv-caption">Home › Exclusive Offers</p>
                    <div class="pv-offer"><app-offer-card [offer]="offerPreview()" [preview]="true" /></div>
                    <p class="pv-caption">The card opens {{ linkLabel(d['linkUrl'], 'the Offers page') }}.</p>
                  }
                }
              </div>
            </aside>
          </div>
          <footer class="ca-dialog-foot">
            <button type="button" class="ca-btn" (click)="close()">Cancel</button>
            <button type="submit" form="ca-form" class="ca-btn primary" [disabled]="saving() || !!uploading()">
              {{ saving() ? 'Saving…' : 'Save & publish' }}
            </button>
          </footer>
        </section>
      </div>
    }
  `
})
export class ContentAdminPage {
  private api = inject(ApiService);
  private toast = inject(ToastController);
  private alert = inject(AlertController);
  private pickerSearch = viewChild<ElementRef<HTMLInputElement>>('pickerSearch');

  readonly section = signal<SectionDef>(sectionFor(inject(ActivatedRoute).snapshot.data['section'])!);
  readonly appPages = APP_PAGES;
  readonly statusOf = statusOf;

  items = signal<Draft[]>([]);
  icons = signal<string[]>([]);
  loading = signal(true);
  loadError = signal('');
  query = signal('');
  busy = signal(new Set<number>());
  announcement = signal('');

  heading = signal('');
  headingDraft = signal('');
  headingSaving = signal(false);
  headingError = signal('');

  editor = signal<{ mode: 'create' | 'edit'; id: number | null; start: string } | null>(null);
  draft = signal<Draft>({});
  errors = signal<Record<string, string>>({});
  saving = signal(false);
  uploading = signal<string | null>(null);

  pickerOpen = signal(false);
  pickerQuery = signal('');
  pickerLoading = signal(false);
  candidates = signal<Candidate[]>([]);
  private pickerTimer?: ReturnType<typeof setTimeout>;

  /** Brands: the main categories buyers see, in order, and the one chosen in the tabs (null: all). */
  categories = signal<string[]>([]);
  categoryFilter = signal<string | null>(null);
  categoryTabs = computed(() => this.categories().map((category, i) => ({ id: i + 1, name: category, category })));
  categoryTab = computed(() => this.categoryTabs().find((t) => t.category === this.categoryFilter()) ?? null);
  /** The saved categories still hold: it is saved, and its products are still found by the same words. */
  brandCategoriesKnown = computed(() => {
    const ed = this.editor();
    if (ed?.mode !== 'edit') return false;
    const words = (d: Draft) => String(d['matchText'] || d['name'] || '').trim().toLowerCase();
    return words(this.draft()) === words(JSON.parse(ed.start));
  });

  visibleItems = computed(() => {
    const q = this.query().trim().toLowerCase();
    const category = this.categoryFilter();
    const s = this.section();
    let items = this.items();
    if (category) items = items.filter((item) => (item['departments'] || []).includes(category));
    if (!q) return items;
    return items.filter((item) => `${s.name(item)} ${s.detail(item)}`.toLowerCase().includes(q));
  });
  visibleFields = computed(() => this.section().fields.filter((f) => !f.when || f.when(this.draft())));
  summaryText = computed(() => {
    const category = this.categoryFilter();
    const items = category ? this.items().filter((i) => (i['departments'] || []).includes(category)) : this.items();
    const on = items.filter((i) => i['active']).length;
    return `${items.length}${category ? ' in ' + category : ''} · ${on} shown to buyers`;
  });
  previewStatus = computed(() => statusOf(this.section(), this.draft()));
  /** About us as it will look: the switched-on blocks, with the one being edited in its place. */
  aboutPreview = computed<AboutBlock[]>(() => {
    const d = this.draft();
    const id = this.editor()?.id ?? -1;
    const blocks = this.items().map((b) => (b['id'] === id ? { ...b, ...d } : b));
    if (this.editor()?.mode === 'create') blocks.push({ ...d, id: -1 });
    return blocks.filter((b) => b['active']) as AboutBlock[];
  });
  offerPreview = computed<OfferCardData>(() => {
    const d = this.draft();
    return {
      title: d['title'],
      description: d['description'],
      discountType: d['discountType'],
      discountValue: Number(d['discountValue']) || 0,
      couponCode: (d['couponCode'] || '').toUpperCase() || null,
      imageUrl: d['imageUrl'] || null,
      buttonText: d['buttonText'] || null,
      linkUrl: d['linkUrl'] || null,
      endsAt: d['endDate'] || ''
    };
  });

  media = mediaUrl;
  tone = categoryTone;
  iconFor = categoryIcon;

  constructor() {
    addIcons({ addOutline, arrowDownOutline, arrowUpOutline, closeOutline, cloudUploadOutline, createOutline, imageOutline, refreshOutline, searchOutline, starOutline, trashOutline });
    void this.load();
  }

  async load() {
    this.loading.set(true);
    this.loadError.set('');
    try {
      const res = await firstValueFrom(this.api.adminContentList(this.section().key));
      this.items.set(res?.items || []);
      this.icons.set(res?.icons || []);
      this.categories.set(res?.categories || []);
      if (this.categoryFilter() && !this.categories().includes(this.categoryFilter()!)) this.categoryFilter.set(null);
      if (res?.heading != null) {
        this.heading.set(res.heading);
        this.headingDraft.set(res.heading);
      }
    } catch (err) {
      this.loadError.set(this.message(err, 'This section could not be loaded.'));
    } finally {
      this.loading.set(false);
    }
  }

  // ------------------------------------------------------------ list actions

  canMove(item: Draft, delta: number) {
    if (this.query().trim() || this.categoryFilter() || this.busy().size) return false;
    const items = this.items();
    const index = items.findIndex((i) => i['id'] === item['id']);
    return index + delta >= 0 && index + delta < items.length;
  }

  async move(item: Draft, delta: number) {
    const items = this.items();
    const index = items.findIndex((i) => i['id'] === item['id']);
    const ids = items.map((i) => i['id'] as number);
    if (index + delta < 0 || index + delta >= ids.length) return;
    [ids[index], ids[index + delta]] = [ids[index + delta], ids[index]];
    this.setBusy(item['id'], true);
    try {
      const res = await firstValueFrom(this.api.adminContentOrder(this.section().key, ids));
      this.items.set(res?.items || this.items());
      this.announcement.set(`${this.section().name(item)} moved ${delta < 0 ? 'up' : 'down'} to position ${index + delta + 1}.`);
    } catch (err) {
      await this.notify(this.message(err, 'The order could not be saved.'), false);
    } finally {
      this.setBusy(item['id'], false);
    }
  }

  async toggle(item: Draft, input: HTMLInputElement) {
    const active = input.checked;
    this.setBusy(item['id'], true);
    try {
      const res = await firstValueFrom(this.api.adminContentUpdate(this.section().key, item['id'], { active }));
      this.replace(res!.item);
      await this.notify(`${this.section().name(item)} is ${active ? 'shown to buyers' : 'hidden from buyers'} now.`);
    } catch (err) {
      input.checked = !active;
      await this.notify(this.message(err, 'The change could not be saved.'), false);
    } finally {
      this.setBusy(item['id'], false);
    }
  }

  async remove(item: Draft) {
    const s = this.section();
    const name = s.name(item) || `this ${s.singular}`;
    const featured = s.key === 'featured';
    const ok = await this.confirm(
      featured ? `Remove ${name} from Featured products?` : `Delete ${name}?`,
      featured
        ? 'The product stays in the catalog; it is only taken off Home.'
        : `This removes the ${s.singular} from the app for good. To hide it for now, switch it off instead.`,
      featured ? 'Remove' : 'Delete'
    );
    if (!ok) return;
    this.setBusy(item['id'], true);
    try {
      await firstValueFrom(this.api.adminContentDelete(s.key, item['id']));
      this.items.update((items) => items.filter((i) => i['id'] !== item['id']));
      await this.notify(featured ? `${name} removed from Featured products.` : `${name} deleted.`);
    } catch (err) {
      await this.notify(this.message(err, 'It could not be deleted.'), false);
    } finally {
      this.setBusy(item['id'], false);
    }
  }

  // ------------------------------------------------------------ editor

  startAdd() {
    if (this.section().key === 'featured') {
      this.openPicker();
      return;
    }
    this.open('create', null, this.section().defaults());
  }

  startEdit(item: Draft) {
    this.open('edit', item['id'], { ...item });
  }

  private open(mode: 'create' | 'edit', id: number | null, values: Draft) {
    this.draft.set(values);
    this.errors.set({});
    this.editor.set({ mode, id, start: JSON.stringify(values) });
    setTimeout(() => (document.querySelector('.ca-form input, .ca-form select, .ca-form textarea') as HTMLElement | null)?.focus(), 50);
  }

  set(key: string, value: unknown) {
    this.draft.update((d) => ({ ...d, [key]: value }));
    if (this.errors()[key]) this.errors.update(({ [key]: _gone, ...rest }) => rest);
  }

  async close() {
    const ed = this.editor();
    if (!ed || this.saving()) return;
    if (JSON.stringify(this.draft()) !== ed.start) {
      const discard = await this.confirm('Discard your changes?', 'What you changed in this form will be lost.', 'Discard');
      if (!discard) return;
    }
    this.editor.set(null);
  }

  async upload(field: FieldDef, event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) {
      this.errors.update((e) => ({ ...e, [field.key]: 'Choose a JPEG, PNG or WebP picture.' }));
      return;
    }
    if (file.size > IMAGE_MAX_BYTES) {
      this.errors.update((e) => ({ ...e, [field.key]: 'The picture must be 5 MB or smaller.' }));
      return;
    }
    this.uploading.set(field.key);
    try {
      const res = await firstValueFrom(this.api.adminContentUpload(file));
      this.set(field.key, res!.url);
      this.announcement.set('Picture uploaded. Save to publish it.');
    } catch (err) {
      this.errors.update((e) => ({ ...e, [field.key]: this.message(err, 'The picture could not be uploaded.') }));
    } finally {
      this.uploading.set(null);
    }
  }

  async save(event?: Event) {
    event?.preventDefault();
    const ed = this.editor();
    if (!ed || this.saving()) return;
    const s = this.section();
    const errors = checkDraft(s, this.draft());
    this.errors.set(errors);
    if (Object.keys(errors).length) {
      this.focusFirstError();
      await this.notify('Please correct the highlighted fields.', false);
      return;
    }
    this.saving.set(true);
    try {
      const body = this.draft();
      if (ed.mode === 'create') {
        await firstValueFrom(this.api.adminContentCreate(s.key, body));
      } else {
        const res = await firstValueFrom(this.api.adminContentUpdate(s.key, ed.id!, body));
        this.replace(res!.item);
      }
      this.editor.set(null);
      await this.notify(ed.mode === 'create' ? `${this.capital(s.singular)} added and published.` : 'Saved and published.');
      await this.load();
    } catch (err: any) {
      if (err?.error?.errors) {
        this.errors.set(err.error.errors);
        this.focusFirstError();
      }
      await this.notify(this.message(err, 'It could not be saved.'), false);
    } finally {
      this.saving.set(false);
    }
  }

  async saveHeading(event: Event) {
    event.preventDefault();
    const heading = this.headingDraft().trim();
    if (!heading) {
      this.headingError.set('Section heading is required.');
      return;
    }
    this.headingSaving.set(true);
    try {
      const res = await firstValueFrom(this.api.adminAboutHeading(heading));
      this.heading.set(res!.heading);
      this.headingDraft.set(res!.heading);
      await this.notify('Heading saved and published.');
    } catch (err: any) {
      this.headingError.set(err?.error?.errors?.heading || this.message(err, 'The heading could not be saved.'));
    } finally {
      this.headingSaving.set(false);
    }
  }

  // ------------------------------------------------------------ featured products: the picker

  openPicker() {
    this.pickerOpen.set(true);
    this.pickerQuery.set('');
    void this.findCandidates('');
    setTimeout(() => this.pickerSearch()?.nativeElement.focus(), 50);
  }

  closePicker() {
    this.pickerOpen.set(false);
    clearTimeout(this.pickerTimer);
  }

  searchCandidates(value: string) {
    this.pickerQuery.set(value);
    clearTimeout(this.pickerTimer);
    this.pickerTimer = setTimeout(() => void this.findCandidates(value), 250);
  }

  private async findCandidates(q: string) {
    this.pickerLoading.set(true);
    try {
      const res = await firstValueFrom(this.api.adminFeaturedCandidates(q));
      if (q === this.pickerQuery()) this.candidates.set(res?.items || []);
    } catch {
      this.candidates.set([]);
    } finally {
      this.pickerLoading.set(false);
    }
  }

  async feature(product: Candidate) {
    this.setBusy(product.id, true);
    try {
      await firstValueFrom(this.api.adminContentCreate('featured', { productId: product.id }));
      this.candidates.update((list) => list.filter((p) => p.id !== product.id));
      await this.notify(`${product.name} is featured on Home now.`);
      await this.load();
    } catch (err) {
      await this.notify(this.message(err, 'It could not be featured.'), false);
    } finally {
      this.setBusy(product.id, false);
    }
  }

  // ------------------------------------------------------------ helpers

  promotionLabel(kind: string) {
    return PROMOTION_LABELS[kind] || kind || 'This week';
  }

  linkLabel(link: string | null | undefined, fallback: string) {
    const value = (link || '').trim();
    if (!value) return fallback;
    const page = APP_PAGES.find((p) => p.value === value.replace(/^#/, ''));
    return page ? `${page.label} (${page.value})` : value;
  }

  month(day?: string) {
    if (!day) return '';
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleString('en-IN', { month: 'short' }).toUpperCase();
  }

  dayOfMonth(day?: string) {
    return day ? String(Number(day.slice(8, 10))) : '';
  }

  initials(name?: string) {
    return (name || '')
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0] || '')
      .join('')
      .toUpperCase();
  }

  money(value: unknown) {
    return Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }

  private capital(text: string) {
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  private replace(item: Draft) {
    this.items.update((items) => items.map((i) => (i['id'] === item['id'] ? item : i)));
  }

  private setBusy(id: number, on: boolean) {
    this.busy.update((set) => {
      const next = new Set(set);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  private focusFirstError() {
    setTimeout(() => (document.querySelector('.ca-field.invalid input, .ca-field.invalid textarea, .ca-field.invalid select') as HTMLElement | null)?.focus(), 30);
  }

  private message(err: any, fallback: string) {
    if (err?.status === 0) return 'The server could not be reached. Check that it is running and try again.';
    if (err?.status === 403) return 'You do not have permission for this section.';
    return err?.error?.error || fallback;
  }

  private async notify(message: string, ok = true) {
    const toast = await this.toast.create({
      message,
      duration: ok ? 2500 : 5000,
      color: ok ? 'success' : 'danger',
      position: 'bottom',
      cssClass: 'ca-toast',
      buttons: [{ text: 'OK', role: 'cancel' }]
    });
    await toast.present();
  }

  private async confirm(header: string, message: string, action: string) {
    const alert = await this.alert.create({
      header,
      message,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        { text: action, role: 'destructive', cssClass: 'ca-alert-danger' }
      ]
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    return role === 'destructive';
  }
}
