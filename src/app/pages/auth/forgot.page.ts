import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonButton, IonContent, IonInput, IonItem, IonText } from '@ionic/angular';
import { ApiService } from '../../core/api.service';
import { apiErrorMessage } from '../../core/http-error';

@Component({
  selector: 'app-forgot',
  standalone: true,
  imports: [FormsModule, RouterLink, IonContent, IonItem, IonInput, IonButton, IonText],
  template: `
    <ion-content class="bc-page">
      <div class="bc-hero"><h1 style="margin:0">Reset password</h1><p>We will email a 6-digit OTP to your registered address.</p></div>
      <div style="padding:18px" class="form-stack">
        <div class="bc-card">
          <ion-item lines="none"><ion-input type="email" label="Email" labelPlacement="stacked" [(ngModel)]="email" /></ion-item>
          @if (sent()) {
            <ion-item lines="none"><ion-input inputmode="numeric" label="OTP" labelPlacement="stacked" [(ngModel)]="code" /></ion-item>
            <ion-item lines="none"><ion-input type="password" label="New password" labelPlacement="stacked" [(ngModel)]="password" /></ion-item>
            @if (devOtp()) { <p class="muted">Dev OTP: {{ devOtp() }}</p> }
            <ion-button expand="block" (click)="reset()" [disabled]="busy()">Update password</ion-button>
          } @else {
            <ion-button expand="block" (click)="send()" [disabled]="busy()">Send OTP</ion-button>
          }
        </div>
        @if (error()) { <ion-text color="danger"><p>{{ error() }}</p></ion-text> }
        @if (ok()) { <ion-text color="success"><p>Password updated. You can sign in now.</p></ion-text> }
        <p class="muted"><a routerLink="/login">Back to sign in</a></p>
      </div>
    </ion-content>
  `
})
export class ForgotPage {
  private api = inject(ApiService);
  private router = inject(Router);
  email = '';
  code = '';
  password = '';
  // Signals, so the screen updates when async work finishes (the app runs without zone.js).
  sent = signal(false);
  devOtp = signal('');
  error = signal('');
  ok = signal(false);
  busy = signal(false);

  async send() {
    this.error.set('');
    this.busy.set(true);
    try {
      const res = await this.api.forgot(this.email.trim()).toPromise();
      this.sent.set(true);
      this.devOtp.set(res.devOtp || '');
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Could not send OTP'));
    } finally {
      this.busy.set(false);
    }
  }

  async reset() {
    this.error.set('');
    this.busy.set(true);
    try {
      await this.api.reset({ email: this.email.trim(), code: this.code, password: this.password }).toPromise();
      this.ok.set(true);
      setTimeout(() => this.router.navigateByUrl('/login'), 800);
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Reset failed'));
    } finally {
      this.busy.set(false);
    }
  }
}
