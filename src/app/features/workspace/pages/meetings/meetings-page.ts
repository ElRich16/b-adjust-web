import { CommonModule, DOCUMENT } from '@angular/common';
import { Component, DestroyRef, OnDestroy, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  BehaviorSubject,
  catchError,
  distinctUntilChanged,
  forkJoin,
  interval,
  map,
  of,
  startWith,
  switchMap,
  tap,
} from 'rxjs';

import { OpenVidu, Publisher, Session } from 'openvidu-browser';

import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { TableModule } from 'primeng/table';

import { AuthService } from '../../../../core/auth/auth.service';
import { AuthStore } from '../../../../core/auth/auth.store';
import {
  CompanyRoom,
  CompanyGroup,
  CompanyMember,
  MeetingItem,
} from '../../../../shared/models/session.models';

type MeetingsVm = {
  loading: boolean;
  members: CompanyMember[];
  groupNameById: Record<string, string>;
  memberGroupIdsByKey: Record<string, string[]>;
  errorMessage: string;
  unauthorized: boolean;
};

type CallableMemberVm = {
  member: CompanyMember;
  fullName: string;
  email: string;
  status: string;
  memberGroupNames: string[];
  sharedGroupIds: string[];
  sharedGroupNames: string[];
  callAllowed: boolean;
  blockedReason: string;
};

type GroupMembersEntry = {
  groupId: string;
  members: CompanyMember[];
};

type IncomingCallVm = {
  meeting: MeetingItem;
  callerName: string;
  sharedGroupNames: string[];
  startedAtLabel: string;
};

type OutgoingCallContext = {
  targetName: string;
  sharedGroupIds: string[];
  sharedGroupNames: string[];
};

type PublisherTrackSources = {
  audioSource?: MediaStreamTrack;
  videoSource?: MediaStreamTrack;
};

type WindowWithWebkitAudio = Window &
  typeof globalThis & {
    webkitAudioContext?: typeof AudioContext;
  };

const INITIAL_VM: MeetingsVm = {
  loading: true,
  members: [],
  groupNameById: {},
  memberGroupIdsByKey: {},
  errorMessage: '',
  unauthorized: false,
};

@Component({
  selector: 'app-meetings-page',
  standalone: true,
  imports: [CommonModule, CardModule, TableModule, ButtonModule],
  templateUrl: './meetings-page.html',
  styleUrl: './meetings-page.css',
})
export class MeetingsPage implements OnDestroy {
  private readonly authService = inject(AuthService);
  private readonly authStore = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  private readonly reloadTrigger$ = new BehaviorSubject<void>(void 0);

  readonly activeMeetingId = signal<string | null>(null);
  readonly activeMeetingTitle = signal('');
  readonly activeConnectionId = signal<string | null>(null);
  readonly activeCallTarget = signal('');
  readonly activeCallSharedGroups = signal<string[]>([]);
  readonly remoteParticipantsCount = signal(0);
  readonly incomingCall = signal<IncomingCallVm | null>(null);
  readonly incomingCallMinimized = signal(false);
  readonly outgoingPreviewContext = signal<OutgoingCallContext | null>(null);
  readonly previewBackgroundBlur = signal(false);
  readonly callPanelMinimized = signal(false);

  readonly connectingCall = signal(false);
  readonly callErrorMessage = signal('');
  readonly copyMessage = signal('');
  readonly pictureInPictureSupported = computed(() => {
    return !!this.document.pictureInPictureEnabled;
  });
  readonly outgoingPreviewOpen = computed(() => !!this.outgoingPreviewContext());

  private openVidu: OpenVidu | null = null;
  private openViduSession: Session | null = null;
  private publisher: Publisher | null = null;
  private previewStream: MediaStream | null = null;
  private readonly subscribedStreamIds = new Set<string>();
  private readonly dismissedIncomingMeetingMarkers = new Map<string, string>();
  private readonly incomingCallWindowMs = 20 * 60 * 1000;
  private roomGroupIdByRoomId: Record<string, string> = {};

  private ringtoneIntervalId: number | null = null;
  private ringtoneAudioContext: AudioContext | null = null;

  private readonly vm = toSignal(
    this.reloadTrigger$.pipe(
      switchMap(() => {
        if (!this.authStore.company()) {
          return of<MeetingsVm>({
            loading: false,
            members: [],
            groupNameById: {},
            memberGroupIdsByKey: {},
            errorMessage: 'Nessuna azienda associata alla sessione corrente.',
            unauthorized: false,
          });
        }

        return this.authService.fetchCompanyGroups().pipe(
          switchMap((groupsResponse) => {
            if (groupsResponse.groups.length === 0) {
              return of(this.buildVm([], [], {}));
            }

            const memberRequests = groupsResponse.groups.map((group) =>
              this.authService.fetchGroupMembers(group.id).pipe(
                map(
                  (response): GroupMembersEntry => ({
                    groupId: group.id,
                    members: response.members,
                  }),
                ),
                catchError(() =>
                  of({
                    groupId: group.id,
                    members: [] as CompanyMember[],
                  }),
                ),
              ),
            );

            return forkJoin(memberRequests).pipe(
              map((groupMemberships) => {
                const memberGroupIdsByKey = this.buildMemberGroupsIndex(groupMemberships);
                const members = this.collectUniqueMembers(groupMemberships);
                return this.buildVm(members, groupsResponse.groups, memberGroupIdsByKey);
              }),
            );
          }),
          catchError((error) =>
            of<MeetingsVm>({
              loading: false,
              members: [],
              groupNameById: {},
              memberGroupIdsByKey: {},
              errorMessage:
                error?.error?.message || error?.message || 'Errore nel caricamento utenti chiamabili',
              unauthorized: error?.status === 401,
            }),
          ),
        );
      }),
      startWith(INITIAL_VM),
      tap((vm) => {
        if (!vm.unauthorized) {
          return;
        }

        this.authStore.clearSession();
        this.router.navigateByUrl('/login');
      }),
    ),
    {
      initialValue: INITIAL_VM,
    },
  );

  readonly loading = computed(() => this.vm().loading);
  readonly errorMessage = computed(() => this.vm().errorMessage);
  readonly portalSlug = computed(() => this.authStore.company()?.portalSlug || '-');
  readonly hasActiveMeeting = computed(() => !!this.activeMeetingId());

  readonly currentUserGroupIds = computed(() => {
    const user = this.authStore.user();
    if (!user) {
      return [] as string[];
    }

    const vm = this.vm();
    const groupIds = new Set<string>();

    for (const key of this.buildUserLookupKeys(user.id, user.email)) {
      const mappedGroupIds = vm.memberGroupIdsByKey[key] || [];
      for (const groupId of mappedGroupIds) {
        groupIds.add(groupId);
      }
    }

    if (groupIds.size > 0) {
      return [...groupIds];
    }

    const currentMember = vm.members.find((member) =>
      this.memberMatchesUser(member, user.id, user.email),
    );

    for (const group of currentMember?.groups || []) {
      if (group.id) {
        groupIds.add(group.id);
      }
    }

    return [...groupIds];
  });

  readonly currentUserGroupNames = computed(() => {
    const vm = this.vm();
    return this.currentUserGroupIds().map((groupId) => vm.groupNameById[groupId] || groupId);
  });

  readonly callableMembers = computed<CallableMemberVm[]>(() => {
    const vm = this.vm();
    const user = this.authStore.user();
    const currentUserGroupSet = new Set(this.currentUserGroupIds());

    const items = vm.members.map((member): CallableMemberVm => {
      const fullName = this.getMemberFullName(member);
      const email = this.getMemberEmail(member);
      const memberGroupIds = this.resolveMemberGroupIds(member, vm);
      const memberGroupNames = memberGroupIds.map((groupId) => vm.groupNameById[groupId] || groupId);
      const sharedGroupIds = memberGroupIds.filter((groupId) => currentUserGroupSet.has(groupId));
      const sharedGroupNames = sharedGroupIds.map((groupId) => vm.groupNameById[groupId] || groupId);
      const isSelf = user ? this.memberMatchesUser(member, user.id, user.email) : false;
      const status = this.resolveMemberStatus(member);
      const statusBlockedReason = this.resolveStatusBlockedReason(status);

      let blockedReason = '';

      if (isSelf) {
        blockedReason = 'Utente corrente';
      } else if (statusBlockedReason) {
        blockedReason = statusBlockedReason;
      } else if (sharedGroupIds.length === 0) {
        blockedReason = 'Nessun gruppo in comune';
      }

      return {
        member,
        fullName,
        email,
        status,
        memberGroupNames,
        sharedGroupIds,
        sharedGroupNames,
        callAllowed: blockedReason.length === 0,
        blockedReason,
      };
    });

    return items.sort((left, right) => {
      if (left.callAllowed !== right.callAllowed) {
        return left.callAllowed ? -1 : 1;
      }

      return left.fullName.localeCompare(right.fullName, 'it');
    });
  });

  readonly inviteLink = computed(() => {
    const meetingId = this.activeMeetingId();
    const origin = this.document.defaultView?.location.origin;

    if (!meetingId || !origin) {
      return '';
    }

    return `${origin}/meetings?meetingId=${encodeURIComponent(meetingId)}`;
  });

  readonly activeCallGroupLabel = computed(() => {
    const groupNames = this.activeCallSharedGroups();

    if (groupNames.length === 0) {
      return 'Nessun gruppo condiviso esplicito';
    }

    return groupNames.join(', ');
  });

  constructor() {
    this.route.queryParamMap
      .pipe(
        map((params) => this.normalizeMeetingId(params.get('meetingId'))),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((meetingId) => {
        if (!meetingId) {
          return;
        }

        if (this.activeMeetingId() === meetingId || this.connectingCall() || this.outgoingPreviewOpen()) {
          return;
        }

        void this.joinMeetingFromLink(meetingId);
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

  ngOnDestroy(): void {
    const meetingId = this.activeMeetingId();
    const connectionId = this.activeConnectionId();

    if (meetingId && connectionId) {
      this.authService.leaveMeeting(meetingId, { connectionId }).subscribe({
        error: () => {
          // noop
        },
      });
    }

    this.clearOutgoingPreviewState();
    this.clearIncomingCallState();
    void this.disconnectOpenViduOnly();
  }

  refresh(): void {
    this.reloadTrigger$.next();
  }

  formatStatus(status: string): string {
    const normalized = status.trim().toUpperCase();

    if (!normalized) {
      return 'Non disponibile';
    }

    if (normalized === 'ACTIVE') {
      return 'Attivo';
    }

    if (normalized === 'ONLINE') {
      return 'Online';
    }

    if (normalized === 'AVAILABLE') {
      return 'Disponibile';
    }

    if (normalized === 'OFFLINE') {
      return 'Offline';
    }

    if (normalized === 'AWAY') {
      return 'Assente';
    }

    if (normalized === 'IN_CALL' || normalized === 'INCALL') {
      return 'In chiamata';
    }

    if (normalized === 'BUSY') {
      return 'Occupato';
    }

    if (normalized === 'DND' || normalized === 'DO_NOT_DISTURB') {
      return 'Non disturbare';
    }

    if (normalized === 'INVITED') {
      return 'Invitato';
    }

    if (normalized === 'SUSPENDED') {
      return 'Sospeso';
    }

    return status;
  }

  formatGroupNames(groups: string[]): string {
    if (groups.length === 0) {
      return '-';
    }

    return groups.join(', ');
  }

  async startCall(item: CallableMemberVm): Promise<void> {
    if (!item.callAllowed || this.connectingCall() || this.hasActiveMeeting() || this.outgoingPreviewOpen()) {
      return;
    }

    const context: OutgoingCallContext = {
      targetName: item.fullName,
      sharedGroupIds: item.sharedGroupIds,
      sharedGroupNames: item.sharedGroupNames,
    };

    this.callErrorMessage.set('');
    this.clearIncomingCallState();
    this.callPanelMinimized.set(false);

    try {
      await this.openOutgoingPreview(context);
    } catch (error) {
      this.callErrorMessage.set(
        (error as { message?: string })?.message || 'Impossibile aprire l’anteprima chiamata',
      );
    }
  }

  async confirmOutgoingPreviewCall(): Promise<void> {
    const context = this.outgoingPreviewContext();
    if (!context || this.connectingCall()) {
      return;
    }

    this.connectingCall.set(true);
    this.callErrorMessage.set('');

    const publisherSources = this.clonePreviewTrackSources();
    this.clearOutgoingPreviewState();

    try {
      const meeting = await this.resolveMeetingForCall(context);
      await this.joinMeetingAndConnect(
        meeting.id,
        {
          targetName: context.targetName,
          sharedGroupNames: context.sharedGroupNames,
        },
        publisherSources,
      );
    } catch (error) {
      this.callErrorMessage.set(
        (error as { message?: string })?.message || 'Impossibile avviare la chiamata',
      );
    } finally {
      this.connectingCall.set(false);
    }
  }

  cancelOutgoingPreview(): void {
    this.clearOutgoingPreviewState();
  }

  togglePreviewBackgroundBlur(): void {
    this.previewBackgroundBlur.update((value) => !value);
  }

  minimizeIncomingCall(): void {
    if (!this.incomingCall()) {
      return;
    }

    this.incomingCallMinimized.set(true);
  }

  restoreIncomingCall(): void {
    if (!this.incomingCall()) {
      return;
    }

    this.incomingCallMinimized.set(false);
  }

  toggleCallPanelMinimized(): void {
    if (!this.hasActiveMeeting()) {
      return;
    }

    this.callPanelMinimized.update((value) => !value);
  }

  async toggleLocalPictureInPicture(): Promise<void> {
    if (!this.document.pictureInPictureEnabled) {
      this.callErrorMessage.set('Picture-in-Picture non supportato da questo browser.');
      return;
    }

    const activePiP = this.document.pictureInPictureElement;
    if (activePiP) {
      await this.document.exitPictureInPicture();
      return;
    }

    const localVideo = this.document.querySelector('#ov-local-video video') as HTMLVideoElement | null;
    if (!localVideo) {
      this.callErrorMessage.set('Video locale non disponibile per Picture-in-Picture.');
      return;
    }

    try {
      await localVideo.requestPictureInPicture();
    } catch {
      this.callErrorMessage.set('Impossibile attivare Picture-in-Picture.');
    }
  }

  async answerIncomingCall(): Promise<void> {
    const incoming = this.incomingCall();

    if (!incoming || this.connectingCall()) {
      return;
    }

    this.connectingCall.set(true);
    this.callErrorMessage.set('');
    this.clearOutgoingPreviewState();
    this.incomingCallMinimized.set(false);
    this.clearIncomingCallState();

    try {
      if (this.hasActiveMeeting() && this.activeMeetingId() !== incoming.meeting.id) {
        await this.disconnectAndLeaveActiveMeeting();
      }

      await this.joinMeetingAndConnect(incoming.meeting.id, {
        targetName: incoming.callerName,
        sharedGroupNames: incoming.sharedGroupNames,
      });
    } catch (error) {
      this.callErrorMessage.set(
        (error as { message?: string })?.message || 'Impossibile rispondere alla chiamata',
      );
      this.incomingCall.set(incoming);
      this.incomingCallMinimized.set(false);
      this.startRingtone();
    } finally {
      this.connectingCall.set(false);
    }
  }

  rejectIncomingCall(): void {
    const incoming = this.incomingCall();

    if (!incoming) {
      return;
    }

    this.dismissedIncomingMeetingMarkers.set(
      incoming.meeting.id,
      this.getMeetingMarker(incoming.meeting),
    );
    this.incomingCallMinimized.set(false);
    this.clearIncomingCallState();
  }

  async leaveCall(): Promise<void> {
    if (this.connectingCall()) {
      return;
    }

    this.connectingCall.set(true);
    this.callErrorMessage.set('');

    try {
      await this.disconnectAndLeaveActiveMeeting();
    } catch (error) {
      this.callErrorMessage.set(
        (error as { message?: string })?.message || 'Errore durante l’uscita dalla chiamata',
      );
    } finally {
      this.connectingCall.set(false);
    }
  }

  copyInviteLink(): void {
    const inviteLink = this.inviteLink();
    if (!inviteLink) {
      return;
    }

    const clipboard = this.document.defaultView?.navigator?.clipboard;

    if (clipboard?.writeText) {
      clipboard
        .writeText(inviteLink)
        .then(() => {
          this.copyMessage.set('Link invito copiato negli appunti.');
        })
        .catch(() => {
          this.copyInviteLinkWithFallback(inviteLink);
        });
      return;
    }

    this.copyInviteLinkWithFallback(inviteLink);
  }

  private async joinMeetingFromLink(meetingId: string): Promise<void> {
    if (this.connectingCall()) {
      return;
    }

    this.clearOutgoingPreviewState();
    this.clearIncomingCallState();
    this.connectingCall.set(true);
    this.callErrorMessage.set('');

    try {
      if (this.hasActiveMeeting() && this.activeMeetingId() !== meetingId) {
        await this.disconnectAndLeaveActiveMeeting();
      }

      await this.joinMeetingAndConnect(meetingId, {
        targetName: 'Accesso da link',
        sharedGroupNames: [],
      });
    } catch (error) {
      this.callErrorMessage.set(
        (error as { message?: string })?.message || 'Join meeting non riuscito da link',
      );
    } finally {
      this.connectingCall.set(false);
    }
  }

  private async resolveMeetingForCall(context: OutgoingCallContext): Promise<MeetingItem> {
    const sharedGroupId = context.sharedGroupIds[0] || null;

    if (!sharedGroupId) {
      throw new Error('Nessun gruppo condiviso disponibile per avviare la chiamata.');
    }

    const roomsResponse = await firstValueFrom(this.authService.fetchCompanyRooms());

    let room = roomsResponse.rooms.find((candidate) => candidate.groupId === sharedGroupId) || null;

    if (!room) {
      const createdRoom = await firstValueFrom(
        this.authService.createCompanyRoom({
          name: `Call ${context.sharedGroupNames[0] || 'Gruppo'}`,
          groupId: sharedGroupId,
          type: 'instant',
          visibility: 'group',
        }),
      );

      room = createdRoom.room;
    }

    return this.resolveOrCreateMeetingForRoom(room, context.targetName);
  }

  private async resolveOrCreateMeetingForRoom(room: CompanyRoom, targetName: string): Promise<MeetingItem> {
    const meetingsResponse = await firstValueFrom(this.authService.fetchCompanyMeetings());

    const activeMeeting = meetingsResponse.meetings
      .filter((meeting) => {
        const isActiveStatus = meeting.status === 'scheduled' || meeting.status === 'live';
        return isActiveStatus && meeting.roomId === room.id && this.isMeetingFresh(meeting);
      })
      .sort((left, right) => {
        return this.getMeetingLastActivityTimestamp(right) - this.getMeetingLastActivityTimestamp(left);
      })[0];

    if (activeMeeting) {
      return activeMeeting;
    }

    const createdMeeting = await firstValueFrom(
      this.authService.createMeeting({
        roomId: room.id,
        title: `Call ${targetName}`,
        status: 'scheduled',
      }),
    );

    return createdMeeting.meeting;
  }

  private async joinMeetingAndConnect(
    meetingId: string,
    context: { targetName: string; sharedGroupNames: string[] },
    publisherSources?: PublisherTrackSources | null,
  ): Promise<void> {
    const joinResponse = await firstValueFrom(this.authService.joinMeeting(meetingId));

    this.activeMeetingId.set(joinResponse.meeting.id);
    this.activeMeetingTitle.set(joinResponse.meeting.title || `Meeting ${joinResponse.meeting.id}`);
    this.activeConnectionId.set(joinResponse.video.connectionId);
    this.activeCallTarget.set(context.targetName);
    this.activeCallSharedGroups.set(context.sharedGroupNames);
    this.copyMessage.set('');
    this.callPanelMinimized.set(false);
    this.updateMeetingQueryParam(joinResponse.meeting.id);

    try {
      await this.waitForVideoContainers();
      await this.connectToOpenVidu(joinResponse.video.token, publisherSources);
    } catch (error) {
      await this.safeLeaveMeeting(joinResponse.meeting.id, joinResponse.video.connectionId);
      await this.disconnectOpenViduOnly();
      this.resetActiveCallState();
      this.updateMeetingQueryParam(null);
      throw error;
    }
  }

  private async connectToOpenVidu(
    token: string,
    publisherSources?: PublisherTrackSources | null,
  ): Promise<void> {
    await this.disconnectOpenViduOnly();
    this.clearVideoContainers();

    const openVidu = new OpenVidu();
    const session = openVidu.initSession();

    session.on('streamCreated', (event: any) => {
      const subscriber = session.subscribe(event.stream, 'ov-remote-videos');
      const streamId = String(subscriber.stream?.streamId || event.stream?.streamId || '');

      if (streamId) {
        this.subscribedStreamIds.add(streamId);
      }

      this.remoteParticipantsCount.set(this.subscribedStreamIds.size);
    });

    session.on('streamDestroyed', (event: any) => {
      const streamId = String(event.stream?.streamId || '');

      if (streamId) {
        this.subscribedStreamIds.delete(streamId);
      }

      this.remoteParticipantsCount.set(this.subscribedStreamIds.size);
    });

    await session.connect(token);

    const hasCustomSources = !!publisherSources;
    const publishAudio = hasCustomSources ? !!publisherSources?.audioSource : true;
    const publishVideo = hasCustomSources ? !!publisherSources?.videoSource : true;

    const publisherOptions: Record<string, unknown> = {
      publishAudio,
      publishVideo,
      resolution: '640x480',
      frameRate: 30,
      insertMode: 'APPEND',
      mirror: true,
    };

    if (publisherSources?.audioSource) {
      publisherOptions['audioSource'] = publisherSources.audioSource;
    }

    if (publisherSources?.videoSource) {
      publisherOptions['videoSource'] = publisherSources.videoSource;
    }

    const publisher = await openVidu.initPublisherAsync('ov-local-video', publisherOptions as any);

    await session.publish(publisher);

    this.openVidu = openVidu;
    this.openViduSession = session;
    this.publisher = publisher;
  }

  private async disconnectAndLeaveActiveMeeting(): Promise<void> {
    const meetingId = this.activeMeetingId();
    const connectionId = this.activeConnectionId();

    if (meetingId && connectionId) {
      await firstValueFrom(this.authService.leaveMeeting(meetingId, { connectionId }));
    }

    await this.disconnectOpenViduOnly();
    this.resetActiveCallState();
    this.updateMeetingQueryParam(null);
  }

  private async disconnectOpenViduOnly(): Promise<void> {
    if (this.document.pictureInPictureElement) {
      try {
        await this.document.exitPictureInPicture();
      } catch {
        // noop
      }
    }

    try {
      this.publisher?.stream?.disposeWebRtcPeer();
    } catch {
      // noop
    }

    try {
      this.openViduSession?.disconnect();
    } catch {
      // noop
    }

    this.publisher = null;
    this.openViduSession = null;
    this.openVidu = null;
    this.subscribedStreamIds.clear();
    this.remoteParticipantsCount.set(0);
    this.clearVideoContainers();
  }

  private resetActiveCallState(): void {
    this.activeMeetingId.set(null);
    this.activeMeetingTitle.set('');
    this.activeConnectionId.set(null);
    this.activeCallTarget.set('');
    this.activeCallSharedGroups.set([]);
    this.callPanelMinimized.set(false);
    this.copyMessage.set('');
  }

  private updateMeetingQueryParam(meetingId: string | null): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        meetingId,
      },
      queryParamsHandling: 'merge',
    });
  }

  private clearVideoContainers(): void {
    const localContainer = this.document.getElementById('ov-local-video');
    const remoteContainer = this.document.getElementById('ov-remote-videos');

    if (localContainer) {
      localContainer.innerHTML = '';
    }

    if (remoteContainer) {
      remoteContainer.innerHTML = '';
    }
  }

  private copyInviteLinkWithFallback(inviteLink: string): void {
    const textarea = this.document.createElement('textarea');
    textarea.value = inviteLink;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';

    this.document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();

    try {
      this.document.execCommand('copy');
      this.copyMessage.set('Link invito copiato negli appunti.');
    } catch {
      this.copyMessage.set(`Copia manuale richiesta: ${inviteLink}`);
    } finally {
      this.document.body.removeChild(textarea);
    }
  }

  private async openOutgoingPreview(context: OutgoingCallContext): Promise<void> {
    this.clearOutgoingPreviewState();
    this.outgoingPreviewContext.set(context);
    this.previewBackgroundBlur.set(false);

    const mediaDevices = this.document.defaultView?.navigator?.mediaDevices;
    if (!mediaDevices?.getUserMedia) {
      this.clearOutgoingPreviewState();
      throw new Error('Anteprima non disponibile: getUserMedia non supportato.');
    }

    let stream: MediaStream | null = null;

    try {
      stream = await mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });
    } catch {
      stream = await mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });
    }

    this.previewStream = stream;

    try {
      await this.waitForPreviewVideoTargets();
      this.bindPreviewStreamToVideoTargets(stream);
    } catch (error) {
      this.clearOutgoingPreviewState();
      throw error;
    }
  }

  private async waitForPreviewVideoTargets(timeoutMs = 3500): Promise<void> {
    const win = this.document.defaultView;
    const startedAt = Date.now();

    while (Date.now() - startedAt < timeoutMs) {
      const mainVideo = this.document.getElementById('ov-preview-video-main') as HTMLVideoElement | null;
      const backgroundVideo = this.document.getElementById(
        'ov-preview-video-background',
      ) as HTMLVideoElement | null;

      if (mainVideo && backgroundVideo) {
        return;
      }

      await new Promise<void>((resolve) => {
        if (win) {
          win.setTimeout(resolve, 40);
          return;
        }

        setTimeout(resolve, 40);
      });
    }

    throw new Error('Anteprima video non pronta. Riprova tra qualche secondo.');
  }

  private bindPreviewStreamToVideoTargets(stream: MediaStream): void {
    const mainVideo = this.document.getElementById('ov-preview-video-main') as HTMLVideoElement | null;
    const backgroundVideo = this.document.getElementById(
      'ov-preview-video-background',
    ) as HTMLVideoElement | null;

    if (mainVideo) {
      mainVideo.srcObject = stream;
      void mainVideo.play().catch(() => {
        // noop
      });
    }

    if (backgroundVideo) {
      backgroundVideo.srcObject = stream;
      void backgroundVideo.play().catch(() => {
        // noop
      });
    }
  }

  private clonePreviewTrackSources(): PublisherTrackSources | null {
    const stream = this.previewStream;
    if (!stream) {
      return null;
    }

    const audioTrack = stream.getAudioTracks()[0] || null;
    const videoTrack = stream.getVideoTracks()[0] || null;
    const sources: PublisherTrackSources = {};

    if (audioTrack) {
      sources.audioSource = audioTrack.clone();
    }

    if (videoTrack) {
      sources.videoSource = videoTrack.clone();
    }

    return sources;
  }

  private clearOutgoingPreviewState(): void {
    this.outgoingPreviewContext.set(null);
    this.previewBackgroundBlur.set(false);
    this.stopPreviewStream();
  }

  private stopPreviewStream(): void {
    if (!this.previewStream) {
      return;
    }

    for (const track of this.previewStream.getTracks()) {
      try {
        track.stop();
      } catch {
        // noop
      }
    }

    const mainVideo = this.document.getElementById('ov-preview-video-main') as HTMLVideoElement | null;
    const backgroundVideo = this.document.getElementById(
      'ov-preview-video-background',
    ) as HTMLVideoElement | null;

    if (mainVideo) {
      mainVideo.srcObject = null;
    }

    if (backgroundVideo) {
      backgroundVideo.srcObject = null;
    }

    this.previewStream = null;
  }

  private syncIncomingCall(meetings: MeetingItem[]): void {
    if (this.hasActiveMeeting() || this.connectingCall() || this.outgoingPreviewOpen()) {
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

    const nextIncomingCall = this.buildIncomingCallVm(candidate);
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

    if (meeting.id === this.activeMeetingId()) {
      return false;
    }

    const meetingGroupId = this.resolveMeetingGroupId(meeting);
    if (!meetingGroupId) {
      return false;
    }

    const currentUserGroupIds = this.currentUserGroupIds();
    if (!currentUserGroupIds.includes(meetingGroupId)) {
      return false;
    }

    const dismissedMarker = this.dismissedIncomingMeetingMarkers.get(meeting.id);
    if (dismissedMarker && dismissedMarker === this.getMeetingMarker(meeting)) {
      return false;
    }

    return this.isMeetingFresh(meeting);
  }

  private buildIncomingCallVm(meeting: MeetingItem): IncomingCallVm {
    return {
      meeting,
      callerName: this.resolveIncomingCallerName(meeting),
      sharedGroupNames: this.resolveIncomingSharedGroups(meeting),
      startedAtLabel: this.formatMeetingTimeLabel(meeting.createdAt),
    };
  }

  private resolveIncomingCallerName(meeting: MeetingItem): string {
    const member = this.vm().members.find((candidate) => {
      return candidate.user?.id === meeting.createdBy || candidate.id === meeting.createdBy;
    });

    if (!member) {
      return meeting.createdBy || 'Utente sconosciuto';
    }

    return this.getMemberFullName(member);
  }

  private resolveIncomingSharedGroups(meeting: MeetingItem): string[] {
    const meetingGroupId = this.resolveMeetingGroupId(meeting);
    if (!meetingGroupId) {
      return [];
    }

    const groupName = this.vm().groupNameById[meetingGroupId] || meetingGroupId;
    return [groupName];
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

  private async waitForVideoContainers(timeoutMs = 3000): Promise<void> {
    const win = this.document.defaultView;
    const startedAt = Date.now();

    while (Date.now() - startedAt < timeoutMs) {
      const localContainer = this.document.getElementById('ov-local-video');
      const remoteContainer = this.document.getElementById('ov-remote-videos');

      if (localContainer && remoteContainer) {
        return;
      }

      await new Promise<void>((resolve) => {
        if (win) {
          win.setTimeout(resolve, 40);
          return;
        }

        setTimeout(resolve, 40);
      });
    }

    throw new Error('Anteprima video non pronta. Riprova tra qualche secondo.');
  }

  private async safeLeaveMeeting(
    meetingId: string | null | undefined,
    connectionId: string | null | undefined,
  ): Promise<void> {
    if (!meetingId || !connectionId) {
      return;
    }

    try {
      await firstValueFrom(this.authService.leaveMeeting(meetingId, { connectionId }));
    } catch {
      // noop
    }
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

  private buildVm(
    members: CompanyMember[],
    groups: CompanyGroup[],
    memberGroupIdsByKey: Record<string, string[]>,
  ): MeetingsVm {
    const groupNameById: Record<string, string> = {};

    for (const group of groups) {
      groupNameById[group.id] = group.name;
    }

    return {
      loading: false,
      members,
      groupNameById,
      memberGroupIdsByKey,
      errorMessage: '',
      unauthorized: false,
    };
  }

  private buildMemberGroupsIndex(entries: GroupMembersEntry[]): Record<string, string[]> {
    const index = new Map<string, Set<string>>();

    for (const entry of entries) {
      for (const member of entry.members) {
        for (const key of this.buildMemberLookupKeys(member)) {
          const groupIds = index.get(key) || new Set<string>();
          groupIds.add(entry.groupId);
          index.set(key, groupIds);
        }
      }
    }

    return Object.fromEntries(
      [...index.entries()].map(([key, groupIds]) => [key, [...groupIds]]),
    );
  }

  private collectUniqueMembers(entries: GroupMembersEntry[]): CompanyMember[] {
    const membersByIdentity = new Map<string, CompanyMember>();

    entries.forEach((entry, entryIndex) => {
      entry.members.forEach((member, memberIndex) => {
        const identity = this.resolveMemberIdentity(
          member,
          `group:${entry.groupId}:${entryIndex}:${memberIndex}`,
        );
        const existing = membersByIdentity.get(identity);

        if (!existing) {
          membersByIdentity.set(identity, member);
          return;
        }

        membersByIdentity.set(identity, {
          ...existing,
          ...member,
          user: member.user || existing.user,
          email: member.email || existing.email,
          firstName: member.firstName || existing.firstName,
          lastName: member.lastName || existing.lastName,
          groups: this.mergeMemberGroups(existing.groups, member.groups),
        });
      });
    });

    return [...membersByIdentity.values()];
  }

  private resolveMemberIdentity(member: CompanyMember, fallback: string): string {
    const email = (member.user?.email || member.email || '').toLowerCase();
    if (email) {
      return `email:${email}`;
    }

    if (member.user?.id) {
      return `user:${member.user.id}`;
    }

    if (member.id) {
      return `member:${member.id}`;
    }

    return fallback;
  }

  private mergeMemberGroups(
    first: CompanyMember['groups'],
    second: CompanyMember['groups'],
  ): Array<{ id: string; name: string }> {
    const merged = new Map<string, { id: string; name: string }>();

    for (const group of [...(first || []), ...(second || [])]) {
      if (!group?.id) {
        continue;
      }

      merged.set(group.id, {
        id: group.id,
        name: group.name || merged.get(group.id)?.name || group.id,
      });
    }

    return [...merged.values()];
  }

  private resolveMemberGroupIds(member: CompanyMember, vm: MeetingsVm): string[] {
    const groupIds = new Set<string>();

    for (const key of this.buildMemberLookupKeys(member)) {
      const mappedGroupIds = vm.memberGroupIdsByKey[key] || [];
      for (const groupId of mappedGroupIds) {
        groupIds.add(groupId);
      }
    }

    for (const group of member.groups || []) {
      if (group.id) {
        groupIds.add(group.id);
      }
    }

    return [...groupIds];
  }

  private memberMatchesUser(
    member: CompanyMember,
    userId: string | null | undefined,
    userEmail: string | null | undefined,
  ): boolean {
    const normalizedUserEmail = (userEmail || '').toLowerCase();
    const memberUserId = member.user?.id || null;
    const memberId = member.id || null;
    const memberEmail = (member.user?.email || member.email || '').toLowerCase();

    return !!(
      (userId && (memberUserId === userId || memberId === userId)) ||
      (normalizedUserEmail && memberEmail === normalizedUserEmail)
    );
  }

  private buildMemberLookupKeys(member: CompanyMember): string[] {
    return this.buildUserLookupKeys(member.user?.id || member.id, member.user?.email || member.email);
  }

  private buildUserLookupKeys(
    userId: string | null | undefined,
    email: string | null | undefined,
  ): string[] {
    const keys = new Set<string>();

    if (userId) {
      keys.add(`id:${userId}`);
    }

    const normalizedEmail = (email || '').toLowerCase();
    if (normalizedEmail) {
      keys.add(`email:${normalizedEmail}`);
    }

    return [...keys];
  }

  private getMemberFullName(member: CompanyMember): string {
    const firstName = member.user?.firstName || member.firstName || '';
    const lastName = member.user?.lastName || member.lastName || '';
    const fullName = `${firstName} ${lastName}`.trim();

    return fullName || '-';
  }

  private getMemberEmail(member: CompanyMember): string {
    return member.user?.email || member.email || '-';
  }

  private resolveMemberStatus(member: CompanyMember): string {
    return (member.status || member.user?.status || '').trim();
  }

  private isCallableStatus(status: string): boolean {
    const normalized = status.trim().toLowerCase();

    if (!normalized) {
      return true;
    }

    const callableStatuses = new Set(['active', 'online', 'available']);
    if (callableStatuses.has(normalized)) {
      return true;
    }

    const blockedStatuses = new Set([
      'offline',
      'busy',
      'in_call',
      'incall',
      'away',
      'dnd',
      'do_not_disturb',
      'inactive',
      'suspended',
      'disabled',
      'blocked',
      'deleted',
      'invited',
      'pending',
    ]);

    return !blockedStatuses.has(normalized);
  }

  private resolveStatusBlockedReason(status: string): string | null {
    if (this.isCallableStatus(status)) {
      return null;
    }

    const normalized = status.trim().toLowerCase();
    const reasonByStatus: Record<string, string> = {
      offline: 'Utente offline',
      busy: 'Utente occupato',
      in_call: 'Utente in chiamata',
      incall: 'Utente in chiamata',
      away: 'Utente assente',
      dnd: 'Utente non disturbare',
      do_not_disturb: 'Utente non disturbare',
      inactive: 'Utente non attivo',
      invited: 'Utente invitato',
      pending: 'Utente in attesa di attivazione',
      suspended: 'Utente sospeso',
      disabled: 'Utente disabilitato',
      blocked: 'Utente bloccato',
      deleted: 'Utente eliminato',
    };

    return reasonByStatus[normalized] || 'Utente non disponibile';
  }

  private normalizeMeetingId(value: string | null): string | null {
    if (!value) {
      return null;
    }

    const normalized = value.trim().replace(/[^a-zA-Z0-9_-]/g, '');

    return normalized || null;
  }
}
