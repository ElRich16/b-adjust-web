import { CommonModule, DOCUMENT } from '@angular/common';
import { Component, DestroyRef, OnDestroy, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import {
  catchError,
  distinctUntilChanged,
  filter,
  forkJoin,
  fromEvent,
  interval,
  map,
  of,
  startWith,
  switchMap,
  tap,
} from 'rxjs';

import { ButtonModule } from 'primeng/button';

import { AuthService } from '../../core/auth/auth.service';
import { AuthStore } from '../../core/auth/auth.store';
import { BrandingService } from '../../core/services/branding.service';
import { CompanyRoom, MeetingItem } from '../../shared/models/session.models';

type ShellNavItem = {
  label: string;
  route: string;
  icon: string;
  exact?: boolean;
};

type ShellBootstrapVm = {
  loading: boolean;
  unauthorized: boolean;
  groups: Array<{ id: string; name: string }>;
};

type ShellIncomingCallVm = {
  meeting: MeetingItem;
  startedAtLabel: string;
};

type WindowWithWebkitAudio = Window &
  typeof globalThis & {
    webkitAudioContext?: typeof AudioContext;
  };

@Component({
  selector: 'app-shell-layout',
  standalone: true,
  imports: [CommonModule, RouterOutlet, RouterLink, RouterLinkActive, ButtonModule],
  templateUrl: './app-shell-layout.html',
  styleUrl: './app-shell-layout.css',
})
export class AppShellLayout implements OnDestroy {
  private authService = inject(AuthService);
  private authStore = inject(AuthStore);
  private brandingService = inject(BrandingService);
  private router = inject(Router);
  private document = inject(DOCUMENT);
  private destroyRef = inject(DestroyRef);

  readonly isMobile = signal(false);
  readonly sidebarOpen = signal(false);
  readonly sidebarCollapsed = signal(false);
  readonly incomingCall = signal<ShellIncomingCallVm | null>(null);
  readonly incomingCallMinimized = signal(false);

  private readonly dismissedIncomingMeetingMarkers = new Map<string, string>();
  private readonly incomingCallWindowMs = 20 * 60 * 1000;
  private roomGroupIdByRoomId: Record<string, string> = {};
  private ringtoneIntervalId: number | null = null;
  private ringtoneAudioContext: AudioContext | null = null;

  readonly navItems = computed<ShellNavItem[]>(() => {
    const items: ShellNavItem[] = [
      { label: 'Dashboard', route: '/dashboard', icon: 'pi-home' },
      { label: 'Utenti', route: '/users', icon: 'pi-users' },
      { label: 'Meeting', route: '/meetings', icon: 'pi-video' },
      { label: 'Storico chiamate', route: '/call-history', icon: 'pi-history' },
    ];

    if (this.authStore.isSuperAdmin()) {
      items.push(
        { label: 'Licenze', route: '/licenses', icon: 'pi-ticket' },
        { label: 'Portali', route: '/portals', icon: 'pi-globe' },
      );

      items.push({
        label: 'Aziende',
        route: '/admin/companies',
        icon: 'pi-building',
      });
    }

    return items;
  });

  private readonly bootstrapVm = toSignal(
    forkJoin({
      me: this.authService.fetchMe().pipe(
        map((response) => ({ response, unauthorized: false })),
        catchError((error) =>
          of({
            response: null,
            unauthorized: error?.status === 401 || error?.status === 403,
          }),
        ),
      ),
      branding: this.authService.fetchCurrentBranding().pipe(catchError(() => of(null))),
      groups: this.authService
        .fetchCompanyGroups()
        .pipe(catchError(() => of({ groups: [] } as { groups: Array<{ id: string; name: string }> }))),
    }).pipe(
      switchMap(({ me, branding, groups }) => {
        if (branding?.branding) {
          this.brandingService.applyBranding(branding.branding);
        }

        if (me.response) {
          this.authStore.setProfile(me.response.user, me.response.company);
        }

        const userId = me.response?.user.id || null;
        const userEmail = me.response?.user.email?.toLowerCase() || null;

        if (me.unauthorized || !userId || groups.groups.length === 0) {
          return of<ShellBootstrapVm>({
            loading: false,
            unauthorized: me.unauthorized,
            groups: [],
          });
        }

        const groupMembershipChecks$ = groups.groups.map((group) =>
          this.authService.fetchGroupMembers(group.id).pipe(
            map((response) => ({
              groupId: group.id,
              groupName: group.name,
              isMember: response.members.some(
                (member) =>
                  (member.user?.id || member.id) === userId ||
                  (!!userEmail &&
                    (member.user?.email || member.email || '').toLowerCase() === userEmail),
              ),
            })),
            catchError(() =>
              of({
                groupId: group.id,
                groupName: group.name,
                isMember: false,
              }),
            ),
          ),
        );

        return forkJoin(groupMembershipChecks$).pipe(
          map((checks): ShellBootstrapVm => ({
            loading: false,
            unauthorized: false,
            groups: checks
              .filter((check) => check.isMember)
              .map((check) => ({
                id: check.groupId,
                name: check.groupName,
              })),
          })),
        );
      }),
      tap((vm) => {
        if (!vm.unauthorized) {
          return;
        }

        this.authStore.clearSession();
        this.router.navigateByUrl('/login');
      }),
      startWith<ShellBootstrapVm>({
        loading: true,
        unauthorized: false,
        groups: [],
      }),
    ),
    {
      initialValue: {
        loading: true,
        unauthorized: false,
        groups: [],
      },
    },
  );

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map(() => this.router.url),
      startWith(this.router.url),
    ),
    { initialValue: this.router.url },
  );

  readonly loadingBootstrap = computed(() => this.bootstrapVm().loading);
  readonly userGroups = computed(() => this.bootstrapVm().groups.map((group) => group.name));
  readonly userGroupIds = computed(() => this.bootstrapVm().groups.map((group) => group.id));

  readonly activeNavItem = computed(() => {
    const currentUrl = this.currentUrl();
    return [...this.navItems()]
      .sort((a, b) => b.route.length - a.route.length)
      .find((item) => currentUrl === item.route || currentUrl.startsWith(`${item.route}/`));
  });

  readonly pageTitle = computed(() => this.activeNavItem()?.label || 'Workspace');
  readonly pageIcon = computed(() => this.activeNavItem()?.icon || 'pi-compass');
  readonly toggleButtonLabel = computed(() => {
    if (this.isMobile()) {
      return this.sidebarOpen() ? 'Chiudi menu sezione' : 'Apri menu sezione';
    }

    return this.sidebarCollapsed() ? 'Espandi menu' : 'Comprimi menu';
  });
  readonly logoutLabel = computed(() =>
    this.sidebarCollapsed() && !this.isMobile() ? undefined : 'Logout',
  );
  readonly logoutButtonClass = computed(() =>
    this.sidebarCollapsed() && !this.isMobile() ? '' : 'w-full',
  );

  readonly userName = computed(() => {
    const user = this.authStore.user();

    if (!user) {
      return 'Utente';
    }

    return `${user.firstName} ${user.lastName}`.trim();
  });

  readonly companyName = computed(() => this.authStore.company()?.name || 'Nessuna azienda');
  readonly portalName = computed(() => this.authStore.company()?.portalSlug || '-');

  constructor() {
    const windowRef = this.document.defaultView;

    if (windowRef) {
      fromEvent(windowRef, 'resize')
        .pipe(
          startWith(null),
          map(() => windowRef.matchMedia('(max-width: 1024px)').matches),
          distinctUntilChanged(),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe((isMobile) => {
          this.isMobile.set(isMobile);

          if (!isMobile) {
            this.sidebarOpen.set(false);
          }
        });
    }

    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        if (this.isMobile()) {
          this.sidebarOpen.set(false);
        }
      });

    interval(5000)
      .pipe(
        startWith(0),
        switchMap(() => {
          if (!this.authStore.company()) {
            return of({
              meetings: [] as MeetingItem[],
              rooms: [] as CompanyRoom[],
            });
          }

          return forkJoin({
            meetings: this.authService.fetchCompanyMeetings().pipe(
              map((response) => response.meetings),
              catchError(() => of<MeetingItem[]>([])),
            ),
            rooms: this.authService.fetchCompanyRooms().pipe(
              map((response) => response.rooms),
              catchError(() => of<CompanyRoom[]>([])),
            ),
          });
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ meetings, rooms }) => {
        this.updateRoomGroupIndex(rooms);
        this.syncIncomingCall(meetings);
      });
  }

  toggleSidebar(): void {
    if (this.isMobile()) {
      this.sidebarOpen.update((open) => !open);
      return;
    }

    this.sidebarCollapsed.update((collapsed) => !collapsed);
  }

  closeSidebar(): void {
    this.sidebarOpen.set(false);
  }

  ngOnDestroy(): void {
    this.clearIncomingCallState();
  }

  answerIncomingCallFromShell(): void {
    const incoming = this.incomingCall();
    if (!incoming) {
      return;
    }

    this.clearIncomingCallState();
    this.router.navigate(['/meetings'], {
      queryParams: {
        meetingId: incoming.meeting.id,
      },
      queryParamsHandling: 'merge',
    });
  }

  rejectIncomingCallFromShell(): void {
    const incoming = this.incomingCall();
    if (!incoming) {
      return;
    }

    this.dismissedIncomingMeetingMarkers.set(
      incoming.meeting.id,
      this.getMeetingMarker(incoming.meeting),
    );
    this.clearIncomingCallState();
  }

  minimizeIncomingCallFromShell(): void {
    if (!this.incomingCall()) {
      return;
    }

    this.incomingCallMinimized.set(true);
  }

  restoreIncomingCallFromShell(): void {
    if (!this.incomingCall()) {
      return;
    }

    this.incomingCallMinimized.set(false);
  }

  logout(): void {
    this.clearIncomingCallState();
    this.authService.logout().subscribe({
      complete: () => this.router.navigateByUrl('/login'),
    });
  }

  private syncIncomingCall(meetings: MeetingItem[]): void {
    const currentUrl = this.currentUrl();
    if (currentUrl.startsWith('/meetings')) {
      this.clearIncomingCallState();
      return;
    }

    const candidate =
      meetings
        .filter((meeting) => this.isIncomingCandidate(meeting))
        .sort((left, right) => {
          return (
            this.getMeetingLastActivityTimestamp(right) - this.getMeetingLastActivityTimestamp(left)
          );
        })[0] || null;

    if (!candidate) {
      this.clearIncomingCallState();
      return;
    }

    const nextIncomingCall: ShellIncomingCallVm = {
      meeting: candidate,
      startedAtLabel: this.formatMeetingTimeLabel(candidate.createdAt),
    };

    const currentIncomingCall = this.incomingCall();
    if (
      currentIncomingCall &&
      currentIncomingCall.meeting.id === nextIncomingCall.meeting.id &&
      this.getMeetingMarker(currentIncomingCall.meeting) === this.getMeetingMarker(nextIncomingCall.meeting)
    ) {
      return;
    }

    this.incomingCall.set(nextIncomingCall);
    this.incomingCallMinimized.set(false);
    this.startRingtone();
  }

  private updateRoomGroupIndex(rooms: CompanyRoom[]): void {
    this.roomGroupIdByRoomId = Object.fromEntries(
      rooms
        .filter((room) => !!room.id && !!room.groupId)
        .map((room) => [room.id, room.groupId as string]),
    );
  }

  private resolveMeetingGroupId(meeting: MeetingItem): string | null {
    return meeting.groupId || this.roomGroupIdByRoomId[meeting.roomId] || null;
  }

  private isIncomingCandidate(meeting: MeetingItem): boolean {
    const normalizedStatus = (meeting.status || '').trim().toLowerCase();
    if (normalizedStatus !== 'scheduled' && normalizedStatus !== 'live') {
      return false;
    }

    const meetingGroupId = this.resolveMeetingGroupId(meeting);
    if (!meetingGroupId) {
      return false;
    }

    if (!this.userGroupIds().includes(meetingGroupId)) {
      return false;
    }

    const dismissedMarker = this.dismissedIncomingMeetingMarkers.get(meeting.id);
    if (dismissedMarker && dismissedMarker === this.getMeetingMarker(meeting)) {
      return false;
    }

    return this.isMeetingFresh(meeting);
  }

  private isMeetingFresh(meeting: MeetingItem): boolean {
    const timestamp = this.getMeetingLastActivityTimestamp(meeting);
    if (!timestamp) {
      return true;
    }

    return Date.now() - timestamp <= this.incomingCallWindowMs;
  }

  private getMeetingLastActivityTimestamp(meeting: MeetingItem): number {
    const updatedAtTimestamp = new Date(meeting.updatedAt || '').getTime();
    if (Number.isFinite(updatedAtTimestamp) && updatedAtTimestamp > 0) {
      return updatedAtTimestamp;
    }

    const createdAtTimestamp = new Date(meeting.createdAt || '').getTime();
    if (Number.isFinite(createdAtTimestamp) && createdAtTimestamp > 0) {
      return createdAtTimestamp;
    }

    return 0;
  }

  private getMeetingMarker(meeting: MeetingItem): string {
    return `${meeting.status || ''}|${meeting.updatedAt || ''}|${meeting.createdAt || ''}`;
  }

  private formatMeetingTimeLabel(value: string | null | undefined): string {
    if (!value) {
      return '-';
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return '-';
    }

    return date.toLocaleString('it-IT', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  private clearIncomingCallState(): void {
    this.incomingCall.set(null);
    this.incomingCallMinimized.set(false);
    this.stopRingtone();
  }

  private startRingtone(): void {
    if (this.ringtoneAudioContext || this.ringtoneIntervalId !== null) {
      return;
    }

    const win = this.document.defaultView as WindowWithWebkitAudio | null;
    const AudioContextCtor = win?.AudioContext || win?.webkitAudioContext;

    if (!AudioContextCtor) {
      return;
    }

    try {
      this.ringtoneAudioContext = new AudioContextCtor();

      const playPattern = () => {
        const audioContext = this.ringtoneAudioContext;
        if (!audioContext) {
          return;
        }

        if (audioContext.state === 'suspended') {
          void audioContext.resume().catch(() => {
            // noop
          });
        }

        this.playRingtoneTone(audioContext, 0);
        this.playRingtoneTone(audioContext, 0.28);
      };

      playPattern();

      if (win) {
        this.ringtoneIntervalId = win.setInterval(playPattern, 1800);
      }
    } catch {
      this.stopRingtone();
    }
  }

  private playRingtoneTone(audioContext: AudioContext, delaySeconds: number): void {
    try {
      const startAt = audioContext.currentTime + delaySeconds;
      const oscillator = audioContext.createOscillator();
      const gainNode = audioContext.createGain();

      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(880, startAt);

      gainNode.gain.setValueAtTime(0.0001, startAt);
      gainNode.gain.linearRampToValueAtTime(0.1, startAt + 0.03);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.22);

      oscillator.connect(gainNode);
      gainNode.connect(audioContext.destination);

      oscillator.start(startAt);
      oscillator.stop(startAt + 0.24);
    } catch {
      // noop
    }
  }

  private stopRingtone(): void {
    const win = this.document.defaultView;

    if (this.ringtoneIntervalId !== null) {
      if (win) {
        win.clearInterval(this.ringtoneIntervalId);
      } else {
        clearInterval(this.ringtoneIntervalId);
      }
      this.ringtoneIntervalId = null;
    }

    if (this.ringtoneAudioContext) {
      const audioContext = this.ringtoneAudioContext;
      this.ringtoneAudioContext = null;
      void audioContext.close().catch(() => {
        // noop
      });
    }
  }
}
