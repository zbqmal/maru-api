import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { MediaService } from '../media/media.service';

/**
 * Deletes groups together with everything they own.
 *
 * Database rows that reference the group (members, invitations, questions,
 * diary entries, answers, photos) are removed by cascading foreign keys.
 * Files in S3 are not, so the storage keys of the group image and every diary
 * photo are collected inside the same transaction as the delete and removed
 * from S3 once the transaction has committed.
 */
@Injectable()
export class GroupDeletionService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly mediaService: MediaService,
  ) {}

  /**
   * Delete the group identified by `groupId` and its stored files.
   *
   * Authorization (leader-only) is enforced at the controller level via
   * `GroupLeaderGuard`.
   *
   * @throws NotFoundException when the group does not exist.
   */
  async deleteGroup(groupId: string): Promise<void> {
    const storageKeys = await this.prismaService.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const group = await tx.group.findUnique({
          where: { id: groupId },
          select: { id: true },
        });

        if (group === null) {
          throw new NotFoundException('Group not found.');
        }

        return this.deleteGroupInTransaction(tx, groupId);
      },
    );

    await this.mediaService.deleteObjects(storageKeys);
  }

  /**
   * Delete a group inside a caller-owned transaction.
   *
   * Returns the S3 keys that belonged to the group. The caller must pass them
   * to `MediaService.deleteObjects` after its transaction commits, so files
   * are never removed for a delete that was rolled back.
   */
  async deleteGroupInTransaction(
    tx: Prisma.TransactionClient,
    groupId: string,
  ): Promise<string[]> {
    const storageKeys = await this.collectStorageKeys(tx, groupId);
    await tx.group.delete({ where: { id: groupId } });
    return storageKeys;
  }

  private async collectStorageKeys(
    tx: Prisma.TransactionClient,
    groupId: string,
  ): Promise<string[]> {
    const group = await tx.group.findUnique({
      where: { id: groupId },
      select: { imageKey: true },
    });
    const photos = await tx.photo.findMany({
      where: { diaryEntry: { groupId } },
      select: { storageKey: true },
    });

    return [
      ...(group?.imageKey ? [group.imageKey] : []),
      ...photos.map((photo) => photo.storageKey),
    ];
  }
}
