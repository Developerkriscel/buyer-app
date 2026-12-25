import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonContent, IonIcon, IonSpinner } from '@ionic/angular';
import { PoweredByComponent } from '../../components/powered-by.component';
import { UpdateButtonComponent } from '../../components/update-button.component';
import { AuthService } from '../../core/auth.service';
import { ApiService } from '../../core/api.service';
import { apiErrorMessage } from '../../core/http-error';

@Component({
  selector: 'app-guest-login',
  standalone: true,
  imports: [FormsModule, RouterLink, IonContent, IonIcon, IonSpinner, PoweredByComponent, UpdateButtonComponent],
  styleUrl: '../auth/login.page.scss',
  template: `
    <ion-content class="login-page">
      <div class="login-shell">
        <header class="login-hero">
          <svg class="hero-swirl" viewBox="0 0 160 200" aria-hidden="true">
            <path d="M150 4C112 18 96 52 116 74c18 20 46 6 38-16-9-24-52-20-72 8-24 34-6 78-44 104" />
          </svg>
          <span class="bc-logo-plate hero-brand"><img src="assets/brand/kkonnect-logo.png" alt="Krishna Konnect" /></span>
          <h1>Welcome back! <em>Log in</em> to continue browsing.</h1>

          <div class="hero-art" aria-hidden="true">
            <span class="art-orbit orbit-one"></span>
            <span class="art-orbit orbit-two"></span>
            <span class="art-card card-back"><ion-icon name="people-outline" /></span>
            <span class="art-card card-front">
              <img class="card-product-image" src="assets/products/koi/makhana-1.webp" alt="" />
            </span>
            <span class="art-sticker">WELCOME<br />BACK</span>
          </div>
        </header>

        <main class="login-sheet">
          <div class="sheet-inner">
            <h2>Guest Login</h2>
            <p class="sheet-sub">New here? <a routerLink="/guest/register">Register as Guest</a></p>

            <form (ngSubmit)="submit()">
              <label class="field">
                <ion-icon name="person-outline" />
                <input
                  type="text"
                  name="identifier"
                  autocomplete="email"
                  autocapitalize="off"
                  spellcheck="false"
                  placeholder="Email or Mobile Number"
                  aria-label="Email or Mobile Number"
                  [(ngModel)]="identifier"
                />
              </label>

              @if (error()) {
                <p class="form-message error" role="alert">{{ error() }}</p>
              }

              <button type="submit" class="primary-button" [disabled]="busy()">
                @if (busy()) { <ion-spinner name="crescent" /> } @else { Login as Guest }
              </button>
            </form>

            <div class="divider"><span>Have a Buyer Code?</span></div>
            <a class="secondary-button" routerLink="/login">Login as Buyer</a>
            <div style="margin-top:14px">
              <app-update-button variant="pill" />
            </div>
          </div>
          <app-powered-by class="sheet-footer" />
        </main>
      </div>
    </ion-content>
  `
})
export class GuestLoginPage {
  private auth = inject(AuthService);
  private api = inject(ApiService);
  private router = inject(Router);

  identifier = '';
  busy = signal(false);
  error = signal('');

  async submit() {
    const identifier = this.identifier.trim();
    if (!identifier) {
      this.error.set('Please enter your email or mobile number.');
      return;
    }
    this.error.set('');
    this.busy.set(true);
    try {
      const res = await this.api.guestLogin(identifier).toPromise();
      if (res) {
        this.auth.setGuestSession(res.token, res.guest);
        await this.router.navigateByUrl('/guest/home');
      }
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Login failed'));
    } finally {
      this.busy.set(false);
    }
  }
}
