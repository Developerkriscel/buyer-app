import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

export interface Crumb {
  label: string;
  /** Leave out for the page you are on (the last crumb). */
  link?: string;
}

/** Where a page sits, e.g. Dashboard › Containers › Container Details. Each crumb but the last is a link. */
@Component({
  selector: 'app-breadcrumbs',
  standalone: true,
  imports: [RouterLink],
  template: `
    <nav class="crumbs" aria-label="Breadcrumb">
      <ol>
        @for (crumb of items(); track crumb.label; let last = $last) {
          <li>
            @if (crumb.link && !last) {
              <a [routerLink]="crumb.link">{{ crumb.label }}</a>
            } @else {
              <span aria-current="page">{{ crumb.label }}</span>
            }
          </li>
        }
      </ol>
    </nav>
  `,
  styles: `
    .crumbs ol {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 2px 0;
      margin: 0;
      padding: 0;
      list-style: none;
      font-size: var(--bc-fs-sm, 13px);
    }

    li {
      display: inline-flex;
      align-items: center;
      min-width: 0;
      color: var(--bc-muted, #64748b);
    }

    li + li::before {
      content: '›';
      margin: 0 8px;
      color: #94a3b8;
      font-size: 15px;
      line-height: 1;
    }

    a {
      display: inline-flex;
      align-items: center;
      min-height: 32px;
      color: var(--bc-primary, #2563eb);
      font-weight: 600;
      text-decoration: none;
    }

    a:hover {
      text-decoration: underline;
    }

    a:focus-visible {
      border-radius: 4px;
      outline: 2px solid var(--bc-primary, #2563eb);
      outline-offset: 2px;
    }

    span {
      overflow: hidden;
      color: var(--bc-ink, #0f172a);
      font-weight: 600;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `
})
export class BreadcrumbsComponent {
  readonly items = input.required<Crumb[]>();
}
