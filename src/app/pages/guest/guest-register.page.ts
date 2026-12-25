import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonSpinner } from '@ionic/angular';
import { PoweredByComponent } from '../../components/powered-by.component';
import { AuthService } from '../../core/auth.service';
import { COUNTRY_CODES, joinPhoneNumber } from '../../core/country-codes';
import { ApiService } from '../../core/api.service';
import { apiErrorMessage } from '../../core/http-error';

@Component({
  selector: 'app-guest-register',
  standalone: true,
  imports: [FormsModule, RouterLink, IonContent, IonIcon, IonSpinner, PoweredByComponent],
  styleUrl: '../auth/login.page.scss',
  template: `
    <ion-content class="login-page">
      <div class="login-shell">
        <header class="login-hero">
          <svg class="hero-swirl" viewBox="0 0 160 200" aria-hidden="true">
            <path d="M150 4C112 18 96 52 116 74c18 20 46 6 38-16-9-24-52-20-72 8-24 34-6 78-44 104" />
          </svg>
          <span class="bc-logo-plate hero-brand"><img src="assets/brand/kkonnect-logo.png" alt="KKonnect" /></span>
          <h1>Register as a <em>Guest</em> to browse our catalog.</h1>

          <div class="hero-art" aria-hidden="true">
            <span class="art-orbit orbit-one"></span>
            <span class="art-orbit orbit-two"></span>
            <span class="art-card card-back"><ion-icon name="people-outline" /></span>
            <span class="art-card card-front">
              <img class="card-product-image" src="assets/products/koi/makhana-1.webp" alt="" />
            </span>
            <span class="art-sticker">GUEST<br />ACCESS</span>
          </div>
        </header>

        <main class="login-sheet">
          <div class="sheet-inner">
            <h2>Guest Registration</h2>
            <p class="sheet-sub">Already registered? <a routerLink="/guest/login">Log in</a></p>

            <form (ngSubmit)="submit()">
              <label class="field">
                <ion-icon name="person-outline" />
                <input
                  type="text"
                  name="full_name"
                  autocomplete="name"
                  placeholder="Full Name"
                  aria-label="Full Name"
                  [(ngModel)]="fullName"
                />
              </label>

              <label class="field">
                <ion-icon name="mail-outline" />
                <input
                  type="email"
                  name="email"
                  autocomplete="email"
                  autocapitalize="off"
                  placeholder="Email Address"
                  aria-label="Email Address"
                  [(ngModel)]="email"
                />
              </label>

              <label class="field">
                <select
                  class="cc-select"
                  name="countryCode"
                  aria-label="Country code"
                  [(ngModel)]="countryCode"
                >
                  @for (c of countryCodes; track c.iso) {
                    <option [value]="c.code">{{ c.flag }} {{ c.code }}</option>
                  }
                </select>
                <input
                  type="tel"
                  name="mobile"
                  inputmode="numeric"
                  autocomplete="tel-national"
                  placeholder="Mobile Number"
                  aria-label="Mobile Number"
                  [(ngModel)]="mobile"
                />
              </label>

              <label class="field">
                <ion-icon name="business-outline" />
                <input
                  type="text"
                  name="company"
                  autocomplete="organization"
                  placeholder="Company Name"
                  aria-label="Company Name"
                  [(ngModel)]="company"
                />
              </label>

              @if (error()) {
                <p class="form-message error" role="alert">{{ error() }}</p>
              }

              <button type="submit" class="primary-button" [disabled]="busy()">
                @if (busy()) { <ion-spinner name="crescent" /> } @else { Register }
              </button>
            </form>

            <div class="divider"><span>Have a Buyer Code?</span></div>
            <a class="secondary-button" routerLink="/welcome">Register as Buyer</a>
          </div>
          <app-powered-by class="sheet-footer" />
        </main>
      </div>
    </ion-content>
  `
})
export class GuestRegisterPage {
  private auth = inject(AuthService);
  private api = inject(ApiService);
  private router = inject(Router);

  countryCodes = COUNTRY_CODES;
  countryCode = '+91';
  fullName = '';
  email = '';
  mobile = '';
  company = '';
  busy = signal(false);
  error = signal('');

  async submit() {
    const full_name = this.fullName.trim();
    const email = this.email.trim();
    const mobile = joinPhoneNumber(this.countryCode, this.mobile);
    const company = this.company.trim();

    if (!full_name || !email || !mobile || !company) {
      this.error.set('All fields are required.');
      return;
    }
    this.error.set('');
    this.busy.set(true);
    try {
      const res = await this.api.guestRegister({ full_name, email, mobile, company }).toPromise();
      if (res) {
        this.auth.setGuestSession(res.token, res.guest);
        await this.router.navigateByUrl('/guest/home');
      }
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Registration failed'));
    } finally {
      this.busy.set(false);
    }
  }
}
