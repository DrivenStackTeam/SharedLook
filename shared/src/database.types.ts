export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      activity: {
        Row: {
          actor_id: string | null
          capture_id: string | null
          created_at: string
          id: string
          organization_id: string
          project_id: string
          summary: string
          type: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          capture_id?: string | null
          created_at?: string
          id?: string
          organization_id: string
          project_id: string
          summary: string
          type: string
          visibility?: string
        }
        Update: {
          actor_id?: string | null
          capture_id?: string | null
          created_at?: string
          id?: string
          organization_id?: string
          project_id?: string
          summary?: string
          type?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "activity_capture_id_fkey"
            columns: ["capture_id"]
            isOneToOne: false
            referencedRelation: "captures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_runs: {
        Row: {
          audio_seconds: number | null
          capture_id: string | null
          cost_usd: number | null
          created_at: string
          duration_ms: number | null
          error: string | null
          id: string
          input_tokens: number | null
          kind: string
          model: string | null
          organization_id: string
          output_tokens: number | null
          prompt_version: string | null
          raw_output: Json | null
        }
        ComputedFields: never
        Insert: {
          audio_seconds?: number | null
          capture_id?: string | null
          cost_usd?: number | null
          created_at?: string
          duration_ms?: number | null
          error?: string | null
          id?: string
          input_tokens?: number | null
          kind: string
          model?: string | null
          organization_id: string
          output_tokens?: number | null
          prompt_version?: string | null
          raw_output?: Json | null
        }
        Update: {
          audio_seconds?: number | null
          capture_id?: string | null
          cost_usd?: number | null
          created_at?: string
          duration_ms?: number | null
          error?: string | null
          id?: string
          input_tokens?: number | null
          kind?: string
          model?: string | null
          organization_id?: string
          output_tokens?: number | null
          prompt_version?: string | null
          raw_output?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_runs_capture_id_fkey"
            columns: ["capture_id"]
            isOneToOne: false
            referencedRelation: "captures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_runs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      capture_media: {
        Row: {
          capture_id: string
          created_at: string
          duration_seconds: number | null
          id: string
          kind: string
          mime_type: string | null
          organization_id: string
          position: number | null
          size_bytes: number | null
          storage_path: string
        }
        ComputedFields: never
        Insert: {
          capture_id: string
          created_at?: string
          duration_seconds?: number | null
          id?: string
          kind: string
          mime_type?: string | null
          organization_id: string
          position?: number | null
          size_bytes?: number | null
          storage_path: string
        }
        Update: {
          capture_id?: string
          created_at?: string
          duration_seconds?: number | null
          id?: string
          kind?: string
          mime_type?: string | null
          organization_id?: string
          position?: number | null
          size_bytes?: number | null
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "capture_media_capture_id_fkey"
            columns: ["capture_id"]
            isOneToOne: false
            referencedRelation: "captures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "capture_media_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      captures: {
        Row: {
          attempts: number
          attention: string | null
          audience: string
          author_id: string | null
          client_timezone: string | null
          created_at: string
          id: string
          idempotency_key: string
          last_error: string | null
          note_text: string | null
          organization_id: string
          processing_started_at: string | null
          project_id: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          submitted_at: string | null
          summary: string | null
          transcript: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          attention?: string | null
          audience?: string
          author_id?: string | null
          client_timezone?: string | null
          created_at?: string
          id?: string
          idempotency_key: string
          last_error?: string | null
          note_text?: string | null
          organization_id: string
          processing_started_at?: string | null
          project_id: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_at?: string | null
          summary?: string | null
          transcript?: string | null
        }
        Update: {
          attempts?: number
          attention?: string | null
          audience?: string
          author_id?: string | null
          client_timezone?: string | null
          created_at?: string
          id?: string
          idempotency_key?: string
          last_error?: string | null
          note_text?: string | null
          organization_id?: string
          processing_started_at?: string | null
          project_id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_at?: string | null
          summary?: string | null
          transcript?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "captures_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "captures_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      client_links: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          organization_id: string
          project_id: string
          revoked_at: string | null
          token: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id: string
          project_id: string
          revoked_at?: string | null
          token?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id?: string
          project_id?: string
          revoked_at?: string | null
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_links_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_links_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      client_messages: {
        Row: {
          body: string
          created_at: string
          id: string
          organization_id: string
          project_id: string
          read_at: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          organization_id: string
          project_id: string
          read_at?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          organization_id?: string
          project_id?: string
          read_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_messages_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_messages_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      client_updates: {
        Row: {
          body: string
          capture_id: string | null
          created_at: string
          id: string
          organization_id: string
          photo_paths: string[]
          project_id: string
          published_at: string
          published_by: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          capture_id?: string | null
          created_at?: string
          id?: string
          organization_id: string
          photo_paths?: string[]
          project_id: string
          published_at?: string
          published_by?: string | null
        }
        Update: {
          body?: string
          capture_id?: string | null
          created_at?: string
          id?: string
          organization_id?: string
          photo_paths?: string[]
          project_id?: string
          published_at?: string
          published_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_updates_capture_id_fkey"
            columns: ["capture_id"]
            isOneToOne: false
            referencedRelation: "captures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_updates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_updates_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      expenses: {
        Row: {
          amount_cents: number
          capture_id: string | null
          created_at: string
          created_by: string | null
          currency: string
          id: string
          organization_id: string
          project_id: string
          spent_on: string | null
          supplier: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          capture_id?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          id?: string
          organization_id: string
          project_id: string
          spent_on?: string | null
          supplier?: string | null
        }
        Update: {
          amount_cents?: number
          capture_id?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          id?: string
          organization_id?: string
          project_id?: string
          spent_on?: string | null
          supplier?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "expenses_capture_id_fkey"
            columns: ["capture_id"]
            isOneToOne: false
            referencedRelation: "captures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      memberships: {
        Row: {
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          organization_id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          organization_id: string
          role: string
          user_id: string
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          organization_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string
          id: string
          name: string
          trade: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          trade?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          trade?: string | null
        }
        Relationships: []
      }
      projects: {
        Row: {
          address: string | null
          client_email: string | null
          client_name: string | null
          client_phone: string | null
          created_at: string
          created_by: string | null
          id: string
          name: string
          organization_id: string
          status: string
          target_date: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          client_email?: string | null
          client_name?: string | null
          client_phone?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          organization_id: string
          status?: string
          target_date?: string | null
        }
        Update: {
          address?: string | null
          client_email?: string | null
          client_name?: string | null
          client_phone?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          organization_id?: string
          status?: string
          target_date?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "projects_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      proposed_changes: {
        Row: {
          after: Json | null
          before: Json | null
          capture_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          flags: string[]
          id: string
          organization_id: string
          project_id: string
          reason: string | null
          status: string
          target_id: string | null
          tier: number
          type: string
        }
        ComputedFields: never
        Insert: {
          after?: Json | null
          before?: Json | null
          capture_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          flags?: string[]
          id?: string
          organization_id: string
          project_id: string
          reason?: string | null
          status?: string
          target_id?: string | null
          tier: number
          type: string
        }
        Update: {
          after?: Json | null
          before?: Json | null
          capture_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          flags?: string[]
          id?: string
          organization_id?: string
          project_id?: string
          reason?: string | null
          status?: string
          target_id?: string | null
          tier?: number
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "proposed_changes_capture_id_fkey"
            columns: ["capture_id"]
            isOneToOne: false
            referencedRelation: "captures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposed_changes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposed_changes_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          assignee_id: string | null
          created_at: string
          due_date: string | null
          id: string
          organization_id: string
          position: number | null
          project_id: string
          status: string
          title: string
        }
        ComputedFields: never
        Insert: {
          assignee_id?: string | null
          created_at?: string
          due_date?: string | null
          id?: string
          organization_id: string
          position?: number | null
          project_id: string
          status?: string
          title: string
        }
        Update: {
          assignee_id?: string | null
          created_at?: string
          due_date?: string | null
          id?: string
          organization_id?: string
          position?: number | null
          project_id?: string
          status?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_all_tier2: { Args: { p_capture_id: string }; Returns: undefined }
      assign_task: {
        Args: { p_assignee?: string; p_task_id: string }
        Returns: undefined
      }
      claim_capture: {
        Args: { p_capture_id: string }
        Returns: {
          attempts: number
          attention: string | null
          audience: string
          author_id: string | null
          client_timezone: string | null
          created_at: string
          id: string
          idempotency_key: string
          last_error: string | null
          note_text: string | null
          organization_id: string
          processing_started_at: string | null
          project_id: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          submitted_at: string | null
          summary: string | null
          transcript: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "captures"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      create_organization: {
        Args: { p_full_name: string; p_name: string; p_trade: string }
        Returns: string
      }
      create_project: {
        Args: {
          p_address: string
          p_client_email: string
          p_client_name: string
          p_client_phone: string
          p_name: string
          p_organization_id: string
          p_target_date: string
          p_tasks: string[]
        }
        Returns: string
      }
      decide_change: {
        Args: { p_accept: boolean; p_after?: Json; p_change_id: string }
        Returns: undefined
      }
      mark_capture_seen: { Args: { p_capture_id: string }; Returns: undefined }
      publish_client_update: {
        Args: {
          p_body: string
          p_change_id: string
          p_confirm_money?: boolean
          p_photo_paths: string[]
        }
        Returns: undefined
      }
      save_capture_results: {
        Args: {
          p_activity_summary: string
          p_attention?: string
          p_capture_id: string
          p_changes: Json
          p_summary: string
          p_transcript: string
        }
        Returns: undefined
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
