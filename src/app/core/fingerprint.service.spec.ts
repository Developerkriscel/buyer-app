import { describe, expect, it } from 'vitest';
import { BiometricAuthError } from '@capgo/capacitor-native-biometric';
import { failureFrom, supportFrom } from './fingerprint.service';

describe('supportFrom', () => {
  it('is ready only with a strong sensor', () => {
    expect(supportFrom({ strongBiometryIsAvailable: true })).toBe('ready');
    expect(supportFrom({ strongBiometryIsAvailable: false })).toBe('none');
  });

  it('tells a phone with no fingerprint added from one with no sensor', () => {
    expect(supportFrom({ strongBiometryIsAvailable: false, errorCode: BiometricAuthError.BIOMETRICS_NOT_ENROLLED })).toBe('not-enrolled');
    expect(supportFrom({ strongBiometryIsAvailable: false, errorCode: BiometricAuthError.BIOMETRICS_UNAVAILABLE })).toBe('none');
  });
});

describe('failureFrom', () => {
  // The plugin's error codes arrive as strings.
  it('keeps fingerprint sign-in on after a cancel or a lockout, whatever is stored', () => {
    expect(failureFrom({ code: '16' }, true)).toBe('cancelled');
    expect(failureFrom({ code: '15' }, false)).toBe('cancelled');
    expect(failureFrom({ code: '4' }, false)).toBe('locked');
    expect(failureFrom({ code: '2' }, true)).toBe('locked');
  });

  it('reports a reset once the phone has lost the secret', () => {
    expect(failureFrom({ code: '0' }, false)).toBe('reset');
    expect(failureFrom({ code: '21' }, false)).toBe('reset');
    expect(failureFrom({ code: '0' }, true)).toBe('failed');
    expect(failureFrom(new Error('no code'), true)).toBe('failed');
  });
});
