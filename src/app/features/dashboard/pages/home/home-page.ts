import { Component, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { catchError, map, of, startWith, tap } from 'rxjs';
import { toSignal } from '@angular/core/rxjs-interop';

import { CardModule } from 'primeng/card';

import { AuthService } from '../../../../core/auth/auth.service';
import { AuthStore } from '../../../../core/auth/auth.store';
import { MeResponse } from '../../../../shared/models/session.models';

type DashboardVm = {
  loading: boolean;
  me: MeResponse | null;
  errorMessage: string;
  unauthorized: boolean;
};

@Component({
  selector: 'app-home-page',
  standalone: true,
  imports: [CommonModule, CardModule],
  templateUrl: './home-page.html',
  styleUrl: './home-page.css',
})
export class HomePage {
  private authService = inject(AuthService);
  private authStore = inject(AuthStore);
  private router = inject(Router);

  private readonly vm = toSignal(
    this.authService.fetchMe().pipe(
      map(
        (me): DashboardVm => ({
          loading: false,
          me,
          errorMessage: '',
          unauthorized: false,
        }),
      ),
      startWith<DashboardVm>({
        loading: true,
        me: null,
        errorMessage: '',
        unauthorized: false,
      }),
      catchError((error) =>
        of<DashboardVm>({
          loading: false,
          me: null,
          errorMessage: error?.error?.message || 'Sessione non valida o scaduta',
          unauthorized: error?.status === 401 || error?.status === 403,
        }),
      ),
      tap((vm) => {
        if (!vm.unauthorized) {
          return;
        }

        this.authStore.clearSession();
        this.router.navigateByUrl('/login');
      }),
    ),
    {
      initialValue: {
        loading: true,
        me: null,
        errorMessage: '',
        unauthorized: false,
      },
    },
  );

  readonly loading = computed(() => this.vm().loading);
  readonly me = computed(() => this.vm().me);
  readonly errorMessage = computed(() => this.vm().errorMessage);
}
