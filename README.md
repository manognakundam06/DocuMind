# DocuMind – Chat With Your Documents

An AI-powered document question-answering application that allows users to upload PDF documents and interact with their content using natural language.

DocuMind uses **Retrieval-Augmented Generation (RAG)** to retrieve relevant information from uploaded documents and generate context-aware answers with source references.

## Features

- **User Authentication:** Secure signup, login and logout functionality.
- **PDF Upload:** Upload PDF documents and manage them through a dashboard.
- **AI-Powered Chat:** Ask questions about uploaded documents in natural language.
- **RAG Pipeline:** Retrieves relevant document chunks before generating answers.
- **Source References:** Displays relevant document sources to support generated answers.
- **Document Management:** View and delete uploaded documents.
- **Private Documents:** Documents are associated with individual user accounts.
- **Local AI Integration:** Uses Ollama to run language and embedding models locally.

## Tech Stack

### Frontend
- Next.js
- React
- TypeScript
- Tailwind CSS

### Backend
- Node.js
- Express.js
- TypeScript

### Database and Storage
- SQLite
- Local file storage for uploaded PDFs

### AI and RAG
- Ollama
- Qwen 2.5 (3B) – Language model
- Nomic Embed Text – Embedding model
- PDF parsing and text extraction
- Vector-based retrieval and context generation

## How It Works

DocuMind follows a Retrieval-Augmented Generation workflow.

1. **Upload:** The user uploads a PDF document.
2. **Text Extraction:** Text is extracted from the PDF.
3. **Chunking:** Extracted text is divided into smaller chunks.
4. **Embedding:** Text chunks are converted into vector embeddings.
5. **Storage:** Document information and processed data are stored.
6. **Question:** The user asks a question about the uploaded document.
7. **Retrieval:** Relevant chunks are retrieved based on the question.
8. **Generation:** The retrieved context is provided to the language model.
9. **Response:** The model generates an answer using the retrieved document context, along with source references.

## Project Structure

```text
DocuMind/
│
├── frontend/
│   ├── src/
│   │   └── app/
│   │       ├── page.tsx
│   │       └── layout.tsx
│   ├── public/
│   └── package.json
│
├── backend/
│   ├── src/
│   │   └── server.ts
│   ├── data/
│   │   ├── uploads/
│   │   └── documents.db
│   ├── .env
│   └── package.json
│
└── README.md
```

*Note: This structure highlights the main project files and folders. Additional source files and configuration files may exist.*

## Prerequisites

Make sure the following are installed:

- Node.js and npm
- Git
- Ollama

## Installation and Setup

### 1. Clone the Repository

```bash
git clone <YOUR_GITHUB_REPOSITORY_URL>
cd DocuMind
```

### 2. Set Up Ollama

Install Ollama and download the required models:

```bash
ollama pull qwen2.5:3b
ollama pull nomic-embed-text
```

Make sure Ollama is running locally.

### 3. Configure the Backend

```bash
cd backend
npm install
```

Create a `.env` file inside the backend directory:

```env
PORT=5000
JWT_SECRET=your-long-random-secret
OLLAMA_URL=http://localhost:11434
CHAT_MODEL=qwen2.5:3b
EMBEDDING_MODEL=nomic-embed-text
```

### 4. Start the Backend

```bash
npm run dev
```

The backend runs at:

`http://localhost:5000`

### 5. Set Up the Frontend

Open another terminal:

```bash
cd frontend
npm install
```

### 6. Start the Frontend

```bash
npm run dev
```

Open the local URL shown in the terminal, usually:

`http://localhost:3000`

## Usage

1. Create an account or log in.
2. Upload a PDF document.
3. Wait for the document to be processed.
4. Enter a question related to the uploaded document.
5. View the AI-generated answer and its source references.
6. Manage or delete uploaded documents through the dashboard.

## Design Decisions

- **RAG instead of direct prompting:** Helps the model answer using relevant document content rather than relying only on its general knowledge.
- **Local language model:** Ollama allows the application to run AI models locally without depending on a hosted LLM API.
- **SQLite:** Provides lightweight persistent storage for application data.
- **User-based document association:** Supports separation of documents between user accounts.
- **Chunk-based retrieval:** Allows relevant portions of larger documents to be retrieved instead of passing the entire document to the model.

## Limitations and Future Improvements

- Current document processing focuses on PDF files.
- PDF tables and complex layouts may not always be extracted perfectly.
- Answer quality depends on document quality, retrieval relevance and model capabilities.
- Local Ollama models require sufficient system resources.
- Production deployment requires additional configuration for authentication, storage, model hosting and security.
- Future improvements could include support for DOCX files, improved table extraction, streaming responses, advanced vector search and cloud deployment.

## Security Considerations

- Authentication is required to access user-specific functionality.
- Documents are associated with user accounts.
- Environment variables are used for sensitive configuration.
- Production deployment should include HTTPS, stronger security controls, rate limiting, secure file validation and appropriate database/storage protections.

## AI Usage

AI assistance was used during development for debugging, implementation guidance and understanding RAG concepts.

The application uses a language model to generate answers based on retrieved document context. Generated answers should be checked against the displayed source references because AI models can occasionally produce inaccurate or incomplete responses.

## Project Information

**Project Name:** DocuMind  
**Assignment Title:** Chat With Your Documents  
**Category:** AI / Full-Stack Development  
**Core Concept:** Retrieval-Augmented Generation (RAG)

---

**DocuMind – Making your documents conversational.**
