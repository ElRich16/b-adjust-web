import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { catchError, map, of, startWith } from 'rxjs';
import { toSignal } from '@angular/core/rxjs-interop';

import { CardModule } from 'primeng/card';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';
import { ButtonModule } from 'primeng/button';

import { AuthService } from '../../../../core/auth/auth.service';
import { BrandingService } from '../../../../core/services/branding.service';
import { environment } from '../../../../environments/environments';

type BrandingVm = {
  loading: boolean;
  appName: string;
};

@Component({
  selector: 'app-login-page',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    CardModule,
    InputTextModule,
    PasswordModule,
    ButtonModule,
  ],
  templateUrl: './login-page.html',
  styleUrl: './login-page.css',
})
export class LoginPage {
  private fb = inject(FormBuilder);
  private authService = inject(AuthService);
  private brandingService = inject(BrandingService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  readonly loading = signal(false);
  readonly errorMessage = signal('');

  readonly portalSlug = toSignal(
    this.route.paramMap.pipe(
      map((params) => params.get('portalSlug') || environment.defaultPortalSlug),
    ),
    { initialValue: environment.defaultPortalSlug },
  );

  private readonly brandingVm = toSignal(
    this.authService.fetchPortalBranding(this.portalSlug()).pipe(
      map((response): BrandingVm => {
        this.brandingService.applyBranding(response.branding);
        return {
          loading: false,
          appName: response.branding.appName || 'B-Adjust Web',
        };
      }),
      startWith<BrandingVm>({
        loading: true,
        appName: 'B-Adjust Web',
      }),
      catchError(() => {
        this.brandingService.resetBranding();
        return of<BrandingVm>({
          loading: false,
          appName: 'B-Adjust Web',
        });
      }),
    ),
    {
      initialValue: {
        loading: true,
        appName: 'B-Adjust Web',
      },
    },
  );

  readonly brandingLoading = computed(() => this.brandingVm().loading);
  readonly appName = computed(() => this.brandingVm().appName);

  form = this.fb.nonNullable.group({
    email: ['owner@badjust.local', [Validators.required, Validators.email]],
    password: ['Password123!', [Validators.required, Validators.minLength(8)]],
  });

  submit(): void {
    if (this.form.invalid || this.loading()) {
      this.form.markAllAsTouched();
      return;
    }

    this.loading.set(true);
    this.errorMessage.set('');

    const { email, password } = this.form.getRawValue();

    this.authService.login(email, password).subscribe({
      next: (response) => {
        this.loading.set(false);

        if (response.user.platformRole === 'SUPER_ADMIN') {
          this.router.navigateByUrl('/admin/companies');
          return;
        }

        this.router.navigateByUrl('/dashboard');
      },
      error: (error) => {
        this.loading.set(false);
        this.errorMessage.set(error?.error?.message || 'Login non riuscito');
      },
    });
  }
}
