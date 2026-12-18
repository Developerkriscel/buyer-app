import {
  ApplicationConfig,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection
} from '@angular/core';

import { provideRouter, withHashLocation } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';

import { provideIonicAngular } from '@ionic/angular';
import { routes } from './app.routes';
import { apiBaseInterceptor, localApiInterceptor } from './core/api-base.interceptor';
import { authInterceptor } from './core/auth.interceptor';
import { startLocalBackend } from './core/local-backend';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    provideIonicAngular({ mode: 'ios' }),
    provideRouter(routes, withHashLocation()),
    // Offline build: start the API inside the app before the first screen (a no-op otherwise).
    provideAppInitializer(startLocalBackend),
    provideHttpClient(withInterceptors([apiBaseInterceptor, authInterceptor, localApiInterceptor]))
  ]
};
