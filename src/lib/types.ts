export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export interface Database {
  public: {
    Tables: {
      habits: {
        Row: {
          id: number;
          owner_id: string;
          name: string;
          icon: string;
          color: string;
          target: string;
          sort_order: number;
          archived: boolean;
          created_at: string;
          archived_at: string | null;
        };
        Insert: {
          id?: number;
          owner_id?: string;
          name: string;
          icon?: string;
          color?: string;
          target?: string;
          sort_order?: number;
          archived?: boolean;
          created_at?: string;
          archived_at?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["habits"]["Insert"]>;
        Relationships: [];
      };
      checkins: {
        Row: {
          id: number;
          owner_id: string;
          habit_id: number;
          day: string;
          note: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          owner_id?: string;
          habit_id: number;
          day: string;
          note?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["checkins"]["Insert"]>;
        Relationships: [];
      };
      health_daily: {
        Row: {
          id: number;
          owner_id: string;
          day: string;
          sleep_total: number | null;
          sleep_deep: number | null;
          sleep_rem: number | null;
          sleep_light: number | null;
          hrv: number | null;
          resting_hr: number | null;
          stress: number | null;
          training_load: number | null;
          steps: number | null;
          source: string;
          field_sources: Json;
          updated_at: string;
        };
        Insert: {
          id?: number;
          owner_id?: string;
          day: string;
          sleep_total?: number | null;
          sleep_deep?: number | null;
          sleep_rem?: number | null;
          sleep_light?: number | null;
          hrv?: number | null;
          resting_hr?: number | null;
          stress?: number | null;
          training_load?: number | null;
          steps?: number | null;
          source?: string;
          field_sources?: Json;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["health_daily"]["Insert"]>;
        Relationships: [];
      };
      activities: {
        Row: {
          id: number;
          owner_id: string;
          external_id: string;
          day: string;
          type: string | null;
          name: string | null;
          duration_sec: number | null;
          distance_m: number | null;
          avg_hr: number | null;
          calories: number | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          owner_id?: string;
          external_id: string;
          day: string;
          type?: string | null;
          name?: string | null;
          duration_sec?: number | null;
          distance_m?: number | null;
          avg_hr?: number | null;
          calories?: number | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["activities"]["Insert"]>;
        Relationships: [];
      };
      books: {
        Row: {
          id: number;
          owner_id: string;
          title: string;
          author: string | null;
          status: "reading" | "done";
          progress: number;
          total_pages: number | null;
          cover_a: string | null;
          cover_b: string | null;
          source: string;
          external_id: string | null;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: number;
          owner_id?: string;
          title: string;
          author?: string | null;
          status?: "reading" | "done";
          progress?: number;
          total_pages?: number | null;
          cover_a?: string | null;
          cover_b?: string | null;
          source?: string;
          external_id?: string | null;
          created_at?: string;
          deleted_at?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["books"]["Insert"]>;
        Relationships: [];
      };
      notes: {
        Row: {
          id: number;
          owner_id: string;
          book_id: number;
          chapter: string | null;
          content: string;
          page: number | null;
          external_id: string | null;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: number;
          owner_id?: string;
          book_id: number;
          chapter?: string | null;
          content: string;
          page?: number | null;
          external_id?: string | null;
          created_at?: string;
          deleted_at?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["notes"]["Insert"]>;
        Relationships: [];
      };
      study_plans: {
        Row: {
          id: number;
          owner_id: string;
          title: string;
          target_per_week: number;
          total_weeks: number | null;
          sort_order: number;
          archived: boolean;
          created_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: number;
          owner_id?: string;
          title: string;
          target_per_week?: number;
          total_weeks?: number | null;
          sort_order?: number;
          archived?: boolean;
          created_at?: string;
          deleted_at?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["study_plans"]["Insert"]>;
        Relationships: [];
      };
      study_logs: {
        Row: {
          id: number;
          owner_id: string;
          plan_id: number;
          day: string;
          note: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          owner_id?: string;
          plan_id: number;
          day: string;
          note?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["study_logs"]["Insert"]>;
        Relationships: [];
      };
      app_kv: {
        Row: {
          id: number;
          owner_id: string;
          k: string;
          v: Json;
          updated_at: string;
        };
        Insert: {
          id?: number;
          owner_id?: string;
          k: string;
          v?: Json;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["app_kv"]["Insert"]>;
        Relationships: [];
      };
      sync_state: {
        Row: {
          id: number;
          owner_id: string;
          k: string;
          v: Json;
          updated_at: string;
        };
        Insert: {
          id?: number;
          owner_id?: string;
          k: string;
          v?: Json;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["sync_state"]["Insert"]>;
        Relationships: [];
      };
      integration_secrets: {
        Row: {
          owner_id: string;
          provider: string;
          data: Json;
          updated_at: string;
        };
        Insert: {
          owner_id?: string;
          provider: string;
          data?: Json;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["integration_secrets"]["Insert"]>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      merge_health_rows: {
        Args: { p_owner_id: string; p_rows: Json };
        Returns: Record<string, unknown>[];
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

type T<K extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][K];

export type Habit = T<"habits">["Row"];
export type Checkin = T<"checkins">["Row"];
export type HealthDay = T<"health_daily">["Row"];
export type Activity = T<"activities">["Row"];
export type Book = T<"books">["Row"];
export type Note = T<"notes">["Row"];
export type StudyPlan = T<"study_plans">["Row"];
export type StudyLog = T<"study_logs">["Row"];
export type AppKv = T<"app_kv">["Row"];
export type SyncStateRow = T<"sync_state">["Row"];

export type HealthField =
  | "sleep_total"
  | "sleep_deep"
  | "sleep_rem"
  | "sleep_light"
  | "hrv"
  | "resting_hr"
  | "stress"
  | "training_load"
  | "steps";

export interface LifeData {
  habits: Habit[];
  checkins: Checkin[];
  health: Record<string, HealthDay>;
  activities: Activity[];
  books: Book[];
  notes: Note[];
  plans: StudyPlan[];
  logs: StudyLog[];
  kv: Record<string, Json>;
  loadedAt: string;
  offline: boolean;
  warnings: string[];
  truncated: string[];
}

export type CorosStatus = {
  configured: boolean;
  connected: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  warnCount: number;
  busy?: boolean;
};

export type GarminStatus = {
  configured: boolean;
  connected: boolean;
  needsReconnect?: boolean;
  hint: string | null;
  region: "com" | "cn";
  connectedAt?: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
};

export type WereadStatus = {
  hasKey: boolean;
  lastSyncAt: string | null;
  keyHint: string | null;
};
