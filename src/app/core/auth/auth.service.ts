import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, map, of, tap, throwError } from 'rxjs';

import { environment } from '../../environments/environments';
import {
  AdminCompaniesResponse,
  AddGroupMemberRequest,
  AddGroupMemberResponse,
  ApiError,
  CreateCompanyRoomRequest,
  CreateCompanyRoomResponse,
  CreateMeetingRequest,
  CreateMeetingResponse,
  DeleteAdminCompanyGroupResponse,
  DeleteAdminCompanyMemberResponse,
  CreateCompanyGroupRequest,
  CreateCompanyGroupResponse,
  CreateCompanyMemberRequest,
  CreateCompanyMemberResponse,
  CreateAdminCompanyRequest,
  CreateAdminCompanyResponse,
  GetCompanyGroupsResponse,
  GetGroupMembersResponse,
  GetCompanyMeetingsResponse,
  GetCompanyMembersResponse,
  GetCompanyRoomsResponse,
  GetAdminCompanyBrandingResponse,
  GetAdminCompanyGroupsResponse,
  GetAdminCompanyMembersResponse,
  GetAdminLicensePlansResponse,
  JoinMeetingResponse,
  LeaveMeetingRequest,
  LeaveMeetingResponse,
  LoginResponse,
  MeResponse,
  PatchAdminCompanyRequest,
  PatchAdminCompanyResponse,
  PatchAdminCompanyBrandingRequest,
  PatchAdminCompanyBrandingResponse,
  PublicBrandingResponse,
  LicensePlanStatusFilter,
} from '../../shared/models/session.models';
import { AuthStore } from './auth.store';
import { BrandingService } from '../services/branding.service';

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private http = inject(HttpClient);
  private authStore = inject(AuthStore);
  private brandingService = inject(BrandingService);

  private unwrapApiResponse<T extends { ok: true }>(
    response: T | ApiError,
    fallbackMessage: string,
  ): T {
    if (!response.ok) {
      throw new Error(response.message || fallbackMessage);
    }

    return response;
  }

  login(email: string, password: string): Observable<LoginResponse> {
    return this.http
      .post<LoginResponse>(`${environment.apiBaseUrl}/auth/login`, { email, password })
      .pipe(
        tap((response) => {
          this.authStore.setSession(response.accessToken, response.refreshToken);
          this.authStore.setProfile(response.user, response.company);
        }),
      );
  }

  fetchMe(): Observable<MeResponse> {
    return this.http.get<MeResponse>(`${environment.apiBaseUrl}/auth/me`).pipe(
      tap((response) => {
        this.authStore.setProfile(response.user, response.company);
      }),
    );
  }

  fetchPortalBranding(
    portalSlug: string,
  ): Observable<Extract<PublicBrandingResponse, { ok: true }>> {
    return this.http
      .get<PublicBrandingResponse>(`${environment.apiBaseUrl}/public/portals/${portalSlug}/branding`)
      .pipe(
        map((response) =>
          this.unwrapApiResponse(response, 'Branding pubblico non disponibile'),
        ),
      );
  }

  fetchCurrentBranding(): Observable<{ ok: boolean; branding: any }> {
    return this.http.get<{ ok: boolean; branding: any }>(
      `${environment.apiBaseUrl}/companies/current/branding`,
    );
  }

  fetchCompanyGroups(): Observable<Extract<GetCompanyGroupsResponse, { ok: true }>> {
    return this.http
      .get<GetCompanyGroupsResponse>(`${environment.apiBaseUrl}/groups`)
      .pipe(
        map((response) => this.unwrapApiResponse(response, 'Errore nel caricamento gruppi')),
        catchError((error) => {
          if (error?.status !== 404) {
            return throwError(() => error);
          }

          return this.http
            .get<GetCompanyGroupsResponse>(`${environment.apiBaseUrl}/companies/current/groups`)
            .pipe(
              map((response) =>
                this.unwrapApiResponse(response, 'Errore nel caricamento gruppi'),
              ),
            );
        }),
      );
  }

  fetchGroupMembers(groupId: string): Observable<Extract<GetGroupMembersResponse, { ok: true }>> {
    return this.http
      .get<GetGroupMembersResponse>(`${environment.apiBaseUrl}/groups/${groupId}/members`)
      .pipe(map((response) => this.unwrapApiResponse(response, 'Errore nel caricamento membri gruppo')));
  }

  createCompanyGroup(
    payload: CreateCompanyGroupRequest,
  ): Observable<Extract<CreateCompanyGroupResponse, { ok: true }>> {
    return this.http
      .post<CreateCompanyGroupResponse>(`${environment.apiBaseUrl}/groups`, payload)
      .pipe(
        map((response) => this.unwrapApiResponse(response, 'Creazione gruppo non riuscita')),
        catchError((error) => {
          if (error?.status !== 404) {
            return throwError(() => error);
          }

          return this.http
            .post<CreateCompanyGroupResponse>(
              `${environment.apiBaseUrl}/companies/current/groups`,
              payload,
            )
            .pipe(
              map((response) => this.unwrapApiResponse(response, 'Creazione gruppo non riuscita')),
            );
        }),
      );
  }

  fetchCompanyMembers(): Observable<Extract<GetCompanyMembersResponse, { ok: true }>> {
    return this.http
      .get<GetCompanyMembersResponse>(`${environment.apiBaseUrl}/companies/current/members`)
      .pipe(
        map((response) => this.unwrapApiResponse(response, 'Errore nel caricamento membri')),
        catchError((error) => {
          if (error?.status !== 404) {
            return throwError(() => error);
          }

          return this.http
            .get<GetCompanyMembersResponse>(`${environment.apiBaseUrl}/users`)
            .pipe(
              map((response) =>
                this.unwrapApiResponse(response, 'Errore nel caricamento membri'),
              ),
              catchError((fallbackError) => {
                if (fallbackError?.status !== 404) {
                  return throwError(() => fallbackError);
                }

                return this.http
                  .get<GetCompanyMembersResponse>(`${environment.apiBaseUrl}/companies/current/users`)
                  .pipe(
                    map((response) =>
                      this.unwrapApiResponse(response, 'Errore nel caricamento membri'),
                    ),
                  );
              }),
            );
        }),
      );
  }

  createCompanyMember(
    payload: CreateCompanyMemberRequest,
  ): Observable<Extract<CreateCompanyMemberResponse, { ok: true }>> {
    return this.http
      .post<CreateCompanyMemberResponse>(`${environment.apiBaseUrl}/companies/current/members`, payload)
      .pipe(
        map((response) => this.unwrapApiResponse(response, 'Creazione membro non riuscita')),
        catchError((error) => {
          if (error?.status !== 404) {
            return throwError(() => error);
          }

          return this.http
            .post<CreateCompanyMemberResponse>(
              `${environment.apiBaseUrl}/users`,
              payload,
            )
            .pipe(
              map((response) =>
                this.unwrapApiResponse(response, 'Creazione membro non riuscita'),
              ),
              catchError((fallbackError) => {
                if (fallbackError?.status !== 404) {
                  return throwError(() => fallbackError);
                }

                return this.http
                  .post<CreateCompanyMemberResponse>(
                    `${environment.apiBaseUrl}/companies/current/users`,
                    payload,
                  )
                  .pipe(
                    map((response) =>
                      this.unwrapApiResponse(response, 'Creazione membro non riuscita'),
                    ),
                  );
              }),
            );
        }),
      );
  }

  addGroupMember(
    groupId: string,
    payload: AddGroupMemberRequest,
  ): Observable<Extract<AddGroupMemberResponse, { ok: true }>> {
    return this.http
      .post<AddGroupMemberResponse>(`${environment.apiBaseUrl}/groups/${groupId}/members`, payload)
      .pipe(map((response) => this.unwrapApiResponse(response, 'Assegnazione membro al gruppo non riuscita')));
  }

  fetchCompanyRooms(): Observable<Extract<GetCompanyRoomsResponse, { ok: true }>> {
    return this.http
      .get<GetCompanyRoomsResponse>(`${environment.apiBaseUrl}/rooms`)
      .pipe(map((response) => this.unwrapApiResponse(response, 'Errore nel caricamento room')));
  }

  createCompanyRoom(
    payload: CreateCompanyRoomRequest,
  ): Observable<Extract<CreateCompanyRoomResponse, { ok: true }>> {
    return this.http
      .post<CreateCompanyRoomResponse>(`${environment.apiBaseUrl}/rooms`, payload)
      .pipe(map((response) => this.unwrapApiResponse(response, 'Creazione room non riuscita')));
  }

  fetchCompanyMeetings(): Observable<Extract<GetCompanyMeetingsResponse, { ok: true }>> {
    return this.http
      .get<GetCompanyMeetingsResponse>(`${environment.apiBaseUrl}/meetings`)
      .pipe(map((response) => this.unwrapApiResponse(response, 'Errore nel caricamento meeting')));
  }

  createMeeting(
    payload: CreateMeetingRequest,
  ): Observable<Extract<CreateMeetingResponse, { ok: true }>> {
    return this.http
      .post<CreateMeetingResponse>(`${environment.apiBaseUrl}/meetings`, payload)
      .pipe(map((response) => this.unwrapApiResponse(response, 'Creazione meeting non riuscita')));
  }

  joinMeeting(meetingId: string): Observable<Extract<JoinMeetingResponse, { ok: true }>> {
    return this.http
      .post<JoinMeetingResponse>(`${environment.apiBaseUrl}/meetings/${meetingId}/join`, {})
      .pipe(map((response) => this.unwrapApiResponse(response, 'Join meeting non riuscito')));
  }

  leaveMeeting(
    meetingId: string,
    payload: LeaveMeetingRequest,
  ): Observable<Extract<LeaveMeetingResponse, { ok: true }>> {
    return this.http
      .post<LeaveMeetingResponse>(`${environment.apiBaseUrl}/meetings/${meetingId}/leave`, payload)
      .pipe(map((response) => this.unwrapApiResponse(response, 'Leave meeting non riuscito')));
  }

  fetchAdminCompanyGroups(
    companyId: string,
  ): Observable<Extract<GetAdminCompanyGroupsResponse, { ok: true }>> {
    return this.http
      .get<GetAdminCompanyGroupsResponse>(`${environment.apiBaseUrl}/admin/companies/${companyId}/groups`)
      .pipe(map((response) => this.unwrapApiResponse(response, 'Errore nel caricamento gruppi azienda')));
  }

  fetchAdminCompanyMembers(
    companyId: string,
  ): Observable<Extract<GetAdminCompanyMembersResponse, { ok: true }>> {
    return this.http
      .get<GetAdminCompanyMembersResponse>(`${environment.apiBaseUrl}/admin/companies/${companyId}/members`)
      .pipe(
        map((response) => this.unwrapApiResponse(response, 'Errore nel caricamento membri azienda')),
        catchError((error) => {
          if (error?.status !== 404) {
            return throwError(() => error);
          }

          return this.http
            .get<GetAdminCompanyMembersResponse>(`${environment.apiBaseUrl}/admin/companies/${companyId}/users`)
            .pipe(
              map((response) =>
                this.unwrapApiResponse(response, 'Errore nel caricamento membri azienda'),
              ),
            );
        }),
      );
  }

  fetchAdminCompanyBranding(
    companyId: string,
  ): Observable<Extract<GetAdminCompanyBrandingResponse, { ok: true }>> {
    return this.http
      .get<GetAdminCompanyBrandingResponse>(
        `${environment.apiBaseUrl}/admin/companies/${companyId}/branding`,
      )
      .pipe(map((response) => this.unwrapApiResponse(response, 'Errore nel caricamento branding')));
  }

  patchAdminCompany(
    companyId: string,
    payload: PatchAdminCompanyRequest,
  ): Observable<Extract<PatchAdminCompanyResponse, { ok: true }>> {
    return this.http
      .patch<PatchAdminCompanyResponse>(`${environment.apiBaseUrl}/admin/companies/${companyId}`, payload)
      .pipe(
        map((response) =>
          this.unwrapApiResponse(response, 'Aggiornamento configurazione azienda non riuscito'),
        ),
        catchError((error) => {
          if (error?.status !== 404) {
            return throwError(() => error);
          }

          return this.http
            .patch<PatchAdminCompanyResponse>(
              `${environment.apiBaseUrl}/admin/companies/${companyId}/config`,
              payload,
            )
            .pipe(
              map((response) =>
                this.unwrapApiResponse(response, 'Aggiornamento configurazione azienda non riuscito'),
              ),
            );
        }),
      );
  }

  deleteAdminCompanyGroup(
    companyId: string,
    groupId: string,
  ): Observable<Extract<DeleteAdminCompanyGroupResponse, { ok: true }>> {
    return this.http
      .delete<DeleteAdminCompanyGroupResponse>(
        `${environment.apiBaseUrl}/admin/companies/${companyId}/groups/${groupId}`,
      )
      .pipe(map((response) => this.unwrapApiResponse(response, 'Eliminazione gruppo non riuscita')));
  }

  deleteAdminCompanyMember(
    companyId: string,
    memberId: string,
  ): Observable<Extract<DeleteAdminCompanyMemberResponse, { ok: true }>> {
    return this.http
      .delete<DeleteAdminCompanyMemberResponse>(
        `${environment.apiBaseUrl}/admin/companies/${companyId}/members/${memberId}`,
      )
      .pipe(
        map((response) => this.unwrapApiResponse(response, 'Eliminazione membro non riuscita')),
        catchError((error) => {
          if (error?.status !== 404) {
            return throwError(() => error);
          }

          return this.http
            .delete<DeleteAdminCompanyMemberResponse>(
              `${environment.apiBaseUrl}/admin/companies/${companyId}/users/${memberId}`,
            )
            .pipe(
              map((response) =>
                this.unwrapApiResponse(response, 'Eliminazione membro non riuscita'),
              ),
            );
        }),
      );
  }

  fetchAdminCompanies(): Observable<Extract<AdminCompaniesResponse, { ok: true }>> {
    return this.http.get<AdminCompaniesResponse>(`${environment.apiBaseUrl}/admin/companies`).pipe(
      map((response) => this.unwrapApiResponse(response, 'Errore nel caricamento aziende')),
    );
  }

  fetchAdminLicensePlans(
    status: LicensePlanStatusFilter = 'active',
  ): Observable<Extract<GetAdminLicensePlansResponse, { ok: true }>> {
    return this.http
      .get<GetAdminLicensePlansResponse>(`${environment.apiBaseUrl}/admin/license-plans`, {
        params: { status },
      })
      .pipe(
        map((response) =>
          this.unwrapApiResponse(response, 'Errore nel caricamento piani licenza'),
        ),
      );
  }

  createAdminCompany(
    payload: CreateAdminCompanyRequest,
  ): Observable<Extract<CreateAdminCompanyResponse, { ok: true }>> {
    return this.http
      .post<CreateAdminCompanyResponse>(`${environment.apiBaseUrl}/admin/companies`, payload)
      .pipe(
        map((response) => this.unwrapApiResponse(response, 'Creazione azienda non riuscita')),
      );
  }

  patchAdminCompanyBranding(
    companyId: string,
    payload: PatchAdminCompanyBrandingRequest,
  ): Observable<Extract<PatchAdminCompanyBrandingResponse, { ok: true }>> {
    return this.http
      .patch<PatchAdminCompanyBrandingResponse>(
        `${environment.apiBaseUrl}/admin/companies/${companyId}/branding`,
        payload,
      )
      .pipe(
        map((response) => this.unwrapApiResponse(response, 'Aggiornamento branding non riuscito')),
      );
  }

  refresh(): Observable<LoginResponse> {
    const refreshToken = this.authStore.getRefreshToken();

    if (!refreshToken) {
      return throwError(() => new Error('Refresh token mancante'));
    }

    return this.http
      .post<LoginResponse>(`${environment.apiBaseUrl}/auth/refresh`, { refreshToken })
      .pipe(
        tap((response) => {
          this.authStore.setSession(response.accessToken, response.refreshToken);
          this.authStore.setProfile(response.user, response.company);
        }),
      );
  }

  logout(): Observable<void> {
    const refreshToken = this.authStore.getRefreshToken();

    const request$ = refreshToken
      ? this.http.post(`${environment.apiBaseUrl}/auth/logout`, { refreshToken }).pipe(
          map(() => void 0),
          catchError(() => of(void 0)),
        )
      : of(void 0);

    return request$.pipe(
      tap(() => {
        this.authStore.clearSession();
        this.brandingService.resetBranding();
      }),
    );
  }
}
