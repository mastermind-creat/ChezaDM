import { BotType, Message } from "../types";

export const generateBotResponse = async (
  token: string,
  roomId: string,
  botType: BotType,
  prompt: string
): Promise<Message> => {
  const res = await fetch("/api/ai/bot-reply", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ roomId, botType, prompt }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Failed to get AI response");
  }
  return data.message;
};

export const checkModeration = async (
  token: string,
  text: string
): Promise<{ safe: boolean; reason?: string }> => {
  const res = await fetch("/api/ai/moderate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ text }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Moderation check failed");
  }
  return data;
};

export const polishDraft = async (token: string, text: string): Promise<string> => {
  const res = await fetch("/api/ai/polish", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ text }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Failed to polish draft");
  }
  return data.polishedText;
};

export const editChatImage = async (
  token: string,
  roomId: string,
  base64Image: string,
  prompt: string
): Promise<string> => {
  const res = await fetch("/api/ai/edit-image", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ roomId, image: base64Image, prompt }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || "Image edit failed");
  }
  return data.editedImage;
};
