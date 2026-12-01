import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { GroupDeletionService } from '../group-deletion.service';

function createTx(overrides: {
  group?: { id: string; imageKey: string | null } | null;
  photos?: { storageKey: string }[];
}) {
  const group =
    overrides.group === undefined
      ? { id: 'group-1', imageKey: null }
      : overrides.group;

  return {
    group: {
      findUnique: jest.fn().mockResolvedValue(group),
      delete: jest.fn().mockResolvedValue(undefined),
    },
    photo: {
      findMany: jest.fn().mockResolvedValue(overrides.photos ?? []),
    },
  };
}

function createService(tx: ReturnType<typeof createTx>) {
  const prismaService = {
    $transaction: jest
      .fn()
      .mockImplementation(
        (callback: (client: Prisma.TransactionClient) => Promise<unknown>) =>
          callback(tx as unknown as Prisma.TransactionClient),
      ),
  };
  const mediaService = {
    deleteObjects: jest.fn().mockResolvedValue(undefined),
  };
  const service = new GroupDeletionService(
    prismaService as never,
    mediaService as never,
  );

  return { service, mediaService };
}

describe('GroupDeletionService', () => {
  it('deletes the group when it exists', async () => {
    const tx = createTx({});
    const { service } = createService(tx);

    await service.deleteGroup('group-1');

    expect(tx.group.delete).toHaveBeenCalledWith({ where: { id: 'group-1' } });
  });

  it('throws NotFoundException when the group does not exist', async () => {
    const tx = createTx({ group: null });
    const { service, mediaService } = createService(tx);

    await expect(service.deleteGroup('missing-id')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(tx.group.delete).not.toHaveBeenCalled();
    expect(mediaService.deleteObjects).not.toHaveBeenCalled();
  });

  it('deletes the group image and every diary photo from storage after the delete', async () => {
    const tx = createTx({
      group: { id: 'group-1', imageKey: 'groups/group-1/image.png' },
      photos: [
        { storageKey: 'diary-entries/entry-1/photos/a.jpg' },
        { storageKey: 'diary-entries/entry-2/photos/b.webp' },
      ],
    });
    const { service, mediaService } = createService(tx);

    await service.deleteGroup('group-1');

    expect(tx.photo.findMany).toHaveBeenCalledWith({
      where: { diaryEntry: { groupId: 'group-1' } },
      select: { storageKey: true },
    });
    expect(mediaService.deleteObjects).toHaveBeenCalledWith([
      'groups/group-1/image.png',
      'diary-entries/entry-1/photos/a.jpg',
      'diary-entries/entry-2/photos/b.webp',
    ]);
    expect(tx.group.delete.mock.invocationCallOrder[0]).toBeLessThan(
      mediaService.deleteObjects.mock.invocationCallOrder[0],
    );
  });

  it('does not touch storage when the database delete fails', async () => {
    const tx = createTx({
      group: { id: 'group-1', imageKey: 'groups/group-1/image.png' },
    });
    tx.group.delete.mockRejectedValue(new Error('db down'));
    const { service, mediaService } = createService(tx);

    await expect(service.deleteGroup('group-1')).rejects.toThrow('db down');
    expect(mediaService.deleteObjects).not.toHaveBeenCalled();
  });

  it('returns storage keys from deleteGroupInTransaction without deleting them', async () => {
    const tx = createTx({
      group: { id: 'group-1', imageKey: null },
      photos: [{ storageKey: 'diary-entries/entry-1/photos/a.jpg' }],
    });
    const { service, mediaService } = createService(tx);

    const keys = await service.deleteGroupInTransaction(
      tx as unknown as Prisma.TransactionClient,
      'group-1',
    );

    expect(keys).toEqual(['diary-entries/entry-1/photos/a.jpg']);
    expect(tx.group.delete).toHaveBeenCalledWith({ where: { id: 'group-1' } });
    expect(mediaService.deleteObjects).not.toHaveBeenCalled();
  });
});
