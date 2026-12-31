import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import type { SessionUser, UserPreferences } from './auth.service';
import type { AnalyticsData } from './analytics';

/** A device signed in to the account, from GET /api/auth/sessions. */
export interface SignedInDevice {
  id: string;
  device: string;
  platform: string;
  ip: string;
  signedInAt: string;
  lastActiveAt: string;
  /** This device. */
  current: boolean;
}

export interface RegistrationBuyer {
  buyerCode: string;
  name: string;
  company: string;
  /** The email with the second half of its name hidden, e.g. priya.••••••@acme.com. */
  maskedEmail: string | null;
  /** The mobile number with all but its last 4 digits hidden, e.g. ••••••0010. */
  maskedMobile: string | null;
  /** The sales person aligned with this buyer. */
  salesPerson: string | null;
  address: string;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  postalCode?: string | null;
}

/** A shipment of one of the buyer's orders, with the order's latest update. A container when containerNumber is set. */
export interface BuyerShipment {
  id: number;
  orderId: number;
  orderNumber: string;
  orderedAt: string;
  courier: string | null;
  trackingNumber: string | null;
  status: string | null;
  eta: string | null;
  containerNumber: string | null;
  containerSize: string | null;
  vessel: string | null;
  blNumber: string | null;
  portOfLoading: string | null;
  portOfDischarge: string | null;
  shippedAt: string | null;
  lastStatus: string | null;
  lastNote: string | null;
  lastUpdateAt: string | null;
}

/** The summary cards' groups: every container is in exactly one. */
export type ContainerCategory = 'on_water' | 'in_transit' | 'delivered' | 'cancelled';
/** What the container list can be filtered to: a group, arrivals still to come (ETA), or delayed ones. */
export type ContainerStatusFilter = 'all' | ContainerCategory | 'upcoming' | 'delayed';
export type ContainerStageKey = 'booked' | 'stuffed' | 'departed' | 'in_transit' | 'arrived' | 'customs' | 'out_for_delivery' | 'delivered';
export type ContainerSort = 'booking_desc' | 'booking_asc' | 'eta_asc' | 'eta_desc';
export type ContainerDateField = 'booking' | 'departure' | 'eta';

/** Counts for the summary cards, over every container of the buyer. */
export interface ContainerSummary {
  total: number;
  onWater: number;
  inTransit: number;
  delivered: number;
  cancelled: number;
  /** Not yet at the destination port, and not cancelled. */
  upcoming: number;
  delayed: number;
  /** The soonest ETA still to come, if any. */
  nextEta: string | null;
}

/** One container in the list. */
export interface ContainerRow {
  id: number;
  orderId: number;
  orderNumber: string;
  containerNumber: string;
  containerSize: string | null;
  containerType: string | null;
  invoiceId: number | null;
  invoiceNumber: string | null;
  invoiceCount: number;
  bookingDate: string | null;
  loadingDate: string | null;
  departureDate: string | null;
  eta: string | null;
  arrivalDate: string | null;
  deliveryDate: string | null;
  originPort: string | null;
  destinationPort: string | null;
  currentLocation: string | null;
  stage: ContainerStageKey | 'cancelled';
  stageLabel: string;
  category: ContainerCategory;
  upcoming: boolean;
  delayed: boolean;
  delayDays: number;
  /** Days after the ETA it reached the destination port; 0 if on time or not there yet. */
  lateDays: number;
  cancelledAt: string | null;
  cancelNote: string | null;
  lastUpdated: string | null;
}

export interface ContainerList {
  items: ContainerRow[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  summary: ContainerSummary;
}

export interface ContainerQuery {
  q?: string;
  status?: ContainerStatusFilter;
  dateField?: ContainerDateField;
  from?: string;
  to?: string;
  sort?: ContainerSort;
  page?: number;
  pageSize?: number;
}

/** One step of a container's journey. Skipped: never reached, because the container was cancelled. */
export interface ContainerStage {
  key: ContainerStageKey;
  label: string;
  state: 'done' | 'current' | 'upcoming' | 'skipped';
  at: string | null;
  location: string | null;
  note: string | null;
}

/** One container in full, for its details page. */
export interface ContainerDetail extends ContainerRow {
  timeline: ContainerStage[];
  bookingNumber: string | null;
  poNumber: string | null;
  blNumber: string | null;
  invoices: { id: number; number: string }[];
  shippingLine: string | null;
  vessel: string | null;
  voyageNumber: string | null;
  supplierName: string | null;
  buyerName: string | null;
  buyerContact: string | null;
  products: { name: string; sku: string | null; qty: number; packSize: string | null }[];
  totalQuantity: number | null;
  quantityUnit: string;
  weightKg: number | null;
  packages: string | null;
  courier?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
  transshipmentPort?: string | null;
  transshipmentLoadingDate?: string | null;
  isfNumber?: string | null;
  docsSentCourier?: string | null;
  docsSentMail?: string | null;
  blSurrender?: string | null;
  seawayBl?: string | null;
  obl?: string | null;
}

/** One update on an order: a tracking event. */
export interface OrderUpdate {
  id: number;
  orderId: number;
  orderNumber: string;
  status: string;
  note: string | null;
  occurredAt: string;
}

/** The buyer's invoices and payment receipts, each downloadable as a PDF. */
export interface BuyerDocuments {
  invoices: { id: number; number: string; date: string; amount: number; status: string }[];
  receipts: { id: number; number: string; date: string; amount: number; method: string; invoiceNumber: string | null }[];
}

/** Who sales person escalations go to (public settings). */
export interface EscalationContact {
  name: string;
  phone: string;
  email?: string;
  /** Whether escalations are also emailed to them automatically (the server has email set up). */
  byEmail?: boolean;
}

export interface ContactChangePending {
  maskedTarget: string;
  expiresIn: number;
  resendIn: number;
  delivered: boolean;
}

/** How far a first-time registration has got, as the server sees it. */
export interface RegistrationState {
  step: 'details' | 'email' | 'password';
  buyer: RegistrationBuyer;
  /** The registered email, once the buyer has confirmed their details. */
  email?: string;
  /** The code waiting to be entered; times in seconds. `emailed` is false on a test server that cannot send email. */
  otp?: { expiresIn: number; resendIn: number; emailed: boolean };
  /** The code itself, only from a test server that cannot send email. */
  devOtp?: string;
  /** Whether the current registered email and mobile number were OTP-verified in this session. */
  contactVerified?: { email: boolean; mobile: boolean };
  /** Whether email/SMS OTP providers are configured on the server. */
  delivery?: { email: boolean; sms: boolean };
  /** Pending OTP-based email change request, if any (never contains the OTP). */
  emailChange?: ContactChangePending;
  /** Pending OTP-based mobile change request, if any (never contains the OTP). */
  mobileChange?: ContactChangePending;
}

/** Admin Panel sections (server/content.js). */
export type ContentResource = 'categories' | 'brands' | 'about' | 'promotions' | 'featured' | 'offers';

/** A brand as buyers see it. Each product has one brand, worked out on the server from matchText (the longest match). */
export interface PublicBrand {
  id: number;
  name: string;
  matchText: string;
  description: string;
  logoUrl: string | null;
  icon: string;
  /** Departments with products of this brand. */
  departments: string[];
  productCount: number;
}

export interface AboutBlock {
  id: number;
  kind: 'text' | 'image' | 'fact';
  title: string;
  body: string;
  imageUrl: string;
  icon: string;
  active?: boolean;
  sortOrder?: number | null;
}

export interface HomePromotion {
  id: number;
  title: string;
  description: string;
  kind: string;
  imageUrl: string | null;
  buttonText: string | null;
  linkUrl: string | null;
  startsAt: string;
  endsAt: string;
}

export interface HomeOffer {
  id: number;
  title: string;
  description: string;
  discountType: string;
  discountValue: number;
  couponCode: string | null;
  imageUrl: string | null;
  buttonText: string | null;
  linkUrl: string | null;
  startsAt: string;
  endsAt: string;
}

export interface HomeFeaturedProduct {
  id: number;
  name: string;
  sku: string;
  description: string;
  price: number | null;
  mrp: number | null;
  pack_size: string | null;
  image_url: string | null;
  availability: string | null;
  category_id: number;
  subcategory_id: number | null;
  show_price: boolean;
}

/** What Home shows from the Admin Panel. */
export interface HomeContent {
  about: { heading: string; blocks: AboutBlock[] };
  brands: PublicBrand[];
  promotions: HomePromotion[];
  featured: HomeFeaturedProduct[];
  offers: HomeOffer[];
}

/** A product as guests see it (/api/public/...): no prices. */
export interface PublicProduct {
  id: number;
  name: string;
  sku: string;
  description: string | null;
  pack_size: string | null;
  image_url: string | null;
  availability: string | null;
  category_id: number;
  subcategory_id: number | null;
  category_name: string | null;
  subcategory_name: string | null;
  /** The product's brand, while that brand is switched on (Admin Panel > Brands). */
  brand_id?: number | null;
  brand_name?: string | null;
}

/** What the guest pages show from the Admin Panel. */
export interface PublicHome {
  about: { heading: string; blocks: AboutBlock[] };
  /** The live promotions (the buyer Home's carousel). */
  promotions?: HomePromotion[];
  featured: PublicProduct[];
}

export interface ContentRunCounts {
  total: number;
  live: number;
  scheduled: number;
  expired: number;
  inactive: number;
}

/** The Privacy Policy or Terms of Use (GET /api/legal/:kind). Each body entry is a paragraph, or a bulleted list. */
export interface LegalDocument {
  title: string;
  updated: string;
  intro: string;
  sections: { heading: string; body: (string | string[])[] }[];
}

export interface ContentSummary {
  categories: { total: number; departments: number; active: number };
  brands: { total: number; active: number };
  about: { total: number; active: number; heading: string };
  promotions: ContentRunCounts;
  featured: { total: number; active: number };
  offers: ContentRunCounts;
  allowed: Record<ContentResource, boolean>;
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  constructor(private http: HttpClient) {}

  /** Starts a registration, or continues the one `registrationToken` names when it is for the same code. */
  validateCode(buyerCode: string, registrationToken?: string) {
    return this.http.post<RegistrationState & { registrationToken: string }>('/api/auth/buyer-code/validate', {
      buyerCode,
      registrationToken
    });
  }
  registrationState(registrationToken: string) {
    return this.http.post<RegistrationState>('/api/auth/registration/state', { registrationToken });
  }
  confirmRegistrationDetails(registrationToken: string) {
    return this.http.post<RegistrationState>('/api/auth/registration/confirm', { registrationToken });
  }
  sendRegistrationOtp(registrationToken: string) {
    return this.http.post<RegistrationState>('/api/auth/registration/otp/send', { registrationToken });
  }
  verifyRegistrationOtp(registrationToken: string, code: string) {
    return this.http.post<RegistrationState>('/api/auth/registration/otp/verify', { registrationToken, code });
  }
  sendEmailChangeOtp(registrationToken: string, email: string) {
    return this.http.post<RegistrationState>('/api/auth/registration/email/otp/send', { registrationToken, email });
  }
  verifyEmailChangeOtp(registrationToken: string, code: string) {
    return this.http.post<RegistrationState>('/api/auth/registration/email/otp/verify', { registrationToken, code });
  }
  sendMobileChangeOtp(registrationToken: string, mobile: string) {
    return this.http.post<RegistrationState>('/api/auth/registration/mobile/otp/send', { registrationToken, mobile });
  }
  verifyMobileChangeOtp(registrationToken: string, code: string) {
    return this.http.post<RegistrationState>('/api/auth/registration/mobile/otp/verify', { registrationToken, code });
  }
  cancelContactChange(registrationToken: string, channel: 'email' | 'mobile') {
    return this.http.post<RegistrationState>('/api/auth/registration/contact-change/cancel', { registrationToken, channel });
  }
  prepareRegistrationBiometric(registrationToken: string, publicKey?: string) {
    return this.http.post<{ id: string; secret: string; device: string; platform: string }>(
      '/api/auth/register/biometric/prepare',
      { registrationToken, ...(publicKey ? { publicKey } : {}) }
    );
  }
  cancelRegistrationBiometric(registrationToken: string) {
    return this.http.delete<{ ok: boolean }>('/api/auth/register/biometric', { body: { registrationToken } });
  }
  register(payload: {
    registrationToken: string;
    password?: string;
    pin?: string;
    biometricId?: string;
    biometricSecret?: string;
  }) {
    return this.http.post<{
      ok: boolean;
      userId: number;
      email: string;
      methods: { password: boolean; pin: boolean; pinLength: number | null; biometric: boolean };
      message: string;
    }>('/api/auth/register', payload);
  }
  forgot(email: string) {
    return this.http.post<any>('/api/auth/forgot-password', { email });
  }
  reset(payload: { email: string; code: string; password: string }) {
    return this.http.post<any>('/api/auth/reset-password', payload);
  }
  changePassword(payload: { currentPassword: string; newPassword: string; otp: string }) {
    return this.http.post<{ signedOutDevices: number; user: SessionUser }>('/api/auth/change-password', payload);
  }
  sensitiveOtp() {
    return this.http.post<any>('/api/auth/sensitive-otp', {});
  }
  supportCode(message: string, contact: string) {
    return this.http.post<any>('/api/support/buyer-code', { message, contact });
  }
  publicSettings() {
    return this.http.get<any>('/api/settings/public');
  }
  dashboard() {
    return this.http.get<any>('/api/dashboard');
  }
  invoices(params: Record<string, string | number>) {
    return this.http.get<any>('/api/invoices', { params });
  }
  invoice(id: number) {
    return this.http.get<any>(`/api/invoices/${id}`);
  }
  /** The invoice as a PDF file. Fetched with the session token, so a plain link would not work. */
  invoicePdf(id: number) {
    return this.http.get(`/api/invoices/${id}/pdf`, { responseType: 'blob' });
  }
  payments() {
    return this.http.get<any>('/api/payments');
  }
  /** Sets the profile photo. */
  uploadAvatar(photo: Blob) {
    const form = new FormData();
    form.append('photo', photo, 'profile.jpg');
    return this.http.post<{ user: SessionUser }>('/api/profile/avatar', form);
  }
  /** Removes the profile photo, back to initials. */
  removeAvatar() {
    return this.http.delete<{ user: SessionUser }>('/api/profile/avatar');
  }
  /** The buyer's orders, invoices and payments, for the Analytics screen. */
  analytics() {
    return this.http.get<AnalyticsData>('/api/analytics');
  }
  orders(params: Record<string, string | number> = {}) {
    return this.http.get<any>('/api/orders', { params });
  }
  order(id: number) {
    return this.http.get<any>(`/api/orders/${id}`);
  }
  /** Every shipment of the buyer's orders, containers included. */
  shipments() {
    return this.http.get<{ items: BuyerShipment[] }>('/api/shipments');
  }
  /** One page of the buyer's containers that match the query, and counts over all of them. */
  containers(query: ContainerQuery = {}) {
    const params: Record<string, string | number> = {};
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== null && value !== '') params[key] = value;
    return this.http.get<ContainerList>('/api/containers', { params });
  }
  container(id: number) {
    return this.http.get<ContainerDetail>(`/api/containers/${id}`);
  }
  /** The latest updates on the buyer's orders, newest first. */
  orderUpdates() {
    return this.http.get<{ items: OrderUpdate[] }>('/api/order-updates');
  }
  documents() {
    return this.http.get<BuyerDocuments>('/api/documents');
  }
  /** A payment receipt as a PDF file. Fetched with the session token, so a plain link would not work. */
  paymentReceipt(id: number) {
    return this.http.get(`/api/payments/${id}/receipt`, { responseType: 'blob' });
  }
  enquiries(params: Record<string, string | number> = {}) {
    return this.http.get<any>('/api/enquiries', { params });
  }
  enquiry(id: number) {
    return this.http.get<any>(`/api/enquiries/${id}`);
  }
  createEnquiry(form: FormData) {
    return this.http.post<any>('/api/enquiries', form);
  }
  complaints(params: Record<string, string | number> = {}) {
    return this.http.get<any>('/api/complaints', { params });
  }
  complaint(id: number) {
    return this.http.get<any>(`/api/complaints/${id}`);
  }
  /** Escalates a problem with the buyer's sales person; saved as a complaint. */
  escalateSalesPerson(body: { reason: string; salesPerson: string; details: string }) {
    return this.http.post<{ ok: true; id: number; ticketId: string; contact: EscalationContact }>('/api/escalations/sales', body);
  }
  createComplaint(form: FormData) {
    return this.http.post<any>('/api/complaints', form);
  }
  reopenComplaint(id: number, note: string) {
    return this.http.post<any>(`/api/complaints/${id}/reopen`, { note });
  }
  announcements() {
    return this.http.get<any>('/api/announcements');
  }
  announcement(id: number) {
    return this.http.get<any>(`/api/announcements/${id}`);
  }
  notifications(params: Record<string, string | number> = {}) {
    return this.http.get<any>('/api/notifications', { params });
  }
  notification(id: number) {
    return this.http.get<any>(`/api/notifications/${id}`);
  }
  unread() {
    return this.http.get<{ unread: number }>('/api/notifications/unread-count');
  }
  readAll() {
    return this.http.post<any>('/api/notifications/read-all', {});
  }
  categories() {
    return this.http.get<any>('/api/catalog/categories');
  }
  products(params: Record<string, string | number> = {}) {
    return this.http.get<any>('/api/catalog/products', { params });
  }
  product(id: number) {
    return this.http.get<any>(`/api/catalog/products/${id}`);
  }
  sales() {
    return this.http.get<any>('/api/sales');
  }
  sale(id: number) {
    return this.http.get<any>(`/api/sales/${id}`);
  }
  offers() {
    return this.http.get<any>('/api/offers');
  }
  offer(id: number) {
    return this.http.get<any>(`/api/offers/${id}`);
  }
  updateProfile(payload: { mobile?: string; address?: string }) {
    return this.http.patch<any>('/api/profile', payload);
  }
  correction(message: string) {
    return this.http.post<any>('/api/profile/correction', { message });
  }
  savePreferences(payload: Partial<Omit<UserPreferences, 'notifications'>> & { notifications?: Partial<UserPreferences['notifications']> }) {
    return this.http.patch<{ user: SessionUser }>('/api/profile/preferences', payload);
  }
  /** Devices signed in to this account, this device first. */
  sessions() {
    return this.http.get<{ items: SignedInDevice[] }>('/api/auth/sessions');
  }
  endSession(id: string) {
    return this.http.delete<any>(`/api/auth/sessions/${encodeURIComponent(id)}`);
  }
  endOtherSessions() {
    return this.http.post<{ ended: number }>('/api/auth/sessions/end-others', {});
  }
  setPin(password: string, pin: string) {
    return this.http.put<{ user: SessionUser }>('/api/auth/pin', { password, pin });
  }
  removePin() {
    return this.http.delete<{ user: SessionUser }>('/api/auth/pin');
  }
  legal(kind: 'privacy' | 'terms') {
    return this.http.get<LegalDocument>(`/api/legal/${kind}`);
  }
  /** Deletes the signed-in buyer's app account (Profile > Delete account). */
  deleteAccount(password: string) {
    return this.http.post<{ ok: boolean }>('/api/account/delete', { password });
  }
  adminDashboard() {
    return this.http.get<any>('/api/admin/dashboard');
  }
  homeContent() {
    return this.http.get<HomeContent>('/api/content/home');
  }
  catalogBrands() {
    return this.http.get<{ items: PublicBrand[] }>('/api/catalog/brands');
  }
  /** Guest pages: About us and featured products, without signing in. */
  publicHome() {
    return this.http.get<PublicHome>('/api/public/home');
  }
  publicProduct(id: number) {
    return this.http.get<{ product: PublicProduct; specs: Array<{ id: number; spec_key: string; spec_value: string }> }>(`/api/public/products/${id}`);
  }
  adminContentSummary() {
    return this.http.get<ContentSummary>('/api/admin/content/summary');
  }
  adminContentList<T = any>(resource: ContentResource) {
    // Brands also get the main categories buyers see, in order, for the category tabs.
    return this.http.get<{ items: T[]; icons: string[]; heading?: string; categories?: string[] }>(`/api/admin/content/${resource}`);
  }
  adminContentCreate<T = any>(resource: ContentResource, body: Record<string, unknown>) {
    return this.http.post<{ item: T }>(`/api/admin/content/${resource}`, body);
  }
  adminContentUpdate<T = any>(resource: ContentResource, id: number, body: Record<string, unknown>) {
    return this.http.patch<{ item: T }>(`/api/admin/content/${resource}/${id}`, body);
  }
  adminContentDelete(resource: ContentResource, id: number) {
    return this.http.delete<{ ok: true }>(`/api/admin/content/${resource}/${id}`);
  }
  adminContentOrder<T = any>(resource: ContentResource, ids: number[]) {
    return this.http.put<{ items: T[] }>(`/api/admin/content/${resource}/order`, { ids });
  }
  adminAboutHeading(heading: string) {
    return this.http.put<{ heading: string }>('/api/admin/content/about/settings', { heading });
  }
  adminContentUpload(file: File) {
    const form = new FormData();
    form.append('image', file);
    return this.http.post<{ url: string }>('/api/admin/content/upload', form);
  }
  adminFeaturedCandidates(q: string) {
    return this.http.get<{ items: Array<{ id: number; name: string; sku: string; imageUrl: string; price: number | null; categoryName: string | null }> }>(
      '/api/admin/content/featured/products',
      { params: { q } }
    );
  }
  adminBuyers(q = '') {
    return this.http.get<any>('/api/admin/buyers', { params: q ? { q } : {} });
  }
  createBuyer(body: unknown) {
    return this.http.post<any>('/api/admin/buyers', body);
  }
  patchBuyer(id: number, body: unknown) {
    return this.http.patch<any>(`/api/admin/buyers/${id}`, body);
  }
  generateCode() {
    return this.http.post<any>('/api/admin/buyer-codes/generate', {});
  }
  createInvoice(body: unknown) {
    return this.http.post<any>('/api/admin/invoices', body);
  }
  postPayment(id: number, body: unknown) {
    return this.http.post<any>(`/api/admin/invoices/${id}/payment`, body);
  }
  createOrder(body: unknown) {
    return this.http.post<any>('/api/admin/orders', body);
  }
  updateOrderStatus(id: number, body: unknown) {
    return this.http.patch<any>(`/api/admin/orders/${id}/status`, body);
  }
  respondEnquiry(id: number, body: unknown) {
    return this.http.post<any>(`/api/admin/enquiries/${id}/respond`, body);
  }
  updateComplaint(id: number, body: unknown) {
    return this.http.post<any>(`/api/admin/complaints/${id}/update`, body);
  }
  createAnnouncement(body: unknown) {
    return this.http.post<any>('/api/admin/announcements', body);
  }
  sendNotification(body: unknown) {
    return this.http.post<any>('/api/admin/notifications', body);
  }
  createProduct(body: unknown) {
    return this.http.post<any>('/api/admin/products', body);
  }
  patchProduct(id: number, body: unknown) {
    return this.http.patch<any>(`/api/admin/products/${id}`, body);
  }
  createCategory(body: unknown) {
    return this.http.post<any>('/api/admin/categories', body);
  }
  createCampaign(body: unknown) {
    return this.http.post<any>('/api/admin/campaigns', body);
  }
  patchCampaign(id: number, body: unknown) {
    return this.http.patch<any>(`/api/admin/campaigns/${id}`, body);
  }
  createOffer(body: unknown) {
    return this.http.post<any>('/api/admin/offers', body);
  }
  adminUsers() {
    return this.http.get<any>('/api/admin/users');
  }
  createUser(body: unknown) {
    return this.http.post<any>('/api/admin/users', body);
  }
  patchUser(id: number, body: unknown) {
    return this.http.patch<any>(`/api/admin/users/${id}`, body);
  }
  settings() {
    return this.http.get<any>('/api/admin/settings');
  }
  saveSettings(body: unknown) {
    return this.http.patch<any>('/api/admin/settings', body);
  }
  report(type: string) {
    return this.http.get<any>(`/api/admin/reports/${type}`);
  }

  // ── Guest user ──────────────────────────────────────────────────────────────

  guestRegister(data: { full_name: string; email: string; mobile: string; company: string }) {
    return this.http.post<{ token: string; guest: any }>('/api/public/guest/register', data);
  }

  guestLogin(identifier: string) {
    return this.http.post<{ token: string; guest: any }>('/api/public/guest/login', { identifier });
  }

  adminGuestUsers(params?: { q?: string; status?: string }) {
    return this.http.get<{ items: any[] }>('/api/admin/guest-users', { params: params as any });
  }

  adminGetGuest(id: number) {
    return this.http.get<any>(`/api/admin/guest-users/${id}`);
  }

  adminPatchGuest(id: number, data: Record<string, any>) {
    return this.http.patch<any>(`/api/admin/guest-users/${id}`, data);
  }

  adminDeleteGuest(id: number) {
    return this.http.delete<{ ok: boolean }>(`/api/admin/guest-users/${id}`);
  }

  async downloadAuth(url: string, filename: string) {
    const token = localStorage.getItem('bc_token');
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error('Download failed');
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(href);
    return blob;
  }
}
