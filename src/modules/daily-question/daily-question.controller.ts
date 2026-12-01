import {
  Controller,
  Get,
  HttpCode,
  Logger,
  NotFoundException,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AdminTokenGuard } from '../../common/guards/admin-token.guard';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard';
import {
  addDays,
  parseLocalDateOrThrow,
  toUtcDateOnly,
} from '../../lib/utils/local-date.utils';
import {
  DailyQuestionService,
  PREGENERATION_DAYS_AHEAD,
} from './daily-question.service';
import {
  GenerateDailyQuestionQueryDto,
  GetDailyQuestionQueryDto,
} from './dto/daily-question-date-query.dto';
import {
  DailyQuestionResponseDto,
  toDailyQuestionResponseDto,
} from './dto/daily-question-response.dto';

@ApiTags('Daily Question')
@Controller('daily-question')
export class DailyQuestionController {
  private readonly logger = new Logger(DailyQuestionController.name);

  constructor(private readonly dailyQuestionService: DailyQuestionService) {}

  @ApiCookieAuth('session')
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @UseGuards(SessionAuthGuard)
  @ApiOperation({
    summary: "Get the global daily question for the caller's local date",
    description:
      "Returns the AI-generated global question for the given `date`, which must be the caller's **local date** (YYYY-MM-DD). Questions are pre-generated ahead of time, so every timezone from UTC-12 to UTC+14 finds its question as soon as its local day starts. Returns 404 if the question for that date has not been generated yet.",
  })
  @ApiOkResponse({
    description: "The daily question for the caller's local date.",
    type: DailyQuestionResponseDto,
  })
  @ApiBadRequestResponse({
    description:
      "date is missing, malformed, or is not currently 'today' anywhere between UTC-12 and UTC+14.",
  })
  @ApiNotFoundResponse({
    description: 'The question for that date has not been generated yet.',
  })
  @Get('today')
  async getTodaysQuestion(
    @Query() query: GetDailyQuestionQueryDto,
  ): Promise<DailyQuestionResponseDto> {
    const date = parseLocalDateOrThrow(query.date);
    const question = await this.dailyQuestionService.findByDate(date);

    if (!question) {
      throw new NotFoundException(
        "Today's daily question has not been generated yet.",
      );
    }

    return toDailyQuestionResponseDto(question);
  }

  @ApiSecurity('admin-token')
  @ApiForbiddenResponse({
    description:
      'ADMIN_API_TOKEN is not configured, or the X-Admin-Token header is missing or wrong.',
  })
  @UseGuards(AdminTokenGuard)
  @ApiOperation({
    summary: 'Trigger generation of a daily question (operator only)',
    description:
      "Manually triggers generation of the question for `date` (defaults to today in UTC). Requires the `X-Admin-Token` header to match the server's `ADMIN_API_TOKEN`; the endpoint is disabled when that variable is unset. Accepts current local dates up to the last day the scheduled job pre-generates. Idempotent – returns the existing question if already generated.",
  })
  @ApiOkResponse({
    description: 'The daily question (newly generated or existing).',
    type: DailyQuestionResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'date is malformed or outside the accepted range.',
  })
  @HttpCode(200)
  @Post('generate')
  async triggerGeneration(
    @Query() query: GenerateDailyQuestionQueryDto,
  ): Promise<DailyQuestionResponseDto> {
    const now = new Date();
    const date = query.date
      ? parseLocalDateOrThrow(query.date, {
          now,
          latest: addDays(toUtcDateOnly(now), PREGENERATION_DAYS_AHEAD),
        })
      : toUtcDateOnly(now);

    const question =
      await this.dailyQuestionService.generateAndStoreQuestionForDate(date);
    return toDailyQuestionResponseDto(question);
  }
}
