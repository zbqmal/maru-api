import './support/enable-rate-limit';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { RATE_LIMITS } from '../../src/common/rate-limit/rate-limit';
import { AllExceptionsFilter } from '../../src/common/filters/all-exceptions.filter';
import { PrismaService } from '../../src/modules/database/prisma.service';
import { EmailService } from '../../src/modules/email/email.service';

describe('Rate limiting (e2e)', () => {
  let app: INestApplication;
  let prismaService: PrismaService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(EmailService)
      .useValue({ send: jest.fn().mockResolvedValue(undefined) })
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
    await app.init();

    prismaService = app.get(PrismaService);
  });

  afterAll(async () => {
    await prismaService.session.deleteMany();
    await prismaService.passwordResetToken.deleteMany();
    await prismaService.user.deleteMany();
    await app.close();
  });

  function server() {
    return app.getHttpServer() as Parameters<typeof request>[0];
  }

  it('returns 429 once a client exceeds the login budget', async () => {
    const attempt = () =>
      request(server())
        .post('/login')
        .send({ email: 'nobody@example.com', password: 'WrongPassword1!' });

    for (let i = 0; i < RATE_LIMITS.login.limit; i += 1) {
      const response = await attempt();
      expect(response.status).toBe(401);
    }

    const blocked = await attempt();
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
  });

  it('returns 429 once a client exceeds the forgot-password budget', async () => {
    const attempt = () =>
      request(server())
        .post('/forgot-password')
        .send({ email: 'someone@example.com' });

    for (let i = 0; i < RATE_LIMITS.forgotPassword.limit; i += 1) {
      const response = await attempt();
      expect(response.status).toBe(204);
    }

    const blocked = await attempt();
    expect(blocked.status).toBe(429);
  });

  it('does not limit unrelated endpoints', async () => {
    for (let i = 0; i < 15; i += 1) {
      const response = await request(server()).get('/health');
      expect(response.status).toBe(200);
    }
  });
});
