import { CommonModule, DOCUMENT } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import {
  catchError,
  distinctUntilChanged,
  filter,
  forkJoin,
  fromEvent,
  map,
  of,
  startWith,
  switchMap,
  tap,
} from 'rxjs';

import { ButtonModule } from 'primeng/button';

import { AuthService } from '../../core/auth/auth.service';
import { AuthStore } from '../../core/auth/auth.store';
import { BrandingService } from '../../core/services/branding.service';

type ShellNavItem = {
  label: string;
  route: string;
  icon: string;
  exact?: boolean;
};

type ShellBootstrapVm = {
  loading: boolean;
  unauthorized: boolean;
  groups: string[];
};

@Component({
  selector: 'app-shell-layout',
  standalone: true,
  imports: [CommonModule, RouterOutlet, RouterLink, RouterLinkActive, ButtonModule],
  templateUrl: './app-shell-layout.html',
  styleUrl: './app-shell-layout.css',
})
export class AppShellLayout {
  private authService = inject(AuthService);
  private authStore = inject(AuthStore);
  private brandingService = inject(BrandingService);
  private router = inject(Router);
  private document = inject(DOCUMENT);
  private destroyRef = inject(DestroyRef);

  readonly isMobile = signal(false);
  readonly sidebarOpen = signal(false);
  readonly sidebarCollapsed = signal(false);

  readonly navItems = computed<ShellNavItem[]>(() => {
    const items: ShellNavItem[] = [
      { label: 'Dashboard', route: '/dashboard', icon: 'pi-home' },
      { label: 'Utenti', route: '/users', icon: 'pi-users' },
      { label: 'Meeting', route: '/meetings', icon: 'pi-video' },
      { label: 'Storico chiamate', route: '/call-history', icon: 'pi-history' },
    ];

    if (this.authStore.isSuperAdmin()) {
      items.push(
        { label: 'Licenze', route: '/licenses', icon: 'pi-ticket' },
        { label: 'Portali', route: '/portals', icon: 'pi-globe' },
      );

      items.push({
        label: 'Aziende',
        route: '/admin/companies',
        icon: 'pi-building',
      });
    }

    return items;
  });

  private readonly bootstrapVm = toSignal(
    forkJoin({
      me: this.authService.fetchMe().pipe(
        map((response) => ({ response, unauthorized: false })),
        catchError((error) =>
          of({
            response: null,
            unauthorized: error?.status === 401 || error?.status === 403,
          }),
        ),
      ),
      branding: this.authService.fetchCurrentBranding().pipe(catchError(() => of(null))),
      groups: this.authService
        .fetchCompanyGroups()
        .pipe(catchError(() => of({ groups: [] } as { groups: Array<{ id: string; name: string }> }))),
    }).pipe(
      switchMap(({ me, branding, groups }) => {
        if (branding?.branding) {
          this.brandingService.applyBranding(branding.branding);
        }

        if (me.response) {
          this.authStore.setProfile(me.response.user, me.response.company);
        }

        const userId = me.response?.user.id || null;
        const userEmail = me.response?.user.email?.toLowerCase() || null;

        if (me.unauthorized || !userId || groups.groups.length === 0) {
          return of<ShellBootstrapVm>({
            loading: false,
            unauthorized: me.unauthorized,
            groups: [],
          });
        }

        const groupMembershipChecks$ = groups.groups.map((group) =>
          this.authService.fetchGroupMembers(group.id).pipe(
            map((response) => ({
              groupName: group.name,
              isMember: response.members.some(
                (member) =>
                  (member.user?.id || member.id) === userId ||
                  (!!userEmail &&
                    (member.user?.email || member.email || '').toLowerCase() === userEmail),
              ),
            })),
            catchError(() =>
              of({
                groupName: group.name,
                isMember: false,
              }),
            ),
          ),
        );

        return forkJoin(groupMembershipChecks$).pipe(
          map((checks): ShellBootstrapVm => ({
            loading: false,
            unauthorized: false,
            groups: checks.filter((check) => check.isMember).map((check) => check.groupName),
          })),
        );
      }),
      tap((vm) => {
        if (!vm.unauthorized) {
          return;
        }

        this.authStore.clearSession();
        this.router.navigateByUrl('/login');
      }),
      startWith<ShellBootstrapVm>({
        loading: true,
        unauthorized: false,
        groups: [],
      }),
    ),
    {
      initialValue: {
        loading: true,
        unauthorized: false,
        groups: [],
      },
    },
  );

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map(() => this.router.url),
      startWith(this.router.url),
    ),
    { initialValue: this.router.url },
  );

  readonly loadingBootstrap = computed(() => this.bootstrapVm().loading);
  readonly userGroups = computed(() => this.bootstrapVm().groups);

  readonly activeNavItem = computed(() => {
    const currentUrl = this.currentUrl();
    return [...this.navItems()]
      .sort((a, b) => b.route.length - a.route.length)
      .find((item) => currentUrl === item.route || currentUrl.startsWith(`${item.route}/`));
  });

  readonly pageTitle = computed(() => this.activeNavItem()?.label || 'Workspace');
  readonly pageIcon = computed(() => this.activeNavItem()?.icon || 'pi-compass');
  readonly toggleButtonLabel = computed(() => {
    if (this.isMobile()) {
      return this.sidebarOpen() ? 'Chiudi menu sezione' : 'Apri menu sezione';
    }

    return this.sidebarCollapsed() ? 'Espandi menu' : 'Comprimi menu';
  });
  readonly logoutLabel = computed(() =>
    this.sidebarCollapsed() && !this.isMobile() ? undefined : 'Logout',
  );
  readonly logoutButtonClass = computed(() =>
    this.sidebarCollapsed() && !this.isMobile() ? '' : 'w-full',
  );

  readonly userName = computed(() => {
    const user = this.authStore.user();

    if (!user) {
      return 'Utente';
    }

    return `${user.firstName} ${user.lastName}`.trim();
  });

  readonly companyName = computed(() => this.authStore.company()?.name || 'Nessuna azienda');
  readonly portalName = computed(() => this.authStore.company()?.portalSlug || '-');

  constructor() {
    const windowRef = this.document.defaultView;

    if (windowRef) {
      fromEvent(windowRef, 'resize')
        .pipe(
          startWith(null),
          map(() => windowRef.matchMedia('(max-width: 1024px)').matches),
          distinctUntilChanged(),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe((isMobile) => {
          this.isMobile.set(isMobile);

          if (!isMobile) {
            this.sidebarOpen.set(false);
          }
        });
    }

    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        if (this.isMobile()) {
          this.sidebarOpen.set(false);
        }
      });
  }

  toggleSidebar(): void {
    if (this.isMobile()) {
      this.sidebarOpen.update((open) => !open);
      return;
    }

    this.sidebarCollapsed.update((collapsed) => !collapsed);
  }

  closeSidebar(): void {
    this.sidebarOpen.set(false);
  }

  logout(): void {
    this.authService.logout().subscribe({
      complete: () => this.router.navigateByUrl('/login'),
    });
  }
}
