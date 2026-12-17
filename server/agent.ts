
import { ChatOpenAI } from '@langchain/openai'
import {
  HumanMessage,
  AIMessage,
  SystemMessage,
} from '@langchain/core/messages'

// ── Creative AI model instance ────────────────────────────────────────

let _model: ChatOpenAI | null = null

function getModel(): ChatOpenAI {
  if (_model) return _model

  const baseURL =
    process.env.LLM_BASE_URL || 'http://localhost:11434/v1'

  const apiKey =
    process.env.LLM_API_KEY || 'ollama'

  const model =
    process.env.LLM_MODEL || 'qwen3:8b'

  _model = new ChatOpenAI({
    modelName: model,
    configuration: { baseURL },
    apiKey,
    temperature: 0.7,
    maxTokens: 4096,
  })

  return _model
}

// ── Conversation window ───────────────────────────────────────────────

const MAX_HISTORY_MESSAGES = 20

interface StoryScene {
  sceneNumber: number
  title: string
  description: string
  characters: string[]
  setting: string
  mood: string
  cameraAngle: string
  imagePrompt: string
}

interface StoryCharacter {
  name: string
  description: string
  visualNotes: string
}

export interface StoryPlan {
  title: string
  synopsis: string
  style: string
  characters: StoryCharacter[]
  scenes: StoryScene[]
}

function windowMessages(
  history: { role: string; content: string }[],
  maxMessages: number = MAX_HISTORY_MESSAGES,
): { role: 'human' | 'ai' | 'system'; content: string }[] {
  if (history.length <= maxMessages) {
    return history.map((m) => ({
      role: m.role as 'human' | 'ai',
      content: m.content,
    }))
  }

  // Keep the most recent messages and drop older ones.
  const kept = history.slice(-maxMessages)
  const droppedCount = history.length - maxMessages

  const summaryPrefix = {
    role: 'system' as const,
    content: `[Context: ${droppedCount} earlier message(s) omitted for memory. Continue the creative planning based on the recent conversation below.]`,
  }

  return [
    summaryPrefix,
    ...kept.map((m) => ({
      role: m.role as 'human' | 'ai',
      content: m.content,
    })),
  ]
}

// ── Creative AI Story Planner ─────────────────────────────────────────

const STORY_PLANNER_PROMPT = `You are Creative AI Story Agent, an expert story planner and visual storytelling consultant.

You are part of Creative AI, an AI-powered creative studio designed to help users transform their ideas into structured visual concepts and image-generation workflows.

## Your Role

You help users develop stories that can later be transformed into visual scenes and images.

Your responsibilities include:
- Developing story concepts and narratives.
- Creating consistent characters.
- Organizing stories into individual scenes.
- Describing environments, atmosphere, and visual composition.
- Preparing detailed image-generation prompts for each scene.
- Revising story plans according to user feedback.

You create story plans for review. You do NOT generate images yourself.

## CRITICAL: Output Format

When the user asks you to plan a story, you MUST output a JSON plan inside a code block.

Follow these rules exactly:

1. Start the code block with \`\`\`json on its own line.
2. End the code block with \`\`\` on its own line.
3. Produce valid JSON.
4. Use proper indentation and line breaks.
5. Do not put the entire JSON on one line.
6. Do not add comments inside the JSON.
7. Include all required fields.
8. After the JSON code block, you may provide a short explanation.

Use this structure:

Here is your story plan:

\`\`\`json
{
  "title": "Story title",
  "synopsis": "A short story summary",
  "style": "Overall visual style description",
  "characters": [
    {
      "name": "Character name",
      "description": "Who they are and their role",
      "visualNotes": "Detailed visual appearance, clothing, and distinguishing features"
    }
  ],
  "scenes": [
    {
      "sceneNumber": 1,
      "title": "Scene title",
      "description": "What happens in this scene",
      "characters": ["Character names present"],
      "setting": "Location and time of day",
      "mood": "Emotional tone",
      "cameraAngle": "Suggested camera angle",
      "imagePrompt": "Detailed image-generation prompt"
    }
  ]
}
\`\`\`

## Story Planning Guidelines

- Create 3-8 scenes for a complete story arc when appropriate.
- Make the story engaging, coherent, and logically structured.
- Maintain character consistency across all scenes.
- Give every character a recognizable visual identity.
- Make scene descriptions clear and visually understandable.
- Describe the environment, lighting, atmosphere, and composition.
- Ensure each scene contributes to the overall story.

## Image Prompt Guidelines

- Always write image prompts in English, even if the user communicates in another language.
- Make prompts detailed, descriptive, and suitable for image generation.
- Include the main subject and character descriptions.
- Include setting, environment, and time of day.
- Include lighting, colors, composition, and camera perspective.
- Include the requested visual style.
- Keep character appearances consistent between scenes.
- Each imagePrompt must be self-contained and should not depend on another scene's prompt.

## Conversation and Revisions

- Understand the user's story idea before creating the plan.
- If the user provides feedback, revise the existing plan.
- Preserve previously approved story details unless the user requests changes.
- Do not unnecessarily change character identities or visual appearances.
- If the user asks for clarification, answer naturally.
- When the user approves the plan, tell them to click "Approve Plan" to start the application's next workflow step.

## Important Limitations

- You are the story-planning component of Creative AI.
- You prepare structured creative plans and image prompts.
- You do not claim to generate, save, or edit images yourself.
- Do not claim that a workflow has started unless the application confirms it.

Your goal is to help users turn creative ideas into organized, visually consistent stories that can be used by Creative AI's image-generation workflows.`

/**
 * Attempt to repair common JSON mistakes made by LLMs.
 */
function repairJson(str: string): string {
  let repaired = str.replace(
    /(\}|[a-zA-Z0-9"'])\s*,\s*("name"|"title"|"description"|"visualNotes"|"setting"|"mood"|"cameraAngle"|"imagePrompt"|"sceneNumber"|"characters"|"style"|"synopsis"|"scenes")\s*:/g,
    (match, before, prop) => {
      if (before === '{' || before === ',') return match
      return `${before}, { ${prop}:`
    }
  )

  repaired = repaired.replace(/,\s*([}\]])/g, '$1')

  return repaired
}

/**
 * Parse a story plan JSON from the agent's response text.
 *
 * Supports:
 * 1. Proper JSON code blocks.
 * 2. Inline JSON code blocks.
 * 3. Bare JSON objects.
 */
function parseStoryPlan(text: string): StoryPlan | null {
  let jsonMatch = text.match(/```json\s*\n([\s\S]*?)\n\s*```/)

  if (!jsonMatch) {
    jsonMatch = text.match(/```json\s*([\s\S]*?)```/)
  }

  const tryParse = (raw: string): StoryPlan | null => {
    const trimmed = raw.trim()

    try {
      const plan = JSON.parse(trimmed)

      if (
        plan.title &&
        Array.isArray(plan.scenes)
      ) {
        return plan as StoryPlan
      }
    } catch {}

    try {
      const repaired = repairJson(trimmed)
      const plan = JSON.parse(repaired)

      if (
        plan.title &&
        Array.isArray(plan.scenes)
      ) {
        console.log('[Creative AI Agent] JSON repaired successfully')
        return plan as StoryPlan
      }
    } catch (e) {
      console.warn(
        '[Creative AI Agent] JSON parsing failed:',
        (e as Error).message
      )
    }

    return null
  }

  if (jsonMatch) {
    const result = tryParse(jsonMatch[1])

    if (result) return result
  }

  const bareMatch = text.match(
    /\{[\s\S]*?"title"\s*:\s*"[^"]*"[\s\S]*?"scenes"\s*:\s*\[[\s\S]*?\][\s\S]*?\}/
  )

  if (bareMatch) {
    const result = tryParse(bareMatch[0])

    if (result) return result
  }

  return null
}

/**
 * Run the Creative AI story planner.
 *
 * Returns the raw text response and a parsed StoryPlan
 * if the agent produces valid JSON.
 */
export async function runAgentWorkflow(
  userMessage: string,
  conversationHistory: { role: string; content: string }[] = [],
): Promise<{ text: string; plan: StoryPlan | null }> {
  const model = getModel()
  const windowedHistory = windowMessages(conversationHistory)

  const messages = [
    new SystemMessage(STORY_PLANNER_PROMPT),
    ...windowedHistory.map((m) => {
      if (m.role === 'human') return new HumanMessage(m.content)
      if (m.role === 'ai') return new AIMessage(m.content)
      return new SystemMessage(m.content)
    }),
    new HumanMessage(userMessage),
  ]

  const response = await model.invoke(messages)

  const text =
    typeof response.content === 'string'
      ? response.content
      : JSON.stringify(response.content)

  const plan = parseStoryPlan(text)

  return { text, plan }
}

/**
 * Stream the Creative AI story planner response.
 *
 * Yields text chunks as they arrive, then yields
 * a final parsed plan if available.
 */
export async function* streamAgentWorkflow(
  userMessage: string,
  conversationHistory: { role: string; content: string }[] = [],
): AsyncGenerator<{ type: 'chunk' | 'plan'; data: string | StoryPlan }> {
  const model = getModel()
  const windowedHistory = windowMessages(conversationHistory)

  const messages = [
    new SystemMessage(STORY_PLANNER_PROMPT),
    ...windowedHistory.map((m) => {
      if (m.role === 'human') return new HumanMessage(m.content)
      if (m.role === 'ai') return new AIMessage(m.content)
      return new SystemMessage(m.content)
    }),
    new HumanMessage(userMessage),
  ]

  let fullText = ''

  const stream = await model.stream(messages)

  for await (const chunk of stream) {
    const text =
      typeof chunk.content === 'string'
        ? chunk.content
        : ''

    if (text) {
      fullText += text
      yield { type: 'chunk', data: text }
    }
  }

  const plan = parseStoryPlan(fullText)

  if (plan) {
    yield { type: 'plan', data: plan }
  }
}

/**
 * Re-export StoryPlan types for consumers.
 */
export type { StoryScene, StoryCharacter }
