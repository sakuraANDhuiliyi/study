import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { AuthService } from '../auth/auth.service';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';
import { z } from 'zod';
import { Actor } from '../auth/auth.guard';
import { AssessmentContext } from './assessment-context';
import { content, json, questionInclude, secureShuffle, unique } from './assessment-values';
import * as schema from './assessment.schemas';
import { practiceComparisons } from './practice-review';
import { QuestionSelectionService } from './question-selection.service';
import { autoScore, paginate, publicQuestion, QuestionData } from './scoring';

// These entry points reauthorize the current session before selecting questions or aggregating history.
const practicePageTransaction = { maxWait: 10_000, timeout: 20_000 };

@Injectable()
export class PracticeService {
  constructor(
    private readonly context: AssessmentContext,
    private readonly selection: QuestionSelectionService,
  ) {}

  private async scoped<T>(
    actor: Actor,
    key: string,
    run: (service: PracticeService, current: Actor) => Promise<T>,
    transactionOptions?: { maxWait: number; timeout: number },
  ) {
    return this.context.db.$transaction(async (tx) => {
      await this.context.lock(tx, key);
      const db = tx as PrismaService,
        auth = new AuthService(db);
      const current = actor.sessionId
        ? await (actor.clientType === 'MOBILE'
            ? auth.resolveMobileSessionId(actor.sessionId)
            : auth.resolveSessionId(actor.sessionId))
        : null;
      if (
        !current ||
        current.id !== actor.id ||
        current.organizationId !== actor.organizationId ||
        current.role !== actor.role ||
        current.clientType !== actor.clientType
      )
        throw new UnauthorizedException('会话或身份已变化，请重新登录');
      auth.require(current, 'learning.use');
      await auth.checkFeature(current, '/api/practice');
      const context = new AssessmentContext(db, auth, new AuditService(db));
      return run(new PracticeService(context, new QuestionSelectionService(context)), current);
    }, transactionOptions);
  }
  createPractice(actor: Actor, input: z.infer<typeof schema.practiceSchema>, mobileKey?: string) {
    return this.scoped(
      actor,
      'practice-create:' + actor.id,
      (s, a) => s.createInside(a, input, mobileKey),
      practicePageTransaction,
    );
  }
  practices(actor: Actor, query: z.infer<typeof schema.listSchema>) {
    return this.scoped(
      actor,
      'practice-list:' + actor.id,
      (s, a) => s.listInside(a, query),
      practicePageTransaction,
    );
  }
  practice(actor: Actor, id: string) {
    return this.scoped(actor, 'practice:' + id, (s, a) => s.readInside(a, id));
  }
  savePracticeProgress(actor: Actor, id: string, input: z.infer<typeof schema.practiceProgressSchema>) {
    return this.scoped(actor, 'practice:' + id, (s, a) => s.progressInside(a, id, input));
  }
  answerPractice(actor: Actor, id: string, input: z.infer<typeof schema.answerSchema>) {
    return this.scoped(actor, 'practice:' + id, (s, a) => s.answerInside(a, id, input));
  }

  mobileCreate(actor: Actor, input: z.infer<typeof schema.practiceSchema>, key: string) {
    return this.scoped(actor, 'practice-create:' + actor.id, async (s, a) => {
      const d = await s.createInside(a, input, key);
      return s.mobileInside(a, d.id);
    });
  }
  mobileRead(actor: Actor, id: string) {
    return this.scoped(actor, 'practice:' + id, (s, a) => s.mobileInside(a, id));
  }
  mobileAnswer(actor: Actor, id: string, input: z.infer<typeof schema.answerSchema>) {
    return this.scoped(actor, 'practice:' + id, async (s, a) => {
      await s.answerInside(a, id, input);
      return s.mobileInside(a, id);
    });
  }
  private async mobileInside(actor: Actor, id: string) {
    const d = await this.readInside(actor, id);
    const questions = d.items as Record<string, any>[];
    const available = await this.context.db.question.findMany({
      where: {
        id: { in: questions.map((q) => q.questionId) },
        organizationId: actor.organizationId,
        courseId: d.courseId,
        practiceEnabled: true,
        active: true,
      },
      select: { id: true },
    });
    const allowed = new Set(
      questions.filter((q) => available.some((row) => row.id === q.questionId)).map((q) => q.id),
    );
    const course = await this.context.scoped(actor, d.courseId);
    return {
      ...d,
      courseTitle: course.title,
      items: questions.map((q) =>
        allowed.has(q.id)
          ? { ...q, available: true }
          : {
              id: q.id,
              type: q.type,
              available: false,
              stem: '该题已停止开放练习',
              options: [],
              children: [],
              scoreCents: 0,
            },
      ),
      answers: d.answers
        .filter((a) => allowed.has(a.questionVersionId))
        .map((a) => ({
          questionVersionId: a.questionVersionId,
          value: a.value,
          scoreCents: a.scoreCents,
          correct: a.correct,
          answeredAt: a.answeredAt,
        })),
    };
  }

  private async createInside(actor: Actor, input: z.infer<typeof schema.practiceSchema>, mobileKey?: string) {
    this.context.require(actor, 'learning.use');
    await this.context.scoped(actor, input.courseId);
    const requestHash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    if (mobileKey) {
      const prior = await this.context.db.practiceSession.findUnique({
        where: { userId_mobileCreateKey: { userId: actor.id, mobileCreateKey: mobileKey } },
      });
      if (prior) {
        if (prior.organizationId !== actor.organizationId || prior.mobileCreateHash !== requestHash)
          throw new ConflictException('创建标识已用于其他练习条件，请先核对最近练习');
        return this.readInside(actor, prior.id);
      }
    }
    const matching = await this.selection.sampleVersions(actor, input.courseId, {
      ...input,
      count: input.count ?? 10,
      practiceEnabled: true,
    });
    if (!matching.length) throw new BadRequestException('没有符合条件且已开放练习的题目');
    if (input.count && matching.length < input.count)
      throw new BadRequestException(
        `符合条件的练习题不足：需要 ${input.count} 道，仅有 ${matching.length} 道`,
      );
    const selected = secureShuffle(matching).slice(0, input.count ?? Math.min(10, matching.length));
    const session = await this.context.db.practiceSession.create({
      data: {
        organizationId: actor.organizationId,
        courseId: input.courseId,
        userId: actor.id,
        snapshot: json(selected),
        ...(mobileKey ? { mobileCreateKey: mobileKey, mobileCreateHash: requestHash } : {}),
      },
    });
    return this.readInside(actor, session.id);
  }

  private async listInside(actor: Actor, query: z.infer<typeof schema.listSchema>) {
    this.context.require(actor, 'learning.use');
    if (query.courseId) await this.context.scoped(actor, query.courseId);
    const p = paginate(query);
    const where = {
      organizationId: actor.organizationId,
      userId: actor.id,
      courseId: query.courseId ?? { in: await this.context.auth.courseIds(actor) },
      ...(['active', 'completed'].includes(query.status || '') ? { status: query.status } : {}),
    };
    const [items, total] = await Promise.all([
      this.context.db.practiceSession.findMany({
        where,
        select: {
          id: true,
          courseId: true,
          status: true,
          createdAt: true,
          completedAt: true,
          _count: { select: { answers: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: p.skip,
        take: p.take,
      }),
      this.context.db.practiceSession.count({ where }),
    ]);
    if (actor.clientType === 'MOBILE' || !items.length)
      return { items, total, page: p.page, pageSize: p.pageSize };
    const [courses, counts] = await Promise.all([
      this.context.db.course.findMany({
        where: { organizationId: actor.organizationId, id: { in: items.map((item) => item.courseId) } },
        select: { id: true, title: true },
      }),
      this.context.db.practiceAnswer.groupBy({
        by: ['sessionId', 'correct'],
        where: { sessionId: { in: items.map((item) => item.id) }, correct: { not: null } },
        _count: { _all: true },
        _sum: { scoreCents: true },
      }),
    ]);
    const names = new Map(courses.map((course) => [course.id, course.title]));
    const reports = new Map<string, { correct: number; scored: number; scoreCents: number }>();
    for (const row of counts) {
      const report = reports.get(row.sessionId) ?? { correct: 0, scored: 0, scoreCents: 0 };
      report.scored += row._count._all;
      if (row.correct) report.correct += row._count._all;
      report.scoreCents += row._sum.scoreCents ?? 0;
      reports.set(row.sessionId, report);
    }
    return {
      items: items.map((item) => ({
        ...item,
        courseTitle: names.get(item.courseId),
        objective: reports.get(item.id) ?? null,
      })),
      total,
      page: p.page,
      pageSize: p.pageSize,
    };
  }

  private async practiceAccess(actor: Actor, id: string) {
    this.context.require(actor, 'learning.use');
    const session = await this.context.db.practiceSession.findFirst({
      where: { id, userId: actor.id, organizationId: actor.organizationId },
      include: { answers: true },
    });
    if (!session) throw new NotFoundException('练习不存在');
    await this.context.scoped(actor, session.courseId);
    return session;
  }

  private async readInside(actor: Actor, id: string) {
    const session = await this.practiceAccess(actor, id);
    const snapshot = session.snapshot as unknown as QuestionData[];
    return {
      id: session.id,
      courseId: session.courseId,
      status: session.status,
      flags: session.flags,
      currentPosition: session.currentPosition,
      revision: session.revision,
      createdAt: session.createdAt,
      completedAt: session.completedAt,
      items: snapshot.map((q) =>
        publicQuestion(
          q,
          session.answers.some((a) => a.questionVersionId === q.id),
          session.answers.some((a) => a.questionVersionId === q.id),
        ),
      ),
      answers: session.answers,
      report: this.practiceReport(snapshot, session.answers),
    };
  }

  private async progressInside(
    actor: Actor,
    id: string,
    input: z.infer<typeof schema.practiceProgressSchema>,
  ) {
    const session = await this.practiceAccess(actor, id);
    const questions = session.snapshot as unknown as QuestionData[];
    if (input.currentPosition >= questions.length) throw new BadRequestException('练习位置超出题目范围');
    if (input.flags.some((flag) => !questions.some((question) => question.id === flag)))
      throw new BadRequestException('标记包含不属于本次练习的题目');
    const flags = unique(input.flags);
    const saved = await this.context.db.practiceSession.updateMany({
      where: { id, userId: actor.id, organizationId: actor.organizationId, revision: input.revision },
      data: { flags, currentPosition: input.currentPosition, revision: { increment: 1 } },
    });
    if (!saved.count) throw new ConflictException('练习进度已在其他页面更新，请刷新后继续');
    return { flags, currentPosition: input.currentPosition, revision: input.revision + 1 };
  }

  private practiceReport(
    questions: QuestionData[],
    answers: { correct: boolean | null; scoreCents: number | null }[],
  ) {
    return {
      answered: answers.length,
      total: questions.length,
      objectivelyScored: answers.filter((a) => a.correct !== null).length,
      correct: answers.filter((a) => a.correct).length,
      scoreCents: answers.reduce((sum, a) => sum + (a.scoreCents ?? 0), 0),
      totalCents: questions.reduce((sum, q) => sum + q.scoreCents, 0),
      note: '正确率仅包含已自动评分的客观题；简答和综合题按参考答案自主复盘，不计客观正确率。',
    };
  }

  private async answerInside(actor: Actor, id: string, input: z.infer<typeof schema.answerSchema>) {
    const session = await this.practiceAccess(actor, id);
    const questions = session.snapshot as unknown as QuestionData[];
    const question = questions.find((q) => q.id === input.questionVersionId);
    if (!question) throw new BadRequestException('题目不属于本次练习');
    this.context.validateAnswerValues([input], [question]);
    const current = await this.context.db.question.findUnique({ where: { id: question.questionId } });
    if (
      !current?.practiceEnabled ||
      !current.active ||
      current.organizationId !== actor.organizationId ||
      current.courseId !== session.courseId
    )
      throw new ForbiddenException('题目已停止开放练习');
    const score = autoScore(question, input.value);
    const correct = score === null ? null : score === question.scoreCents;
    const answer = await (async () => {
      const tx = this.context.db;
      const existing = await tx.practiceAnswer.findUnique({
        where: { sessionId_questionVersionId: { sessionId: id, questionVersionId: input.questionVersionId } },
      });
      if (existing) return existing;
      const result = await tx.practiceAnswer.create({
        data: {
          sessionId: id,
          questionVersionId: question.id,
          questionId: question.questionId,
          value: json(input.value),
          scoreCents: score,
          correct,
        },
      });
      if (correct === false)
        await tx.mistakeRecord.upsert({
          where: { userId_questionId: { userId: actor.id, questionId: question.questionId } },
          create: { userId: actor.id, courseId: session.courseId, questionId: question.questionId },
          update: { wrongCount: { increment: 1 }, mastered: false, lastAnsweredAt: new Date() },
        });
      else
        await tx.mistakeRecord.updateMany({
          where: { userId: actor.id, questionId: question.questionId },
          data: { lastAnsweredAt: new Date() },
        });
      if ((await tx.practiceAnswer.count({ where: { sessionId: id } })) === questions.length)
        await tx.practiceSession.update({
          where: { id },
          data: { status: 'completed', completedAt: new Date() },
        });
      return result;
    })();
    const answers = await this.context.db.practiceAnswer.findMany({ where: { sessionId: id } });
    return {
      answer,
      question: publicQuestion(question, true, true),
      report: this.practiceReport(questions, answers),
    };
  }

  async questionCollection(
    actor: Actor,
    type: 'mistakes' | 'favorites',
    query: z.infer<typeof schema.mistakeListSchema>,
  ) {
    this.context.require(actor, 'learning.use');
    const courses = await this.context.auth.courseIds(actor);
    if (query.courseId) await this.context.scoped(actor, query.courseId);
    const p = paginate(query);
    const where = { userId: actor.id, courseId: query.courseId ?? { in: courses } };
    const [rows, total] =
      type === 'mistakes'
        ? await this.context.db.$transaction([
            this.context.db.mistakeRecord.findMany({
              where,
              orderBy: [{ lastAnsweredAt: 'desc' }, { id: 'desc' }],
              skip: p.skip,
              take: p.take,
            }),
            this.context.db.mistakeRecord.count({ where }),
          ])
        : await this.context.db.$transaction([
            this.context.db.questionFavorite.findMany({
              where,
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              skip: p.skip,
              take: p.take,
            }),
            this.context.db.questionFavorite.count({ where }),
          ]);
    const includeReview = type === 'mistakes' && query.review === '1' && this.context.student(actor);
    return {
      items: await this.collectionDetails<(typeof rows)[number]>(actor, courses, rows, includeReview),
      total,
      page: p.page,
      pageSize: p.pageSize,
    };
  }

  private async collectionDetails<T extends { id: string; courseId: string; questionId: string }>(
    actor: Actor,
    courses: string[],
    rows: T[],
    includeReview: boolean,
  ) {
    const [questions, courseNames, comparisons] = await Promise.all([
      this.context.db.question.findMany({
        where: {
          id: { in: rows.map((r) => r.questionId) },
          organizationId: actor.organizationId,
          courseId: { in: courses },
          practiceEnabled: true,
          active: true,
        },
        include: questionInclude,
      }),
      this.context.db.course.findMany({
        where: { id: { in: rows.map((r) => r.courseId) }, organizationId: actor.organizationId },
        select: { id: true, title: true },
      }),
      includeReview
        ? practiceComparisons(
            this.context.db,
            actor,
            rows.map((r) => r.id),
          )
        : null,
    ]);
    const names = new Map(courseNames.map((course) => [course.id, course.title]));
    return rows.map((row) => {
      const question = questions.find((q) => q.id === row.questionId && q.courseId === row.courseId);
      return {
        ...row,
        courseTitle: names.get(row.courseId),
        ...(comparisons ? { review: question ? (comparisons.get(row.id) ?? null) : null } : {}),
        available: Boolean(question),
        question: question ? publicQuestion(content(question.versions[0])) : null,
      };
    });
  }

  mistakeMaterial(actor: Actor, query: z.infer<typeof schema.mistakeMaterialQuery>) {
    return this.scoped(
      actor,
      'practice-material:' + actor.id,
      async (service, current) => {
        if (!service.context.student(current)) throw new ForbiddenException('仅学生可整理自己的错题');
        const { auth, db } = service.context;
        const courses = await auth.courseIds(current);
        if (query.courseId) await service.context.scoped(current, query.courseId);
        const records = await db.mistakeRecord.findMany({
          where: {
            id: query.recordId,
            userId: current.id,
            courseId: query.courseId ?? { in: courses },
          },
          orderBy: [{ lastAnsweredAt: 'desc' }, { id: 'desc' }],
          select: { id: true, questionId: true, courseId: true },
          take: query.recordId ? 1 : 501,
        });
        if (query.recordId && !records.length) throw new NotFoundException('错题不存在或已失去访问权限');
        if (records.length > 500) throw new BadRequestException('单次最多导出 500 道错题，请按课程缩小范围');
        const rows = await service.collectionDetails(current, courses, records, true);
        return {
          items: rows.map(({ id, courseTitle, question, review }) => ({
            id,
            courseTitle,
            question: question ? { stem: question.stem, knowledgePoints: question.knowledgePoints } : null,
            review: review
              ? {
                  stem: review.stem,
                  knowledgePoints: review.knowledgePoints,
                  studentAnswer: review.studentAnswer,
                  correctAnswer: review.correctAnswer,
                  explanation: review.explanation,
                }
              : null,
          })),
        };
      },
      practicePageTransaction,
    );
  }

  async favorite(actor: Actor, id: string, favorite: boolean) {
    return this.scoped(actor, 'collection:' + actor.id, (s, a) => s.favoriteInside(a, id, favorite));
  }

  private async favoriteInside(actor: Actor, id: string, favorite: boolean) {
    this.context.require(actor, 'learning.use');
    const q = await this.context.db.question.findFirst({
      where: { id, organizationId: actor.organizationId, practiceEnabled: true, active: true },
    });
    if (!q) throw new NotFoundException('开放练习题目不存在');
    await this.context.scoped(actor, q.courseId);
    if (favorite)
      return this.context.db.questionFavorite.upsert({
        where: { userId_questionId: { userId: actor.id, questionId: id } },
        create: { userId: actor.id, courseId: q.courseId, questionId: id },
        update: {},
      });
    await this.context.db.questionFavorite.deleteMany({ where: { userId: actor.id, questionId: id } });
    return { favorite: false };
  }

  async masterMistake(actor: Actor, id: string, mastered: boolean) {
    return this.scoped(actor, 'collection:' + actor.id, (s, a) => s.masterInside(a, id, mastered));
  }

  private async masterInside(actor: Actor, id: string, mastered: boolean) {
    this.context.require(actor, 'learning.use');
    const mistake = await this.context.db.mistakeRecord.findFirst({ where: { id, userId: actor.id } });
    if (!mistake) throw new NotFoundException('错题记录不存在');
    await this.context.scoped(actor, mistake.courseId);
    return this.context.db.mistakeRecord.update({ where: { id }, data: { mastered } });
  }

  mobileCollection(
    actor: Actor,
    kind: 'mistakes' | 'favorites',
    query: {
      page: number;
      pageSize: number;
      courseId?: string;
      mastered?: 'true' | 'false';
    },
  ) {
    return this.scoped(actor, 'collection:' + actor.id, async (s, a) => {
      const courses = await s.context.auth.courseIds(a);
      if (query.courseId) await s.context.scoped(a, query.courseId);
      const where = { userId: a.id, courseId: query.courseId ?? { in: courses } };
      const window = { skip: (query.page - 1) * query.pageSize, take: query.pageSize };
      const filter = { ...where, ...(query.mastered ? { mastered: query.mastered === 'true' } : {}) };
      const rows =
        kind === 'mistakes'
          ? await s.context.db.mistakeRecord.findMany({
              where: filter,
              orderBy: [{ lastAnsweredAt: 'desc' }, { id: 'desc' }],
              ...window,
            })
          : await s.context.db.questionFavorite.findMany({
              where,
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              ...window,
            });
      const total =
        kind === 'mistakes'
          ? await s.context.db.mistakeRecord.count({ where: filter })
          : await s.context.db.questionFavorite.count({ where });
      const questions = await s.context.db.question.findMany({
        where: {
          id: { in: rows.map((r) => r.questionId) },
          organizationId: a.organizationId,
          courseId: { in: courses },
          active: true,
          practiceEnabled: true,
        },
        include: questionInclude,
      });
      const favorites = await s.context.db.questionFavorite.findMany({
        where: { userId: a.id, questionId: { in: rows.map((r) => r.questionId) } },
        select: { questionId: true, id: true },
      });
      return {
        items: rows.map((r) => {
          const q = questions.find((q) => q.id === r.questionId && q.courseId === r.courseId);
          return {
            id: r.id,
            courseId: r.courseId,
            questionId: r.questionId,
            available: Boolean(q),
            favorite: favorites.some((f) => f.questionId === r.questionId),
            mastered: 'mastered' in r ? r.mastered : null,
            token: 'mastered' in r ? s.collectionToken(r) : null,
            favoriteId: favorites.find((f) => f.questionId === r.questionId)?.id ?? null,
            wrongCount: 'wrongCount' in r ? r.wrongCount : null,
            question: q ? publicQuestion(content(q.versions[0])) : null,
          };
        }),
        total,
        page: query.page,
        pageSize: query.pageSize,
      };
    });
  }

  private collectionToken(row: { id: string; mastered: boolean; wrongCount: number; lastAnsweredAt: Date }) {
    return createHash('sha256')
      .update(JSON.stringify([row.id, row.mastered, row.wrongCount, row.lastAnsweredAt.toISOString()]))
      .digest('hex');
  }

  mobileMaster(actor: Actor, id: string, mastered: boolean, expected: string) {
    return this.scoped(actor, 'collection:' + actor.id, async (s, a) => {
      const row = await s.context.db.mistakeRecord.findFirst({ where: { id, userId: a.id } });
      if (!row) throw new NotFoundException('错题记录不存在');
      await s.context.scoped(a, row.courseId);
      if (s.collectionToken(row) !== expected) throw new ConflictException('错题状态已变化，请刷新后确认');
      const result = await s.context.db.mistakeRecord.updateMany({
        where: {
          id,
          userId: a.id,
          mastered: row.mastered,
          wrongCount: row.wrongCount,
          lastAnsweredAt: row.lastAnsweredAt,
        },
        data: { mastered },
      });
      if (result.count !== 1) throw new ConflictException('作答记录已变化，请刷新后确认');
      return { mastered };
    });
  }

  mobileFavorite(actor: Actor, id: string, favorite: boolean, expected: string | null) {
    return this.scoped(actor, 'collection:' + actor.id, async (s, a) => {
      const row = await s.context.db.questionFavorite.findUnique({
        where: { userId_questionId: { userId: a.id, questionId: id } },
      });
      if ((row?.id ?? null) !== expected) throw new ConflictException('收藏记录已变化，请刷新后确认');
      if (!favorite && row) {
        await s.context.scoped(a, row.courseId);
        await s.context.db.questionFavorite.deleteMany({ where: { id: row.id, userId: a.id } });
      } else {
        await s.favoriteInside(a, id, favorite);
      }
      return { favorite };
    });
  }
}
