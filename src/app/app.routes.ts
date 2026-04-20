import { Routes } from '@angular/router';
import { authGuard, superAdminGuard } from './core/auth/auth.guard';
import { environment } from './environments/environments';

export const routes: Routes = [
  {
    path: 'login',
    pathMatch: 'full',
    redirectTo: `portal/${environment.defaultPortalSlug}/login`,
  },
  {
    path: 'portal/:portalSlug/login',
    loadComponent: () => import('./features/auth/pages/login/login-page').then((m) => m.LoginPage),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./layouts/app-shell/app-shell-layout').then((m) => m.AppShellLayout),
    children: [
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/dashboard/pages/home/home-page').then((m) => m.HomePage),
      },
      {
        path: 'users',
        loadComponent: () =>
          import('./features/workspace/pages/company-users/company-users-page').then(
            (m) => m.CompanyUsersPage,
          ),
      },
      {
        path: 'meetings',
        loadComponent: () =>
          import('./features/workspace/pages/meetings/meetings-page').then(
            (m) => m.MeetingsPage,
          ),
      },
      {
        path: 'call-history',
        loadComponent: () =>
          import('./features/workspace/pages/module-placeholder/module-placeholder-page').then(
            (m) => m.ModulePlaceholderPage,
          ),
        data: {
          title: 'Storico Chiamate',
          subtitle: 'Storico sessioni e tracciamento eventi',
          icon: 'pi-history',
          items: [
            'Timeline chiamate con ricerca full text',
            'Filtri per data, operatore, esito e tenant',
            'Export e retention policy per compliance',
          ],
        },
      },
      {
        path: 'licenses',
        canActivate: [superAdminGuard],
        loadComponent: () =>
          import('./features/workspace/pages/module-placeholder/module-placeholder-page').then(
            (m) => m.ModulePlaceholderPage,
          ),
        data: {
          title: 'Licenze',
          subtitle: 'Piani, scadenze e provisioning utenti',
          icon: 'pi-ticket',
          items: [
            'Catalogo piani con limiti per moduli e sedi',
            'Lifecycle licenza: trial, attiva, sospesa, scaduta',
            'Audit trail delle modifiche e rinnovi automatizzati',
          ],
        },
      },
      {
        path: 'portals',
        canActivate: [superAdminGuard],
        loadComponent: () =>
          import('./features/workspace/pages/module-placeholder/module-placeholder-page').then(
            (m) => m.ModulePlaceholderPage,
          ),
        data: {
          title: 'Portali',
          subtitle: 'Configurazione multi-tenant e branding',
          icon: 'pi-globe',
          items: [
            'Gestione slug, domini custom e stato pubblicazione',
            'Branding per tenant con fallback sicuri',
            'Permessi per ruoli portale e deleghe operative',
          ],
        },
      },
      {
        path: 'video-calls',
        pathMatch: 'full',
        redirectTo: 'meetings',
      },
      {
        path: 'admin/companies',
        canActivate: [superAdminGuard],
        loadComponent: () =>
          import('./features/admin/pages/companies/admin-companies-page').then(
            (m) => m.AdminCompaniesPage,
          ),
      },
      {
        path: '',
        pathMatch: 'full',
        redirectTo: 'dashboard',
      },
    ],
  },
  {
    path: '**',
    redirectTo: 'dashboard',
  },
];
