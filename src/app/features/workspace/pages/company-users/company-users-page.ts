import { CommonModule } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import {
  BehaviorSubject,
  catchError,
  forkJoin,
  map,
  of,
  startWith,
  switchMap,
  tap,
} from 'rxjs';

import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';
import { TableModule } from 'primeng/table';

import { AuthService } from '../../../../core/auth/auth.service';
import { AuthStore } from '../../../../core/auth/auth.store';
import {
  CompanyGroup,
  CompanyMember,
  CreateCompanyGroupRequest,
  CreateCompanyMemberRequest,
} from '../../../../shared/models/session.models';

type CompanyUsersVm = {
  loading: boolean;
  groups: CompanyGroup[];
  members: CompanyMember[];
  errorMessage: string;
  unauthorized: boolean;
};

type CompanyMemberRole = 'USER' | 'COMPANY_ADMIN';
type GroupMemberRole = 'USER' | 'MODERATOR';

type CreateGroupFormValue = {
  name: string;
  description: string;
};

type CreateMemberFormValue = {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  companyRole: CompanyMemberRole;
  groupId: string;
  groupRole: GroupMemberRole;
};

@Component({
  selector: 'app-company-users-page',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    CardModule,
    TableModule,
    InputTextModule,
    PasswordModule,
    ButtonModule,
    DialogModule,
  ],
  templateUrl: './company-users-page.html',
  styleUrl: './company-users-page.css',
})
export class CompanyUsersPage {
  private authService = inject(AuthService);
  private authStore = inject(AuthStore);
  private router = inject(Router);
  private fb = inject(FormBuilder);
  private readonly reloadTrigger$ = new BehaviorSubject<void>(void 0);

  readonly groupDialogVisible = signal(false);
  readonly memberDialogVisible = signal(false);

  readonly creatingGroup = signal(false);
  readonly creatingMember = signal(false);

  readonly createGroupErrorMessage = signal('');
  readonly createMemberErrorMessage = signal('');

  readonly createGroupForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2)]],
    description: [''],
  });

  readonly createMemberForm = this.fb.nonNullable.group({
    firstName: ['', [Validators.required]],
    lastName: ['', [Validators.required]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8)]],
    companyRole: this.fb.nonNullable.control<CompanyMemberRole>('USER'),
    groupId: [''],
    groupRole: this.fb.nonNullable.control<GroupMemberRole>('USER'),
  });

  readonly companyRoleOptions: Array<{ value: CompanyMemberRole; label: string }> = [
    { value: 'USER', label: 'User' },
    { value: 'COMPANY_ADMIN', label: 'Admin azienda' },
  ];
  readonly groupRoleOptions: Array<{ value: GroupMemberRole; label: string }> = [
    { value: 'USER', label: 'User' },
    { value: 'MODERATOR', label: 'Moderator' },
  ];

  private readonly vm = toSignal(
    this.reloadTrigger$.pipe(
      switchMap(() => {
        if (!this.authStore.company()) {
          return of<CompanyUsersVm>({
            loading: false,
            groups: [],
            members: [],
            errorMessage: 'Nessuna azienda associata alla sessione corrente.',
            unauthorized: false,
          });
        }

        return forkJoin({
          groups: this.authService.fetchCompanyGroups(),
          members: this.authService.fetchCompanyMembers(),
        }).pipe(
          map(
            ({ groups, members }): CompanyUsersVm => ({
              loading: false,
              groups: groups.groups,
              members: members.members,
              errorMessage: '',
              unauthorized: false,
            }),
          ),
          catchError((error) =>
            of<CompanyUsersVm>({
              loading: false,
              groups: [],
              members: [],
              errorMessage:
                error?.error?.message || error?.message || 'Errore nel caricamento gruppi e membri',
              unauthorized: error?.status === 401,
            }),
          ),
        );
      }),
      startWith<CompanyUsersVm>({
        loading: true,
        groups: [],
        members: [],
        errorMessage: '',
        unauthorized: false,
      }),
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
        groups: [],
        members: [],
        errorMessage: '',
        unauthorized: false,
      },
    },
  );

  readonly loading = computed(() => this.vm().loading);
  readonly groups = computed(() => this.vm().groups);
  readonly members = computed(() => this.vm().members);
  readonly errorMessage = computed(() => this.vm().errorMessage);

  readonly isCompanyAdmin = computed(() => {
    const company = this.authStore.company();

    if (!company) {
      return false;
    }

    if (this.authStore.isSuperAdmin()) {
      return true;
    }

    const role = company.role.toUpperCase();
    return role === 'COMPANY_OWNER' || role === 'COMPANY_ADMIN' || role === 'OWNER' || role === 'ADMIN';
  });

  readonly companyRoleLabel = computed(() => this.authStore.company()?.role || '-');

  refresh(): void {
    this.reloadTrigger$.next();
  }

  openCreateGroupDialog(): void {
    if (!this.isCompanyAdmin()) {
      return;
    }

    this.resetCreateGroupForm();
    this.groupDialogVisible.set(true);
  }

  closeCreateGroupDialog(): void {
    if (this.creatingGroup()) {
      return;
    }

    this.groupDialogVisible.set(false);
    this.resetCreateGroupForm();
  }

  openCreateMemberDialog(): void {
    if (!this.isCompanyAdmin()) {
      return;
    }

    this.resetCreateMemberForm();
    this.memberDialogVisible.set(true);
  }

  closeCreateMemberDialog(): void {
    if (this.creatingMember()) {
      return;
    }

    this.memberDialogVisible.set(false);
    this.resetCreateMemberForm();
  }

  submitCreateGroup(): void {
    if (!this.isCompanyAdmin() || this.createGroupForm.invalid || this.creatingGroup()) {
      this.createGroupForm.markAllAsTouched();
      return;
    }

    this.creatingGroup.set(true);
    this.createGroupErrorMessage.set('');

    const payload = this.buildCreateGroupPayload(this.createGroupForm.getRawValue());

    this.authService.createCompanyGroup(payload).subscribe({
      next: () => {
        this.creatingGroup.set(false);
        this.groupDialogVisible.set(false);
        this.resetCreateGroupForm();
        this.reloadTrigger$.next();
      },
      error: (error) => {
        this.creatingGroup.set(false);
        this.createGroupErrorMessage.set(
          error?.error?.message || error?.message || 'Errore durante la creazione del gruppo',
        );
      },
    });
  }

  submitCreateMember(): void {
    if (!this.isCompanyAdmin() || this.createMemberForm.invalid || this.creatingMember()) {
      this.createMemberForm.markAllAsTouched();
      return;
    }

    this.creatingMember.set(true);
    this.createMemberErrorMessage.set('');

    const rawValue = this.createMemberForm.getRawValue();
    const payload = this.buildCreateMemberPayload(rawValue);
    const groupId = this.normalizeOptional(rawValue.groupId);

    this.authService.createCompanyMember(payload).subscribe({
      next: (response) => {
        if (groupId) {
          const userId = this.extractUserId(response.member);

          if (!userId) {
            this.creatingMember.set(false);
            this.createMemberErrorMessage.set(
              'Membro creato ma ID utente non disponibile per assegnazione al gruppo.',
            );
            this.reloadTrigger$.next();
            return;
          }

          this.authService
            .addGroupMember(groupId, {
              userId,
              role: rawValue.groupRole,
            })
            .subscribe({
              next: () => {
                this.creatingMember.set(false);
                this.memberDialogVisible.set(false);
                this.resetCreateMemberForm();
                this.reloadTrigger$.next();
              },
              error: (error) => {
                this.creatingMember.set(false);
                this.createMemberErrorMessage.set(
                  error?.error?.message ||
                    error?.message ||
                    'Membro creato, ma errore durante assegnazione al gruppo',
                );
                this.reloadTrigger$.next();
              },
            });
          return;
        }

        this.creatingMember.set(false);
        this.memberDialogVisible.set(false);
        this.resetCreateMemberForm();
        this.reloadTrigger$.next();
      },
      error: (error) => {
        this.creatingMember.set(false);
        this.createMemberErrorMessage.set(
          error?.error?.message || error?.message || 'Errore durante la creazione del membro',
        );
      },
    });
  }

  formatMemberGroups(member: CompanyMember): string {
    if (!member.groups || member.groups.length === 0) {
      return '-';
    }

    return member.groups.map((group) => group.name).join(', ');
  }

  formatMemberRole(role: string): string {
    if (role === 'COMPANY_OWNER') {
      return 'Owner';
    }

    if (role === 'COMPANY_ADMIN') {
      return 'Admin azienda';
    }

    if (role === 'USER') {
      return 'User';
    }

    if (role === 'MODERATOR') {
      return 'Moderator';
    }

    return role;
  }

  getMemberFullName(member: CompanyMember): string {
    const firstName = member.user?.firstName || member.firstName || '';
    const lastName = member.user?.lastName || member.lastName || '';
    const fullName = `${firstName} ${lastName}`.trim();
    return fullName || '-';
  }

  getMemberEmail(member: CompanyMember): string {
    return member.user?.email || member.email || '-';
  }

  private buildCreateGroupPayload(rawValue: CreateGroupFormValue): CreateCompanyGroupRequest {
    const payload: CreateCompanyGroupRequest = {
      name: rawValue.name.trim(),
    };

    const description = this.normalizeOptional(rawValue.description);

    if (description) {
      payload.description = description;
    }

    return payload;
  }

  private buildCreateMemberPayload(rawValue: CreateMemberFormValue): CreateCompanyMemberRequest {
    const payload: CreateCompanyMemberRequest = {
      firstName: rawValue.firstName.trim(),
      lastName: rawValue.lastName.trim(),
      email: rawValue.email.trim(),
      password: rawValue.password,
      role: rawValue.companyRole,
      status: 'active',
    };

    return payload;
  }

  private resetCreateGroupForm(): void {
    this.createGroupForm.reset({
      name: '',
      description: '',
    });

    this.createGroupForm.markAsPristine();
    this.createGroupForm.markAsUntouched();
    this.createGroupErrorMessage.set('');
  }

  private resetCreateMemberForm(): void {
    this.createMemberForm.reset({
      firstName: '',
      lastName: '',
      email: '',
      password: '',
      companyRole: 'USER',
      groupId: '',
      groupRole: 'USER',
    });

    this.createMemberForm.markAsPristine();
    this.createMemberForm.markAsUntouched();
    this.createMemberErrorMessage.set('');
  }

  private normalizeOptional(value: string): string | undefined {
    const normalized = value.trim();
    return normalized ? normalized : undefined;
  }

  private extractUserId(member: CompanyMember): string | null {
    const user = member.user;
    if (user?.id) {
      return user.id;
    }

    const memberId = member.id;
    return memberId || null;
  }
}
