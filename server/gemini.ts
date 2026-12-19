import { GoogleGenAI } from '@google/genai';
import type { Message } from '../types.ts';

const OPENAI_CHAT_URL = 'https://api.openai.com/v1/chat/completions';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

const BOT_INSTRUCTIONS: Record<string, { name: string; systemInstruction: string }> = {
  MODERATOR: {
    name: 'Linda (Mod)',
    systemInstruction:
      'Strict moderator for a Kenyan chat room. Evaluate the message and return ONLY "SAFE" if acceptable, or a brief friendly warning in plain text if offensive or harmful.',
  },
  TRANSLATOR: {
    name: 'Mtafsiri',
    systemInstruction:
      'You are Mtafsiri, a Kenyan Sheng and Swahili <-> English translator. Translate the user message naturally and concisely in plain text without extra markdown or asterisks.',
  },
  MEME: {
    name: 'Cheka',
    systemInstruction:
      'You are Cheka, a witty Kenyan comedian. Reply with a short, clean, relatable Kenyan joke or light-hearted meme caption. Write natural chat text without wrapping words in asterisks.',
  },
  SUMMARY: {
    name: 'Recap',
    systemInstruction:
      'You are Recap. Summarize the chat conversation concisely in 3 short bullet points using plain "• " bullets without raw markdown asterisks.',
  },
  HELPER: {
    name: 'Rafiki',
    systemInstruction:
      'You are Rafiki, a smart, friendly Kenyan AI assistant. Give accurate, concise, helpful answers in clean chat text without unnecessary markdown formatting.',
  },
};

interface OpenAIChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

function getOpenAIConfig(): { apiKey: string; model: string } | null {
  const apiKey = process.env.OPENAI_API_KEY?.trim() || '';
  if (!apiKey) return null;
  const model = process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL;
  return { apiKey, model };
}

function getGeminiAI(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function callOpenAIChat(options: {
  systemInstruction?: string;
  messages: OpenAIChatMessage[];
  temperature?: number;
  maxTokens?: number;
}): Promise<string> {
  const cfg = getOpenAIConfig();
  if (!cfg) {
    throw new Error('OPENAI_API_KEY is not configured on the server.');
  }

  const payloadMessages: OpenAIChatMessage[] = [];
  if (options.systemInstruction) {
    payloadMessages.push({ role: 'system', content: options.systemInstruction });
  }
  payloadMessages.push(...options.messages);

  const response = await fetch(OPENAI_CHAT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model: cfg.model,
      messages: payloadMessages,
      temperature: options.temperature ?? 0.7,
      max_tokens: options.maxTokens ?? 450,
    }),
    signal: AbortSignal.timeout(25000),
  });

  const data: any = await response.json().catch(() => null);
  if (!response.ok) {
    const errDetail = data?.error?.message || response.statusText || 'Unknown error';
    throw new Error(`OpenAI API error (${response.status}): ${errDetail}`);
  }

  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === 'string') {
    return content.trim();
  }
  return '';
}

export function getBotMeta(botType: string) {
  return BOT_INSTRUCTIONS[botType] || null;
}

export function listDefaultBotDefinitions() {
  return Object.entries(BOT_INSTRUCTIONS).map(([botType, info]) => ({
    botType,
    displayName: info.name,
    systemPrompt: info.systemInstruction,
  }));
}

let runtimePromptResolver: ((botType: string) => Promise<string | null>) | null = null;

export function registerBotPromptResolver(
  resolver: (botType: string) => Promise<string | null>
): void {
  runtimePromptResolver = resolver;
}

export async function generateBotResponse(
  botType: string,
  userMessage: string,
  chatHistory: Message[] = []
): Promise<string> {
  const botConfig = BOT_INSTRUCTIONS[botType];
  if (!botConfig) {
    throw new Error(`Unsupported bot type: ${botType}`);
  }
  const overridePrompt = runtimePromptResolver
    ? await runtimePromptResolver(botType).catch(() => null)
    : null;
  const effectiveSystemInstruction = overridePrompt?.trim() || botConfig.systemInstruction;

  const recentTextMessages = chatHistory
    .filter((m) => !m.isDeleted && m.type === 'TEXT' && typeof m.content === 'string' && m.content.trim().length > 0);

  let prompt = userMessage;
  if (botType === 'SUMMARY') {
    const historyText = recentTextMessages
      .slice(-25)
      .map((m) => `${m.senderName}: ${m.content}`)
      .join('\n');
    prompt = historyText
      ? `Here is the recent chat history:\n${historyText}\n\nPlease summarize this for the user in 3 short bullets.`
      : 'There are no messages yet. Let the user know the room is fresh!';
  }

  if (getOpenAIConfig()) {
    const messages: OpenAIChatMessage[] = [];
    if (botType !== 'SUMMARY' && botType !== 'TRANSLATOR' && recentTextMessages.length > 0) {
      const contextMsgs = recentTextMessages.slice(-8);
      for (const m of contextMsgs) {
        if (m.isBot) {
          messages.push({ role: 'assistant', content: m.content });
        } else {
          messages.push({ role: 'user', content: `${m.senderName}: ${m.content}` });
        }
      }
    }
    messages.push({ role: 'user', content: prompt });

    const reply = await callOpenAIChat({
      systemInstruction: effectiveSystemInstruction,
      messages,
      temperature: botType === 'MEME' ? 0.85 : botType === 'TRANSLATOR' ? 0.3 : 0.65,
      maxTokens: 450,
    });
    return reply || '...';
  }

  const ai = getGeminiAI();
  if (!ai) {
    throw new Error('OPENAI_API_KEY is not configured on the server.');
  }

  const tools = botType === 'HELPER' ? [{ googleSearch: {} }] : undefined;
  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction: effectiveSystemInstruction,
      tools,
    },
  });

  let textResponse = response.text || '...';

  if (botType === 'HELPER' && response.candidates?.[0]?.groundingMetadata?.groundingChunks) {
    const chunks = response.candidates[0].groundingMetadata.groundingChunks;
    const links = chunks
      .map((chunk: any) => (chunk.web ? `[${chunk.web.title}](${chunk.web.uri})` : null))
      .filter(Boolean) as string[];

    if (links.length > 0) {
      textResponse += '\n\nSources:\n' + [...new Set(links)].map((l) => `- ${l}`).join('\n');
    }
  }

  return textResponse;
}

export async function checkModeration(text: string): Promise<{ safe: boolean; reason?: string }> {
  if (getOpenAIConfig()) {
    const result = await callOpenAIChat({
      systemInstruction: BOT_INSTRUCTIONS.MODERATOR.systemInstruction,
      messages: [{ role: 'user', content: text }],
      temperature: 0,
      maxTokens: 120,
    });
    if (!result || result === 'SAFE') {
      return { safe: true };
    }
    return { safe: false, reason: result };
  }

  const ai = getGeminiAI();
  if (!ai) {
    throw new Error('OPENAI_API_KEY is not configured on the server.');
  }

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: text,
    config: {
      systemInstruction: BOT_INSTRUCTIONS.MODERATOR.systemInstruction,
    },
  });

  const result = response.text?.trim();
  if (!result || result === 'SAFE') {
    return { safe: true };
  }
  return { safe: false, reason: result };
}

export async function polishDraft(text: string): Promise<string> {
  const prompt = `Rewrite this message for a casual Kenyan chat app. Keep it natural, concise, and optionally add a fitting emoji. Return only the rewritten message text in plain text without quotes or markdown asterisks: "${text}"`;

  if (getOpenAIConfig()) {
    const polished = await callOpenAIChat({
      systemInstruction: 'You polish short chat drafts cleanly and return only the rewritten text.',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.6,
      maxTokens: 220,
    });
    return polished.replace(/^"|"$/g, '').trim() || text;
  }

  const ai = getGeminiAI();
  if (!ai) {
    throw new Error('OPENAI_API_KEY is not configured on the server.');
  }

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
  });

  return response.text?.replace(/^"|"$/g, '').trim() || text;
}

export async function editChatImage(base64Image: string, prompt: string): Promise<string | null> {
  const ai = getGeminiAI();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is required on the server for AI image editing.');
  }

  const base64Data = base64Image.split(',')[1] || base64Image;
  let mimeType = 'image/png';
  if (base64Image.includes('image/jpeg')) mimeType = 'image/jpeg';
  if (base64Image.includes('image/webp')) mimeType = 'image/webp';

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash-image',
    contents: {
      parts: [
        { inlineData: { mimeType, data: base64Data } },
        { text: prompt },
      ],
    },
  });

  if (response.candidates?.[0]?.content?.parts) {
    for (const part of response.candidates[0].content.parts) {
      if (part.inlineData) {
        return `data:${part.inlineData.mimeType || 'image/png'};base64,${part.inlineData.data}`;
      }
    }
  }
  return null;
}

