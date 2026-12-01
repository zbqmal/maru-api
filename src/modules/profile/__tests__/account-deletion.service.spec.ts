import { UnauthorizedException } from '@nestjs/common';
import { GroupMemberRole, Prisma, User } from '@prisma/client';
import { AccountDeletionService } from '../account-deletion.service';

const user: User = {
  id: 'user-1',
  email: 'test@example.com',
  passwordHash: 'hash',
  name: 'Test User',
  birthday: null,
  profileImageKey: 'profiles/user-1/avatar.jpg',
  createdAt: new Date('2024-01-01T00:00:00.000Z'),
  updatedAt: new Date('2024-01-01T00:00:00.000Z'),
};

function setup(options: { passwordValid?: boolean } = {}) {
  const tx = {
    groupMember: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ groupId: 'group-a' }, { groupId: 'group-b' }]),
    },
    user: {
      findUniqueOrThrow: jest
        .fn()
        .mockResolvedValue({ profileImageKey: user.profileImageKey }),
      delete: jest.fn().mockResolvedValue(undefined),
    },
    photo: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ storageKey: 'diary-entries/e1/photos/p1.jpg' }]),
    },
  };
  const prismaService = {
    $transaction: jest
      .fn()
      .mockImplementation(
        (callback: (client: Prisma.TransactionClient) => Promise<unknown>) =>
          callback(tx as unknown as Prisma.TransactionClient),
      ),
  };
  const passwordHashingService = {
    verifyPassword: jest.fn().mockResolvedValue(options.passwordValid ?? true),
  };
  const groupService = {
    removeLeaderInTransaction: jest
      .fn()
      .mockImplementation((_tx: unknown, groupId: string) =>
        Promise.resolve(
          groupId === 'group-b' ? ['groups/group-b/image.png'] : [],
        ),
      ),
  };
  const mediaService = {
    deleteObjects: jest.fn().mockResolvedValue(undefined),
  };
  const service = new AccountDeletionService(
    prismaService as never,
    passwordHashingService as never,
    groupService as never,
    mediaService as never,
  );

  return {
    service,
    tx,
    prismaService,
    passwordHashingService,
    groupService,
    mediaService,
  };
}

describe('AccountDeletionService', () => {
  it('rejects a wrong password without deleting anything', async () => {
    const { service, prismaService, mediaService } = setup({
      passwordValid: false,
    });

    await expect(service.deleteAccount(user, 'wrong')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(prismaService.$transaction).not.toHaveBeenCalled();
    expect(mediaService.deleteObjects).not.toHaveBeenCalled();
  });

  it('hands off or deletes every led group before deleting the user', async () => {
    const { service, tx, groupService } = setup();

    await service.deleteAccount(user, 'Str0ngPassword!');

    expect(tx.groupMember.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', role: GroupMemberRole.LEADER },
      select: { groupId: true },
    });
    expect(groupService.removeLeaderInTransaction).toHaveBeenCalledWith(
      tx,
      'group-a',
      'user-1',
    );
    expect(groupService.removeLeaderInTransaction).toHaveBeenCalledWith(
      tx,
      'group-b',
      'user-1',
    );
    expect(tx.user.delete).toHaveBeenCalledWith({ where: { id: 'user-1' } });
    expect(
      groupService.removeLeaderInTransaction.mock.invocationCallOrder[1],
    ).toBeLessThan(tx.user.delete.mock.invocationCallOrder[0]);
  });

  it('deletes the profile image, own photos and deleted group files from storage after commit', async () => {
    const { service, tx, mediaService } = setup();

    await service.deleteAccount(user, 'Str0ngPassword!');

    expect(tx.photo.findMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { uploadedByUserId: 'user-1' },
          { diaryEntry: { userId: 'user-1' } },
        ],
      },
      select: { storageKey: true },
    });
    expect(mediaService.deleteObjects).toHaveBeenCalledWith([
      'groups/group-b/image.png',
      'profiles/user-1/avatar.jpg',
      'diary-entries/e1/photos/p1.jpg',
    ]);
    expect(tx.user.delete.mock.invocationCallOrder[0]).toBeLessThan(
      mediaService.deleteObjects.mock.invocationCallOrder[0],
    );
  });

  it('does not touch storage when the database transaction fails', async () => {
    const { service, tx, mediaService } = setup();
    tx.user.delete.mockRejectedValue(new Error('db down'));

    await expect(
      service.deleteAccount(user, 'Str0ngPassword!'),
    ).rejects.toThrow('db down');
    expect(mediaService.deleteObjects).not.toHaveBeenCalled();
  });
});
