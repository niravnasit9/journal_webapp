export interface UpiOption {
  id: string;
  label: string;
  upiId: string;
  payeeName: string;
  isActive: boolean;
}

export interface UpiPaymentConfig {
  enabled: boolean;
  upiId: string;
  payeeName: string;
  notePrefix: string;
  webhookSecret?: string;
  upiOptions: UpiOption[];
}

export const DEFAULT_UPI_OPTION: UpiOption = {
  id: "primary",
  label: "Primary UPI",
  upiId: "niravnasit07@axl",
  payeeName: "ProfitPulse",
  isActive: true,
};

export const DEFAULT_UPI_CONFIG: UpiPaymentConfig = {
  enabled: true,
  upiId: "niravnasit07@axl",
  payeeName: "ProfitPulse",
  notePrefix: "ProfitPulse",
  webhookSecret: "",
  upiOptions: [{ ...DEFAULT_UPI_OPTION }],
};

export function normalizeUpiOptions(raw: any): UpiOption[] {
  if (Array.isArray(raw?.upiOptions) && raw.upiOptions.length > 0) {
    const cleaned = raw.upiOptions
      .filter((o: any) => o && typeof o.upiId === "string" && o.upiId.trim().length > 0)
      .map((o: any, idx: number) => ({
        id: typeof o.id === "string" && o.id.trim() ? o.id.trim() : `upi-${idx + 1}`,
        label: typeof o.label === "string" && o.label.trim() ? o.label.trim() : `UPI #${idx + 1}`,
        upiId: o.upiId.trim(),
        payeeName:
          typeof o.payeeName === "string" && o.payeeName.trim()
            ? o.payeeName.trim()
            : "ProfitPulse",
        isActive: o.isActive !== false,
      }));
    if (cleaned.length > 0) return cleaned;
  }

  const singleId =
    typeof raw?.upiId === "string" && raw.upiId.trim()
      ? raw.upiId.trim()
      : DEFAULT_UPI_OPTION.upiId;
  const singleName =
    typeof raw?.payeeName === "string" && raw.payeeName.trim()
      ? raw.payeeName.trim()
      : DEFAULT_UPI_OPTION.payeeName;

  return [
    {
      id: "primary",
      label: "Primary UPI",
      upiId: singleId,
      payeeName: singleName,
      isActive: true,
    },
  ];
}

export async function fetchUpiConfig(): Promise<UpiPaymentConfig> {
  try {
    const { doc, getDoc } = await import("firebase/firestore");
    const { db } = await import("@/lib/firebase/config");
    const snap = await getDoc(doc(db, "settings", "upi_payment"));
    if (snap.exists()) {
      const data = snap.data();
      const options = normalizeUpiOptions(data);
      const primary = options.find((o) => o.isActive) || options[0];
      return {
        enabled: data?.enabled !== false,
        upiId: primary.upiId,
        payeeName: primary.payeeName,
        notePrefix:
          typeof data?.notePrefix === "string" && data.notePrefix.trim()
            ? data.notePrefix.trim()
            : DEFAULT_UPI_CONFIG.notePrefix,
        webhookSecret:
          typeof data?.webhookSecret === "string" ? data.webhookSecret.trim() : "",
        upiOptions: options,
      };
    }
  } catch (err) {
    console.warn("Using default UPI config:", err);
  }
  return {
    ...DEFAULT_UPI_CONFIG,
    upiOptions: [{ ...DEFAULT_UPI_OPTION }],
  };
}

export function buildUpiPaymentUri(
  cfg: Pick<UpiPaymentConfig, "upiId" | "payeeName">,
  amountInr: number,
  note: string
): string {
  const params = new URLSearchParams({
    pa: cfg.upiId,
    pn: cfg.payeeName,
    am: String(Math.max(1, Math.round(amountInr))),
    cu: "INR",
    tn: note.slice(0, 50),
  });
  return `upi://pay?${params.toString()}`;
}
