
# Creative AI

Creative AI is an AI-powered creative platform that combines conversational AI, image generation, and AI-assisted video creation in one application.

## Features

### V1 Features
- AI-powered conversational chat.
- AI image generation using Cloudflare Workers AI.
- Prompt-based image creation.
- Image preview and download.
- Session-based chat experience.
- File attachments and image support.
- Responsive React interface.

### V2 Features
- AI-powered video scene planning.
- Pixabay stock-video search and selection.
- Automatic video downloading and processing.
- FFmpeg-based video compilation.
- Standardized 1280 × 720 MP4 output.
- Video preview and download.
- Video source attribution.
- Story Agent workflow and approval.
- Prompt refinement and tool integrations.

## Video Creation Workflow

1. The user enters a video prompt.
2. The AI creates a three-scene storyboard.
3. Pixabay is searched for relevant stock footage.
4. Suitable clips are downloaded.
5. FFmpeg standardizes and combines the clips.
6. The completed MP4 is returned for preview and download.

**Important:** The video feature creates AI-planned videos using existing Pixabay stock footage. It does not generate original AI motion footage.

## Technology Stack

- Frontend: React, TypeScript, Vite
- Backend: Node.js, Express, TypeScript
- AI: OpenAI-compatible API, Cloudflare Workers AI
- Video processing: FFmpeg
- Stock footage: Pixabay API
- Integration: MCP tools

## Project Structure

```text
Creative AI/
├── server/
│   ├── index.ts
│   ├── chat.ts
│   └── video.ts
├── src/
│   └── components/
├── results/
├── public/
├── package.json
└── README.md
```

## Requirements

- Node.js and npm
- API credentials for the services you enable

## Installation

Clone the repository:

```bash
git clone https://github.com/shivasureshbabu-dotcom/Creative-AI.git
cd Creative-AI
```

Install dependencies:

```bash
npm install
```

## Environment Configuration

Create a `.env` file in the project root.

Configure the variables required by your enabled services:

```env
LLM_BASE_URL=
LLM_API_KEY=
LLM_MODEL=
PIXABAY_API_KEY=
```

Configure Cloudflare credentials using the variable names expected by your image-generation implementation.

Never commit API keys or `.env` files.

## Run Locally

Start the backend:

```bash
npm start
```

Start the frontend in another terminal:

```bash
npm run dev
```

Open:

```text
http://localhost:5173
```

Backend health check:

```text
http://localhost:3001/health
```

## Production Build

```bash
npm run build
```

## Deployment

The project can be deployed using a Node.js hosting platform such as Render.

Configure the required environment variables in the hosting dashboard. Ensure the deployment supports FFmpeg and that generated video files have suitable storage.

## Future Enhancements

- Original AI video generation.
- More video editing controls.
- Background music and voice-over.
- Advanced transitions.
- Persistent cloud media storage.
- Improved storyboard customization.

## Author

Developed as a personal AI-powered creative application.
