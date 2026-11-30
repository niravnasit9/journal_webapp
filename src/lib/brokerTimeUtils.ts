/**
 * Utility functions for Broker Server Time (UTC+2 / EET)
 * Standard MetaTrader 4/5 server timezone used by Exness, Elefin, FTMO, IC Markets.
 */

export const DEFAULT_BROKER_OFFSET_HOURS = 2; // UTC+2

/**
 * Parses a trade timestamp string or number into seconds.
 * Determines the corresponding Broker Time (UTC+2) and UTC timestamps.
 */
export function getTradeTimeInSeconds(dateInput: string | number | Date | undefined): {
  brokerSec: number;
  utcSec: number;
  formattedBrokerTime: string;
} {
  if (!dateInput) {
    const nowSec = Math.floor(Date.now() / 1000);
    return {
      brokerSec: nowSec,
      utcSec: nowSec - (DEFAULT_BROKER_OFFSET_HOURS * 3600),
      formattedBrokerTime: new Date(nowSec * 1000).toISOString(),
    };
  }

  let baseMs: number;

  if (typeof dateInput === "number") {
    // If it's in seconds vs ms
    baseMs = dateInput < 10000000000 ? dateInput * 1000 : dateInput;
  } else if (dateInput instanceof Date) {
    baseMs = dateInput.getTime();
  } else {
    // String parsing
    const trimmed = String(dateInput).trim();
    // Handle unix timestamp strings
    if (/^\d+$/.test(trimmed)) {
      const num = parseInt(trimmed, 10);
      baseMs = num < 10000000000 ? num * 1000 : num;
    } else {
      baseMs = new Date(trimmed).getTime();
    }
  }

  if (isNaN(baseMs)) {
    baseMs = Date.now();
  }

  // Treat the recorded time as Broker Time (UTC+2)
  const brokerSec = Math.floor(baseMs / 1000);
  const utcSec = brokerSec - (DEFAULT_BROKER_OFFSET_HOURS * 3600);

  // Format broker time nicely: HH:mm:ss
  const d = new Date(baseMs);
  const hours = String(d.getUTCHours()).padStart(2, "0");
  const mins = String(d.getUTCMinutes()).padStart(2, "0");
  const secs = String(d.getUTCSeconds()).padStart(2, "0");
  const formattedBrokerTime = `${hours}:${mins}:${secs}`;

  return {
    brokerSec,
    utcSec,
    formattedBrokerTime,
  };
}

/**
 * Formats a timestamp into a clean broker time label
 */
export function formatBrokerTimeString(dateInput: string | number | Date | undefined): string {
  const { formattedBrokerTime } = getTradeTimeInSeconds(dateInput);
  return formattedBrokerTime;
}
