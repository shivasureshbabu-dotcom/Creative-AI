
# Creative AI

Creative AI is an AI-powered creative studio that combines conversational AI with image generation and creative workflows.

It allows users to describe their ideas in natural language, interact with an AI assistant, enhance prompts, and generate images through an integrated Cloudflare AI backend.

The project is built using React, TypeScript, Node.js, and Express, with support for MCP-based tool integrations.

## Features

- **Conversational AI** – Interact with an AI assistant through a chat-based interface.
- **AI Image Generation** – Generate images from natural-language descriptions.
- **Cloudflare AI Integration** – Uses Cloudflare Workers AI with the FLUX.1 Schnell model.
- **Prompt Enhancement** – Improve image-generation prompts with AI assistance.
- **Image Attachments** – Upload images to support creative conversations.
- **Image Editing Workflow** – Use uploaded images as references for creative modifications where supported by the connected generation service.
- **Creative Agent Workflow** – Organize complex creative requests into multiple steps.
- **MCP Integration** – Connect compatible Model Context Protocol servers for additional tools.
- **Generation Progress** – Display generation status and results.
- **Image Saving** – Automatically save generated images locally.
- **Conversation History** – Maintain separate chat sessions.
- **Image Preview** – View generated images within the application.

## Technology Stack

| Technology | Purpose |
|---|---|
| React 19 | Frontend interface |
| TypeScript | Application development |
| Vite | Frontend development and build |
| Node.js | Backend runtime |
| Express | Backend API |
| Cloudflare Workers AI | Image generation |
| FLUX.1 Schnell | Image generation model |
| LangChain | AI integration |
| Model Context Protocol | External tool integration |
| SQLite | Conversation persistence |

## Architecture

```text
                 CREATIVE AI
                      |
             React + TypeScript
                      |
                Express Server
                      |
          +-----------+-----------+
          |           |           |
       AI Chat    Generation   Sessions
          |           |           |
      AI Model    Cloudflare    SQLite
                      |
                 FLUX.1 Schnell
                      |
               Generated Images
                      |
                  results/
```

The frontend communicates with the Express backend. The backend processes chat requests, manages generation requests, handles sessions, and connects to external AI services.

## Prerequisites

- Node.js 18 or later
- npm
- Cloudflare account with Workers AI access
- Cloudflare API credentials

## Installation

Open PowerShell and navigate to the project directory:

```powershell
cd C:\Projects\OminiUI-main
```

Install dependencies:

```powershell
npm.cmd install
```

## Environment Configuration

Create a `.env` file in the project root.

Configure your Cloudflare account ID and API token using the exact variable names expected by `server/generate.ts`.

The image-generation integration uses:

```text
Provider: Cloudflare Workers AI
Model: @cf/black-forest-labs/flux-1-schnell
```

Keep your API credentials private. Never commit `.env` to a public repository.

Other integrations may require additional environment variables depending on the features enabled.

## Running Creative AI

Start both the frontend and backend:

```powershell
npm.cmd run dev
```

The application uses:

| Service | Address |
|---|---|
| Frontend | http://localhost:5173 |
| Backend | http://localhost:3001 |

Open the frontend in your browser:

http://localhost:5173

### Running Services Separately

Backend:

```powershell
npm.cmd run dev:server
```

Frontend:

```powershell
npm.cmd run dev:client
```

Avoid starting duplicate instances of the same server.

## Image Generation

Creative AI integrates with Cloudflare Workers AI for image generation.

The configured model is:

```text
@cf/black-forest-labs/flux-1-schnell
```

Example prompt:

```text
A futuristic city surrounded by mountains,
cinematic sunset lighting, highly detailed architecture,
atmospheric environment and photorealistic rendering.
```

The backend sends the prompt to Cloudflare Workers AI and processes the generated image.

Generated images are saved in the `results` directory.

## API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/chat` | Process AI chat messages |
| POST | `/api/tools/execute` | Execute available tools |
| POST | `/api/generate` | Generate images |
| GET | `/api/generate/stream/:jobId` | Retrieve generation progress |
| GET | `/api/sessions` | Retrieve conversation sessions |

Additional endpoints may support session management and other integrations.

## Project Structure

```text
Creative-AI/
|
|-- server/
|   |-- index.ts
|   |-- chat.ts
|   |-- generate.ts
|   |-- agent.ts
|   |-- mcp-client.ts
|   |-- mcp-config.ts
|   |-- model-tracker.ts
|   |-- db.ts
|   |-- prompt-refine.ts
|
|-- src/
|   |-- main.tsx
|   |-- App.tsx
|   |-- index.css
|   |
|   |-- components/
|       |-- Chat.tsx
|       |-- MessageBubble.tsx
|       |-- Sidebar.tsx
|       |-- McpSettings.tsx
|       |-- Settings.tsx
|
|-- results/
|-- .env
|-- .gitignore
|-- index.html
|-- package.json
|-- vite.config.ts
|-- tsconfig.json
|-- tsconfig.node.json
```

This is an overview of the main application files.

## Production Build

Build the frontend and check TypeScript:

```powershell
npm.cmd run build
```

The production frontend output is generated in the `dist` directory.

## Troubleshooting

| Problem | Suggested Solution |
|---|---|
| Backend fails to start | Check whether port 3001 is already in use. |
| Frontend fails to load | Check the Vite server on port 5173. |
| Cloudflare API error | Verify account configuration and API permissions. |
| Image generation fails | Inspect the backend terminal for error details. |
| MCP server connection fails | Verify the MCP endpoint and server availability. |
| Chat history does not load | Check the backend and SQLite database. |
| Prompt enhancement fails | Verify the configured AI provider credentials. |

## Future Enhancements

- Additional image-generation models.
- Improved image editing.
- Advanced creative agent workflows.
- More MCP integrations.
- Better asset and generation management.
- Expanded AI-powered creative tools.

## Project Information

**Creative AI** is an independently developed project focused on combining conversational AI, image generation, and creative automation in one application.
