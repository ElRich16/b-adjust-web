import { Injectable } from '@angular/core';
import { PublicBranding } from '../../shared/models/session.models';

@Injectable({
  providedIn: 'root',
})
export class BrandingService {
  applyBranding(branding: Partial<PublicBranding>): void {
    const root = document.documentElement;

    root.style.setProperty('--brand-primary', branding.primaryColor || '#1e88e5');
    root.style.setProperty('--brand-secondary', branding.secondaryColor || '#0d47a1');
    root.style.setProperty('--brand-surface', branding.surfaceColor || '#f8fafc');
    root.style.setProperty('--brand-surface-2', branding.surfaceCardColor || '#ffffff');
    root.style.setProperty('--brand-text', branding.textColor || '#0f172a');
    root.style.setProperty('--brand-text-muted', branding.textMutedColor || '#64748b');
    root.style.setProperty('--brand-border', branding.borderColor || '#e2e8f0');

    if (branding.logoUrl) {
      root.style.setProperty('--brand-logo-url', `url("${branding.logoUrl}")`);
    } else {
      root.style.setProperty('--brand-logo-url', 'none');
    }

    document.title = branding.appName || 'B-Adjust Web';
  }

  resetBranding(): void {
    this.applyBranding({});
  }
}
