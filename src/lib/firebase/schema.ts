export interface UserDoc {
  id?: string;
  uid: string;
  email: string;
  name: string;
  role: "admin" | "user";
  phone?: string;
  country?: string;
  theme?: "dark" | "light";
  created_at: any; // Firestore Timestamp
  photo_url?: string;
  subscription_tier?: "free" | "starter" | "pro" | "elite";
  subscription_status?: string;
  plan_duration_days?: number;
  plan_started_at?: string; // ISO 8601 timestamp
  plan_expires_at?: string; // ISO 8601 timestamp
  is_auto_renew?: boolean;
}

export interface AccountDoc {
  id: string;
  owner_uid: string;
  label: string;
  broker: string;
  account_type: string;
  market_type?: "GLOBAL" | "DOMESTIC";
  currency: "USD" | "INR";
  initial_balance: number;
  current_balance: number;
  created_at: any;
  
  // Prop Firm tracking
  prop_firm?: string;
  prop_plan_name?: string;
  prop_plan_phase?: string;
  rule_version_id?: string;
  drawdown_type?: string; // e.g., 'static', 'trailing', 'end_of_day'
  daily_drawdown_type?: string; // e.g., 'balance', 'equity'
  daily_loss_limit_pct?: number;
  max_drawdown_pct?: number;
  
  // Legacy MetaApi fields (optional now)
  mt5_login?: string;
  mt5_server?: string;
  investor_password?: string;
  metaapi_account_id?: string;
  current_equity?: number;
  last_synced_at?: any;

  // Direct Exness API fields (optional)
  connection_type?: "metaapi" | "exness_api" | "manual";
  exness_account_id?: string;
  exness_api_key?: string;
  exness_private_key_enc?: string;
  exness_discovery_host?: string;
  exness_api_host?: string;
}

export interface RawExecutionDoc {
  id: string;
  account_id: string;
  symbol: string;
  direction: "BUY" | "SELL";
  domestic_segment?: string;
  option_type?: "CE" | "PE";
  strike_price?: number;
  price: number;
  quantity: number; // The units
  time: string;
  brokerage: number;
  stt: number;
  transaction_charges: number;
  gst: number;
  sebi: number;
  stamp_duty: number;
}

export type LiquiditySweepType =
  | "NONE"
  | "DAILY_HIGH_SWEEP"
  | "DAILY_LOW_SWEEP"
  | "SESSION_SWEEP"
  | "RANGE_FALSE_BREAKOUT"
  | "REJECTION_TRAP";

export type FibZone =
  | "NONE"
  | "0.382-0.5"
  | "0.618_GOLDEN"
  | "0.705-0.786_OTE"
  | "CUSTOM";

export type TimeframeConfirmation =
  | "NONE"
  | "5M_CLOSE_1M_PULLBACK"
  | "15M_CLOSE_5M_ENTRY"
  | "1H_STRUCTURE";

export type TrancheRole = "INITIAL" | "PULLBACK_1M" | "ADD_ON";

export interface BreakevenState {
  moved: boolean;
  moved_at?: string;
  moved_price?: number;
  timing?: "BEFORE_SWEEP" | "AFTER_SWEEP" | "AT_1R" | "AT_TARGET";
}

export interface CombinedTradeEntry {
  id: string;
  open_time: string;
  close_time: string;
  open_price: number;
  close_price: number;
  size: number;
  profit_loss: number;
  net_pnl?: number;
  commission?: number;
  notes?: string;
  role?: TrancheRole;
  r_multiple?: number;
}

export interface TradeDoc {
  id: string;
  account_id: string;
  symbol: string;
  direction: "BUY" | "SELL";
  lot_size?: number; // Optional for domestic
  open_price: number;
  close_price: number;
  open_time: string;
  close_time: string;
  pips?: number; // Optional for domestic
  profit_loss: number;
  commission: number;
  
  // Domestic Specific Fields
  domestic_segment?: string;
  option_type?: "CE" | "PE";
  strike_price?: number;
  quantity?: number;
  lots?: number;
  units?: number;
  trade_date?: string;
  gross_pnl?: number;
  net_pnl?: number;
  total_taxes?: number;
  tax_breakdown?: any;

  swap?: number;
  magic_number?: string;
  comment?: string;
  highest_price_reached?: number;
  lowest_price_reached?: number;
  mfe_pips?: number;
  mae_pips?: number;
  mfe_usd?: number;
  mae_usd?: number;
  news_event?: string | null;
  impact?: string | null;
  news_volatility_flag?: boolean;

  // Psychological Analytics
  emotion?: "FOMO" | "Revenge" | "Confident" | "Bored" | "Tilted" | "Neutral";
  setup_grade?: "A+" | "A" | "B" | "C";
  strategy_id?: string | null;
  indicator_name?: string | null;
  used_indicator?: boolean;
  combined_entries?: CombinedTradeEntry[];
  sweep_type?: LiquiditySweepType;
  fib_zone?: FibZone;
  fib_custom_level?: string;
  tf_confirmation?: TimeframeConfirmation;
  risk_cap_amount?: number;
  target_r_multiple?: number;
  actual_r_multiple?: number;
  breakeven_c2c?: BreakevenState;
  hide_monetary_amounts?: boolean;
  hide_account_identity?: boolean;
  hide_lot_size?: boolean;
  notes: string;
  screenshot_url: string;
  screenshot_urls?: string[];
  entry_chart_url?: string;
  exit_chart_url?: string;
  mistake_tags: string[];

  // Public Sharing
  is_public?: boolean;
  shared_at?: string;
  shared_currency?: "USD" | "INR";

  // Smart Form Fields
  stop_loss_price?: number;
  take_profit_price?: number;
  risk_reward_ratio?: number;
  execution_score?: "Perfect" | "Early Entry" | "Late Exit" | "FOMO" | "None";
}

export interface PropFirmRule {
  id: string;
  title: string;
  description: string;
  
  applicable_program_ids?: string[] | null;
  applicable_phase_ids?: string[] | null;
  applicable_plan_ids?: string[] | null;
  
  is_hidden: boolean; // if true, requires premium tier
  source_url?: string;
  last_verified_at?: string; // ISO date string
  verification_status?: 'verified' | 'needs_review' | 'outdated';
  rule_version_id?: string;
}

export interface PropFirmPlan {
  id: string; // e.g., "ftmo-2step-10k"
  name: string; // e.g., "$10,000"
  program_id: string; // e.g., "ftmo-2step"
  program_name: string; // e.g., "2-Step"
  account_size: number;
  currency?: string;
  phase_id?: string | null;
  phase_name?: string | null;
  
  daily_loss_limit_pct: number;
  max_drawdown_pct: number;
  
  // Advanced Risk Engine
  drawdown_type?: 'static' | 'trailing' | 'end_of_day' | string;
  daily_drawdown_type?: 'balance' | 'equity' | string;
  purchase_price?: number;
  rule_version_id?: string; // Tracks which rule version this plan belongs to
}

export interface PropFirmDoc {
  id: string; // Document ID (e.g. FTMO, FundedNext)
  name: string;
  slug?: string;
  logo_url?: string;
  website_url?: string;
  description?: string;
  country?: string;
  is_active: boolean;
  is_popular?: boolean;
  display_order?: number;
  plans: PropFirmPlan[];
  rules: PropFirmRule[];
  created_at?: any;
  updated_at?: any;
}

export interface AccountSnapshotDoc {
  id: string;
  account_id: string;
  timestamp: any;
  balance: number;
  equity: number;
  margin: number;
  margin_level: number;
  floating_pl: number;
}

export interface FundedAccountRulesDoc {
  id: string;
  account_id: string;
  max_daily_loss_pct: number;
  max_total_drawdown_pct: number;
  profit_target_pct: number;
  current_daily_loss: number;
  current_total_drawdown: number;
}

export interface SupportTicketDoc {
  id: string;
  user_id: string;
  user_email: string;
  subject: string;
  status: "open" | "closed";
  created_at: any;
  updated_at: any;
}

export interface TicketMessageDoc {
  id: string;
  ticket_id: string;
  sender_id: string;
  sender_role: "user" | "admin";
  message: string;
  created_at: any;
}

export interface StrategyDoc {
  id: string;
  owner_uid: string;
  name: string;
  description: string;
  rules: string[];
  created_at: any;
  updated_at: any;
  is_public?: boolean;
  is_active?: boolean;
  image_url?: string;
  owner_email?: string;
  owner_name?: string;
  owner_photo_url?: string;
}

export interface GoalDoc {
  id: string;
  owner_uid: string;
  title: string;
  type: "profit_target" | "trading_days" | "win_rate" | "custom" | "trades_count";
  target_value: number;
  current_value: number;
  deadline?: any; // Firestore Timestamp
  status: "active" | "completed" | "failed";
  created_at: any;
  updated_at: any;
}

export interface PropFirmPreset {
  id: string;
  name: string;
  target_pct: number;
  daily_loss_pct: number;
  max_loss_pct: number;
  consistency_rule_pct: number;
}

export interface SavedPanDoc {
  id: string;
  owner_uid: string;
  pan: string;
  name: string;
  relation?: string;
  bank_name?: string;
  demat_id?: string;
  created_at: any;
  updated_at?: any;
}

export interface IpoApplicationDoc {
  id: string;
  owner_uid: string;
  ipo_name: string;
  symbol: string;
  application_date: string;
  application_number: string;
  pan_number?: string;
  status: "Pending" | "Allotted" | "Rejected";
  lots_applied: number;
  total_amount: number; // calculated as lots_applied * minAmount
  
  // Registrar & Application Data
  shares_applied?: number;
  shares_allotted?: number;
  refund_amount?: number;
  registrar?: string;

  // Tracking listed/sold IPOs
  applied_account_id?: string; // Account applied from
  applied_account_name?: string; // Account name applied from
  allotted_account_id?: string; // Account received allotment in
  lots_allotted?: number;
  is_sold?: boolean;
  sell_date?: string;
  sell_price?: number;
  offer_price?: number; // Issue price
  lot_size?: number; // Number of shares per lot
  taxes_and_charges?: number; // Brokerage and taxes
  
  listing_date?: string;
  listing_price?: number;
  profit_loss?: number; // calculated as (sell_price - offer_price) * (lot_size * lots_allotted)
  created_at: any;
  updated_at: any;
}

export interface GlobalSettings {
  id?: string; // e.g., 'main'
  ai_revenge_gap_mins: number;
  ai_bad_session_threshold: number;
  maintenance_mode: boolean;
  global_announcement: string;
  enable_domestic_markets?: boolean;
  max_free_accounts: number;
  
  // NEW: Crypto Billing Configuration
  crypto_price_starter: number;
  crypto_price_pro: number;
  crypto_price_elite: number;
  crypto_wallet_address: string; // The wallet where users send funds
  crypto_network: string; // e.g., "TRC20", "ERC20", "Solana"
  
  // NEW: Integrations
  fmp_api_key?: string;
}

export interface AutoDiscount {
  id?: string;
  name: string; 
  discount_pct: number;
  target_plans: ("STARTER" | "PRO" | "ELITE" | "ALL")[];
  target_users: { uid: string; username: string }[] | "ALL";
  is_active: boolean;
  expires_at?: string | null; // ISO date string
}

export interface CouponCode {
  id?: string;
  code: string; 
  discount_pct: number;
  target_plans: ("STARTER" | "PRO" | "ELITE" | "ALL")[];
  target_users: { uid: string; username: string }[] | "ALL";
  is_active: boolean;
}

export interface PaymentMethod {
  id?: string; // e.g., "USDT_TRC20"
  name: string; // e.g., "Tether (USDT)", "Bitcoin"
  network: string; // e.g., "TRC20", "ERC20", "Bitcoin"
  symbol: string; // e.g., "USDT", "BTC"
  depositAddress: string;
  logo?: string; // URL to the crypto logo
  isActive: boolean;
}

export interface Transaction {
  id?: string;
  uid: string;
  txid: string;
  amount: number;
  tier: string;
  cryptoId: string;
  status: "pending" | "verified" | "failed";
  timestamp: Date | any; // Firestore Timestamp
}
