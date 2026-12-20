import { Module, Controller, Get, UseGuards } from '@nestjs/common';
import { PrismaService } from './common/prisma.service';
import { AuthService } from './auth/auth.service';
import { Actor, AuthGuard, CurrentActor } from './auth/auth.guard';
import { LoginService } from './auth/login.service';
import { MobileLessonsController } from './mobile/mobile-lessons.controller';
import { MobileInboxController } from './mobile/mobile-inbox.controller';
import { MobileExamsController } from './mobile/mobile-exams.controller';
import { MobileAssignmentsController } from './mobile/mobile-assignments.controller';
import { MobileAuthController } from './mobile/mobile-auth.controller';
import { AuthController } from './auth/auth.controller';
import { AuditService } from './common/audit.service';
import { JobsService } from './common/jobs.service';
import { CoursesController } from './courses/courses.controller';
import { AdminController } from './admin/admin.controller';
import { AdminAuditService } from './admin/audit.service';
import { AdminJobsService } from './admin/jobs.service';
import { AnalyticsController } from './analytics/analytics.controller';
import { StudentOverviewService } from './analytics/student-overview.service';
import { AssessmentController } from './assessment/assessment.controller';
import { assessmentProviders } from './assessment/assessment.providers';
import {
  CommunicationController,
  NotificationController,
  AttachmentsController,
} from './communication/communication.controller';
import { CommunicationService } from './communication/communication.service';
import { CommunicationGateway } from './communication/communication.gateway';
import { LocalPrivateStorage } from './communication/storage';
import { UploadSafetyService } from './communication/upload-safety.service';
import { UploadAdmissionInterceptor } from './communication/upload-admission.interceptor';
import { PlannerController } from './planner/planner.controller';
import { LearningActionsController } from './planner/actions.controller';
import { LearningActionsService } from './planner/actions.service';
import { NotesService } from './notes/notes.service';
import { FocusController } from './focus/focus.controller';
import { WeeklyReportController } from './analytics/weekly-report.controller';
import { MobileAnnouncementsController } from './mobile/mobile-announcements.controller';
import { MobileAlgorithmLearningController } from './mobile/mobile-algorithm-learning.controller';
import { MobileAdminControlsController } from './mobile/mobile-admin-controls.controller';
import { MobilePersonalLearningController } from './mobile/mobile-personal-learning.controller';
import { MobileSchoolDirectoryController } from './mobile/mobile-school-directory.controller';
import { MobileAndroidStudioController } from './mobile/mobile-android-studio.controller';
import {MobilePushGateway} from './mobile/mobile-push.gateway';
import {MobilePushService} from './mobile/mobile-push.service';
import {MobilePushController} from './mobile/mobile-push.controller';
import { MobileAndroidStudioService } from './mobile/mobile-android-studio.service';
import { MobileProgrammingPreviewController } from './mobile/mobile-programming-preview.controller';
import { MobileProgrammingController } from './mobile/mobile-programming.controller';
import { MobileTeachingController } from './mobile/mobile-teaching.controller';
import { MobileAnalyticsController } from './mobile/mobile-analytics.controller';
import { MobileAiAuthoringController } from './mobile/mobile-ai-authoring.controller';
import { MobileAiStudyController } from './mobile/mobile-ai-study.controller';
import { MobileMessagesController } from './mobile/mobile-messages.controller';
import { MobileOrganizationController } from './mobile/mobile-organization.controller';
import { MobileStaffController, MobileStaffGuard } from './mobile/mobile-staff.controller';
import { MobileAccountsController } from './mobile/mobile-accounts.controller';
import { MobileAccountsService } from './mobile/mobile-accounts.service';
import { MobileAcademicsController } from './mobile/mobile-academics.controller';
import { MobileAlgorithmsController } from './mobile/mobile-algorithms.controller';
import { MobileDiscussionsController } from './mobile/mobile-discussions.controller';
import { MobileCollectionsController } from './mobile/mobile-collections.controller';
import { MobilePracticeController } from './mobile/mobile-practice.controller';
import { MobileNotesController } from './mobile/mobile-notes.controller';
import { NotesController } from './notes/notes.controller';
import { AiStudyController } from './ai-study/ai-study.controller';
import { AiStudyService } from './ai-study/ai-study.service';
import { AiConfiguration } from './ai-study/ai.config';
import { AiGateway } from './ai-study/ai.gateway';
import { AiAuthoringController } from './ai-authoring/ai-authoring.controller';
import { AiAuthoringService } from './ai-authoring/ai-authoring.service';
import { AiAuthoringGateway } from './ai-authoring/ai-authoring.gateway';
import { AlgorithmsController } from './algorithms/algorithms.controller';
import { AlgorithmsService } from './algorithms/algorithms.service';
import { AlgorithmTrainingPlansController } from './algorithms/training-plan.controller';
import { AlgorithmTrainingPlansService } from './algorithms/training-plan.service';
import { AlgorithmAiGateway } from './algorithms/algorithm-ai.gateway';
import { JudgeGateway } from './algorithms/judge.gateway';
import { AccountController, AdminAccountController } from './accounts/accounts.controller';
import { AccountsService } from './accounts/accounts.service';
import { AcademicsController } from './academics/academics.controller';
import { AcademicsService } from './academics/academics.service';
import { AcademicGoalsController } from './academics/goals.controller';
import { AcademicGoalsService } from './academics/goals.service';
import { AcademicRecordExportController } from './academics/records-export.controller';
import { AcademicRecordExportService } from './academics/records-export.service';
import { ProgrammingController } from './programming/programming.controller';
import { CreativeController } from './programming/creative.controller';
import { AlgorithmForumController } from './algorithm-forum/algorithm-forum.controller';
import { AlgorithmForumService } from './algorithm-forum/algorithm-forum.service';
import { AndroidAgentController } from './programming/android-agent.controller';
import { AndroidAgentService } from './programming/android-agent.service';
import { ProgrammingService } from './programming/programming.service';
import { ProgrammingGateway } from './programming/programming.gateway';
import { ProgrammingPreviewService } from './programming/programming-preview.service';
import { LiveController } from './live/live.controller';
import { LiveService } from './live/live.service';
import { LiveMedia } from './live/live.media';
import { LiveProxy } from './live/live.proxy';
import { LiveConnections } from './live/live.connections';
@Controller('health')
class HealthController {
  constructor(private db: PrismaService) {}
  @Get() async health() {
    await this.db.$queryRaw`SELECT 1`;
    return { status: 'ok', service: 'zhixue-lms', time: new Date().toISOString() };
  }
}
@Controller('platform')
class PlatformController {
  constructor(private db: PrismaService) {}
  @Get() async platform() {
    const org = await this.db.organization.findFirst({
      where: {
        active: true,
        kind: 'INSTITUTION',
        ...(process.env.PUBLIC_ORGANIZATION_ID ? { id: process.env.PUBLIC_ORGANIZATION_ID } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });
    if (!org) return { name: '知学', logoUrl: null };
    const settings = await this.db.systemSetting.findMany({
      where: { organizationId: org.id, key: { in: ['platformName', 'logoUrl'] } },
    });
    return {
      name: settings.find((s) => s.key === 'platformName')?.value || org.name,
      logoUrl: settings.find((s) => s.key === 'logoUrl')?.value || null,
    };
  }
}
@UseGuards(AuthGuard)
@Controller('catalog')
class CatalogController {
  constructor(private db: PrismaService) {}
  @Get() async catalog(@CurrentActor() actor: Actor) {
    const configured = await this.db.systemSetting.findUnique({
      where: { organizationId_key: { organizationId: actor.organizationId, key: 'dataDictionary' } },
    });
    if (configured) return configured.value;
    const [courses, classes] = await Promise.all([
      this.db.course.findMany({
        where: { organizationId: actor.organizationId },
        distinct: ['category'],
        select: { category: true },
        orderBy: { category: 'asc' },
        take: 100,
      }),
      this.db.class.findMany({
        where: { organizationId: actor.organizationId },
        distinct: ['grade'],
        select: { grade: true },
        orderBy: { grade: 'asc' },
        take: 100,
      }),
    ]);
    return { courseCategories: courses.map((c) => c.category), grades: classes.map((c) => c.grade) };
  }
}
@Module({
  controllers: [
    HealthController,
    PlatformController,
    CatalogController,
    AuthController,
    MobileAuthController,
    MobileAssignmentsController,
    MobileExamsController,
    MobileInboxController,
    MobileLessonsController,
    CoursesController,
    LiveController,
    AdminController,
    AnalyticsController,
    AssessmentController,
    CommunicationController,
    NotificationController,
    AttachmentsController,
    PlannerController,
    LearningActionsController,
    NotesController,
    FocusController,
    WeeklyReportController,
    MobileNotesController,
    MobilePracticeController,
    MobileCollectionsController,
    MobileAnnouncementsController,
    MobileDiscussionsController,
    MobileAlgorithmsController,
    MobileAlgorithmLearningController,
    MobileMessagesController,
    MobileAiStudyController,
    MobileAdminControlsController,
    MobilePersonalLearningController,
    MobileProgrammingController,
    MobileSchoolDirectoryController,
    MobileAndroidStudioController,MobilePushController,
    MobileProgrammingPreviewController,
    MobileTeachingController,
    MobileAnalyticsController,
    MobileAiAuthoringController,
    MobileOrganizationController,
    MobileStaffController,
    MobileAccountsController,
    MobileAcademicsController,
    AiStudyController,
    AiAuthoringController,
    AlgorithmsController,
    AlgorithmTrainingPlansController,
    AccountController,
    AdminAccountController,
    AcademicsController,
    AcademicGoalsController,
    AcademicRecordExportController,
    ProgrammingController,
    AndroidAgentController,
    CreativeController,
    AlgorithmForumController,
  ],
  providers: [
    MobileAndroidStudioService,MobilePushService,MobilePushGateway,
    MobileStaffGuard,
    MobileAccountsService,
    AdminController,
    CoursesController,
    NotesService,
    PrismaService,
    AuthService,
    LoginService,
    AuthGuard,
    LiveService,
    LiveMedia,
    LiveProxy,
    LiveConnections,
    LearningActionsService,
    StudentOverviewService,
    AuditService,
    AdminAuditService,
    AdminJobsService,
    JobsService,
    ...assessmentProviders,
    CommunicationService,
    CommunicationGateway,
    LocalPrivateStorage,
    UploadSafetyService,
    UploadAdmissionInterceptor,
    AiConfiguration,
    AiGateway,
    AiStudyService,
    AiAuthoringService,
    AiAuthoringGateway,
    AlgorithmsService,
    AlgorithmTrainingPlansService,
    AlgorithmAiGateway,
    JudgeGateway,
    AccountsService,
    AcademicsService,
    AcademicGoalsService,
    AcademicRecordExportService,
    ProgrammingService,
    AndroidAgentService,
    ProgrammingGateway,
    ProgrammingPreviewService,
    AlgorithmForumService,
  ],
})
export class AppModule {}
