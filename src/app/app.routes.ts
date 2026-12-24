import { Routes } from '@angular/router';
import { authGuard, buyerGuard, guestGuard, guestModeGuard, staffGuard, startPage } from './core/auth.guard';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: startPage },
  {
    path: 'welcome',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/auth/welcome.page').then((m) => m.WelcomePage)
  },
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/auth/login.page').then((m) => m.LoginPage)
  },
  {
    path: 'register',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/auth/register.page').then((m) => m.RegisterPage)
  },
  {
    path: 'forgot',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/auth/forgot.page').then((m) => m.ForgotPage)
  },
  {
    path: 'tabs',
    canActivate: [buyerGuard],
    loadComponent: () => import('./pages/tabs/tabs.page').then((m) => m.TabsPage),
    children: [
      { path: 'home', loadComponent: () => import('./pages/home/home.page').then((m) => m.HomePage) },
      { path: 'orders', loadComponent: () => import('./pages/orders/orders.page').then((m) => m.OrdersPage) },
      { path: 'offers', loadComponent: () => import('./pages/promos/promos.page').then((m) => m.PromosPage) },
      { path: 'catalog', loadComponent: () => import('./pages/catalog/catalog.page').then((m) => m.CatalogPage) },
      { path: 'profile', loadComponent: () => import('./pages/profile/profile.page').then((m) => m.ProfilePage) },
      { path: '', pathMatch: 'full', redirectTo: 'home' }
    ]
  },
  { path: 'product/:id', canActivate: [buyerGuard], loadComponent: () => import('./pages/catalog/product.page').then((m) => m.ProductPage) },
  // Send enquiry on a product: enquire?productId=<id>&qty=<n> asks about one product. There is no cart: buyers only
  // send enquiries. (The page lives in pages/cart, where the cart used to be.)
  { path: 'enquire', canActivate: [buyerGuard], loadComponent: () => import('./pages/cart/cart.page').then((m) => m.CartPage) },
  // Analytics: purchases, orders, payments, invoices and products for a chosen period. Opened from Profile.
  { path: 'analytics', canActivate: [buyerGuard], loadComponent: () => import('./pages/analytics/analytics.page').then((m) => m.AnalyticsPage) },
  { path: 'invoices', canActivate: [buyerGuard], loadComponent: () => import('./pages/invoices/invoices.page').then((m) => m.InvoicesPage) },
  { path: 'invoices/:id', canActivate: [buyerGuard], loadComponent: () => import('./pages/invoices/invoice-detail.page').then((m) => m.InvoiceDetailPage) },
  { path: 'orders', canActivate: [buyerGuard], loadComponent: () => import('./pages/orders/orders.page').then((m) => m.OrdersPage) },
  { path: 'orders/:id', canActivate: [buyerGuard], loadComponent: () => import('./pages/orders/order-detail.page').then((m) => m.OrderDetailPage) },
  // The orders page, listing enquiries instead (My Enquiries).
  { path: 'enquiries', canActivate: [buyerGuard], data: { view: 'enquiries' }, loadComponent: () => import('./pages/orders/orders.page').then((m) => m.OrdersPage) },
  // Before enquiries/:id, so "new" is not read as an enquiry id.
  { path: 'enquiries/new', canActivate: [buyerGuard], loadComponent: () => import('./pages/orders/enquiry-new.page').then((m) => m.EnquiryNewPage) },
  { path: 'enquiries/:id', canActivate: [buyerGuard], loadComponent: () => import('./pages/orders/enquiry-detail.page').then((m) => m.EnquiryDetailPage) },
  // Quick Access on Home: containers, shipments, order updates and documents.
  { path: 'containers', canActivate: [buyerGuard], loadComponent: () => import('./pages/tracking/containers.page').then((m) => m.ContainersPage) },
  {
    path: 'containers/:id',
    canActivate: [buyerGuard],
    loadComponent: () => import('./pages/tracking/container-detail.page').then((m) => m.ContainerDetailPage)
  },
  { path: 'shipments', canActivate: [buyerGuard], loadComponent: () => import('./pages/tracking/shipments.page').then((m) => m.ShipmentsPage) },
  { path: 'order-updates', canActivate: [buyerGuard], loadComponent: () => import('./pages/tracking/order-updates.page').then((m) => m.OrderUpdatesPage) },
  { path: 'documents', canActivate: [buyerGuard], loadComponent: () => import('./pages/tracking/documents.page').then((m) => m.DocumentsPage) },
  { path: 'complaints', canActivate: [buyerGuard], loadComponent: () => import('./pages/support-tickets/tickets.page').then((m) => m.TicketsPage) },
  { path: 'announcements', canActivate: [buyerGuard], loadComponent: () => import('./pages/content/content.page').then((m) => m.ContentPage) },
  { path: 'announcements/:id', canActivate: [buyerGuard], loadComponent: () => import('./pages/content/content.page').then((m) => m.ContentPage) },
  { path: 'notifications', canActivate: [buyerGuard], loadComponent: () => import('./pages/content/content.page').then((m) => m.ContentPage) },
  { path: 'notifications/:id', canActivate: [buyerGuard], loadComponent: () => import('./pages/content/content.page').then((m) => m.ContentPage) },
  { path: 'sales', canActivate: [buyerGuard], loadComponent: () => import('./pages/promos/promos.page').then((m) => m.PromosPage) },
  { path: 'sales/:id', canActivate: [buyerGuard], loadComponent: () => import('./pages/promos/promos.page').then((m) => m.PromosPage) },
  { path: 'offers', canActivate: [buyerGuard], loadComponent: () => import('./pages/promos/promos.page').then((m) => m.PromosPage) },
  { path: 'offers/:id', canActivate: [buyerGuard], loadComponent: () => import('./pages/promos/promos.page').then((m) => m.PromosPage) },
  { path: 'account', canActivate: [buyerGuard], loadComponent: () => import('./pages/profile/account.page').then((m) => m.AccountPage) },
  {
    path: 'account/delete',
    canActivate: [buyerGuard],
    loadComponent: () => import('./pages/profile/delete-account.page').then((m) => m.DeleteAccountPage)
  },
  { path: 'security', canActivate: [authGuard], loadComponent: () => import('./pages/profile/security.page').then((m) => m.SecurityPage) },
  { path: 'security/pin', canActivate: [authGuard], loadComponent: () => import('./pages/profile/pin.page').then((m) => m.PinPage) },
  {
    path: 'security/fingerprint',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/profile/fingerprint.page').then((m) => m.FingerprintPage)
  },
  { path: 'preferences', canActivate: [authGuard], loadComponent: () => import('./pages/profile/preferences.page').then((m) => m.PreferencesPage) },
  { path: 'sessions', canActivate: [authGuard], loadComponent: () => import('./pages/profile/sessions.page').then((m) => m.SessionsPage) },
  // Support & Help: contact details, shortcuts and answers. The bottom bar's Support button opens it.
  { path: 'help', canActivate: [buyerGuard], loadComponent: () => import('./pages/support/support.page').then((m) => m.SupportPage) },
  // Open to everyone (guests and visitors too): Google Play needs the Privacy Policy reachable in the app.
  { path: 'privacy', loadComponent: () => import('./pages/legal/legal.page').then((m) => m.LegalPage) },
  { path: 'terms', loadComponent: () => import('./pages/legal/legal.page').then((m) => m.LegalPage) },
  {
    path: 'admin',
    canActivate: [staffGuard],
    loadComponent: () => import('./pages/admin/admin-layout.page').then((m) => m.AdminLayoutPage),
    children: [
      // The Admin Panel's content sections (src/app/pages/admin/content-sections.ts).
      { path: 'catalog', data: { section: 'categories' }, loadComponent: () => import('./pages/admin/content-admin.page').then((m) => m.ContentAdminPage) },
      { path: 'brands', data: { section: 'brands' }, loadComponent: () => import('./pages/admin/content-admin.page').then((m) => m.ContentAdminPage) },
      { path: 'about', data: { section: 'about' }, loadComponent: () => import('./pages/admin/content-admin.page').then((m) => m.ContentAdminPage) },
      { path: 'promotions', data: { section: 'promotions' }, loadComponent: () => import('./pages/admin/content-admin.page').then((m) => m.ContentAdminPage) },
      { path: 'featured', data: { section: 'featured' }, loadComponent: () => import('./pages/admin/content-admin.page').then((m) => m.ContentAdminPage) },
      { path: 'offers', data: { section: 'offers' }, loadComponent: () => import('./pages/admin/content-admin.page').then((m) => m.ContentAdminPage) },
      { path: 'guest-users', loadComponent: () => import('./pages/admin/guest-users.page').then((m) => m.GuestUsersPage) },
      { path: 'releases', loadComponent: () => import('./pages/admin/releases-admin.page').then((m) => m.ReleasesAdminPage) },
      { path: '**', loadComponent: () => import('./pages/admin/admin-home.page').then((m) => m.AdminHomePage) }
    ]
  },
  // Guest registration and login (no guard: accessible to anyone not signed in).
  {
    path: 'guest/register',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/guest/guest-register.page').then((m) => m.GuestRegisterPage)
  },
  {
    path: 'guest/login',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/guest/guest-login.page').then((m) => m.GuestLoginPage)
  },
  // Guest access (Continue as Guest): the catalog and company pages, read-only, without an account. The catalog and
  // product pages are the buyers' own, without their enquiry buttons (route data guest).
  {
    path: 'guest',
    canActivateChild: [guestModeGuard],
    children: [
      { path: 'home', loadComponent: () => import('./pages/guest/guest-home.page').then((m) => m.GuestHomePage) },
      { path: 'catalog', data: { guest: true }, loadComponent: () => import('./pages/catalog/catalog.page').then((m) => m.CatalogPage) },
      { path: 'product/:id', data: { guest: true }, loadComponent: () => import('./pages/catalog/product.page').then((m) => m.ProductPage) },
      { path: 'about', loadComponent: () => import('./pages/guest/guest-about.page').then((m) => m.GuestAboutPage) },
      { path: 'featured', loadComponent: () => import('./pages/guest/guest-featured.page').then((m) => m.GuestFeaturedPage) },
      { path: 'support', loadComponent: () => import('./pages/guest/guest-support.page').then((m) => m.GuestSupportPage) },
      { path: 'profile', loadComponent: () => import('./pages/guest/guest-profile.page').then((m) => m.GuestProfilePage) },
      { path: '**', redirectTo: 'home' }
    ]
  },
  { path: '**', redirectTo: 'welcome' }
];
