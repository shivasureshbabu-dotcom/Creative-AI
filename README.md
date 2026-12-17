# Creative AI

Creative AI is an AI-powered creative studio that combines conversational AI, image generation, prompt enhancement, and creative workflows in one application.

**Live Application:** https://creative-ai-h2u2.onrender.com/

## 1. Project Overview

Creative AI allows users to describe their ideas in natural language, interact with an AI assistant, enhance prompts, and generate images using Cloudflare Workers AI.

### Features
- Conversational AI assistant
- AI-powered image generation
- Cloudflare Workers AI integration using FLUX.1 Schnell
- AI prompt enhancement
- Image attachments
- Creative agent workflows
- Model Context Protocol (MCP) integration
- Generation progress tracking
- Image preview and saving
- Conversation history using SQLite

## 2. Technology Stack

| Technology | Purpose |
|---|---|
| React 19 | Frontend |
| TypeScript | Application development |
| Vite | Frontend build tool |
| Node.js | Backend runtime |
| Express.js | Backend API |
| Cloudflare Workers AI | Image generation |
| FLUX.1 Schnell | Image generation model |
| LangChain | AI integration |
| Model Context Protocol | External tool integration |
| SQLite | Conversation history |

## 3. Prerequisites

Install the following before running the project:

- Node.js 18 or later
- npm
- Git
- Cloudflare account with Workers AI access
- Groq API key for AI chat and prompt enhancement

## 4. Installation and Setup

Clone the repository:

```powershell
git clone https://github.com/shivasureshbabu-dotcom/Creative-AI.git
```

Navigate to the project directory:

```powershell
cd Creative-AI
```

Install the project dependencies:

```powershell
npm install
```

## 5. Environment Configuration

Create a `.env` file in the root directory of the project.

Configure the following environment variables:

| Variable | Description |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID |
| `CLOUDFLARE_API_TOKEN` | Cloudflare API token |
| `LLM_BASE_URL` | OpenAI-compatible LLM API endpoint |
| `LLM_API_KEY` | LLM provider API key |
| `LLM_MODEL` | LLM model identifier |
| `OPENAI_BASE_URL` | OpenAI-compatible endpoint for prompt enhancement |
| `OPENAI_API_KEY` | API key used for prompt enhancement |
| `OPENAI_MODEL` | Model used for prompt enhancement |

### Example `.env` configuration

```env
CLOUDFLARE_ACCOUNT_ID=your_cloudflare_account_id
CLOUDFLARE_API_TOKEN=your_cloudflare_api_token

LLM_BASE_URL=https://api.groq.com/openai/v1
LLM_API_KEY=your_groq_api_key
LLM_MODEL=your_configured_groq_model

OPENAI_BASE_URL=https://api.groq.com/openai/v1
OPENAI_API_KEY=your_groq_api_key
OPENAI_MODEL=your_configured_groq_model
```

Replace the placeholder values with your actual credentials and configured model.

**Security:** Never upload your `.env` file or expose API keys in a public repository. The `.env` file is excluded through `.gitignore`.

## 6. Running the Application

### Development Mode

Start the frontend and backend together:

```powershell
npm run dev
```

The application runs at:

- Frontend: http://localhost:5173
- Backend: http://localhost:3001
- Health check: http://localhost:3001/health

### Run Services Separately

Start the backend:

```powershell
npm run dev:server
```

Start the frontend in another terminal:

```powershell
npm run dev:client
```

### Production Build

Compile TypeScript and build the frontend:

```powershell
npm run build
```

### Production Start

Start the production backend:

```powershell
npm start
```

The Express server serves the production frontend from the `dist` directory.

## 7. Image Generation

Creative AI uses Cloudflare Workers AI with the following model:

```text
@cf/black-forest-labs/flux-1-schnell
```

Users can enter natural-language prompts to generate images. Generated images are saved in the `results` directory.

## 8. API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/chat` | AI chat processing |
| POST | `/api/generate` | Image generation |
| GET | `/api/generate/stream/:jobId` | Generation progress |
| POST | `/api/tools/execute` | Tool execution |
| GET | `/api/sessions` | Retrieve conversation sessions |
| GET | `/health` | Backend health check |

## 9. Deployment

The application is deployed using Render as a Node.js Web Service.

**Live URL:** https://creative-ai-h2u2.onrender.com/

Deployment configuration:

| Setting | Value |
|---|---|
| Runtime | Node |
| Build Command | `npm install && npm run build` |
| Start Command | `npm start` |

Required environment variables must be configured in the Render dashboard.

## 10. Troubleshooting

| Issue | Suggested Solution |
|---|---|
| Backend fails to start | Check server logs and environment variables |
| Frontend does not load | Verify the production build |
| Cloudflare API error | Verify Cloudflare credentials and API permissions |
| Image generation fails | Check Cloudflare API response and prompt |
| MCP connection fails | Verify the configured MCP server endpoint |
| AI chat fails | Verify LLM API configuration |

## 11. Project Information

Creative AI is an independently developed project that combines conversational AI, image generation, and creative automation into a unified application.
