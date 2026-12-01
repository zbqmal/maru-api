-- Allow deleting a user who created group questions: keep the questions and
-- clear the creator reference instead of blocking the delete.

-- DropForeignKey
ALTER TABLE "group_questions" DROP CONSTRAINT "group_questions_created_by_user_id_fkey";

-- AlterTable
ALTER TABLE "group_questions" ALTER COLUMN "created_by_user_id" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "group_questions" ADD CONSTRAINT "group_questions_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
