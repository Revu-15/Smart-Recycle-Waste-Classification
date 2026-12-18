import { PrismaLibSql } from "@prisma/adapter-libsql";
import { PrismaClient } from "@/generated/prisma/client";

const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const defaultDbUrl = isServerless ? "file:/tmp/dev.db" : "file:./dev.db";
const rawDatabaseUrl = process.env.DATABASE_URL?.trim();
const effectiveDatabaseUrl =
  isServerless && (!rawDatabaseUrl || rawDatabaseUrl === "file:./dev.db")
    ? "file:/tmp/dev.db"
    : rawDatabaseUrl || defaultDbUrl;

const authToken = process.env.DATABASE_AUTH_TOKEN || process.env.TURSO_AUTH_TOKEN;
const url =
  effectiveDatabaseUrl.startsWith("libsql:") ||
  effectiveDatabaseUrl.startsWith("https:") ||
  effectiveDatabaseUrl.startsWith("http:") ||
  effectiveDatabaseUrl.startsWith("file:")
    ? effectiveDatabaseUrl
    : `file:${effectiveDatabaseUrl}`;

const adapter = new PrismaLibSql({
  url,
  ...(authToken ? { authToken } : {}),
});

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  __smartRecycleDbInit?: Promise<void>;
};

export const prisma = globalForPrisma.prisma ?? new PrismaClient({ adapter });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

/** Ensure SQLite tables exist on ephemeral /tmp or fresh local databases. */
export async function ensureDatabaseTables(): Promise<void> {
  if (globalForPrisma.__smartRecycleDbInit) {
    return globalForPrisma.__smartRecycleDbInit;
  }

  globalForPrisma.__smartRecycleDbInit = (async () => {
    try {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "User" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "name" TEXT NOT NULL,
          "email" TEXT NOT NULL UNIQUE,
          "password" TEXT NOT NULL,
          "accountType" TEXT NOT NULL DEFAULT 'Household Recycler',
          "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "PredictionLog" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "image" TEXT NOT NULL,
          "predictedLabel" TEXT NOT NULL,
          "confidence" REAL NOT NULL,
          "material" TEXT NOT NULL,
          "recyclable" BOOLEAN NOT NULL,
          "contamination" TEXT NOT NULL,
          "cleaning" TEXT NOT NULL,
          "recommendation" TEXT NOT NULL,
          "explanation" TEXT NOT NULL,
          "alternatives" TEXT NOT NULL,
          "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "Feedback" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "imageReference" TEXT NOT NULL,
          "predictedClass" TEXT NOT NULL,
          "predictedConfidence" REAL NOT NULL,
          "reasoning" TEXT,
          "userSelectedClass" TEXT,
          "userFeedback" TEXT NOT NULL DEFAULT 'incorrect',
          "userComment" TEXT,
          "modelVersion" TEXT NOT NULL DEFAULT 'waste-model-v1',
          "inferenceMode" TEXT NOT NULL DEFAULT 'yolo',
          "isHardExample" BOOLEAN NOT NULL DEFAULT false,
          "reviewStatus" TEXT NOT NULL DEFAULT 'pending',
          "verifiedClass" TEXT,
          "reviewedBy" TEXT,
          "reviewedAt" DATETIME,
          "trainingStatus" TEXT NOT NULL DEFAULT 'not_used',
          "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "ModelVersion" (
          "id" TEXT NOT NULL PRIMARY KEY,
          "versionName" TEXT NOT NULL UNIQUE,
          "modelPath" TEXT NOT NULL,
          "isProduction" BOOLEAN NOT NULL DEFAULT false,
          "trainingDate" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "datasetVersion" TEXT NOT NULL DEFAULT 'v1.0',
          "numberOfImages" INTEGER NOT NULL DEFAULT 0,
          "approvedFeedbackCount" INTEGER NOT NULL DEFAULT 0,
          "epochs" INTEGER NOT NULL DEFAULT 50,
          "precision" REAL NOT NULL DEFAULT 0.0,
          "recall" REAL NOT NULL DEFAULT 0.0,
          "f1Score" REAL NOT NULL DEFAULT 0.0,
          "map50" REAL NOT NULL DEFAULT 0.0,
          "map50_95" REAL NOT NULL DEFAULT 0.0,
          "evaluationMetrics" TEXT,
          "status" TEXT NOT NULL DEFAULT 'candidate',
          "deployedAt" DATETIME,
          "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
      `);

      const existingCount = await prisma.modelVersion.count();
      if (existingCount === 0) {
        await prisma.modelVersion.create({
          data: {
            versionName: "waste-model-v1",
            modelPath: "models/smartrecycle_yolo_9class_50epoch_best.onnx",
            isProduction: true,
            datasetVersion: "v1.0-9class",
            numberOfImages: 8538,
            approvedFeedbackCount: 0,
            epochs: 50,
            precision: 0.949,
            recall: 0.949,
            f1Score: 0.949,
            map50: 0.949,
            map50_95: 0.895,
            status: "production",
            deployedAt: new Date(),
          },
        });
      }
    } catch (err) {
      console.warn("[prisma] Database auto-initialization note:", err);
    }
  })();

  return globalForPrisma.__smartRecycleDbInit;
}
