import type { CapacitorConfig } from "@capacitor/cli";

const serverUrl =
  process.env.CAPACITOR_SERVER_URL || "https://journal-webapp.vercel.app";

const config: CapacitorConfig = {
  appId: "com.profitpulse.app",
  appName: "ProfitPulse",
  webDir: "public",
  server: {
    url: serverUrl,
    cleartext: false,
    allowNavigation: [
      "*.vercel.app",
      "*.firebaseapp.com",
      "*.googleapis.com",
      "accounts.google.com",
    ],
  },
  plugins: {
    LocalNotifications: {
      smallIcon: "ic_notification",
      iconColor: "#2563eb",
    },
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
