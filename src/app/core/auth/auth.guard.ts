import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { AuthService } from './auth.service';
import { AuthStore } from './auth.store';

export const authGuard: CanActivateFn = () => {
  const authStore = inject(AuthStore);
  const router = inject(Router);

  return authStore.isAuthenticated() ? true : router.createUrlTree(['/login']);
};

export const superAdminGuard: CanActivateFn = () => {
  const authStore = inject(AuthStore);
  const authService = inject(AuthService);
  const router = inject(Router);

  if (!authStore.isAuthenticated()) {
    return router.createUrlTree(['/login']);
  }

  if (authStore.isSuperAdmin()) {
    return true;
  }

  if (!authStore.user()) {
    return authService.fetchMe().pipe(
      map((response) => {
        authStore.setProfile(response.user, response.company);
        return response.user.platformRole === 'SUPER_ADMIN'
          ? true
          : router.createUrlTree(['/dashboard']);
      }),
      catchError(() => {
        authStore.clearSession();
        return of(router.createUrlTree(['/login']));
      }),
    );
  }

  return router.createUrlTree(['/dashboard']);
};
