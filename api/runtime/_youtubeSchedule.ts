/**
 * Staged, server-only YouTube resumable scheduling transport.
 *
 * Intentionally NOT a Vercel endpoint; do not wire to the current browser token
 * store. A service-only authority and fenced durable journal must be supplied
 * before activation. The existing distribution adapter remains Export Ready.
 */
import { createHash } from 'node:crypto';

const YT = 'https://www.googleapis.com/youtube/v3';
const INSERT = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status';
const SCOPE = 'https://www.googleapis.com/auth/';
const CHUNK = 4 * 1024 * 1024; // Multiple of Google's 256 KiB chunk alignment.
const MAX_BYTES = 128 * 1024 * 1024; // Bounded pilot; large-film streaming is a separate gate.
const MIN_SCHEDULE_LEAD_MS = 60_000;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const CHANNEL = /^UC[A-Za-z0-9_-]{22}$/;
const VIDEO = /^[A-Za-z0-9_-]{11}$/;

export type ScheduleRequest = {
  /** From verified server-auth context, NEVER parsed from a model response. */
  ownerId: string;
  brandId: string;
  productionId: string;
  accountId: string;
  publishJobId: string;
};
export type ScheduleAuthority = ScheduleRequest & {
  brandOwnerId: string;
  accountBrandId: string;
  productionBrandId: string;
  channelId: string;
  assetId: string;
  /** Trusted canonical storage identity, NOT a URL supplied by a client. */
  storageBucket: 'Spark';
  storagePath: string;
  assetHash: string;
  byteLength: number;
  mimeType: 'video/mp4';
  title: string;
  description: string;
  categoryId: string;
  publishAt: string;
  madeForKids: boolean;
  containsSyntheticMedia: boolean;
  /** Approval binds all schedule and asset details, not just the production title. */
  approvalFingerprint: string;
  approvalActorId: string;
  finalMasterApproved: boolean;
  technicalQcPassed: boolean;
  contentPolicyPassed: boolean;
  destinationAuthorized: boolean;
  accessToken: string;
  scopes: readonly string[];
};

type JournalState =
  | { phase: 'new' }
  | { phase: 'starting' }
  | { phase: 'uploading'; sessionUrl: string; bytesConfirmed: number }
  | { phase: 'uploaded'; videoId: string }
  | { phase: 'schedule_attempted'; videoId: string }
  | { phase: 'scheduled'; videoId: string; verifiedPublishAt: string }
  | { phase: 'review_required'; reason: string; videoId?: string };

export type SafeScheduleResult = {
  state: 'pending' | 'scheduled' | 'blocked' | 'review_required';
  detail: string;
  videoId?: string;
  bytesConfirmed?: number;
  scheduledTime?: string;
  /** A scheduled video is PRIVATE until its designated future slot. */
  privacy?: 'private';
};

export interface YouTubeScheduleJournal {
  /**
   * Server-only transactional lease. Identity must be UNIQUE even across
   * publishJobId changes. Existing conflicting fingerprint must fail closed.
   * All checkpoints must persist before resolving and fence stale leases.
   * Lease must outlast in-flight request, or revoke/abort that request.
   * A busy or failed storage operation must never invoke the callback.
   */
  withLease(
    identity: string,
    fingerprint: string,
    work: (state: JournalState, checkpoint: (next: JournalState) => Promise<void>) => Promise<SafeScheduleResult>
  ): Promise<SafeScheduleResult>;
}
export interface YouTubeSchedulePorts {
  /** Load only owner-scoped, currently approved job/master/account from canonical server records. */
  loadAuthority: (request: ScheduleRequest) => Promise<ScheduleAuthority | null>;
  /** Read exact private-bucket canonical asset, from trusted storage path. Never arbitrary fetch. */
  readMaster: (bucket: 'Spark', path: string) => Promise<Buffer>;
  journal: YouTubeScheduleJournal;
  fetch: typeof fetch;
  now?: () => number;
}

const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
/** Both an approval event and the worker must independently derive this. */
export function youtubeScheduleFingerprint(a: ScheduleAuthority): string {
  return hash(JSON.stringify([
    a.ownerId, a.brandId, a.productionId, a.accountId, a.publishJobId, a.channelId,
    a.assetId, a.storageBucket, a.storagePath, a.assetHash, a.byteLength, a.mimeType,
    a.title, a.description, a.categoryId, a.publishAt, a.madeForKids, a.containsSyntheticMedia,
  ]));
}

function identity(a: ScheduleAuthority): string {
  // A replacement publish job, or a reconnected account for the same channel,
  // cannot create another upload of the same approved production/version.
  return hash(JSON.stringify([a.ownerId, a.brandId, a.productionId, a.channelId, a.assetHash]));
}

function authorityError(req: ScheduleRequest, a: ScheduleAuthority | null): string | null {
  if (!Object.values(req).every(value => typeof value === 'string' && UUID.test(value))) return 'Invalid authenticated schedule identifiers.';
  if (!a || a.ownerId !== req.ownerId || a.brandOwnerId !== req.ownerId ||
      a.brandId !== req.brandId || a.productionBrandId !== req.brandId || a.accountBrandId !== req.brandId ||
      a.productionId !== req.productionId || a.accountId !== req.accountId || a.publishJobId !== req.publishJobId) return 'Approved job or connected account not found in this workspace.';
  if (a.approvalActorId !== req.ownerId || !a.finalMasterApproved || !a.technicalQcPassed ||
      !a.contentPolicyPassed || !a.destinationAuthorized || a.approvalFingerprint !== youtubeScheduleFingerprint(a)) return 'Exact master, metadata, destination and release time must be approved.';
  if (!CHANNEL.test(a.channelId) || !a.assetId || a.storageBucket !== 'Spark' ||
      !a.storagePath.startsWith('brands/' + a.brandId + '/' + a.productionId + '/') ||
      !/^[A-Za-z0-9_./-]+$/.test(a.storagePath) ||
      a.storagePath.split('/').some(segment => !segment || segment === '.' || segment === '..') ||
      !/^[a-f0-9]{64}$/.test(a.assetHash) || a.mimeType !== 'video/mp4' ||
      !Number.isSafeInteger(a.byteLength) || a.byteLength <= 0 || a.byteLength > MAX_BYTES) return 'Approved private MP4 is unavailable or exceeds the staged upload limit.';
  if (!a.title?.trim() || a.title.length > 100 || typeof a.description !== 'string' || a.description.length > 5000 ||
      !/^\d+$/.test(a.categoryId) || typeof a.madeForKids !== 'boolean' || typeof a.containsSyntheticMedia !== 'boolean' ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?(?:Z|[+-]\d\d:\d\d)$/.test(a.publishAt) || !Number.isFinite(Date.parse(a.publishAt))) return 'Validated title, description, audience, AI disclosure and timezone-bearing release date required.';
  const scopes = new Set(a.scopes);
  const updateScope = [SCOPE + 'youtube', SCOPE + 'youtube.force-ssl', SCOPE + 'youtubepartner'].some(s => scopes.has(s));
  const uploadScope = [SCOPE + 'youtube.upload', SCOPE + 'youtube', SCOPE + 'youtube.force-ssl', SCOPE + 'youtubepartner'].some(s => scopes.has(s));
  if (!a.accessToken || !updateScope || !uploadScope) return 'YouTube connection lacks an authorized scheduling scope. Reconnect with explicit permission before any upload.';
  return null;
}

function validSession(uri: string | null): uri is string {
  if (!uri) return false;
  try {
    const u = new URL(uri);
    return u.protocol === 'https:' && !u.username && !u.password && !u.hash && !u.port &&
      ['www.googleapis.com', 'youtube.googleapis.com'].includes(u.hostname) &&
      u.pathname === '/upload/youtube/v3/videos' && Boolean(u.searchParams.get('upload_id'));
  } catch { return false; }
}

function uploadOffset(response: Response, total: number): number | null {
  if (response.status !== 308) return null;
  const value = response.headers.get('Range');
  if (!value) return 0;
  const m = /^bytes=0-(\d+)$/.exec(value);
  if (!m) throw new Error('Invalid resumable range');
  const offset = Number(m[1]) + 1;
  if (!Number.isSafeInteger(offset) || offset <= 0 || offset >= total) throw new Error('Invalid resumable offset');
  return offset;
}

export async function advanceYouTubeSchedule(request: ScheduleRequest, ports: YouTubeSchedulePorts): Promise<SafeScheduleResult> {
  const now = ports.now || Date.now;
  let a: ScheduleAuthority | null;
  try { a = await ports.loadAuthority(request); } catch { return { state: 'blocked', detail: 'Could not verify approved publishing records.' }; }
  const invalid = authorityError(request, a);
  if (invalid || !a) return { state: 'blocked', detail: invalid || 'Unable to verify approval.' };
  const authority = a;
  const fingerprint = youtubeScheduleFingerprint(authority);
  const future = () => Date.parse(authority.publishAt) >= now() + MIN_SCHEDULE_LEAD_MS;
  const bearer = { Authorization: 'Bearer ' + authority.accessToken, Accept: 'application/json' };
  // Refuse redirects so bearer and private assets cannot leak to another host.
  const call = (url: string, init: RequestInit = {}) => ports.fetch(url, { ...init, redirect: 'error', headers: { ...bearer, ...init.headers } });
  const pending = (detail: string, extra: Partial<SafeScheduleResult> = {}): SafeScheduleResult => ({ state: 'pending', detail, ...extra });

  try {
    return await ports.journal.withLease(identity(authority), fingerprint, async (initial, checkpoint) => {
      const review = async (reason: string, videoId?: string): Promise<SafeScheduleResult> => {
        await checkpoint({ phase: 'review_required', reason, ...(videoId ? { videoId } : {}) });
        return { state: 'review_required', detail: reason, ...(videoId ? { videoId } : {}) };
      };
      if (initial.phase === 'review_required') return { state: 'review_required', detail: initial.reason, videoId: initial.videoId };
      if (initial.phase === 'scheduled') return { state: 'scheduled', detail: 'YouTube previously confirmed this release time; current visibility is not rechecked.', videoId: initial.videoId, scheduledTime: initial.verifiedPublishAt };
      // We may have received a session but crashed before recording it. Never
      // open another upload while its existence is uncertain.
      if (initial.phase === 'starting') return review('Upload initiation uncertain. Reconcile in YouTube Studio; no new upload attempted.');
      if (initial.phase === 'new' && !future()) return { state: 'blocked', detail: 'Choose a new future release time before uploading.' };

      const channels = await call(YT + '/channels?part=id&mine=true');
      if (!channels.ok) return { state: 'blocked', detail: 'Could not verify the connected YouTube channel.' };
      const channelItems = (await channels.json())?.items;
      if (!Array.isArray(channelItems) || channelItems.length !== 1 || channelItems[0]?.id !== authority.channelId) return { state: 'blocked', detail: 'Connected token does not uniquely identify the approved channel.' };

      const checkVideo = async (videoId: string) => {
        const response = await call(YT + '/videos?part=id,snippet,status&id=' + encodeURIComponent(videoId));
        if (!response.ok) return null;
        const items = (await response.json())?.items;
        return Array.isArray(items) && items.length === 1 ? items[0] : null;
      };
      const metadataMatches = (video: any) => video.snippet?.title === authority.title && video.snippet?.description === authority.description &&
        String(video.snippet?.categoryId) === authority.categoryId && video.status?.selfDeclaredMadeForKids === authority.madeForKids;
      const checkReceipt = async (video: any, videoId: string): Promise<SafeScheduleResult> => {
        if (!video) return pending('Waiting for YouTube schedule verification; no second upload.', { videoId });
        if (video.id !== videoId || video.snippet?.channelId !== authority.channelId || !metadataMatches(video)) return review('Video receipt does not identify the approved channel and metadata.', videoId);
        if (['failed','rejected','deleted'].includes(video.status?.uploadStatus)) return review('YouTube rejected or failed this video.', videoId);
        if (video.status?.privacyStatus !== 'private' || Date.parse(video.status?.publishAt) !== Date.parse(authority.publishAt)) return review('YouTube has not confirmed the exact private release time; inspect before proceeding.', videoId);
        const verified = new Date(Date.parse(authority.publishAt)).toISOString();
        await checkpoint({ phase: 'scheduled', videoId, verifiedPublishAt: verified });
        return { state: 'scheduled', detail: 'YouTube confirmed the exact private scheduled release.', videoId, scheduledTime: verified, privacy: 'private' };
      };
      if (initial.phase === 'schedule_attempted') return checkReceipt(await checkVideo(initial.videoId), initial.videoId);
      if (initial.phase === 'uploaded') {
        const video = await checkVideo(initial.videoId);
        if (!video) return pending('Waiting for the private upload receipt.', { videoId: initial.videoId });
        if (video.id !== initial.videoId || video.snippet?.channelId !== authority.channelId || video.status?.privacyStatus !== 'private' || !metadataMatches(video)) return review('Private upload receipt does not match the approved channel, metadata and visibility.', initial.videoId);
        if (['failed','rejected','deleted'].includes(video.status?.uploadStatus)) return review('YouTube rejected or failed the private video.', initial.videoId);
        if (video.status?.uploadStatus !== 'processed') return pending('Private upload is still processing.', { videoId: initial.videoId, privacy: 'private' });
        if (!future()) return review('Requested release slot is now too close or past. Video remains private; no schedule update sent.', initial.videoId);
        // Already scheduled externally? Confirm exact match; refuse changing other dates.
        if (video.status?.publishAt) return checkReceipt(video, initial.videoId);
        await checkpoint({ phase: 'schedule_attempted', videoId: initial.videoId });
        if (!future()) return review('Release window elapsed during journal checkpoint. Video remains private.', initial.videoId);
        const update = await call(YT + '/videos?part=status', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: initial.videoId, status: {
            privacyStatus: 'private', publishAt: new Date(Date.parse(authority.publishAt)).toISOString(),
            selfDeclaredMadeForKids: authority.madeForKids, containsSyntheticMedia: authority.containsSyntheticMedia,
            embeddable: video.status?.embeddable ?? true,
            publicStatsViewable: video.status?.publicStatsViewable ?? true,
            license: video.status?.license === 'creativeCommon' ? 'creativeCommon' : 'youtube',
          } }),
        });
        if (!update.ok) return pending('Schedule write did not return success. Readback required; no further update or upload.', { videoId: initial.videoId });
        return checkReceipt(await checkVideo(initial.videoId), initial.videoId);
      }

      const media = await ports.readMaster('Spark', authority.storagePath);
      if (media.length !== authority.byteLength || hash(media) !== authority.assetHash) return { state: 'blocked', detail: 'Approved media no longer matches its immutable master identity.' };
      if (initial.phase === 'new') {
        // Persist fence BEFORE POST. Upload is initially private, without
        // publishAt, so a slow upload can never silently release at a past date.
        await checkpoint({ phase: 'starting' });
        const response = await call(INSERT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Length': String(media.length), 'X-Upload-Content-Type': authority.mimeType },
          body: JSON.stringify({ snippet: { title: authority.title, description: authority.description, categoryId: authority.categoryId }, status: { privacyStatus: 'private', selfDeclaredMadeForKids: authority.madeForKids, containsSyntheticMedia: authority.containsSyntheticMedia } }),
        });
        const url = response.headers.get('Location');
        if (!response.ok || !validSession(url)) return review('Upload session was not safely confirmed; no automatic retry or second upload.');
        await checkpoint({ phase: 'uploading', sessionUrl: url, bytesConfirmed: 0 });
        return pending('Private resumable upload session saved.', { bytesConfirmed: 0 });
      }
      // The only remaining phase is uploading. Always query existing session
      // first; Google decides where to resume, never our prior optimistic offset.
      if (!validSession(initial.sessionUrl)) return review('Stored upload session failed validation; no upload attempted.');
      const storeUploadReceipt = async (response: Response): Promise<SafeScheduleResult> => {
        const data = await response.json().catch(() => null);
        if (!VIDEO.test(data?.id || '')) return review('Upload may have completed but no video receipt was returned. Do not re-upload.');
        // The write response echoes synthetic-media disclosure; videos.list cannot prove it.
        if (data.status?.containsSyntheticMedia !== authority.containsSyntheticMedia) return review('Upload receipt did not confirm the approved synthetic-media disclosure.', data.id);
        await checkpoint({ phase: 'uploaded', videoId: data.id });
        return pending('Private upload returned a video ID; channel/processing/schedule verification follows.', { videoId: data.id });
      };
      const query = await call(initial.sessionUrl, { method: 'PUT', headers: { 'Content-Length': '0', 'Content-Range': 'bytes */' + media.length } });
      if (query.status === 200 || query.status === 201) return storeUploadReceipt(query);
      const offset = uploadOffset(query, media.length);
      if (offset === null) {
        if (query.status === 404 || query.status === 410) return review('Upload session expired or disappeared. Reconcile the possible private video; no re-upload.');
        return pending('Upload status unavailable temporarily; same session retained.');
      }
      if (offset < initial.bytesConfirmed) return review('Provider reported an inconsistent upload offset; no duplicate chunk sent.');
      const end = Math.min(offset + CHUNK, media.length);
      const body = new Uint8Array(media.subarray(offset, end));
      const response = await call(initial.sessionUrl, {
        method: 'PUT', headers: { 'Content-Type': authority.mimeType, 'Content-Length': String(body.byteLength), 'Content-Range': 'bytes ' + offset + '-' + (end - 1) + '/' + media.length }, body,
      });
      if (response.status === 200 || response.status === 201) return storeUploadReceipt(response);
      const confirmed = uploadOffset(response, media.length);
      if (confirmed !== null) {
        if (confirmed < offset || confirmed > end) return review('Provider returned an invalid confirmed byte range.');
        await checkpoint({ phase: 'uploading', sessionUrl: initial.sessionUrl, bytesConfirmed: confirmed });
        return pending('Resumable private upload is in progress.', { bytesConfirmed: confirmed });
      }
      if (response.status === 404 || response.status === 410) return review('Existing session disappeared. Do not retry by creating another upload.');
      return pending('Upload interrupted; query the existing session on the next wake.');
    });
  } catch {
    return pending('Upload or journal interrupted. Resume the existing record; no success or new upload is claimed.');
  }
}
