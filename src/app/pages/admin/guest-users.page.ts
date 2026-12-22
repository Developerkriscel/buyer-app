import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonIcon, IonSpinner, ToastController } from '@ionic/angular';
import { ApiService } from '../../core/api.service';

interface GuestRow {
  id: number;
  guest_id: string;
  full_name: string;
  email: string;
  mobile: string;
  company: string;
  status: string;
  registered_at: string;
  last_login_at: string | null;
}

@Component({
  selector: 'app-guest-users',
  standalone: true,
  imports: [DatePipe, FormsModule, IonIcon, IonSpinner],
  template: `
    <h1 class="ah-title">Guest Users</h1>

    <div class="gu-toolbar">
      <label class="gu-search">
        <ion-icon name="search-outline" />
        <input type="text" placeholder="Search by name, email, mobile, company…" [(ngModel)]="query" (input)="load()" />
      </label>
      <select [(ngModel)]="statusFilter" (change)="load()">
        <option value="">All statuses</option>
        <option value="active">Active</option>
        <option value="inactive">Inactive</option>
      </select>
    </div>

    @if (loading()) {
      <div class="gu-loading"><ion-spinner name="crescent" /></div>
    }

    @if (error()) {
      <p class="muted">{{ error() }}</p>
    }

    @if (!loading() && !error()) {
      <div class="gu-table-wrap">
        <table class="gu-table">
          <thead>
            <tr>
              <th>Guest ID</th>
              <th>Name</th>
              <th>Email</th>
              <th>Mobile</th>
              <th>Company</th>
              <th>Status</th>
              <th>Registered</th>
              <th>Last Login</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            @for (g of guests(); track g.id) {
              <tr>
                <td class="mono">{{ g.guest_id }}</td>
                @if (editing()?.id === g.id) {
                  <td><input class="gu-edit-input" [(ngModel)]="editing()!.full_name" /></td>
                  <td><input class="gu-edit-input" [(ngModel)]="editing()!.email" /></td>
                  <td><input class="gu-edit-input" [(ngModel)]="editing()!.mobile" /></td>
                  <td><input class="gu-edit-input" [(ngModel)]="editing()!.company" /></td>
                  <td>
                    <select [(ngModel)]="editing()!.status">
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </td>
                } @else {
                  <td>{{ g.full_name }}</td>
                  <td>{{ g.email }}</td>
                  <td>{{ g.mobile }}</td>
                  <td>{{ g.company }}</td>
                  <td><span class="gu-badge" [class.active]="g.status === 'active'" [class.inactive]="g.status !== 'active'">{{ g.status }}</span></td>
                }
                <td>{{ g.registered_at | date }}</td>
                <td>{{ g.last_login_at ? (g.last_login_at | date) : '—' }}</td>
                <td class="gu-actions">
                  @if (editing()?.id === g.id) {
                    <button class="gu-btn save" (click)="save()">Save</button>
                    <button class="gu-btn cancel" (click)="editing.set(null)">Cancel</button>
                  } @else {
                    <button class="gu-btn edit" (click)="startEdit(g)"><ion-icon name="create-outline" /></button>
                    <button class="gu-btn delete" (click)="remove(g)"><ion-icon name="trash-outline" /></button>
                  }
                </td>
              </tr>
            } @empty {
              <tr><td colspan="9" class="muted" style="text-align:center;padding:2rem">No guest users found.</td></tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
  styles: [`
    :host { display: block; }
    .gu-toolbar { display: flex; gap: 12px; margin-bottom: 16px; flex-wrap: wrap; }
    .gu-search { display: flex; align-items: center; gap: 6px; background: #f1f5f9; border-radius: 8px; padding: 8px 12px; flex: 1; min-width: 200px; }
    .gu-search input { border: none; background: transparent; outline: none; width: 100%; font-size: 14px; }
    .gu-toolbar select { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 12px; font-size: 14px; background: #fff; }
    .gu-loading { text-align: center; padding: 3rem; }
    .gu-table-wrap { overflow-x: auto; }
    .gu-table { width: 100%; border-collapse: collapse; font-size: 14px; }
    .gu-table th { text-align: left; padding: 10px 12px; background: #f8fafc; border-bottom: 2px solid #e2e8f0; font-weight: 600; white-space: nowrap; }
    .gu-table td { padding: 10px 12px; border-bottom: 1px solid #e2e8f0; }
    .mono { font-family: monospace; font-size: 12px; }
    .gu-badge { padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; }
    .gu-badge.active { background: #dcfce7; color: #166534; }
    .gu-badge.inactive { background: #fee2e2; color: #991b1b; }
    .gu-actions { white-space: nowrap; }
    .gu-btn { border: none; cursor: pointer; padding: 4px 10px; border-radius: 6px; font-size: 13px; }
    .gu-btn.edit { background: #e0f2fe; color: #0369a1; }
    .gu-btn.delete { background: #fee2e2; color: #991b1b; }
    .gu-btn.save { background: #dcfce7; color: #166534; }
    .gu-btn.cancel { background: #f1f5f9; color: #475569; }
    .gu-edit-input { border: 1px solid #cbd5e1; border-radius: 6px; padding: 4px 8px; font-size: 13px; width: 100%; }
  `]
})
export class GuestUsersPage implements OnInit {
  private api = inject(ApiService);
  private toast = inject(ToastController);

  guests = signal<GuestRow[]>([]);
  loading = signal(false);
  error = signal('');
  query = '';
  statusFilter = '';
  editing = signal<GuestRow | null>(null);

  ngOnInit() { this.load(); }

  ionViewWillEnter() { this.load(); }

  async load() {
    this.loading.set(true);
    this.error.set('');
    try {
      const params: any = {};
      if (this.query.trim()) params.q = this.query.trim();
      if (this.statusFilter) params.status = this.statusFilter;
      const res = await this.api.adminGuestUsers(params).toPromise();
      this.guests.set(res?.items ?? []);
    } catch {
      this.error.set('Failed to load guest users.');
    } finally {
      this.loading.set(false);
    }
  }

  startEdit(g: GuestRow) {
    this.editing.set({ ...g });
  }

  async save() {
    const e = this.editing();
    if (!e) return;
    try {
      await this.api.adminPatchGuest(e.id, {
        full_name: e.full_name,
        email: e.email,
        mobile: e.mobile,
        company: e.company,
        status: e.status
      }).toPromise();
      this.editing.set(null);
      await this.load();
      const t = await this.toast.create({ message: 'Guest updated', duration: 2000, color: 'success' });
      await t.present();
    } catch (err: any) {
      const msg = err?.error?.error || 'Update failed';
      const t = await this.toast.create({ message: msg, duration: 3000, color: 'danger' });
      await t.present();
    }
  }

  async remove(g: GuestRow) {
    if (!confirm(`Delete guest "${g.full_name}" (${g.guest_id})? This cannot be undone.`)) return;
    try {
      await this.api.adminDeleteGuest(g.id).toPromise();
      await this.load();
      const t = await this.toast.create({ message: 'Guest deleted', duration: 2000, color: 'success' });
      await t.present();
    } catch {
      const t = await this.toast.create({ message: 'Delete failed', duration: 3000, color: 'danger' });
      await t.present();
    }
  }
}
