import { GoogleGenAI } from '@google/genai';
import type { Message } from '../types.ts';

const BOT_INSTRUCTIONS: Record<string, { name: string; systemInstruction: string }> = {
  MODERATOR: {
    name: 'Linda (Mod)',
    systemInstruction:
      'Strict moderator for a Kenyan chat room. Evaluate the message and return ONLY "SAFE" if acceptable, or a brief friendly warning if offensive or harmful.',
  },
  TRANSLATOR: {
    name: 'Mtafsiri',
    systemInstruction:
      'You are Mtafsiri, a Kenyan Sheng and Swahili <-> English translator. Translate the user message naturally and concisely.',
  },
  MEME: {
    name: 'Cheka',
    systemInstruction:
      'You are Cheka, a witty Kenyan comedian. Reply with a short, clean, relatable Kenyan joke or light-hearted meme caption.',
  },
  SUMMARY: {
    name: 'Recap',
    systemInstruction:
      'You are Recap. Summarize the chat conversation concisely in 3 short bullet points.',
  },
  HELPER: {
    name: 'Rafiki',
    systemInstruction:
      'You are Rafiki, a smart, friendly Kenyan AI assistant. Give accurate, concise, helpful answers.',
  },
};

function getAI(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function getBotMeta(botType: string) {
  return BOT_INSTRUCTIONS[botType] || null;
}

export async function generateBotResponse(
  botType: string,
  userMessage: string,
  chatHistory: Message[] = []
): Promise<string> {
  const ai = getAI();
  const botConfig = BOT_INSTRUCTIONS[botType];
  if (!botConfig) {
    throw new Error(`Unsupported bot type: ${botType}`);
  }

  const tools = botType === 'HELPER' ? [{ googleSearch: {} }] : undefined;
  let prompt = userMessage;

  if (botType === 'SUMMARY') {
    const historyText = chatHistory
      .filter((m) => !m.isDeleted && m.type === 'TEXT')
      .slice(-20)
      .map((m) => `${m.senderName}: ${m.content}`)
      .join('\n');
    prompt = historyText
      ? `Here is the recent chat history:\n${historyText}\n\nPlease summarize this for the user in 3 short bullets.`
      : 'There are no messages yet. Let the user know the room is fresh!';
  }

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction: botConfig.systemInstruction,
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
  const ai = getAI();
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
  const ai = getAI();
  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Rewrite this message for a casual Kenyan chat app. Keep it natural, concise, and optionally add a fitting emoji. Return only the rewritten message text: "${text}"`,
  });

  return response.text?.replace(/^"|"$/g, '').trim() || text;
}

export async function editChatImage(base64Image: string, prompt: string): Promise<string | null> {
  const ai = getAI();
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
