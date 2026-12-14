import sqlite3
from pathlib import Path

def migrate_db():
    db_path = Path("dev.db")
    if not db_path.exists():
        print("dev.db does not exist yet; will be created on first query.")
        return

    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()

    print("Checking and migrating SQLite database dev.db...")

    # 1. Migrate Feedback table
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='Feedback'")
    table_exists = cursor.fetchone()

    if table_exists:
        cursor.execute("PRAGMA table_info(Feedback)")
        columns = [row[1] for row in cursor.fetchall()]
        print(f"Existing Feedback columns: {columns}")

        # Add missing columns
        new_cols = [
            ("imageReference", "TEXT DEFAULT ''"),
            ("predictedClass", "TEXT DEFAULT 'Others'"),
            ("predictedConfidence", "REAL DEFAULT 0.0"),
            ("reasoning", "TEXT"),
            ("userSelectedClass", "TEXT"),
            ("userComment", "TEXT"),
            ("modelVersion", "TEXT DEFAULT 'waste-model-v1'"),
            ("inferenceMode", "TEXT DEFAULT 'yolo'"),
            ("isHardExample", "INTEGER DEFAULT 0"),
            ("reviewStatus", "TEXT DEFAULT 'pending'"),
            ("verifiedClass", "TEXT"),
            ("reviewedBy", "TEXT"),
            ("reviewedAt", "DATETIME"),
            ("trainingStatus", "TEXT DEFAULT 'not_used'"),
            ("createdAt", "DATETIME"),
            ("updatedAt", "DATETIME"),
        ]

        for col_name, col_type in new_cols:
            if col_name not in columns:
                try:
                    cursor.execute(f"ALTER TABLE Feedback ADD COLUMN {col_name} {col_type}")
                    print(f"Added column {col_name} to Feedback table.")
                except Exception as e:
                    print(f"Note on {col_name}: {e}")

        # Update createdAt / updatedAt with timestamp if null
        cursor.execute("UPDATE Feedback SET createdAt = CURRENT_TIMESTAMP WHERE createdAt IS NULL")
        cursor.execute("UPDATE Feedback SET updatedAt = CURRENT_TIMESTAMP WHERE updatedAt IS NULL")

        # If old columns exist (image, predictedLabel, correctLabel), populate new fields
        if "image" in columns and "imageReference" in columns:
            cursor.execute("UPDATE Feedback SET imageReference = image WHERE imageReference = '' OR imageReference IS NULL")
        if "predictedLabel" in columns and "predictedClass" in columns:
            cursor.execute("UPDATE Feedback SET predictedClass = predictedLabel WHERE predictedClass = 'Others' OR predictedClass IS NULL")
        if "correctLabel" in columns and "userSelectedClass" in columns:
            cursor.execute("UPDATE Feedback SET userSelectedClass = correctLabel WHERE userSelectedClass IS NULL")
    else:
        cursor.execute("""
            CREATE TABLE Feedback (
                id TEXT PRIMARY KEY,
                imageReference TEXT NOT NULL,
                predictedClass TEXT NOT NULL,
                predictedConfidence REAL NOT NULL,
                reasoning TEXT,
                userSelectedClass TEXT,
                userFeedback TEXT NOT NULL DEFAULT 'incorrect',
                userComment TEXT,
                modelVersion TEXT NOT NULL DEFAULT 'waste-model-v1',
                inferenceMode TEXT NOT NULL DEFAULT 'yolo',
                isHardExample INTEGER NOT NULL DEFAULT 0,
                reviewStatus TEXT NOT NULL DEFAULT 'pending',
                verifiedClass TEXT,
                reviewedBy TEXT,
                reviewedAt DATETIME,
                trainingStatus TEXT NOT NULL DEFAULT 'not_used',
                createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """)
        print("Created new Feedback table.")

    # 2. Migrate ModelVersion table
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='ModelVersion'")
    if not cursor.fetchone():
        cursor.execute("""
            CREATE TABLE ModelVersion (
                id TEXT PRIMARY KEY,
                versionName TEXT UNIQUE NOT NULL,
                modelPath TEXT NOT NULL,
                isProduction INTEGER NOT NULL DEFAULT 0,
                trainingDate DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                datasetVersion TEXT NOT NULL DEFAULT 'v1.0',
                numberOfImages INTEGER NOT NULL DEFAULT 0,
                approvedFeedbackCount INTEGER NOT NULL DEFAULT 0,
                epochs INTEGER NOT NULL DEFAULT 50,
                precision REAL NOT NULL DEFAULT 0.0,
                recall REAL NOT NULL DEFAULT 0.0,
                f1Score REAL NOT NULL DEFAULT 0.0,
                map50 REAL NOT NULL DEFAULT 0.0,
                map50_95 REAL NOT NULL DEFAULT 0.0,
                evaluationMetrics TEXT,
                status TEXT NOT NULL DEFAULT 'candidate',
                deployedAt DATETIME,
                createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updatedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """)
        print("Created ModelVersion table.")

    # Insert default production model record if not exists
    cursor.execute("SELECT id FROM ModelVersion WHERE versionName='waste-model-v1'")
    if not cursor.fetchone():
        cursor.execute("""
            INSERT INTO ModelVersion (
                id, versionName, modelPath, isProduction, datasetVersion,
                numberOfImages, epochs, precision, recall, f1Score, map50, status, deployedAt
            ) VALUES (
                'v1-prod-uuid', 'waste-model-v1', 'models/waste-model-v1/best.pt', 1, 'v1.0',
                12400, 50, 0.884, 0.862, 0.873, 0.895, 'production', CURRENT_TIMESTAMP
            )
        """)
        print("Registered initial production model: waste-model-v1")

    conn.commit()
    conn.close()
    print("Database migration completed successfully!")

if __name__ == "__main__":
    migrate_db()
