
import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import dotenv from "dotenv";
import multer from "multer";
import cookieParser from "cookie-parser";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import Database from "better-sqlite3";
import { PDFParse } from "pdf-parse";
import { randomUUID } from "crypto";
import path from "path";
import fs from "fs/promises";
import { mkdirSync } from "fs";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 5000);

const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434";
const CHAT_MODEL = process.env.CHAT_MODEL || "qwen2.5:3b";
const EMBEDDING_MODEL = process.env.EMBEDDING_MODEL || "nomic-embed-text";
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error(
    "Set JWT_SECRET in backend/.env to a random secret of at least 32 characters."
  );
}

// ---------------- DIRECTORIES AND DATABASE ----------------

const dataDirectory = path.join(__dirname, "../data");
const uploadDirectory = path.join(dataDirectory, "uploads");

// Create folders synchronously before opening the database.
mkdirSync(uploadDirectory, { recursive: true });

const db = new Database(path.join(dataDirectory, "documents.db"));

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    filename TEXT NOT NULL,
    stored_path TEXT NOT NULL,
    pages INTEGER NOT NULL,
    total_chunks INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, filename),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS chunks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id TEXT NOT NULL,
    page INTEGER NOT NULL,
    text TEXT NOT NULL,
    embedding TEXT NOT NULL,
    FOREIGN KEY(document_id) REFERENCES documents(id) ON DELETE CASCADE
  );
`);

// ---------------- MIDDLEWARE ----------------

app.use(
  cors({
    origin: [
      "http://localhost:3000",
      "http://localhost:3001",
      "http://127.0.0.1:3000",
      "http://127.0.0.1:3001",
    ],
    credentials: true,
  })
);

app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// ---------------- TYPES ----------------

type AuthRequest = Request & {
  userId: number;
};

type EmbedResponse = {
  embeddings?: number[][];
  error?: string;
};

type ChatResponse = {
  message?: {
    content?: string;
  };
  error?: string;
};

// ---------------- AUTHENTICATION HELPERS ----------------

function setSessionCookie(res: Response, userId: number) {
  const token = jwt.sign({ userId }, JWT_SECRET!, {
    expiresIn: "7d",
  });

  res.cookie("session", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: "/",
  });
}

function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const token = req.cookies?.session;

  if (!token) {
    return res.status(401).json({
      error: "Please log in to continue.",
    });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET!) as {
      userId: number;
    };

    (req as AuthRequest).userId = payload.userId;

    return next();
  } catch {
    return res.status(401).json({
      error: "Your session has expired. Please log in again.",
    });
  }
}

// ---------------- PDF PROCESSING ----------------

function splitIntoChunks(text: string, page: number) {
  const chunkSize = 1000;
  const overlap = 150;

  const cleanText = text.replace(/\s+/g, " ").trim();

  const chunks: { page: number; text: string }[] = [];

  let start = 0;

  while (start < cleanText.length) {
    let end = Math.min(start + chunkSize, cleanText.length);

    if (end < cleanText.length) {
      const lastSpace = cleanText.lastIndexOf(" ", end);

      if (lastSpace > start + chunkSize * 0.6) {
        end = lastSpace;
      }
    }

    const value = cleanText.slice(start, end).trim();

    if (value) {
      chunks.push({
        page,
        text: value,
      });
    }

    if (end >= cleanText.length) {
      break;
    }

    start = end - overlap;
  }

  return chunks;
}

// ---------------- OLLAMA EMBEDDINGS ----------------

async function createEmbeddings(
  texts: string[]
): Promise<number[][]> {
  const response = await fetch(`${OLLAMA_URL}/api/embed`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: EMBEDDING_MODEL,
      input: texts,
    }),
  });

  const data = (await response.json()) as EmbedResponse;

  if (
    !response.ok ||
    !data.embeddings ||
    data.embeddings.length !== texts.length
  ) {
    throw new Error(
      data.error || "Could not generate embeddings. Check Ollama."
    );
  }

  return data.embeddings;
}

// ---------------- SEMANTIC SIMILARITY ----------------

function cosineSimilarity(a: number[], b: number[]) {
  if (!a.length || a.length !== b.length) {
    return 0;
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  const denominator = Math.sqrt(normA) * Math.sqrt(normB);

  return denominator === 0 ? 0 : dot / denominator;
}

async function removeStoredFile(filePath: string) {
  await fs.unlink(filePath).catch(() => undefined);
}

// ---------------- HOME AND HEALTH ----------------

app.get("/", (_req, res) => {
  res.send("Chat With Your Documents backend is running!");
});

app.get("/api/health", async (_req, res) => {
  try {
    const response = await fetch(`${OLLAMA_URL}/api/tags`);

    if (!response.ok) {
      throw new Error("Ollama is not responding.");
    }

    return res.json({
      status: "OK",
      database: "connected",
      ollama: "connected",
      chatModel: CHAT_MODEL,
      embeddingModel: EMBEDDING_MODEL,
    });
  } catch {
    return res.status(503).json({
      status: "ERROR",
      error: "Backend is running, but Ollama could not be reached.",
    });
  }
});

// ---------------- SIGNUP ----------------

app.post("/api/auth/signup", async (req, res) => {
  try {
    const email = String(req.body.email || "")
      .trim()
      .toLowerCase();

    const password = String(req.body.password || "");

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        error: "Enter a valid email address.",
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        error: "Password must contain at least 8 characters.",
      });
    }

    const existing = db
      .prepare("SELECT id FROM users WHERE email = ?")
      .get(email);

    if (existing) {
      return res.status(409).json({
        error: "An account with this email already exists.",
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const result = db
      .prepare(
        "INSERT INTO users (email, password_hash) VALUES (?, ?)"
      )
      .run(email, passwordHash);

    const userId = Number(result.lastInsertRowid);

    setSessionCookie(res, userId);

    return res.status(201).json({
      message: "Account created successfully.",
      user: {
        id: userId,
        email,
      },
    });
  } catch (error) {
    console.error("Signup error:", error);

    return res.status(500).json({
      error: "Could not create your account.",
    });
  }
});

// ---------------- LOGIN ----------------

app.post("/api/auth/login", async (req, res) => {
  try {
    const email = String(req.body.email || "")
      .trim()
      .toLowerCase();

    const password = String(req.body.password || "");

    const user = db
      .prepare(
        "SELECT id, email, password_hash FROM users WHERE email = ?"
      )
      .get(email) as
      | {
          id: number;
          email: string;
          password_hash: string;
        }
      | undefined;

    if (
      !user ||
      !(await bcrypt.compare(password, user.password_hash))
    ) {
      return res.status(401).json({
        error: "Incorrect email or password.",
      });
    }

    setSessionCookie(res, user.id);

    return res.json({
      message: "Logged in successfully.",
      user: {
        id: user.id,
        email: user.email,
      },
    });
  } catch (error) {
    console.error("Login error:", error);

    return res.status(500).json({
      error: "Could not log in.",
    });
  }
});

// ---------------- CURRENT USER ----------------

app.get("/api/auth/me", requireAuth, (req, res) => {
  const userId = (req as AuthRequest).userId;

  const user = db
    .prepare("SELECT id, email FROM users WHERE id = ?")
    .get(userId);

  if (!user) {
    return res.status(401).json({
      error: "Account not found.",
    });
  }

  return res.json({ user });
});

// ---------------- LOGOUT ----------------

app.post("/api/auth/logout", (_req, res) => {
  res.clearCookie("session", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });

  return res.json({
    message: "Logged out successfully.",
  });
});

// ---------------- LIST USER DOCUMENTS ----------------

app.get("/api/documents", requireAuth, (req, res) => {
  const userId = (req as AuthRequest).userId;

  const documents = db
    .prepare(`
      SELECT
        id,
        filename,
        pages,
        total_chunks AS totalChunks,
        created_at AS createdAt
      FROM documents
      WHERE user_id = ?
      ORDER BY created_at DESC
    `)
    .all(userId);

  return res.json({ documents });
});

// ---------------- UPLOAD PDF ----------------

app.post(
  "/api/upload",
  requireAuth,
  upload.single("file"),
  async (req, res) => {
    const userId = (req as AuthRequest).userId;
    const file = req.file;

    if (!file) {
      return res.status(400).json({
        error: "Please choose a PDF first.",
      });
    }

    if (
      file.mimetype !== "application/pdf" ||
      !file.originalname.toLowerCase().endsWith(".pdf")
    ) {
      return res.status(400).json({
        error: "Only PDF files are allowed.",
      });
    }

    const safeFilename = path.basename(file.originalname).trim();

    if (!safeFilename || safeFilename.length > 200) {
      return res.status(400).json({
        error: "Invalid filename.",
      });
    }

    const parser = new PDFParse({
      data: file.buffer,
    });

    let newStoredPath = "";

    try {
      const result = await parser.getText();

      const extractedChunks = result.pages.flatMap((page) =>
        splitIntoChunks(page.text, page.num)
      );

      if (!extractedChunks.length) {
        return res.status(422).json({
          error: "No readable text found. Scanned PDFs may require OCR.",
        });
      }

      const embeddings: number[][] = [];

      for (
        let i = 0;
        i < extractedChunks.length;
        i += 32
      ) {
        const batch = extractedChunks.slice(i, i + 32);

        const batchEmbeddings = await createEmbeddings(
          batch.map((chunk) => chunk.text)
        );

        embeddings.push(...batchEmbeddings);
      }

      const documentId = randomUUID();

      newStoredPath = path.join(
        uploadDirectory,
        `${documentId}.pdf`
      );

      await fs.writeFile(newStoredPath, file.buffer);

      const previous = db
        .prepare(`
          SELECT id, stored_path
          FROM documents
          WHERE user_id = ? AND filename = ?
        `)
        .get(userId, safeFilename) as
        | { id: string; stored_path: string }
        | undefined;

      const saveDocument = db.transaction(() => {
        if (previous) {
          db.prepare(
            "DELETE FROM documents WHERE id = ? AND user_id = ?"
          ).run(previous.id, userId);
        }

        db.prepare(`
          INSERT INTO documents (
            id,
            user_id,
            filename,
            stored_path,
            pages,
            total_chunks
          )
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(
          documentId,
          userId,
          safeFilename,
          newStoredPath,
          result.total,
          extractedChunks.length
        );

        const insertChunk = db.prepare(`
          INSERT INTO chunks (
            document_id,
            page,
            text,
            embedding
          )
          VALUES (?, ?, ?, ?)
        `);

        extractedChunks.forEach((chunk, index) => {
          insertChunk.run(
            documentId,
            chunk.page,
            chunk.text,
            JSON.stringify(embeddings[index])
          );
        });
      });

      saveDocument();

      if (previous) {
        await removeStoredFile(previous.stored_path);
      }

      return res.json({
        message: "PDF uploaded and indexed successfully.",
        filename: safeFilename,
        documentId,
        pages: result.total,
        totalChunks: extractedChunks.length,
        replacedPreviousVersion: Boolean(previous),
      });
    } catch (error) {
      console.error("Upload error:", error);

      if (newStoredPath) {
        await removeStoredFile(newStoredPath);
      }

      return res.status(500).json({
        error:
          error instanceof Error
            ? error.message
            : "Could not process the PDF.",
      });
    } finally {
      await parser.destroy();
    }
  }
);

// ---------------- DELETE DOCUMENT ----------------

app.delete(
  "/api/documents/:id",
  requireAuth,
  async (req, res) => {
    const userId = (req as AuthRequest).userId;
    const documentId = req.params.id;

    const document = db
      .prepare(`
        SELECT id, stored_path
        FROM documents
        WHERE id = ? AND user_id = ?
      `)
      .get(documentId, userId) as
      | { id: string; stored_path: string }
      | undefined;

    if (!document) {
      return res.status(404).json({
        error: "Document not found.",
      });
    }

    db.prepare(
      "DELETE FROM documents WHERE id = ? AND user_id = ?"
    ).run(documentId, userId);

    await removeStoredFile(document.stored_path);

    return res.json({
      message: "Document and its indexed text were deleted.",
    });
  }
);

// ---------------- CHAT WITH DOCUMENTS ----------------

app.post("/api/chat", requireAuth, async (req, res) => {
  const userId = (req as AuthRequest).userId;

  try {
    const question = String(req.body.question || "").trim();

    if (!question) {
      return res.status(400).json({
        error: "Please enter a question.",
      });
    }

    const ownedChunks = db
      .prepare(`
        SELECT
          d.filename,
          c.page,
          c.text,
          c.embedding
        FROM chunks c
        INNER JOIN documents d ON d.id = c.document_id
        WHERE d.user_id = ?
      `)
      .all(userId) as {
      filename: string;
      page: number;
      text: string;
      embedding: string;
    }[];

    if (!ownedChunks.length) {
      return res.status(400).json({
        error: "Please upload a PDF first.",
      });
    }

    const [questionEmbedding] = await createEmbeddings([
      question,
    ]);

    const ranked = ownedChunks.map((chunk) => {
      const embedding = JSON.parse(chunk.embedding) as number[];

      return {
        filename: chunk.filename,
        page: chunk.page,
        text: chunk.text,
        score: cosineSimilarity(
          questionEmbedding,
          embedding
        ),
      };
    });

    const results = ranked
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .filter((chunk) => chunk.score >= 0.25);

    if (!results.length) {
      return res.json({
        answer:
          "I couldn't find relevant information in your uploaded documents.",
        sources: [],
      });
    }

    const context = results
      .map(
        (chunk, index) =>
          `[Source ${index + 1}: ${chunk.filename}, Page ${chunk.page}]\n${chunk.text}`
      )
      .join("\n\n");

    const prompt = `
You are a document question-answering assistant.

Answer using ONLY the supplied document context.
Do not invent facts or use outside knowledge.
If the answer is not available, clearly say so.
Give a clear and concise answer.
Avoid unnecessary repetition.
Mention relevant page numbers when possible.

DOCUMENT CONTEXT:
${context}

USER QUESTION:
${question}

ANSWER:
`;

    const response = await fetch(
      `${OLLAMA_URL}/api/chat`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: CHAT_MODEL,
          messages: [
            {
              role: "user",
              content: prompt,
            },
          ],
          stream: false,
          options: {
            temperature: 0.2,
          },
        }),
      }
    );

    const aiData = (await response.json()) as ChatResponse;

    if (!response.ok || !aiData.message?.content) {
      throw new Error(
        aiData.error || "Could not generate an answer."
      );
    }

    return res.json({
      answer: aiData.message.content,
      sources: results.map((chunk) => ({
        filename: chunk.filename,
        page: chunk.page,
        text: chunk.text,
      })),
    });
  } catch (error) {
    console.error("Chat error:", error);

    return res.status(500).json({
      error:
        error instanceof Error
          ? error.message
          : "Could not answer the question.",
    });
  }
});

// ---------------- START SERVER ----------------

app.listen(PORT, () => {
  console.log(`Backend running at http://localhost:${PORT}`);
  console.log("SQLite database:", path.join(dataDirectory, "documents.db"));
  console.log("PDF storage:", uploadDirectory);
});
