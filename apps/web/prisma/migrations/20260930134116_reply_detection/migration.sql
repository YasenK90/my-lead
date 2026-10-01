-- AlterEnum
ALTER TYPE "EmailStatus" ADD VALUE 'RECEIVED';

-- AlterTable
ALTER TABLE "EmailMessage" ADD COLUMN     "classification" TEXT,
ADD COLUMN     "fromAddress" TEXT,
ADD COLUMN     "toAddress" TEXT;
