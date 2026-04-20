import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { BrandingService } from './core/services/branding.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  private brandingService = inject(BrandingService);

  constructor() {
    this.brandingService.applyBranding({
      appName: 'B-Adjust Web',
      primaryColor: '#1e88e5',
      secondaryColor: '#0d47a1',
    });
  }
}
