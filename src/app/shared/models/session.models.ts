export type ApiError = { ok: false; message: string };

export interface AppUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  platformRole: 'SUPER_ADMIN' | null;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface CurrentCompany {
  id: string;
  name: string;
  slug: string;
  portalSlug?: string;
  role: string;
  status: string;
}

export interface LoginResponse {
  ok: boolean;
  accessToken: string;
  refreshToken: string;
  user: AppUser;
  company: CurrentCompany | null;
}

export interface MeResponse {
  ok: boolean;
  user: AppUser;
  company: CurrentCompany | null;
}

export type LicensePlanStatusFilter = 'active' | 'inactive' | 'all';
export type LicensePlanStatus = 'active' | 'inactive';

export interface LicensePlan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: LicensePlanStatus;
  billing: {
    type: 'subscription' | 'one_time';
    interval: 'month' | 'year' | null;
    priceCents: number;
    currency: string;
  };
  limits: {
    maxUsers: number;
    maxGroups: number;
    maxConcurrentMeetings: number;
    maxStorageGb: number;
  };
  features: {
    whiteLabel: boolean;
    recording: boolean;
    analytics: boolean;
    customDomains: number;
    apiAccess: boolean;
  };
  createdAt: string;
  updatedAt: string;
}

export type GetAdminLicensePlansResponse = { ok: true; plans: LicensePlan[] } | ApiError;

export type CompanyStatus = 'active' | 'suspended';
export type PortalStatus = 'active' | 'disabled';

export interface PublicBranding {
  companyId: string;
  companyName: string;
  portalSlug: string;
  appName: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  surfaceColor: string;
  surfaceCardColor: string;
  textColor: string;
  textMutedColor: string;
  borderColor: string;
  loginBackgroundUrl: string | null;
  supportEmail: string | null;
  customCssUrl: string | null;
  isActive: boolean;
}

export interface AdminCompanyListItem {
  id: string;
  name: string;
  slug: string;
  portalSlug: string;
  portalStatus: PortalStatus;
  status: CompanyStatus;
  ownerUserId: string;
  owner: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    status: 'invited' | 'active' | 'suspended';
  } | null;
  branding: {
    id: string;
    appName: string;
    primaryColor: string;
    secondaryColor: string;
    isActive: boolean;
  } | null;
  subscription: {
    id: string;
    status: 'trialing' | 'active' | 'past_due' | 'cancelled' | 'expired';
    planCode: string | null;
    name: string | null;
    renewalAt: string | null;
    endsAt: string | null;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export type GetAdminCompaniesResponse = { ok: true; companies: AdminCompanyListItem[] } | ApiError;

export interface CreateAdminCompanyRequest {
  companyName: string;
  companySlug?: string;
  portalSlug?: string;
  companyStatus?: CompanyStatus;
  portalStatus?: PortalStatus;
  ownerFirstName: string;
  ownerLastName: string;
  ownerEmail: string;
  ownerPassword: string;
  licensePlanCode: string;
  branding?: {
    appName?: string;
    logoUrl?: string;
    faviconUrl?: string;
    primaryColor?: string;
    secondaryColor?: string;
    surfaceColor?: string;
    surfaceCardColor?: string;
    textColor?: string;
    textMutedColor?: string;
    borderColor?: string;
    loginBackgroundUrl?: string;
    supportEmail?: string;
    customCssUrl?: string;
  };
}

export type CreateAdminCompanyResponse =
  | {
      ok: true;
      company: {
        id: string;
        name: string;
        slug: string;
        portalSlug: string;
        status: CompanyStatus;
        portalStatus: PortalStatus;
      };
      owner: {
        id: string;
        email: string;
        firstName: string;
        lastName: string;
        status: 'invited' | 'active' | 'suspended';
      };
      branding: {
        id: string;
        appName: string;
        primaryColor: string;
        secondaryColor: string;
      };
      membership: {
        id: string;
        role: 'COMPANY_OWNER';
        status: 'active' | 'invited' | 'suspended';
      };
      subscription: {
        id: string;
        status: 'trialing' | 'active' | 'past_due' | 'cancelled' | 'expired';
        planCode: string;
        name: string;
      };
    }
  | ApiError;

export interface PatchAdminCompanyBrandingRequest {
  appName?: string | null;
  logoUrl?: string | null;
  faviconUrl?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  surfaceColor?: string | null;
  surfaceCardColor?: string | null;
  textColor?: string | null;
  textMutedColor?: string | null;
  borderColor?: string | null;
  loginBackgroundUrl?: string | null;
  supportEmail?: string | null;
  customCssUrl?: string | null;
  isActive?: boolean;
}

export type PatchAdminCompanyBrandingResponse =
  | {
      ok: true;
      branding: {
        id: string;
        companyId: string;
        companyName: string;
        portalSlug: string;
        appName: string;
        logoUrl: string | null;
        faviconUrl: string | null;
        primaryColor: string;
        secondaryColor: string;
        surfaceColor: string;
        surfaceCardColor: string;
        textColor: string;
        textMutedColor: string;
        borderColor: string;
        loginBackgroundUrl: string | null;
        supportEmail: string | null;
        customCssUrl: string | null;
        isActive: boolean;
        createdAt: string;
        updatedAt: string;
      };
    }
  | ApiError;

export type GetPublicPortalBrandingResponse =
  | {
      ok: true;
      branding: PublicBranding;
    }
  | ApiError;

export interface CompanyGroup {
  id: string;
  name: string;
  description?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface CompanyMember {
  id: string;
  role: string;
  status: 'invited' | 'active' | 'suspended' | string;
  user?: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    status?: string;
    lastLoginAt?: string | null;
    createdAt?: string;
  };
  email?: string;
  firstName?: string;
  lastName?: string;
  groups?: Array<{
    id: string;
    name: string;
  }>;
  createdAt?: string;
  updatedAt?: string;
}

export type GetCompanyGroupsResponse = { ok: true; groups: CompanyGroup[] } | ApiError;
export type GetGroupMembersResponse = { ok: true; members: CompanyMember[] } | ApiError;

export interface CreateCompanyGroupRequest {
  name: string;
  description?: string;
}

export type CreateCompanyGroupResponse = { ok: true; group: CompanyGroup } | ApiError;

export type GetCompanyMembersResponse = { ok: true; members: CompanyMember[] } | ApiError;

export interface CreateCompanyMemberRequest {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  role?: string;
  status?: 'invited' | 'active' | 'suspended';
  groupIds?: string[];
}

export type CreateCompanyMemberResponse = { ok: true; member: CompanyMember } | ApiError;

export interface AddGroupMemberRequest {
  userId: string;
  role: 'MODERATOR' | 'USER';
}

export type AddGroupMemberResponse = { ok: true; member: CompanyMember } | ApiError;

export interface CompanyRoom {
  id: string;
  companyId: string;
  groupId: string | null;
  name: string;
  slug: string;
  type: 'instant' | 'scheduled' | 'webinar' | 'support' | string;
  visibility: 'private' | 'group' | 'company' | string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type GetCompanyRoomsResponse = { ok: true; rooms: CompanyRoom[] } | ApiError;

export interface CreateCompanyRoomRequest {
  groupId?: string | null;
  name: string;
  type?: 'instant' | 'scheduled' | 'webinar' | 'support';
  visibility?: 'private' | 'group' | 'company';
}

export type CreateCompanyRoomResponse = { ok: true; room: CompanyRoom } | ApiError;

export interface MeetingItem {
  id: string;
  companyId: string;
  groupId: string | null;
  roomId: string;
  title: string;
  status: 'scheduled' | 'live' | 'ended' | 'cancelled' | string;
  scheduledStartAt: string | null;
  scheduledEndAt: string | null;
  actualStartAt: string | null;
  actualEndAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type GetCompanyMeetingsResponse = { ok: true; meetings: MeetingItem[] } | ApiError;

export interface CreateMeetingRequest {
  roomId: string;
  title?: string;
  status?: 'scheduled' | 'live' | 'ended' | 'cancelled';
  scheduledStartAt?: string | null;
  scheduledEndAt?: string | null;
}

export type CreateMeetingResponse = { ok: true; meeting: MeetingItem } | ApiError;

export interface MeetingJoinResponseData {
  meeting: MeetingItem;
  video: {
    provider: 'openvidu' | string;
    sessionId: string;
    connectionId: string;
    token: string;
    role: string;
    metadata: {
      userId?: string;
      email?: string;
      companyId?: string;
      companyRole?: string;
      meetingId?: string;
      [key: string]: unknown;
    };
  };
}

export type JoinMeetingResponse = ({ ok: true } & MeetingJoinResponseData) | ApiError;

export interface LeaveMeetingRequest {
  connectionId?: string;
}

export type LeaveMeetingResponse =
  | {
      ok: true;
      meeting: MeetingItem;
      left: boolean;
    }
  | ApiError;

export interface AdminCompanyGroup {
  id: string;
  name: string;
  description?: string | null;
  membersCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminCompanyMember {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  status: string;
  groups?: Array<{
    id: string;
    name: string;
  }>;
  createdAt?: string;
  updatedAt?: string;
}

export type GetAdminCompanyGroupsResponse = { ok: true; groups: AdminCompanyGroup[] } | ApiError;

export type GetAdminCompanyMembersResponse = { ok: true; members: AdminCompanyMember[] } | ApiError;

export interface PatchAdminCompanyRequest {
  companyName?: string;
  companySlug?: string;
  companyStatus?: CompanyStatus;
  portalSlug?: string;
  portalStatus?: PortalStatus;
}

export type PatchAdminCompanyResponse =
  | {
      ok: true;
      company: {
        id: string;
        name: string;
        slug: string;
        portalSlug: string;
        status: CompanyStatus;
        portalStatus: PortalStatus;
      };
    }
  | ApiError;

export type DeleteAdminCompanyGroupResponse = { ok: true } | ApiError;
export type DeleteAdminCompanyMemberResponse = { ok: true } | ApiError;

export type GetAdminCompanyBrandingResponse =
  | {
      ok: true;
      branding: {
        appName: string;
        primaryColor: string;
        secondaryColor: string;
        supportEmail: string | null;
      };
    }
  | ApiError;

export type PublicBrandingResponse = GetPublicPortalBrandingResponse;
export type AdminCompaniesResponse = GetAdminCompaniesResponse;
