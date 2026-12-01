import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAudioPlayer } from "expo-audio";
import { Platform } from "react-native";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

const STORAGE_KEY = "piko.replySound";
const SOUND = require("../../../assets/reply-notification.mp3");
type ReplySound = {
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
  playReplySound: () => void;
};
const Context = createContext<ReplySound | null>(null);

/** Mount once at app scope so settings and application events share one player and preference. */
export function ReplySoundProvider({ children }: { children: ReactNode }) {
  const player = useAudioPlayer(SOUND);
  const [enabled, setEnabledState] = useState(false);
  const enabledRef = useRef(false);
  const edited = useRef(false);
  const playback = useRef(0);
  const writes = useRef(Promise.resolve());
  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(STORAGE_KEY).then(value => {
      if (active && !edited.current) {
        enabledRef.current = value === "true";
        setEnabledState(enabledRef.current);
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  // Invoke play synchronously, including during the enabling gesture on Web. Never queue
  // a failed autoplay attempt for a later gesture. expo-audio handles Web play rejection.
  const play = useCallback(() => {
    const attempt = ++playback.current;
    try {
      player.pause();
      const seek = player.seekTo(0);
      if (Platform.OS === "web") {
        void seek.catch(() => undefined);
        player.play();
      } else {
        void seek.then(() => {
          if (attempt === playback.current && enabledRef.current) player.play();
        }).catch(() => undefined);
      }
    } catch { /* Notification audio may be unavailable. */ }
  }, [player]);
  const setEnabled = useCallback((value: boolean) => {
    edited.current = true;
    enabledRef.current = value;
    setEnabledState(value);
    writes.current = writes.current.then(() => AsyncStorage.setItem(STORAGE_KEY, String(value))).catch(() => undefined);
    if (value) play();
    else {
      ++playback.current;
      try { player.pause(); } catch { /* Player may already be unavailable. */ }
    }
  }, [play, player]);
  const playReplySound = useCallback(() => { if (enabledRef.current) play(); }, [play]);
  const context = useMemo(() => ({ enabled, setEnabled, playReplySound }), [enabled, setEnabled, playReplySound]);
  return <Context.Provider value={context}>{children}</Context.Provider>;
}

export function useReplySound() {
  const value = useContext(Context);
  if (!value) throw new Error("useReplySound requires ReplySoundProvider");
  return value;
}
