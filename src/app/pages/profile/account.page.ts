import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonSpinner, IonTitle, IonToolbar, ToastController } from '@ionic/angular';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { COUNTRY_CODES, joinPhoneNumber, splitPhoneNumber } from '../../core/country-codes';
import { apiErrorMessage } from '../../core/http-error';

@Component({
  selector: 'app-account',
  standalone: true,
  imports: [FormsModule, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonSpinner],
  styleUrls: ['./profile-shared.scss'],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/tabs/profile" /></ion-buttons>
        <ion-title>Edit profile</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="pf-page">
      <div class="pf-body">
        <p class="pf-label">Contact details</p>
        <form class="pf-card padded" (ngSubmit)="save()">
          <label class="pf-field">
            <span>Mobile number</span>
            <div class="pf-prefixed">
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
              <input name="mobile" type="tel" inputmode="numeric" maxlength="14" autocomplete="tel-national" placeholder="Mobile number" [(ngModel)]="mobile" />
            </div>
            <small>Select your country code and enter your mobile number.</small>
          </label>
          <label class="pf-field">
            <span>Delivery address</span>
            <textarea name="address" rows="3" autocomplete="street-address" [(ngModel)]="address"></textarea>
          </label>
          @if (error()) { <p class="pf-message error" role="alert">{{ error() }}</p> }
          <button type="submit" class="pf-button" [disabled]="busy()">
            @if (busy()) { <ion-spinner name="crescent" /> } @else { Save changes }
          </button>
        </form>

        <p class="pf-label">Business details</p>
        <section class="pf-card">
          <div class="pf-row static"><span class="pf-text"><span class="pf-sub">Name</span><span class="pf-title">{{ buyer()?.name }}</span></span></div>
          <div class="pf-row static"><span class="pf-text"><span class="pf-sub">Company</span><span class="pf-title">{{ buyer()?.company }}</span></span></div>
          <div class="pf-row static"><span class="pf-text"><span class="pf-sub">Email</span><span class="pf-title">{{ buyer()?.email || auth.user()?.email }}</span></span></div>
          <div class="pf-row static"><span class="pf-text"><span class="pf-sub">GST number</span><span class="pf-title">{{ buyer()?.gst || 'Not on file' }}</span></span></div>
          <div class="pf-row static"><span class="pf-text"><span class="pf-sub">Buyer Code</span><span class="pf-title">{{ buyer()?.buyerCode }}</span></span></div>
        </section>
        <p class="pf-intro">Address details reflect your registered account information with Krishna Overseas Inc. For any corrections or updates, kindly contact our team.</p>

        @if (correctionOpen()) {
          <form class="pf-card padded" (ngSubmit)="sendCorrection()">
            <label class="pf-field">
              <span>What should we correct?</span>
              <textarea name="correction" rows="3" placeholder="For example: our GST number is 27ABCDE1234F1Z5" [(ngModel)]="correction"></textarea>
            </label>
            @if (correctionError()) { <p class="pf-message error" role="alert">{{ correctionError() }}</p> }
            <button type="submit" class="pf-button" [disabled]="correctionBusy()">
              @if (correctionBusy()) { <ion-spinner name="crescent" /> } @else { Send request }
            </button>
            <button type="button" class="pf-button outline" (click)="correctionOpen.set(false)">Cancel</button>
          </form>
        } @else {
          <button type="button" class="pf-button outline" (click)="correctionOpen.set(true)">Request a correction</button>
        }
      </div>
    </ion-content>
  `
})
export class AccountPage {
  private api = inject(ApiService);
  private toast = inject(ToastController);
  auth = inject(AuthService);
  buyer = computed(() => this.auth.user()?.buyer ?? null);

  countryCodes = COUNTRY_CODES;
  private initialPhone = splitPhoneNumber(this.auth.user()?.buyer?.mobile || '');
  countryCode = this.initialPhone.dialCode;
  mobile = this.initialPhone.national;
  address = this.auth.user()?.buyer?.address || '';
  correction = '';
  // Signals, so the screen updates when async work finishes (the app runs without zone.js).
  busy = signal(false);
  error = signal('');
  correctionOpen = signal(false);
  correctionBusy = signal(false);
  correctionError = signal('');

  async save() {
    const mobile = joinPhoneNumber(this.countryCode, this.mobile);
    if (!/^\+\d{7,15}$/.test(mobile)) {
      this.error.set('Enter a valid mobile number (7 to 15 digits total).');
      return;
    }
    if (!this.address.trim()) {
      this.error.set('Enter your delivery address.');
      return;
    }
    this.error.set('');
    this.busy.set(true);
    try {
      const res = await this.api.updateProfile({ mobile, address: this.address.trim() }).toPromise();
      if (res?.user) this.auth.updateUser(res.user);
      await this.notice('Profile saved');
    } catch (e) {
      this.error.set(apiErrorMessage(e, 'Could not save your changes'));
    } finally {
      this.busy.set(false);
    }
  }

  async sendCorrection() {
    if (!this.correction.trim()) {
      this.correctionError.set('Tell us what needs correcting.');
      return;
    }
    this.correctionError.set('');
    this.correctionBusy.set(true);
    try {
      await this.api.correction(this.correction.trim()).toPromise();
      this.correction = '';
      this.correctionOpen.set(false);
      await this.notice('Request sent. Our team will update your details.');
    } catch (e) {
      this.correctionError.set(apiErrorMessage(e, 'Could not send the request'));
    } finally {
      this.correctionBusy.set(false);
    }
  }

  private async notice(message: string) {
    const toast = await this.toast.create({ message, duration: 2200, color: 'success', position: 'bottom' });
    await toast.present();
  }
}
