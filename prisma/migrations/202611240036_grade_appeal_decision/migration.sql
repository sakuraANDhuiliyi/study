ALTER TABLE "GradeAppeal" ADD COLUMN "decision" TEXT
  CHECK ("decision" IS NULL OR ("status" = 'resolved' AND "decision" IN ('approved', 'rejected')));
