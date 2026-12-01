import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { S3Service } from './s3.service';
import {
  diaryPhotoViewUrlExpiresInSeconds,
  maxImageSizeBytes,
} from '../../lib/constants/media.constants';
import {
  extensionFor,
  generateGroupImageStorageKey,
  generateProfileImageStorageKey,
  isSupportedImageMimeType,
  validateIdentifier,
} from './media.utils';

export interface ImageUploadMetadata {
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
}

export interface PresignedUpload {
  uploadUrl: string;
  storageKey: string;
}

/** S3 DeleteObjects accepts at most 1000 keys per request. */
const deleteObjectsBatchSize = 1000;

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(private readonly s3Service: S3Service) {}

  validateImageUpload({
    mimeType,
    sizeBytes,
    width,
    height,
  }: ImageUploadMetadata): void {
    if (!isSupportedImageMimeType(mimeType)) {
      throw new BadRequestException(
        'Only JPEG, PNG, and WebP images are supported.',
      );
    }

    if (!Number.isInteger(sizeBytes) || sizeBytes < 1) {
      throw new BadRequestException('Image size must be a positive integer.');
    }

    if (sizeBytes > maxImageSizeBytes) {
      throw new BadRequestException('Image size must not exceed 10 MiB.');
    }

    if (width !== undefined && (!Number.isInteger(width) || width < 1)) {
      throw new BadRequestException('Photo width must be a positive integer.');
    }

    if (height !== undefined && (!Number.isInteger(height) || height < 1)) {
      throw new BadRequestException('Photo height must be a positive integer.');
    }
  }

  createProfileImageUpload(
    userId: string,
    metadata: ImageUploadMetadata,
  ): Promise<PresignedUpload> {
    return this.createImageUpload(
      generateProfileImageStorageKey(userId, metadata.mimeType),
      metadata,
    );
  }

  createGroupImageUpload(
    groupId: string,
    metadata: ImageUploadMetadata,
  ): Promise<PresignedUpload> {
    return this.createImageUpload(
      generateGroupImageStorageKey(groupId, metadata.mimeType),
      metadata,
    );
  }

  async deleteObject(storageKey: string): Promise<void> {
    await this.s3Service.client.send(
      new DeleteObjectCommand({
        Bucket: this.s3Service.bucket,
        Key: storageKey,
      }),
    );
  }

  /**
   * Best-effort bulk delete used after the owning database rows are gone.
   *
   * Failures are logged instead of thrown: by the time this runs the data is
   * already unreachable through the API, so an S3 hiccup must not turn a
   * successful deletion into an error response. Leftover objects can be
   * found later by their key in the logs.
   */
  async deleteObjects(storageKeys: readonly string[]): Promise<void> {
    const keys = [...new Set(storageKeys.filter((key) => key.length > 0))];

    for (let start = 0; start < keys.length; start += deleteObjectsBatchSize) {
      const batch = keys.slice(start, start + deleteObjectsBatchSize);

      try {
        const result = await this.s3Service.client.send(
          new DeleteObjectsCommand({
            Bucket: this.s3Service.bucket,
            Delete: {
              Objects: batch.map((Key) => ({ Key })),
              Quiet: true,
            },
          }),
        );

        for (const error of result.Errors ?? []) {
          this.logger.warn(
            `Failed to delete S3 object ${error.Key ?? '(unknown)'}: ${error.Code ?? ''} ${error.Message ?? ''}`.trim(),
          );
        }
      } catch (error) {
        this.logger.error(
          `Failed to delete ${batch.length} S3 object(s): ${batch.join(', ')}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
  }

  async createDiaryPhotoViewUrl(storageKey: string): Promise<string> {
    return getSignedUrl(
      this.s3Service.client,
      new GetObjectCommand({
        Bucket: this.s3Service.bucket,
        Key: storageKey,
      }),
      { expiresIn: diaryPhotoViewUrlExpiresInSeconds },
    );
  }

  validateDiaryPhotoStorageKey(
    diaryEntryId: string,
    storageKey: string,
    mimeType: string,
  ): void {
    const safeDiaryEntryId = validateIdentifier(diaryEntryId, 'Diary entry');
    const extension = extensionFor(mimeType);
    const expectedPrefix = `diary-entries/${safeDiaryEntryId}/photos/`;

    if (!storageKey.startsWith(expectedPrefix)) {
      throw new BadRequestException(
        'Photo storage key does not belong to this diary entry.',
      );
    }

    const fileName = storageKey.slice(expectedPrefix.length);
    const expectedSuffix = `.${extension}`;

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z]+$/.test(
        fileName,
      ) ||
      !fileName.endsWith(expectedSuffix)
    ) {
      throw new BadRequestException('Photo storage key is invalid.');
    }
  }

  validateProfileImageStorageKey(
    userId: string,
    storageKey: string,
    mimeType: string,
  ): void {
    this.validateImageStorageKey(
      'profiles',
      userId,
      'User',
      storageKey,
      mimeType,
    );
  }

  validateGroupImageStorageKey(
    groupId: string,
    storageKey: string,
    mimeType: string,
  ): void {
    this.validateImageStorageKey(
      'groups',
      groupId,
      'Group',
      storageKey,
      mimeType,
    );
  }

  async createImageUpload(
    storageKey: string,
    metadata: ImageUploadMetadata,
  ): Promise<PresignedUpload> {
    this.validateImageUpload(metadata);
    const uploadUrl = await getSignedUrl(
      this.s3Service.client,
      new PutObjectCommand({
        Bucket: this.s3Service.bucket,
        Key: storageKey,
        ContentType: metadata.mimeType,
        ContentLength: metadata.sizeBytes,
      }),
      { expiresIn: 300 },
    );

    return { uploadUrl, storageKey };
  }

  private validateImageStorageKey(
    resource: 'profiles' | 'groups',
    resourceId: string,
    label: string,
    storageKey: string,
    mimeType: string,
  ): void {
    const safeResourceId = validateIdentifier(resourceId, label);
    const extension = extensionFor(mimeType);
    const expectedPrefix = `${resource}/${safeResourceId}/`;

    if (!storageKey.startsWith(expectedPrefix)) {
      throw new BadRequestException(
        `Image storage key does not belong to this ${label.toLowerCase()}.`,
      );
    }

    const fileName = storageKey.slice(expectedPrefix.length);
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z]+$/.test(
        fileName,
      ) ||
      !fileName.endsWith(`.${extension}`)
    ) {
      throw new BadRequestException('Image storage key is invalid.');
    }
  }
}
