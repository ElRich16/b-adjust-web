import { Component, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import {
  BehaviorSubject,
  Observable,
  catchError,
  forkJoin,
  map,
  of,
  startWith,
  switchMap,
  tap,
} from 'rxjs';
import { toSignal } from '@angular/core/rxjs-interop';

import { CardModule } from 'primeng/card';
import { TableModule } from 'primeng/table';
import { InputTextModule } from 'primeng/inputtext';
import { PasswordModule } from 'primeng/password';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';

import { AuthService } from '../../../../core/auth/auth.service';
import { AuthStore } from '../../../../core/auth/auth.store';
import {
  AdminCompanyGroup,
  AdminCompanyListItem,
  AdminCompanyMember,
  CompanyStatus,
  CreateAdminCompanyRequest,
  LicensePlan,
  PatchAdminCompanyBrandingRequest,
  PatchAdminCompanyRequest,
  PortalStatus,
} from '../../../../shared/models/session.models';

type WizardStep = 0 | 1 | 2 | 3;
type MemberRole = 'member' | 'manager';

type AdminCompaniesVm = {
  loading: boolean;
  companies: AdminCompanyListItem[];
  plans: LicensePlan[];
  errorMessage: string;
  unauthorized: boolean;
};

type CreatedCompanyMember = {
  fullName: string;
  email: string;
  groupName: string;
  role: MemberRole;
};

type CreatedCompanyInfo = {
  companyName: string;
  portalSlug: string;
  ownerEmail: string;
  ownerPassword: string;
  loginUrl: string;
  groups: string[];
  members: CreatedCompanyMember[];
};

type CreateCompanyFormValue = {
  companyName: string;
  companySlug: string;
  portalSlug: string;
  companyStatus: CompanyStatus;
  portalStatus: PortalStatus;
  ownerFirstName: string;
  ownerLastName: string;
  ownerEmail: string;
  ownerPassword: string;
  licensePlanCode: string;
  groups: {
    name: string;
    description: string;
  }[];
  members: {
    firstName: string;
    lastName: string;
    email: string;
    groupName: string;
    role: MemberRole;
  }[];
  branding: {
    appName: string;
    primaryColor: string;
    secondaryColor: string;
    supportEmail: string;
  };
};

type CompanyConfigurationFormValue = {
  companyName: string;
  companySlug: string;
  companyStatus: CompanyStatus;
  portalSlug: string;
  portalStatus: PortalStatus;
  appName: string;
  primaryColor: string;
  secondaryColor: string;
  supportEmail: string;
};

@Component({
  selector: 'app-admin-companies-page',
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
  templateUrl: './admin-companies-page.html',
  styleUrl: './admin-companies-page.css',
})
export class AdminCompaniesPage {
  private fb = inject(FormBuilder);
  private authService = inject(AuthService);
  private authStore = inject(AuthStore);
  private router = inject(Router);
  private readonly reloadTrigger$ = new BehaviorSubject<void>(void 0);

  readonly creatingCompany = signal(false);
  readonly createErrorMessage = signal('');
  readonly wizardErrorMessage = signal('');
  readonly createdCompany = signal<CreatedCompanyInfo | null>(null);

  readonly companyManagementVisible = signal(false);
  readonly managementLoading = signal(false);
  readonly managementSaving = signal(false);
  readonly managementErrorMessage = signal('');
  readonly managementSuccessMessage = signal('');
  readonly managementGroups = signal<AdminCompanyGroup[]>([]);
  readonly managementMembers = signal<AdminCompanyMember[]>([]);
  readonly deletingGroupId = signal<string | null>(null);
  readonly deletingMemberId = signal<string | null>(null);
  readonly selectedCompanyForManagement = signal<AdminCompanyListItem | null>(null);

  readonly wizardVisible = signal(false);
  readonly wizardStep = signal<WizardStep>(0);
  readonly wizardSteps = [
    {
      title: 'Azienda',
      description: 'Dati tenant, piano licenza e branding base',
    },
    {
      title: 'Gruppi',
      description: 'Struttura interna dell\'azienda',
    },
    {
      title: 'Admin',
      description: 'Utente amministratore principale',
    },
    {
      title: 'Membri',
      description: 'Utenti iniziali da invitare',
    },
  ] as const;

  readonly createCompanyForm = this.fb.nonNullable.group({
    companyName: ['', [Validators.required, Validators.minLength(2)]],
    companySlug: [''],
    portalSlug: [''],
    companyStatus: this.fb.nonNullable.control<CompanyStatus>('active'),
    portalStatus: this.fb.nonNullable.control<PortalStatus>('active'),
    ownerFirstName: ['', [Validators.required]],
    ownerLastName: ['', [Validators.required]],
    ownerEmail: ['', [Validators.required, Validators.email]],
    ownerPassword: ['', [Validators.required, Validators.minLength(8)]],
    licensePlanCode: ['', [Validators.required]],
    groups: this.fb.array([this.createGroupFormGroup()]),
    members: this.fb.array([this.createMemberFormGroup()]),
    branding: this.fb.nonNullable.group({
      appName: [''],
      primaryColor: [''],
      secondaryColor: [''],
      supportEmail: ['', [Validators.email]],
    }),
  });

  readonly companyConfigurationForm = this.fb.nonNullable.group({
    companyName: ['', [Validators.required, Validators.minLength(2)]],
    companySlug: [''],
    companyStatus: this.fb.nonNullable.control<CompanyStatus>('active'),
    portalSlug: [''],
    portalStatus: this.fb.nonNullable.control<PortalStatus>('active'),
    appName: [''],
    primaryColor: [''],
    secondaryColor: [''],
    supportEmail: ['', [Validators.email]],
  });

  private readonly vm = toSignal(
    this.reloadTrigger$.pipe(
      switchMap(() =>
        forkJoin({
          companies: this.authService.fetchAdminCompanies(),
          plans: this.authService.fetchAdminLicensePlans('active'),
        }).pipe(
          map(
            ({ companies, plans }): AdminCompaniesVm => ({
              loading: false,
              companies: companies.companies,
              plans: plans.plans,
              errorMessage: '',
              unauthorized: false,
            }),
          ),
          catchError((error) =>
            of<AdminCompaniesVm>({
              loading: false,
              companies: [],
              plans: [],
              errorMessage:
                error?.error?.message ||
                error?.message ||
                'Errore nel caricamento aziende o piani licenza',
              unauthorized: error?.status === 401 || error?.status === 403,
            }),
          ),
        ),
      ),
      startWith<AdminCompaniesVm>({
        loading: true,
        companies: [],
        plans: [],
        errorMessage: '',
        unauthorized: false,
      }),
      tap((vm) => {
        if (vm.unauthorized) {
          this.authStore.clearSession();
          this.router.navigateByUrl('/login');
          return;
        }

        const selectedPlanCode = this.createCompanyForm.controls.licensePlanCode.value;
        if (!selectedPlanCode && vm.plans.length > 0) {
          this.createCompanyForm.controls.licensePlanCode.setValue(vm.plans[0].code);
        }
      }),
    ),
    {
      initialValue: {
        loading: true,
        companies: [],
        plans: [],
        errorMessage: '',
        unauthorized: false,
      },
    },
  );

  readonly loading = computed(() => this.vm().loading);
  readonly companies = computed(() => this.vm().companies);
  readonly plans = computed(() => this.vm().plans);
  readonly errorMessage = computed(() => this.vm().errorMessage);
  readonly selectedManagementCompanyName = computed(
    () => this.selectedCompanyForManagement()?.name || 'Azienda',
  );

  get groupsArray(): FormArray {
    return this.createCompanyForm.controls.groups;
  }

  get membersArray(): FormArray {
    return this.createCompanyForm.controls.members;
  }

  constructor() {
    effect(() => {
      if (this.loading() || this.plans().length > 0) {
        return;
      }

      this.createCompanyForm.controls.licensePlanCode.setValue('');
    });
  }

  openCreateCompanyWizard(): void {
    this.resetCreateWizard({ preserveSelectedPlan: true });
    this.wizardVisible.set(true);
  }

  closeCreateCompanyWizard(): void {
    if (this.creatingCompany()) {
      return;
    }

    this.wizardVisible.set(false);
    this.resetCreateWizard({ preserveSelectedPlan: true });
  }

  onWizardHide(): void {
    if (this.creatingCompany()) {
      this.wizardVisible.set(true);
      return;
    }

    this.resetCreateWizard({ preserveSelectedPlan: true });
  }

  nextWizardStep(): void {
    const currentStep = this.wizardStep();

    if (!this.isStepValid(currentStep)) {
      this.markStepAsTouched(currentStep);
      this.wizardErrorMessage.set(this.getStepErrorMessage(currentStep));
      return;
    }

    if (currentStep < 3) {
      this.wizardStep.set((currentStep + 1) as WizardStep);
      this.wizardErrorMessage.set('');
    }
  }

  previousWizardStep(): void {
    const currentStep = this.wizardStep();

    if (currentStep > 0) {
      this.wizardStep.set((currentStep - 1) as WizardStep);
      this.wizardErrorMessage.set('');
    }
  }

  addGroup(): void {
    this.groupsArray.push(this.createGroupFormGroup());
  }

  removeGroup(index: number): void {
    if (this.groupsArray.length <= 1) {
      return;
    }

    const control = this.groupsArray.at(index);
    const removedName = String(control.get('name')?.value || '').trim();

    this.groupsArray.removeAt(index);

    if (!removedName) {
      return;
    }

    this.membersArray.controls.forEach((memberControl) => {
      const groupNameControl = memberControl.get('groupName');
      if (groupNameControl?.value === removedName) {
        groupNameControl.setValue('');
      }
    });
  }

  addMember(): void {
    this.membersArray.push(this.createMemberFormGroup());
  }

  removeMember(index: number): void {
    if (this.membersArray.length <= 1) {
      return;
    }

    this.membersArray.removeAt(index);
  }

  getGroupNames(): string[] {
    return this.groupsArray.controls
      .map((groupControl) => String(groupControl.get('name')?.value || '').trim())
      .filter((name) => !!name);
  }

  isStepActive(step: number): boolean {
    return this.wizardStep() === step;
  }

  isStepCompleted(step: number): boolean {
    return this.wizardStep() > step;
  }

  submitCreateCompany(): void {
    if (!this.canSubmitWizard() || this.creatingCompany()) {
      this.markStepAsTouched(this.wizardStep());
      this.wizardErrorMessage.set(this.getStepErrorMessage(this.wizardStep()));
      return;
    }

    this.creatingCompany.set(true);
    this.createErrorMessage.set('');
    this.wizardErrorMessage.set('');

    const rawValue = this.createCompanyForm.getRawValue();
    const payload = this.buildCreateCompanyPayload(rawValue);
    const plainPassword = rawValue.ownerPassword;

    this.authService.createAdminCompany(payload).subscribe({
      next: (response) => {
        this.creatingCompany.set(false);

        const groups = rawValue.groups
          .map((group) => group.name.trim())
          .filter((groupName) => !!groupName);

        const members = rawValue.members
          .map((member): CreatedCompanyMember => ({
            fullName: `${member.firstName.trim()} ${member.lastName.trim()}`.trim(),
            email: member.email.trim(),
            groupName: member.groupName.trim() || '-',
            role: member.role,
          }))
          .filter((member) => !!member.email);

        this.createdCompany.set({
          companyName: response.company.name,
          portalSlug: response.company.portalSlug,
          ownerEmail: response.owner.email,
          ownerPassword: plainPassword,
          loginUrl: this.buildPortalLoginUrl(response.company.portalSlug),
          groups,
          members,
        });

        this.wizardVisible.set(false);
        this.resetCreateWizard({ preserveSelectedPlan: true });
        this.reloadTrigger$.next();
      },
      error: (error) => {
        this.creatingCompany.set(false);
        this.createErrorMessage.set(
          error?.error?.message || error?.message || 'Errore durante la creazione azienda',
        );
      },
    });
  }

  openCompanyManagement(company: AdminCompanyListItem): void {
    this.selectedCompanyForManagement.set(company);
    this.managementErrorMessage.set('');
    this.managementSuccessMessage.set('');
    this.companyManagementVisible.set(true);
    this.updateCompanyConfigurationForm(company, null);
    this.loadCompanyManagementData(company.id, true);
  }

  closeCompanyManagement(): void {
    if (this.managementLoading() || this.managementSaving()) {
      return;
    }

    this.companyManagementVisible.set(false);
    this.resetCompanyManagementState();
  }

  onCompanyManagementHide(): void {
    if (this.managementLoading() || this.managementSaving()) {
      this.companyManagementVisible.set(true);
      return;
    }

    this.resetCompanyManagementState();
  }

  submitCompanyConfiguration(): void {
    const company = this.selectedCompanyForManagement();

    if (!company || this.companyConfigurationForm.invalid || this.managementSaving()) {
      this.companyConfigurationForm.markAllAsTouched();
      return;
    }

    this.managementSaving.set(true);
    this.managementErrorMessage.set('');
    this.managementSuccessMessage.set('');

    const rawValue = this.companyConfigurationForm.getRawValue();
    const companyPayload = this.buildCompanyPatchPayload(rawValue);
    const brandingPayload = this.buildBrandingPatchPayload(rawValue);
    const requests: Observable<unknown>[] = [
      this.authService.patchAdminCompany(company.id, companyPayload),
    ];

    if (Object.keys(brandingPayload).length > 0) {
      requests.push(this.authService.patchAdminCompanyBranding(company.id, brandingPayload));
    }

    forkJoin(requests).subscribe({
      next: () => {
        this.managementSaving.set(false);
        this.managementSuccessMessage.set('Configurazione azienda aggiornata con successo.');

        this.selectedCompanyForManagement.set({
          ...company,
          name: rawValue.companyName.trim(),
          slug: this.normalizeOptional(rawValue.companySlug) || company.slug,
          status: rawValue.companyStatus,
          portalSlug: this.normalizeOptional(rawValue.portalSlug) || company.portalSlug,
          portalStatus: rawValue.portalStatus,
        });

        this.companyConfigurationForm.markAsPristine();
        this.companyConfigurationForm.markAsUntouched();

        this.reloadTrigger$.next();
      },
      error: (error) => {
        this.managementSaving.set(false);
        this.managementErrorMessage.set(
          error?.error?.message || error?.message || 'Errore durante il salvataggio configurazione',
        );
      },
    });
  }

  deleteManagedGroup(group: AdminCompanyGroup): void {
    const company = this.selectedCompanyForManagement();

    if (!company || this.deletingGroupId()) {
      return;
    }

    const shouldDelete = globalThis.confirm(
      `Confermi l'eliminazione del gruppo \"${group.name}\"? L'operazione non è reversibile.`,
    );

    if (!shouldDelete) {
      return;
    }

    this.deletingGroupId.set(group.id);
    this.managementErrorMessage.set('');
    this.managementSuccessMessage.set('');

    this.authService.deleteAdminCompanyGroup(company.id, group.id).subscribe({
      next: () => {
        this.deletingGroupId.set(null);
        this.managementSuccessMessage.set(`Gruppo \"${group.name}\" eliminato.`);
        this.loadCompanyManagementData(company.id, false);
      },
      error: (error) => {
        this.deletingGroupId.set(null);
        this.managementErrorMessage.set(
          error?.error?.message || error?.message || 'Errore durante eliminazione gruppo',
        );
      },
    });
  }

  deleteManagedMember(member: AdminCompanyMember): void {
    const company = this.selectedCompanyForManagement();

    if (!company || this.deletingMemberId()) {
      return;
    }

    const fullName = `${member.firstName} ${member.lastName}`.trim() || member.email;
    const shouldDelete = globalThis.confirm(
      `Confermi l'eliminazione del membro \"${fullName}\"? L'operazione non è reversibile.`,
    );

    if (!shouldDelete) {
      return;
    }

    this.deletingMemberId.set(member.id);
    this.managementErrorMessage.set('');
    this.managementSuccessMessage.set('');

    this.authService.deleteAdminCompanyMember(company.id, member.id).subscribe({
      next: () => {
        this.deletingMemberId.set(null);
        this.managementSuccessMessage.set(`Membro \"${fullName}\" eliminato.`);
        this.loadCompanyManagementData(company.id, false);
      },
      error: (error) => {
        this.deletingMemberId.set(null);
        this.managementErrorMessage.set(
          error?.error?.message || error?.message || 'Errore durante eliminazione membro',
        );
      },
    });
  }

  formatManagedMemberGroups(member: AdminCompanyMember): string {
    if (!member.groups || member.groups.length === 0) {
      return '-';
    }

    return member.groups.map((group) => group.name).join(', ');
  }

  isDeletingManagedGroup(groupId: string): boolean {
    return this.deletingGroupId() === groupId;
  }

  isDeletingManagedMember(memberId: string): boolean {
    return this.deletingMemberId() === memberId;
  }

  refreshCompanies(): void {
    this.reloadTrigger$.next();
  }

  buildPortalLoginPath(portalSlug: string): string {
    return `/portal/${portalSlug}/login`;
  }

  formatPlanPrice(plan: LicensePlan): string {
    const amount = (plan.billing.priceCents / 100).toFixed(2);
    const interval = plan.billing.interval ? `/${plan.billing.interval}` : '';
    return `${amount} ${plan.billing.currency.toUpperCase()}${interval}`;
  }

  private loadCompanyManagementData(companyId: string, refreshBranding: boolean): void {
    this.managementLoading.set(true);
    this.managementErrorMessage.set('');

    const brandingRequest$ = refreshBranding
      ? this.authService.fetchAdminCompanyBranding(companyId).pipe(catchError(() => of(null)))
      : of(null);

    forkJoin({
      groups: this.authService.fetchAdminCompanyGroups(companyId),
      members: this.authService.fetchAdminCompanyMembers(companyId),
      branding: brandingRequest$,
    }).subscribe({
      next: ({ groups, members, branding }) => {
        this.managementLoading.set(false);
        this.managementGroups.set(groups.groups);
        this.managementMembers.set(members.members);

        if (refreshBranding) {
          const selectedCompany = this.selectedCompanyForManagement();
          if (selectedCompany) {
            this.updateCompanyConfigurationForm(selectedCompany, branding?.branding || null);
          }
        }
      },
      error: (error) => {
        this.managementLoading.set(false);
        this.managementErrorMessage.set(
          error?.error?.message || error?.message || 'Errore nel caricamento configurazione azienda',
        );
      },
    });
  }

  private updateCompanyConfigurationForm(
    company: AdminCompanyListItem,
    branding: { appName: string; primaryColor: string; secondaryColor: string; supportEmail: string | null } | null,
  ): void {
    this.companyConfigurationForm.reset({
      companyName: company.name,
      companySlug: company.slug || '',
      companyStatus: company.status,
      portalSlug: company.portalSlug || '',
      portalStatus: company.portalStatus,
      appName: branding?.appName || '',
      primaryColor: branding?.primaryColor || '',
      secondaryColor: branding?.secondaryColor || '',
      supportEmail: branding?.supportEmail || '',
    });

    this.companyConfigurationForm.markAsPristine();
    this.companyConfigurationForm.markAsUntouched();
  }

  private buildCompanyPatchPayload(rawValue: CompanyConfigurationFormValue): PatchAdminCompanyRequest {
    const payload: PatchAdminCompanyRequest = {
      companyName: rawValue.companyName.trim(),
      companyStatus: rawValue.companyStatus,
      portalStatus: rawValue.portalStatus,
    };

    const companySlug = this.normalizeOptional(rawValue.companySlug);
    const portalSlug = this.normalizeOptional(rawValue.portalSlug);

    if (companySlug) {
      payload.companySlug = companySlug;
    }

    if (portalSlug) {
      payload.portalSlug = portalSlug;
    }

    return payload;
  }

  private buildBrandingPatchPayload(
    rawValue: CompanyConfigurationFormValue,
  ): PatchAdminCompanyBrandingRequest {
    const payload: PatchAdminCompanyBrandingRequest = {};

    const appName = this.normalizeOptional(rawValue.appName);
    const primaryColor = this.normalizeOptional(rawValue.primaryColor);
    const secondaryColor = this.normalizeOptional(rawValue.secondaryColor);
    const supportEmail = this.normalizeOptional(rawValue.supportEmail);

    if (appName) {
      payload.appName = appName;
    }
    if (primaryColor) {
      payload.primaryColor = primaryColor;
    }
    if (secondaryColor) {
      payload.secondaryColor = secondaryColor;
    }
    if (supportEmail) {
      payload.supportEmail = supportEmail;
    }

    return payload;
  }

  private createGroupFormGroup() {
    return this.fb.nonNullable.group({
      name: ['', [Validators.required, Validators.minLength(2)]],
      description: [''],
    });
  }

  private createMemberFormGroup() {
    return this.fb.nonNullable.group({
      firstName: ['', [Validators.required]],
      lastName: ['', [Validators.required]],
      email: ['', [Validators.required, Validators.email]],
      groupName: [''],
      role: this.fb.nonNullable.control<MemberRole>('member'),
    });
  }

  private canSubmitWizard(): boolean {
    return this.isStepValid(0) && this.isStepValid(1) && this.isStepValid(2) && this.isStepValid(3);
  }

  private getStepErrorMessage(step: WizardStep): string {
    switch (step) {
      case 0:
        return 'Compila i dati azienda e seleziona un piano licenza per continuare.';
      case 1:
        return 'Inserisci almeno un gruppo valido per continuare.';
      case 2:
        return 'Compila nome, cognome, email e password dell\'admin.';
      case 3:
        return 'Inserisci almeno un membro valido per completare la creazione.';
      default:
        return 'Controlla i dati inseriti.';
    }
  }

  private isStepValid(step: WizardStep): boolean {
    switch (step) {
      case 0:
        return (
          this.createCompanyForm.controls.companyName.valid &&
          this.createCompanyForm.controls.companySlug.valid &&
          this.createCompanyForm.controls.portalSlug.valid &&
          this.createCompanyForm.controls.licensePlanCode.valid &&
          this.createCompanyForm.controls.companyStatus.valid &&
          this.createCompanyForm.controls.portalStatus.valid &&
          this.createCompanyForm.controls.branding.valid
        );
      case 1:
        return this.groupsArray.length > 0 && this.groupsArray.valid;
      case 2:
        return (
          this.createCompanyForm.controls.ownerFirstName.valid &&
          this.createCompanyForm.controls.ownerLastName.valid &&
          this.createCompanyForm.controls.ownerEmail.valid &&
          this.createCompanyForm.controls.ownerPassword.valid
        );
      case 3:
        return this.membersArray.length > 0 && this.membersArray.valid;
      default:
        return false;
    }
  }

  private markStepAsTouched(step: WizardStep): void {
    switch (step) {
      case 0:
        this.createCompanyForm.controls.companyName.markAsTouched();
        this.createCompanyForm.controls.companySlug.markAsTouched();
        this.createCompanyForm.controls.portalSlug.markAsTouched();
        this.createCompanyForm.controls.licensePlanCode.markAsTouched();
        this.createCompanyForm.controls.companyStatus.markAsTouched();
        this.createCompanyForm.controls.portalStatus.markAsTouched();
        this.createCompanyForm.controls.branding.markAllAsTouched();
        return;
      case 1:
        this.groupsArray.markAllAsTouched();
        return;
      case 2:
        this.createCompanyForm.controls.ownerFirstName.markAsTouched();
        this.createCompanyForm.controls.ownerLastName.markAsTouched();
        this.createCompanyForm.controls.ownerEmail.markAsTouched();
        this.createCompanyForm.controls.ownerPassword.markAsTouched();
        return;
      case 3:
        this.membersArray.markAllAsTouched();
        return;
    }
  }

  private resetCreateWizard(options?: { preserveSelectedPlan: boolean }): void {
    const currentPlanCode = this.createCompanyForm.controls.licensePlanCode.value;
    const firstPlanCode = this.plans()[0]?.code || '';
    const nextPlanCode = options?.preserveSelectedPlan ? currentPlanCode || firstPlanCode : firstPlanCode;

    this.createCompanyForm.reset({
      companyName: '',
      companySlug: '',
      portalSlug: '',
      companyStatus: 'active',
      portalStatus: 'active',
      ownerFirstName: '',
      ownerLastName: '',
      ownerEmail: '',
      ownerPassword: '',
      licensePlanCode: nextPlanCode,
      branding: {
        appName: '',
        primaryColor: '',
        secondaryColor: '',
        supportEmail: '',
      },
    });

    this.groupsArray.clear();
    this.groupsArray.push(this.createGroupFormGroup());

    this.membersArray.clear();
    this.membersArray.push(this.createMemberFormGroup());

    this.createCompanyForm.markAsPristine();
    this.createCompanyForm.markAsUntouched();

    this.createErrorMessage.set('');
    this.wizardErrorMessage.set('');
    this.wizardStep.set(0);
  }

  private resetCompanyManagementState(): void {
    this.selectedCompanyForManagement.set(null);
    this.managementLoading.set(false);
    this.managementSaving.set(false);
    this.managementErrorMessage.set('');
    this.managementSuccessMessage.set('');
    this.managementGroups.set([]);
    this.managementMembers.set([]);
    this.deletingGroupId.set(null);
    this.deletingMemberId.set(null);

    this.companyConfigurationForm.reset({
      companyName: '',
      companySlug: '',
      companyStatus: 'active',
      portalSlug: '',
      portalStatus: 'active',
      appName: '',
      primaryColor: '',
      secondaryColor: '',
      supportEmail: '',
    });
    this.companyConfigurationForm.markAsPristine();
    this.companyConfigurationForm.markAsUntouched();
  }

  private buildPortalLoginUrl(portalSlug: string): string {
    const baseUrl = globalThis.location?.origin || '';
    return `${baseUrl}${this.buildPortalLoginPath(portalSlug)}`;
  }

  private normalizeOptional(value: string): string | undefined {
    const normalized = value.trim();
    return normalized ? normalized : undefined;
  }

  private buildCreateCompanyPayload(rawValue: CreateCompanyFormValue): CreateAdminCompanyRequest {
    const payload: CreateAdminCompanyRequest = {
      companyName: rawValue.companyName.trim(),
      ownerFirstName: rawValue.ownerFirstName.trim(),
      ownerLastName: rawValue.ownerLastName.trim(),
      ownerEmail: rawValue.ownerEmail.trim(),
      ownerPassword: rawValue.ownerPassword,
      companyStatus: rawValue.companyStatus,
      portalStatus: rawValue.portalStatus,
      licensePlanCode: rawValue.licensePlanCode,
    };

    const companySlug = this.normalizeOptional(rawValue.companySlug);
    const portalSlug = this.normalizeOptional(rawValue.portalSlug);

    if (companySlug) {
      payload.companySlug = companySlug;
    }

    if (portalSlug) {
      payload.portalSlug = portalSlug;
    }

    const branding: NonNullable<CreateAdminCompanyRequest['branding']> = {};
    const appName = this.normalizeOptional(rawValue.branding.appName);
    const primaryColor = this.normalizeOptional(rawValue.branding.primaryColor);
    const secondaryColor = this.normalizeOptional(rawValue.branding.secondaryColor);
    const supportEmail = this.normalizeOptional(rawValue.branding.supportEmail);

    if (appName) {
      branding.appName = appName;
    }
    if (primaryColor) {
      branding.primaryColor = primaryColor;
    }
    if (secondaryColor) {
      branding.secondaryColor = secondaryColor;
    }
    if (supportEmail) {
      branding.supportEmail = supportEmail;
    }

    if (Object.keys(branding).length > 0) {
      payload.branding = branding;
    }

    return payload;
  }
}
