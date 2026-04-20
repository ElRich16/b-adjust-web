import { Injectable, signal } from '@angular/core';
import { AppUser, CurrentCompany } from '../../shared/models/session.models';

@Injectable({
  providedIn: 'root',
})
export class AuthStore {
  private readonly accessTokenKey = 'badjust.accessToken';
  private readonly refreshTokenKey = 'badjust.refreshToken';

  readonly user = signal<AppUser | null>(null);
  readonly company = signal<CurrentCompany | null>(null);

  hasAccessToken(): boolean {
    return !!localStorage.getItem(this.accessTokenKey);
  }

  getAccessToken(): string | null {
    return localStorage.getItem(this.accessTokenKey);
  }

  getRefreshToken(): string | null {
    return localStorage.getItem(this.refreshTokenKey);
  }

  setSession(accessToken: string, refreshToken: string): void {
    localStorage.setItem(this.accessTokenKey, accessToken);
    localStorage.setItem(this.refreshTokenKey, refreshToken);
  }

  setProfile(user: AppUser | null, company: CurrentCompany | null): void {
    this.user.set(user);
    this.company.set(company);
  }

  clearSession(): void {
    localStorage.removeItem(this.accessTokenKey);
    localStorage.removeItem(this.refreshTokenKey);
    this.user.set(null);
    this.company.set(null);
  }

  isAuthenticated(): boolean {
    return this.hasAccessToken();
  }

  isSuperAdmin(): boolean {
    return this.user()?.platformRole === 'SUPER_ADMIN';
  }
}
