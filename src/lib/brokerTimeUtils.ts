/**
 * Timezone utilities configured for Indian Standard Time (IST, UTC+5:30 / Asia/Kolkata)
 */

export const IST_OFFSET_HOURS = 5.5;
export const IST_OFFSET_SECONDS = 5.5 * 3600; // 19,800 seconds

/**
 * Parses any date input (string, number, Date) and calculates
 * the exact IST and UTC representations in seconds and formatted strings.
 */
export function getTradeTimeInSeconds(dateInput: string | number | Date | undefined): {
  istSec: number;
  brokerSec: number; // alias for backwards compatibility
  utcSec: number;
  formattedISTTime: string;
  formattedBrokerTime: string;
} {
  if (!dateInput) {
    const nowSec = Math.floor(Date.now() / 1000);
    return {
      istSec: nowSec,
      brokerSec: nowSec,
      utcSec: nowSec - IST_OFFSET_SECONDS,
      formattedISTTime: formatToISTString(nowSec),
      formattedBrokerTime: formatToISTString(nowSec),
    };
  }

  let baseMs: number;

  if (typeof dateInput === "number") {
    baseMs = dateInput < 10000000000 ? dateInput * 1000 : dateInput;
  } else if (dateInput instanceof Date) {
    baseMs = dateInput.getTime();
  } else {
    const trimmed = String(dateInput).trim();
    if (/^\d+$/.test(trimmed)) {
      const num = parseInt(trimmed, 10);
      baseMs = num < 10000000000 ? num * 1000 : num;
    } else {
      // If string already contains timezone offset (e.g. +05:30 or Z)
      baseMs = new Date(trimmed).getTime();
    }
  }

  if (isNaN(baseMs)) {
    baseMs = Date.now();
  }

  // Calculate IST representation
  const rawSec = Math.floor(baseMs / 1000);
  
  // Format to IST (Asia/Kolkata) time string
  const d = new Date(baseMs);
  const formattedISTTime = d.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  return {
    istSec: rawSec,
    brokerSec: rawSec,
    utcSec: rawSec - IST_OFFSET_SECONDS,
    formattedISTTime,
    formattedBrokerTime: formattedISTTime,
  };
}

function formatToISTString(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  return d.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/**
 * Formats a timestamp into an IST time string (e.g. 15:30:00)
 */
export function formatISTTimeString(dateInput: string | number | Date | undefined): string {
  const { formattedISTTime } = getTradeTimeInSeconds(dateInput);
  return formattedISTTime;
}

export function formatBrokerTimeString(dateInput: string | number | Date | undefined): string {
  return formatISTTimeString(dateInput);
}
