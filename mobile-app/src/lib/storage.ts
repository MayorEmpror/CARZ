import { Preferences } from "@capacitor/preferences";
import type { AppUser } from "../types";

export const DEFAULT_SERVER_URL =
  "https://ideal-zebra-gv5w5px9r4j3wwrv-3000.app.github.dev";

const KEYS = {
  serverUrl: "autolink_server_url",
  sessionId: "autolink_session_id",
  user: "autolink_user",
};

export function normalizeUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

export async function getStoredServerUrl(): Promise<string> {
  try {
    const { value } = await Preferences.get({ key: KEYS.serverUrl });
    return value ? normalizeUrl(value) : DEFAULT_SERVER_URL;
  } catch {
    return DEFAULT_SERVER_URL;
  }
}

export async function setStoredServerUrl(url: string): Promise<void> {
  await Preferences.set({ key: KEYS.serverUrl, value: normalizeUrl(url) });
}

export async function getStoredSessionId(): Promise<string | null> {
  try {
    const { value } = await Preferences.get({ key: KEYS.sessionId });
    return value || null;
  } catch {
    return null;
  }
}

export async function setStoredSessionId(sessionId: string | null): Promise<void> {
  if (sessionId) {
    await Preferences.set({ key: KEYS.sessionId, value: sessionId });
  } else {
    await Preferences.remove({ key: KEYS.sessionId });
  }
}

export async function getStoredUser(): Promise<AppUser | null> {
  try {
    const { value } = await Preferences.get({ key: KEYS.user });
    return value ? (JSON.parse(value) as AppUser) : null;
  } catch {
    return null;
  }
}

export async function setStoredUser(user: AppUser | null): Promise<void> {
  if (user) {
    await Preferences.set({ key: KEYS.user, value: JSON.stringify(user) });
  } else {
    await Preferences.remove({ key: KEYS.user });
  }
}
