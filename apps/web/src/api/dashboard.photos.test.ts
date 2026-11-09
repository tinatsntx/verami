import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpError } from './http';
import * as http from './http';
import {
  fetchDashboardProfile,
  fetchDashboardProfilePhotos,
  readStaleProfilePhotos,
  removeDashboardProfilePhoto,
} from './dashboard';

vi.mock('./http', async () => ({
  ...await vi.importActual<typeof import('./http')>('./http'),
  getMemberJSON: vi.fn(),
  deleteMemberJSON: vi.fn(),
}));

const photos = ['profile-photos/user/a.jpg', '', 'https://example.com/b.jpg'];
const photoIds = ['id-a', 'id-empty', 'id-b'];

describe('profile photo selection contract', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sends the selected ID in the delete body and preserves response order', async () => {
    vi.mocked(http.deleteMemberJSON).mockResolvedValue({ photos, photoIds });
    const result = await removeDashboardProfilePhoto(2, 'id-b');
    expect(http.deleteMemberJSON).toHaveBeenCalledTimes(1);
    expect(http.deleteMemberJSON).toHaveBeenCalledWith('/v1/me/profile/photos/2', { photoId: 'id-b' });
    expect(result.photoIds).toEqual(photoIds);
    expect(result.photos).toEqual([expect.stringContaining('/uploads/profile-photos/user/a.jpg'), '', photos[2]]);
  });

  it('refuses removal without an ID rather than falling back to the index', async () => {
    await expect(removeDashboardProfilePhoto(0, '')).rejects.toThrow('A photo ID is required');
    expect(http.deleteMemberJSON).not.toHaveBeenCalled();
  });

  it('keeps IDs aligned through both profile normalizers, including empty URLs', async () => {
    vi.mocked(http.getMemberJSON).mockResolvedValueOnce({ profile: { photos, photoIds } });
    const profile = await fetchDashboardProfile();
    vi.mocked(http.getMemberJSON).mockResolvedValueOnce({ photos, photoIds });
    const response = await fetchDashboardProfilePhotos();
    expect(profile.photoIds).toEqual(photoIds);
    expect(response.photoIds).toEqual(photoIds);
    expect(profile.photos).toEqual(response.photos);
    expect(profile.photos).toHaveLength(3);
    expect(profile.photos[1]).toBe('');
  });

  it('returns normalized current pairs on stale 409 without retrying deletion', async () => {
    const error = new HttpError(new Response(JSON.stringify({ error: {
      code: 'PHOTO_SELECTION_STALE', details: { photos, photoIds, limit: 3 },
    } }), { status: 409 }));
    vi.mocked(http.deleteMemberJSON).mockRejectedValue(error);
    await expect(removeDashboardProfilePhoto(0, 'old-id')).rejects.toBe(error);
    const current = await readStaleProfilePhotos(error);
    expect(current?.photoIds).toEqual(photoIds);
    expect(current?.photos[0]).toContain('/uploads/profile-photos/user/a.jpg');
    expect(http.deleteMemberJSON).toHaveBeenCalledTimes(1);
  });

  it('does not refresh from mismatched pairs or unrelated conflicts', async () => {
    for (const [code, ids] of [['PHOTO_SELECTION_STALE', []], ['OTHER_CONFLICT', photoIds]]) {
      expect(await readStaleProfilePhotos(new HttpError(new Response(JSON.stringify({ error: {
        code, details: { photos, photoIds: ids },
      } }), { status: 409 })))).toBeNull();
    }
  });
});
