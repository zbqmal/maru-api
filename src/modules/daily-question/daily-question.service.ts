import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import type { DailyQuestion } from '@prisma/client';
import {
  addDays,
  formatDateOnly,
  toUtcDateOnly,
} from '../../lib/utils/local-date.utils';
import { PrismaService } from '../database/prisma.service';
import { OpenAiService } from './openai.service';

const DAILY_QUESTION_PROMPT = `You are a thoughtful journal assistant for a group diary app used by close friends and family.
Generate one meaningful, open-ended daily reflection question in Korean.
The question should be warm, personal, and encourage genuine sharing between people who care about each other.
Requirements:
- Written in Korean
- No more than two sentences
- No more than 100 characters
- No bullet points, numbering, or extra formatting
- Do not include quotation marks
- End with a question mark (?)
- Keep it safe, wholesome, and family-friendly (avoid inappropriate, violent, or sensitive topics)
Respond with only the question text.`;

const MAX_QUESTION_LENGTH = 100;
const GENERATION_RETRIES = 3;
const RETRY_DELAY_MS = 2000;

/**
 * How many days beyond the current UTC date the scheduled job pre-generates.
 *
 * Users look up the question for their own local date, and local dates run
 * up to UTC+14, so tomorrow's (UTC) question must already exist when the UTC
 * day starts. The day after tomorrow is generated as well, so a failed
 * OpenAI call still leaves a full day of slack before anyone needs it.
 */
export const PREGENERATION_DAYS_AHEAD = 2;

@Injectable()
export class DailyQuestionService {
  private readonly logger = new Logger(DailyQuestionService.name);

  constructor(
    private readonly prismaService: PrismaService,
    private readonly openAiService: OpenAiService,
  ) {}

  async findByDate(date: Date): Promise<DailyQuestion | null> {
    return this.prismaService.dailyQuestion.findUnique({
      where: { questionDate: date },
    });
  }

  /** Today's question by UTC date. Prefer `findByDate` with the user's local date. */
  async findTodaysQuestion(): Promise<DailyQuestion | null> {
    return this.findByDate(toUtcDateOnly(new Date()));
  }

  async generateAndStoreTodaysQuestion(): Promise<DailyQuestion> {
    return this.generateAndStoreQuestionForDate(toUtcDateOnly(new Date()));
  }

  /**
   * Idempotently generate and store the question for the given date.
   * Returns the existing question if already generated, or the newly
   * created one.  Retries on transient OpenAI failures.
   */
  async generateAndStoreQuestionForDate(date: Date): Promise<DailyQuestion> {
    const questionDate = toUtcDateOnly(date);
    const label = formatDateOnly(questionDate);

    const existing = await this.findByDate(questionDate);
    if (existing) {
      this.logger.debug(
        `Daily question for ${label} already exists – skipping generation.`,
      );
      return existing;
    }

    if (!this.openAiService.isAvailable()) {
      throw new Error(
        'Cannot generate daily question: OPENAI_API_KEY is not configured.',
      );
    }

    const questionText = await this.callOpenAiWithRetry();
    this.validateQuestion(questionText);

    try {
      const question = await this.prismaService.dailyQuestion.create({
        data: {
          question: questionText,
          questionDate,
        },
      });
      this.logger.log(`Daily question for ${label} created: "${questionText}"`);
      return question;
    } catch (err: unknown) {
      // Another instance may have inserted concurrently; re-fetch on unique violation.
      const isUniqueViolation =
        err &&
        typeof err === 'object' &&
        'code' in err &&
        (err as { code: string }).code === 'P2002';

      if (isUniqueViolation) {
        this.logger.warn(
          `Concurrent insertion detected for the ${label} daily question – fetching existing record.`,
        );
        const concurrent = await this.findByDate(questionDate);
        if (concurrent) return concurrent;
      }
      throw err;
    }
  }

  /**
   * Ensures questions exist for today (UTC) and the next
   * `PREGENERATION_DAYS_AHEAD` days. Each date is handled independently, so
   * one failure does not prevent the others from being generated.
   * Returns the dates (YYYY-MM-DD) that could not be generated.
   */
  async ensureUpcomingQuestions(now: Date = new Date()): Promise<string[]> {
    const today = toUtcDateOnly(now);
    const failedDates: string[] = [];

    for (let offset = 0; offset <= PREGENERATION_DAYS_AHEAD; offset++) {
      const date = addDays(today, offset);

      try {
        await this.generateAndStoreQuestionForDate(date);
      } catch (err: unknown) {
        failedDates.push(formatDateOnly(date));
        this.logger.error(
          `Failed to generate the daily question for ${formatDateOnly(date)}.`,
          err instanceof Error ? err.stack : String(err),
        );
      }
    }

    return failedDates;
  }

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT, {
    name: 'generate-daily-question',
    timeZone: 'UTC',
  })
  async scheduledGeneration(): Promise<void> {
    this.logger.log('Scheduled daily question pre-generation starting...');

    try {
      const failedDates = await this.ensureUpcomingQuestions();

      if (failedDates.length > 0) {
        this.logger.error(
          `Scheduled daily question pre-generation finished with failures: ${failedDates.join(', ')}`,
        );
      }
    } catch (err: unknown) {
      this.logger.error(
        'Failed to pre-generate daily questions during scheduled run.',
        err instanceof Error ? err.stack : String(err),
      );
    }
  }

  private async callOpenAiWithRetry(): Promise<string> {
    let lastError: unknown;

    for (let attempt = 1; attempt <= GENERATION_RETRIES; attempt++) {
      try {
        const result = await this.openAiService.chat({
          messages: [{ role: 'user', content: DAILY_QUESTION_PROMPT }],
          maxTokens: 200,
        });
        return result;
      } catch (err: unknown) {
        lastError = err;
        this.logger.warn(
          `OpenAI call attempt ${attempt}/${GENERATION_RETRIES} failed: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );

        if (attempt < GENERATION_RETRIES) {
          await this.sleep(RETRY_DELAY_MS * attempt);
        }
      }
    }

    throw lastError;
  }

  private validateQuestion(text: string): void {
    if (!text || text.trim().length === 0) {
      throw new Error('Generated question is empty.');
    }

    if (text.length > MAX_QUESTION_LENGTH) {
      throw new Error(
        `Generated question exceeds ${MAX_QUESTION_LENGTH} characters: "${text}"`,
      );
    }

    if (!text.endsWith('?')) {
      throw new Error(
        `Generated question does not end with a question mark: "${text}"`,
      );
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
