import { create } from "zustand";

export type ConnectionState =
  | "sending"
  | "queued"
  | "sent"
  | "offline"
  | "reconnecting"
  | "online";

interface UiState {
  staffTheme: boolean;
  darkMode: boolean;
  soundEnabled: boolean;
  connection: ConnectionState;
  setStaffTheme: (staffTheme: boolean) => void;
  toggleStaffTheme: () => void;
  toggleDarkMode: () => void;
  setSoundEnabled: (soundEnabled: boolean) => void;
  toggleSound: () => void;
  setConnection: (connection: ConnectionState) => void;
}

const savedTheme = localStorage.getItem("quickreach_staff_theme");
const savedDark = localStorage.getItem("quickreach_dark_mode");

export const useUiStore = create<UiState>((set) => ({
  staffTheme: savedTheme === null ? true : savedTheme === "true",
  darkMode: savedDark === "true",
  soundEnabled: true,
  connection: navigator.onLine ? "online" : "offline",
  setStaffTheme: (staffTheme) => {
    localStorage.setItem("quickreach_staff_theme", String(staffTheme));
    set({ staffTheme });
  },
  toggleStaffTheme: () =>
    set((state) => {
      const staffTheme = !state.staffTheme;
      localStorage.setItem("quickreach_staff_theme", String(staffTheme));
      return { staffTheme };
    }),
  toggleDarkMode: () =>
    set((state) => {
      const darkMode = !state.darkMode;
      localStorage.setItem("quickreach_dark_mode", String(darkMode));
      return { darkMode };
    }),
  setSoundEnabled: (soundEnabled) => set({ soundEnabled }),
  toggleSound: () => set((state) => ({ soundEnabled: !state.soundEnabled })),
  setConnection: (connection) => set({ connection }),
}));
