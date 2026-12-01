import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { GroupMemberRole } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { AllExceptionsFilter } from '../../src/common/filters/all-exceptions.filter';
import { LoggingInterceptor } from '../../src/common/interceptors/logging.interceptor';
import { PrismaService } from '../../src/modules/database/prisma.service';
import { EmailService } from '../../src/modules/email/email.service';
import { MediaService } from '../../src/modules/media/media.service';

const password = 'Str0ngPassword!';

describe('Data deletion (e2e)', () => {
  let app: INestApplication;
  let prismaService: PrismaService;
  const mediaService = {
    deleteObject: jest.fn(),
    deleteObjects: jest.fn(),
  };

  const http = () =>
    request(app.getHttpServer() as Parameters<typeof request>[0]);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(EmailService)
      .useValue({ send: jest.fn().mockResolvedValue(undefined) })
      .overrideProvider(MediaService)
      .useValue(mediaService)
      .compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalInterceptors(new LoggingInterceptor());
    await app.init();
    prismaService = app.get(PrismaService);
  });

  beforeEach(async () => {
    jest.resetAllMocks();
    mediaService.deleteObjects.mockResolvedValue(undefined);
    await prismaService.photo.deleteMany();
    await prismaService.answer.deleteMany();
    await prismaService.diaryEntry.deleteMany();
    await prismaService.groupQuestion.deleteMany();
    await prismaService.group.deleteMany();
    await prismaService.session.deleteMany();
    await prismaService.passwordResetToken.deleteMany();
    await prismaService.user.deleteMany();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  async function register(
    email: string,
  ): Promise<{ cookie: string; userId: string }> {
    const response = await http()
      .post('/register')
      .send({ email, password, name: 'Deletion User' });
    const cookie = response.headers['set-cookie']?.[0]?.split(';')[0];
    if (!cookie)
      throw new Error('Register response did not include a session cookie.');
    return { cookie, userId: (response.body as { id: string }).id };
  }

  async function createGroup(cookie: string, name: string): Promise<string> {
    const response = await http()
      .post('/groups')
      .set('Cookie', cookie)
      .send({ name });
    return (response.body as { id: string }).id;
  }

  async function addPhoto(
    groupId: string,
    userId: string,
    storageKey: string,
    diaryDate = '2026-11-30',
  ): Promise<void> {
    const entry = await prismaService.diaryEntry.upsert({
      where: {
        groupId_userId_diaryDate: {
          groupId,
          userId,
          diaryDate: new Date(diaryDate),
        },
      },
      update: {},
      create: { groupId, userId, diaryDate: new Date(diaryDate) },
    });
    await prismaService.photo.create({
      data: {
        diaryEntryId: entry.id,
        uploadedByUserId: userId,
        storageKey,
        mimeType: 'image/jpeg',
        width: 10,
        height: 10,
        sizeBytes: 100,
        displayOrder: await prismaService.photo.count({
          where: { diaryEntryId: entry.id },
        }),
      },
    });
  }

  describe('DELETE /groups/:groupId', () => {
    it('removes the group image and every diary photo from storage', async () => {
      const leader = await register('dd-group-leader@example.com');
      const member = await register('dd-group-member@example.com');
      const groupId = await createGroup(leader.cookie, 'Doomed');
      await prismaService.group.update({
        where: { id: groupId },
        data: { imageKey: `groups/${groupId}/image.png` },
      });
      await prismaService.groupMember.create({
        data: { groupId, userId: member.userId, role: GroupMemberRole.MEMBER },
      });
      await addPhoto(groupId, leader.userId, 'diary-entries/l/photos/1.jpg');
      await addPhoto(groupId, member.userId, 'diary-entries/m/photos/2.jpg');

      const response = await http()
        .delete(`/groups/${groupId}`)
        .set('Cookie', leader.cookie);

      expect(response.status).toBe(204);
      expect(mediaService.deleteObjects).toHaveBeenCalledTimes(1);
      const [keys] = mediaService.deleteObjects.mock.calls[0] as [string[]];
      expect([...keys].sort()).toEqual(
        [
          `groups/${groupId}/image.png`,
          'diary-entries/l/photos/1.jpg',
          'diary-entries/m/photos/2.jpg',
        ].sort(),
      );
      expect(await prismaService.photo.count()).toBe(0);
    });

    it('removes stored files when the last member leaves and the group is deleted', async () => {
      const leader = await register('dd-last-leader@example.com');
      const groupId = await createGroup(leader.cookie, 'Solo');
      await addPhoto(groupId, leader.userId, 'diary-entries/s/photos/1.jpg');

      const response = await http()
        .delete(`/groups/${groupId}/leave`)
        .set('Cookie', leader.cookie);

      expect(response.status).toBe(204);
      expect(
        await prismaService.group.findUnique({ where: { id: groupId } }),
      ).toBeNull();
      expect(mediaService.deleteObjects).toHaveBeenCalledWith([
        'diary-entries/s/photos/1.jpg',
      ]);
    });
  });

  describe('DELETE /profile', () => {
    it('requires authentication', async () => {
      const response = await http().delete('/profile').send({ password });
      expect(response.status).toBe(401);
    });

    it('rejects a wrong password and keeps the account', async () => {
      const user = await register('dd-wrong-password@example.com');

      const response = await http()
        .delete('/profile')
        .set('Cookie', user.cookie)
        .send({ password: 'not-my-password' });

      expect(response.status).toBe(401);
      expect(
        await prismaService.user.findUnique({ where: { id: user.userId } }),
      ).not.toBeNull();
      expect(mediaService.deleteObjects).not.toHaveBeenCalled();
    });

    it('rejects a missing password', async () => {
      const user = await register('dd-missing-password@example.com');

      const response = await http()
        .delete('/profile')
        .set('Cookie', user.cookie)
        .send({});

      expect(response.status).toBe(400);
    });

    it('deletes the account, hands off shared groups and cleans up storage', async () => {
      const owner = await register('dd-owner@example.com');
      const friend = await register('dd-friend@example.com');
      await prismaService.user.update({
        where: { id: owner.userId },
        data: { profileImageKey: `profiles/${owner.userId}/me.jpg` },
      });

      // Shared group led by the owner, with a friend who joined later.
      const sharedGroupId = await createGroup(owner.cookie, 'Shared');
      await prismaService.groupMember.create({
        data: {
          groupId: sharedGroupId,
          userId: friend.userId,
          role: GroupMemberRole.MEMBER,
        },
      });
      const question = await prismaService.groupQuestion.create({
        data: {
          groupId: sharedGroupId,
          question: 'Best part of today?',
          displayOrder: 1,
          createdByUserId: owner.userId,
        },
      });
      await addPhoto(
        sharedGroupId,
        owner.userId,
        'diary-entries/o/photos/1.jpg',
      );
      await addPhoto(
        sharedGroupId,
        friend.userId,
        'diary-entries/f/photos/1.jpg',
      );

      // Group led by the friend where the owner is a regular member.
      const friendGroupId = await createGroup(friend.cookie, 'Friend led');
      await prismaService.groupMember.create({
        data: {
          groupId: friendGroupId,
          userId: owner.userId,
          role: GroupMemberRole.MEMBER,
        },
      });
      await addPhoto(
        friendGroupId,
        owner.userId,
        'diary-entries/o2/photos/1.jpg',
      );

      // Group where the owner is alone.
      const soloGroupId = await createGroup(owner.cookie, 'Solo');
      await prismaService.group.update({
        where: { id: soloGroupId },
        data: { imageKey: `groups/${soloGroupId}/image.png` },
      });

      const response = await http()
        .delete('/profile')
        .set('Cookie', owner.cookie)
        .send({ password });

      expect(response.status).toBe(204);
      expect(String(response.headers['set-cookie'])).toMatch(
        /maru_session=;.*Expires=Thu, 01 Jan 1970/,
      );

      // Account and its session are gone.
      expect(
        await prismaService.user.findUnique({ where: { id: owner.userId } }),
      ).toBeNull();
      expect((await http().get('/me').set('Cookie', owner.cookie)).status).toBe(
        401,
      );

      // Shared group survives with the friend as leader and their data intact.
      const sharedMembers = await prismaService.groupMember.findMany({
        where: { groupId: sharedGroupId },
      });
      expect(sharedMembers).toEqual([
        expect.objectContaining({
          userId: friend.userId,
          role: GroupMemberRole.LEADER,
        }),
      ]);
      expect(
        await prismaService.groupQuestion.findUnique({
          where: { id: question.id },
        }),
      ).toEqual(expect.objectContaining({ createdByUserId: null }));
      expect(
        await prismaService.photo.findMany({
          select: { storageKey: true },
        }),
      ).toEqual([{ storageKey: 'diary-entries/f/photos/1.jpg' }]);

      // The friend's own group keeps going without the owner.
      expect(
        await prismaService.groupMember.findMany({
          where: { groupId: friendGroupId },
          select: { userId: true, role: true },
        }),
      ).toEqual([{ userId: friend.userId, role: GroupMemberRole.LEADER }]);
      expect(
        await prismaService.diaryEntry.count({
          where: { userId: owner.userId },
        }),
      ).toBe(0);

      // Solo group is deleted.
      expect(
        await prismaService.group.findUnique({ where: { id: soloGroupId } }),
      ).toBeNull();

      expect(mediaService.deleteObjects).toHaveBeenCalledTimes(1);
      const [keys] = mediaService.deleteObjects.mock.calls[0] as [string[]];
      expect([...keys].sort()).toEqual(
        [
          `profiles/${owner.userId}/me.jpg`,
          'diary-entries/o/photos/1.jpg',
          'diary-entries/o2/photos/1.jpg',
          `groups/${soloGroupId}/image.png`,
        ].sort(),
      );

      // The email can be used to sign up again.
      const again = await http()
        .post('/register')
        .send({ email: 'dd-owner@example.com', password, name: 'Back' });
      expect(again.status).toBe(201);
    });
  });
});
