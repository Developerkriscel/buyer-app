import { HttpEvent, HttpRequest } from '@angular/common/http';
import { Observable } from 'rxjs';

/** The API running inside the app (offline build). */
export interface LocalBackend {
  /** Answers one /api/ or /uploads/ request. */
  handle(req: HttpRequest<unknown>): Observable<HttpEvent<unknown>>;
  /** A URL an <img> can load for an uploaded file (/uploads/...). */
  mediaUrl(path: string): string;
}
