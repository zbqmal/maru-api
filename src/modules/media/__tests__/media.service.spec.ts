import { BadRequestException } from '@nestjs/common';
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { MediaService } from '../media.service';
import {
  diaryPhotoViewUrlExpiresInSeconds,
  maxImageSizeBytes,
} from '../../../lib/constants/media.constants';
import {
  generateDiaryPhotoStorageKey,
  generateGroupImageStorageKey,
  generateProfileImageStorageKey,
} from '../media.utils';

jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: jest.fn(),
}));

describe('MediaService', () => {
  let mediaService: MediaService;
  const s3Service = {
    bucket: 'maru-test-media',
    client: new S3Client({ region: 'ap-northeast-2' }),
  };

  beforeEach(() => {
    mediaService = new MediaService(s3Service);
    jest.resetAllMocks();
  });

  describe('validateImageUpload', () => {
    it.each(['image/jpeg', 'image/png', 'image/webp'])(
      'accepts %s images within the size limit',
      (mimeType) => {
        expect(() =>
          mediaService.validateImageUpload({ mimeType, sizeBytes: 1024 }),
        ).not.toThrow();
      },
    );

    it('rejects unsupported MIME types', () => {
      expect(() =>
        mediaService.validateImageUpload({
          mimeType: 'image/gif',
          sizeBytes: 1024,
        }),
      ).toThrow(BadRequestException);
    });

    it.each([0, -1, 1.5, maxImageSizeBytes + 1])(
      'rejects invalid image size %p',
      (sizeBytes) => {
        expect(() =>
          mediaService.validateImageUpload({
            mimeType: 'image/jpeg',
            sizeBytes,
          }),
        ).toThrow(BadRequestException);
      },
    );

    it.each([
      ['width', 0],
      ['width', 1.5],
      ['height', 0],
      ['height', 1.5],
    ])('rejects invalid %s %p', (dimension, value) => {
      expect(() =>
        mediaService.validateImageUpload({
          mimeType: 'image/jpeg',
          sizeBytes: 1024,
          [dimension]: value,
        }),
      ).toThrow(BadRequestException);
    });
  });

  describe('storage key generation', () => {
    it('creates a diary key that is isolated by entry and uses the MIME extension', () => {
      const key = generateDiaryPhotoStorageKey('entry_123', 'image/jpeg');

      expect(key).toMatch(
        /^diary-entries\/entry_123\/photos\/[0-9a-f-]{36}\.jpg$/,
      );
    });

    it('creates a profile key that is isolated by user and uses the MIME extension', () => {
      const key = generateProfileImageStorageKey('user-123', 'image/webp');

      expect(key).toMatch(/^profiles\/user-123\/[0-9a-f-]{36}\.webp$/);
    });

    it('creates a group key that is isolated by group and uses the MIME extension', () => {
      const key = generateGroupImageStorageKey('group-123', 'image/png');

      expect(key).toMatch(/^groups\/group-123\/[0-9a-f-]{36}\.png$/);
    });

    it('rejects unsupported MIME types and unsafe resource IDs', () => {
      expect(() => generateDiaryPhotoStorageKey('entry', 'image/gif')).toThrow(
        BadRequestException,
      );
      expect(() =>
        generateProfileImageStorageKey('../user', 'image/png'),
      ).toThrow(BadRequestException);
    });

    describe('profile and group image uploads', () => {
      it('creates signed URLs with isolated profile and group image keys', async () => {
        jest
          .mocked(getSignedUrl)
          .mockResolvedValue('https://maru-test-media.s3.amazonaws.com/upload');

        const profileUpload = await mediaService.createProfileImageUpload(
          'user-123',
          { mimeType: 'image/jpeg', sizeBytes: 1024 },
        );
        const groupUpload = await mediaService.createGroupImageUpload(
          'group-123',
          { mimeType: 'image/webp', sizeBytes: 1024 },
        );

        expect(profileUpload.storageKey).toMatch(
          /^profiles\/user-123\/.*\.jpg$/,
        );
        expect(groupUpload.storageKey).toMatch(/^groups\/group-123\/.*\.webp$/);
      });

      it('rejects image keys for another resource or with a mismatched MIME type', () => {
        expect(() =>
          mediaService.validateProfileImageStorageKey(
            'user-123',
            'profiles/other-user/550e8400-e29b-41d4-a716-446655440000.jpg',
            'image/jpeg',
          ),
        ).toThrow(BadRequestException);
        expect(() =>
          mediaService.validateGroupImageStorageKey(
            'group-123',
            'groups/group-123/550e8400-e29b-41d4-a716-446655440000.jpg',
            'image/png',
          ),
        ).toThrow(BadRequestException);
      });
    });

    describe('createImageUpload', () => {
      it.each([
        'diary-entries/entry_123/photos/photo.png',
        'profiles/user_123/photo.png',
        'groups/group_123/photo.png',
      ])('returns a signed URL for the supplied key %s', async (storageKey) => {
        const signedUrl = 'https://maru-test-media.s3.amazonaws.com/upload';
        jest.mocked(getSignedUrl).mockResolvedValue(signedUrl);

        const result = await mediaService.createImageUpload(storageKey, {
          mimeType: 'image/png',
          sizeBytes: 1024,
        });

        expect(result).toEqual({ uploadUrl: signedUrl, storageKey });
        expect(getSignedUrl).toHaveBeenCalledWith(
          s3Service.client,
          expect.any(PutObjectCommand),
          { expiresIn: 300 },
        );
        expect(jest.mocked(getSignedUrl).mock.calls[0][1].input).toEqual({
          Bucket: s3Service.bucket,
          Key: storageKey,
          ContentType: 'image/png',
          ContentLength: 1024,
        });
      });

      it.each([
        { mimeType: 'image/gif', sizeBytes: 1024 },
        { mimeType: 'image/png', sizeBytes: maxImageSizeBytes + 1 },
        { mimeType: 'image/png', sizeBytes: 0 },
        { mimeType: 'image/png', sizeBytes: 1024, width: 0 },
        { mimeType: 'image/png', sizeBytes: 1024, height: 0 },
      ])('rejects invalid metadata %p before signing', async (metadata) => {
        await expect(
          mediaService.createImageUpload(
            'diary-entries/entry_123/photos/photo.png',
            metadata,
          ),
        ).rejects.toThrow(BadRequestException);

        expect(getSignedUrl).not.toHaveBeenCalled();
      });

      it('propagates signing failures', async () => {
        const error = new Error('Signing failed');
        jest.mocked(getSignedUrl).mockRejectedValue(error);

        await expect(
          mediaService.createImageUpload(
            'diary-entries/entry_123/photos/photo.png',
            { mimeType: 'image/png', sizeBytes: 1024 },
          ),
        ).rejects.toThrow(error);
      });
    });

    describe('createDiaryPhotoViewUrl', () => {
      it('returns a signed GET URL for an existing diary photo key', async () => {
        const signedUrl = 'https://maru-test-media.s3.amazonaws.com/photo';
        jest.mocked(getSignedUrl).mockResolvedValue(signedUrl);

        const result = await mediaService.createDiaryPhotoViewUrl(
          'diary-entries/entry_123/photos/550e8400-e29b-41d4-a716-446655440000.png',
        );

        expect(result).toBe(signedUrl);
        expect(getSignedUrl).toHaveBeenCalledWith(
          s3Service.client,
          expect.any(GetObjectCommand),
          { expiresIn: diaryPhotoViewUrlExpiresInSeconds },
        );
      });
    });

    describe('validateDiaryPhotoStorageKey', () => {
      it('accepts keys generated for the requested diary entry and MIME type', () => {
        expect(() =>
          mediaService.validateDiaryPhotoStorageKey(
            'entry_123',
            'diary-entries/entry_123/photos/550e8400-e29b-41d4-a716-446655440000.png',
            'image/png',
          ),
        ).not.toThrow();
      });

      it('rejects arbitrary keys outside the diary entry photo prefix', () => {
        expect(() =>
          mediaService.validateDiaryPhotoStorageKey(
            'entry_123',
            'profiles/user-123/550e8400-e29b-41d4-a716-446655440000.png',
            'image/png',
          ),
        ).toThrow(BadRequestException);
      });

      it('rejects keys for another diary entry or mismatched extension', () => {
        expect(() =>
          mediaService.validateDiaryPhotoStorageKey(
            'entry_123',
            'diary-entries/other-entry/photos/550e8400-e29b-41d4-a716-446655440000.png',
            'image/png',
          ),
        ).toThrow(BadRequestException);

        expect(() =>
          mediaService.validateDiaryPhotoStorageKey(
            'entry_123',
            'diary-entries/entry_123/photos/550e8400-e29b-41d4-a716-446655440000.jpg',
            'image/png',
          ),
        ).toThrow(BadRequestException);
      });
    });

    describe('deleteObject', () => {
      it('deletes the requested S3 object from the media bucket', async () => {
        const send = jest.fn().mockResolvedValue({});
        mediaService = new MediaService({
          bucket: 'maru-test-media',
          client: { send },
        } as never);

        await mediaService.deleteObject('diary-entries/entry/photos/photo.jpg');

        expect(send).toHaveBeenCalledWith(expect.any(DeleteObjectCommand));
      });
    });
    describe('deleteObjects', () => {
      const createWithSend = (send: jest.Mock) =>
        new MediaService({
          bucket: 'maru-test-media',
          client: { send },
        } as never);

      it('does not call S3 when there is nothing to delete', async () => {
        const send = jest.fn();
        mediaService = createWithSend(send);

        await mediaService.deleteObjects(['', '']);

        expect(send).not.toHaveBeenCalled();
      });

      it('deletes unique keys in batches of 1000', async () => {
        const send = jest.fn().mockResolvedValue({});
        mediaService = createWithSend(send);
        const keys = Array.from({ length: 1500 }, (_, i) => `k/${i}`);

        await mediaService.deleteObjects([...keys, 'k/0']);

        expect(send).toHaveBeenCalledTimes(2);
        const [first, second] = send.mock.calls.map(
          ([command]: [DeleteObjectsCommand]) => command.input,
        );
        expect(first.Bucket).toBe('maru-test-media');
        expect(first.Delete?.Objects).toHaveLength(1000);
        expect(second.Delete?.Objects).toHaveLength(500);
        expect(first.Delete?.Objects?.[0]).toEqual({ Key: 'k/0' });
      });

      it('logs instead of throwing when S3 fails', async () => {
        const send = jest
          .fn()
          .mockRejectedValueOnce(new Error('network'))
          .mockResolvedValueOnce({
            Errors: [{ Key: 'k/1', Code: 'AccessDenied' }],
          });
        mediaService = createWithSend(send);
        const logger = (
          mediaService as unknown as {
            logger: { error: jest.Mock; warn: jest.Mock };
          }
        ).logger;
        const errorSpy = jest
          .spyOn(logger, 'error')
          .mockImplementation(() => undefined);
        const warnSpy = jest
          .spyOn(logger, 'warn')
          .mockImplementation(() => undefined);

        await expect(
          mediaService.deleteObjects(['k/0']),
        ).resolves.toBeUndefined();
        await expect(
          mediaService.deleteObjects(['k/1']),
        ).resolves.toBeUndefined();

        expect(errorSpy).toHaveBeenCalledTimes(1);
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('k/1'));
      });
    });
  });
});
