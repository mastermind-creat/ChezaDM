import { BotType, Message } from "../types";

function buildHeaders(token: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Requested-With": "ChezaDM",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export const generateBotResponse = async (
  token: string | null,
  roomId: string,
  botType: BotType,
  prompt: string
): Promise<Message> => {
  const res = await fetch("/api/ai/bot-reply", {
    method: "POST",
    credentials: "include",
    headers: buildHeaders(token),
    body: JSON.stringify({ roomId, botType, prompt }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Failed to get AI response");
  }
  return data.message;
};

export const checkModeration = async (
  token: string | null,
  text: string
): Promise<{ safe: boolean; reason?: string }> => {
  const res = await fetch("/api/ai/moderate", {
    method: "POST",
    credentials: "include",
    headers: buildHeaders(token),
    body: JSON.stringify({ text }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Moderation check failed");
  }
  return data;
};

export const polishDraft = async (token: string | null, text: string): Promise<string> => {
  const res = await fetch("/api/ai/polish", {
    method: "POST",
    credentials: "include",
    headers: buildHeaders(token),
    body: JSON.stringify({ text }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Failed to polish draft");
  }
  return data.polishedText;
};

export const editChatImage = async (
  token: string | null,
  roomId: string,
  base64Image: string,
  prompt: string
): Promise<string> => {
  const res = await fetch("/api/ai/edit-image", {
    method: "POST",
    credentials: "include",
    headers: buildHeaders(token),
    body: JSON.stringify({ roomId, image: base64Image, prompt }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Image edit failed");
  }
  return data.editedImage;
};
