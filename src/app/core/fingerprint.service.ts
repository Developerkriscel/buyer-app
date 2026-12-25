import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Capacitor } from '@capacitor/core';
import { AccessControl, AvailableResult, BiometricAuthError, NativeBiometric } from '@capgo/capacitor-native-biometric';
import { firstValueFrom } from 'rxjs';

/** "none": no usable sensor (or a browser). "not-enrolled": a sensor, but no fingerprint added in the phone's settings. */
export type FingerprintSupport = 'none' | 'not-enrolled' | 'ready';

/** What the phone sends to sign in: the id and secret issued by POST /api/auth/fingerprint. */
export interface FingerprintCredential {
  id: string;
  secret: string;
}

/** Which account this phone's fingerprint signs in to. Not secret: the secret stays in the locked store. */
interface FingerprintRecord {
  id: string;
  userId: number;
  name: string;
}

export type FingerprintFailure = 'cancelled' | 'locked' | 'reset' | 'failed';

/** The fingerprint check did not finish; `message` is for the user (empty when they cancelled). */
export class FingerprintError extends Error {
  constructor(
    readonly reason: FingerprintFailure,
    message = ''
  ) {
    super(message);
  }
}

const RECORD_KEY = 'bc_fingerprint';
/** The plugin's name for the stored secret. */
const STORE_NAME = 'com.buyerconnect.app.signin';
/** Wrong touches before the prompt closes; Android itself locks the sensor after 5. */
const MAX_ATTEMPTS = 5;

export function supportFrom(result: Pick<AvailableResult, 'strongBiometryIsAvailable' | 'errorCode'>): FingerprintSupport {
  // Only a "strong" sensor can lock the secret; some phones' camera face unlock is not one.
  if (result.strongBiometryIsAvailable) return 'ready';
  return result.errorCode === BiometricAuthError.BIOMETRICS_NOT_ENROLLED ? 'not-enrolled' : 'none';
}

/** Sorts a plugin error. stillStored: whether the phone still holds the secret after it. */
export function failureFrom(error: unknown, stillStored: boolean): FingerprintFailure {
  switch (Number((error as { code?: unknown } | null)?.code)) {
    case BiometricAuthError.USER_CANCEL:
    case BiometricAuthError.SYSTEM_CANCEL:
    case BiometricAuthError.USER_FALLBACK:
      return 'cancelled';
    case BiometricAuthError.USER_LOCKOUT:
    case BiometricAuthError.USER_TEMPORARY_LOCKOUT:
      return 'locked';
    default:
      // Adding or removing a fingerprint in the phone's settings destroys the key, and the secret with it.
      return stillStored ? 'failed' : 'reset';
  }
}

const FAILURE_MESSAGES: Record<FingerprintFailure, string> = {
  cancelled: '',
  locked: 'Too many tries. Wait a moment and try again, or sign in with your password.',
  reset:
    "This phone's fingerprints have changed, so fingerprint sign-in was turned off. Sign in with your password, then turn it on again in Profile.",
  failed: 'Could not check your fingerprint. Try again, or sign in with your password.'
};

/**
 * Fingerprint sign-in on this phone, for one account at a time.
 *
 * The server issues a random secret for the phone. Android encrypts it with a hardware-held key that
 * works only right after a successful fingerprint check, and that is destroyed when a new fingerprint
 * is added. The account password is never stored.
 */
@Injectable({ providedIn: 'root' })
export class FingerprintService {
  private http = inject(HttpClient);
  private recordSig = signal<FingerprintRecord | null>(readRecord());
  private supportSig = signal<FingerprintSupport>('none');

  /** The account this phone's fingerprint signs in to, or null when it is off. */
  record = this.recordSig.asReadonly();
  support = this.supportSig.asReadonly();
  /** Why fingerprint sign-in can't be used here, for the settings rows; empty when it can be. */
  unavailable = computed(() => {
    if (this.supportSig() !== 'none') return '';
    return Capacitor.isNativePlatform() ? 'Not available on this phone' : 'Available in the Android app';
  });

  constructor() {
    if (!Capacitor.isNativePlatform()) return;
    void this.refreshSupport();
    // Sent when the app returns to the front, e.g. after adding a fingerprint in the phone's settings.
    void NativeBiometric.addListener('biometryChange', (result) => this.supportSig.set(supportFrom(result)));
  }

  async refreshSupport(): Promise<FingerprintSupport> {
    if (Capacitor.isNativePlatform()) {
      try {
        this.supportSig.set(supportFrom(await NativeBiometric.isAvailable()));
      } catch {
        this.supportSig.set('none');
      }
    }
    return this.supportSig();
  }

  /** Turns fingerprint sign-in on for the signed-in user. Shows the fingerprint prompt. */
  async turnOn(user: { id: number; name: string }, password: string) {
    const credential = await firstValueFrom(this.http.post<FingerprintCredential>('/api/auth/fingerprint', { password }));
    try {
      await NativeBiometric.setCredentials({
        server: STORE_NAME,
        username: credential.id,
        password: credential.secret,
        accessControl: AccessControl.BIOMETRY_CURRENT_SET,
        title: 'Turn on fingerprint sign-in',
        negativeButtonText: 'Cancel',
        maxAttempts: MAX_ATTEMPTS
      });
    } catch (error) {
      // The phone did not keep the secret, so the server should not accept it either.
      await firstValueFrom(this.http.delete(`/api/auth/fingerprint/${credential.id}`)).catch(() => undefined);
      const reason = failureFrom(error, true);
      throw new FingerprintError(reason, reason === 'failed' ? 'Could not turn on fingerprint sign-in. Please try again.' : FAILURE_MESSAGES[reason]);
    }
    this.saveRecord({ id: credential.id, userId: user.id, name: user.name });
  }

  /** Turns it off for the signed-in user, on the server and on this phone. */
  async turnOff() {
    const record = this.recordSig();
    if (!record) return;
    await firstValueFrom(this.http.delete(`/api/auth/fingerprint/${record.id}`));
    await this.forget();
  }

  /** Shows the fingerprint prompt and returns the secret it unlocks. Throws FingerprintError. */
  async unlock(): Promise<FingerprintCredential> {
    try {
      const stored = await NativeBiometric.getSecureCredentials({
        server: STORE_NAME,
        title: 'Sign in to KKonnect',
        subtitle: this.recordSig()?.name,
        negativeButtonText: 'Use password or PIN',
        maxAttempts: MAX_ATTEMPTS
      });
      return { id: stored.username, secret: stored.password };
    } catch (error) {
      const stored = await NativeBiometric.isCredentialsSaved({ server: STORE_NAME }).catch(() => ({ isSaved: true }));
      const reason = failureFrom(error, stored.isSaved);
      if (reason === 'reset') await this.forget();
      throw new FingerprintError(reason, FAILURE_MESSAGES[reason]);
    }
  }

  /**
   * Enrolls native Fingerprint / Face ID during first-time registration (before the user row exists).
   * The server issues a random device-bound credential; Android/iOS locks it behind hardware biometrics.
   * No biometric data or templates are ever sent to or stored on the server.
   */
  async enrollForRegistration(registrationToken: string): Promise<FingerprintCredential> {
    if (!Capacitor.isNativePlatform()) {
      throw new FingerprintError('failed', 'Biometric login is only available in the Android / iOS app on a supported device.');
    }
    const support = await this.refreshSupport();
    if (support === 'not-enrolled') {
      throw new FingerprintError('failed', 'No Fingerprint or Face ID is set up on this phone. Add one in your phone settings first.');
    }
    if (support !== 'ready') {
      throw new FingerprintError('failed', 'Biometric authentication is not available on this device.');
    }
    const credential = await firstValueFrom(
      this.http.post<FingerprintCredential>('/api/auth/register/biometric/prepare', { registrationToken })
    );
    try {
      await NativeBiometric.setCredentials({
        server: STORE_NAME,
        username: credential.id,
        password: credential.secret,
        accessControl: AccessControl.BIOMETRY_CURRENT_SET,
        title: 'Enable Fingerprint / Face ID login',
        negativeButtonText: 'Cancel',
        maxAttempts: MAX_ATTEMPTS
      });
    } catch (error) {
      await firstValueFrom(
        this.http.delete('/api/auth/register/biometric', { body: { registrationToken } })
      ).catch(() => undefined);
      const reason = failureFrom(error, true);
      throw new FingerprintError(
        reason,
        reason === 'failed' ? 'Could not enable biometric login. Please try again or skip this option.' : FAILURE_MESSAGES[reason]
      );
    }
    return credential;
  }

  /** Cancels a pending biometric enrollment from registration and clears the device-bound key. */
  async cancelRegistrationEnrollment(registrationToken: string) {
    await firstValueFrom(
      this.http.delete('/api/auth/register/biometric', { body: { registrationToken } })
    ).catch(() => undefined);
    if (Capacitor.isNativePlatform()) {
      await NativeBiometric.deleteCredentials({ server: STORE_NAME }).catch(() => undefined);
    }
  }

  /** Persists the local device pointer once registration commits successfully on the server. */
  saveEnrolledRecord(id: string, userId: number, name: string) {
    this.saveRecord({ id, userId, name });
  }

  /** Clears fingerprint sign-in from this phone only, e.g. once the server no longer accepts it. */
  async forget() {
    this.saveRecord(null);
    if (Capacitor.isNativePlatform()) await NativeBiometric.deleteCredentials({ server: STORE_NAME }).catch(() => undefined);
  }

  private saveRecord(record: FingerprintRecord | null) {
    if (record) localStorage.setItem(RECORD_KEY, JSON.stringify(record));
    else localStorage.removeItem(RECORD_KEY);
    this.recordSig.set(record);
  }
}

function readRecord(): FingerprintRecord | null {
  try {
    return JSON.parse(localStorage.getItem(RECORD_KEY) || 'null') as FingerprintRecord | null;
  } catch {
    return null;
  }
}
