/**
 * The registration in progress, kept while the app is open so a reload or Back does not lose it.
 * It only names the registration: the server decides which step it has reached.
 */
export interface RegistrationSession {
  token: string;
  buyerCode: string;
}

const KEY = 'bc_registration';

export function readRegistration(): RegistrationSession | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || 'null') as RegistrationSession | null;
  } catch {
    return null;
  }
}

export function saveRegistration(session: RegistrationSession) {
  sessionStorage.setItem(KEY, JSON.stringify(session));
}

export function clearRegistration() {
  sessionStorage.removeItem(KEY);
}
