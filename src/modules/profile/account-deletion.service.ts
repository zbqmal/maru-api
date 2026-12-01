import { Injectable, UnauthorizedException } from '@nestjs/common';
import { GroupMemberRole, Prisma, User } from '@prisma/client';
import { PasswordHashingService } from '../auth/services/password-hashing.service';
import { PrismaService } from '../database/prisma.service';
import { GroupService } from '../group/group.service';
import { MediaService } from '../media/media.service';

/**
 * Permanently deletes a user account and everything that only that user
 * owns.
 *
 * - Groups the user leads: leadership passes to the longest-standing other
 *   member; a group with no other members is deleted entirely.
 * - The user's diary entries (with their answers and photos), memberships,
 *   sessions and password reset tokens are removed by cascading foreign keys.
 * - Group questions the user created stay in their groups with the creator
 *   cleared (SET NULL).
 * - The profile image, the user's diary photos and the files of any deleted
 *   group are removed from S3 after the database transaction commits.
 */
@Injectable()
export class AccountDeletionService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly passwordHashingService: PasswordHashingService,
    private readonly groupService: GroupService,
    private readonly mediaService: MediaService,
  ) {}

  async deleteAccount(user: User, password: string): Promise<void> {
    const isPasswordValid = await this.passwordHashingService.verifyPassword(
      password,
      user.passwordHash,
    );

    if (!isPasswordValid) {
      throw new UnauthorizedException('Password is incorrect.');
    }

    const storageKeys = await this.prismaService.$transaction(
      (tx: Prisma.TransactionClient) =>
        this.deleteAccountInTransaction(tx, user.id),
    );

    await this.mediaService.deleteObjects(storageKeys);
  }

  private async deleteAccountInTransaction(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<string[]> {
    const storageKeys: string[] = [];

    const leaderships = await tx.groupMember.findMany({
      where: { userId, role: GroupMemberRole.LEADER },
      select: { groupId: true },
    });

    for (const { groupId } of leaderships) {
      storageKeys.push(
        ...(await this.groupService.removeLeaderInTransaction(
          tx,
          groupId,
          userId,
        )),
      );
    }

    const user = await tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: { profileImageKey: true },
    });
    if (user.profileImageKey) {
      storageKeys.push(user.profileImageKey);
    }

    // Photos are deleted by cascade from either the uploader or the diary
    // entry owner, so collect both before the user row goes away.
    const photos = await tx.photo.findMany({
      where: {
        OR: [{ uploadedByUserId: userId }, { diaryEntry: { userId } }],
      },
      select: { storageKey: true },
    });
    storageKeys.push(...photos.map((photo) => photo.storageKey));

    await tx.user.delete({ where: { id: userId } });

    return storageKeys;
  }
}
