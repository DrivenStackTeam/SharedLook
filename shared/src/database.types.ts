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
    PostgrestVersion: "17.2"
  }
  public: {
    Tables: {
      activation_codes: {
        Row: {
          code_hash: string
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: string
          label: string | null
          max_uses: number
          plan: string | null
          revoked_at: string | null
          seat_limit: number | null
          use_count: number
        }
        ComputedFields: never
        Insert: {
          code_hash: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          label?: string | null
          max_uses?: number
          plan?: string | null
          revoked_at?: string | null
          seat_limit?: number | null
          use_count?: number
        }
        Update: {
          code_hash?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          label?: string | null
          max_uses?: number
          plan?: string | null
          revoked_at?: string | null
          seat_limit?: number | null
          use_count?: number
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          actor_kind: string | null
          actor_link_id: string | null
          actor_user_id: string | null
          details: Json | null
          id: number
          occurred_at: string
          project_id: string | null
          request_ip: unknown
          target_id: string | null
          target_type: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_kind?: string | null
          actor_link_id?: string | null
          actor_user_id?: string | null
          details?: Json | null
          id?: never
          occurred_at?: string
          project_id?: string | null
          request_ip?: unknown
          target_id?: string | null
          target_type?: string | null
          workspace_id?: string | null
        }
        Update: {
          action?: string
          actor_kind?: string | null
          actor_link_id?: string | null
          actor_user_id?: string | null
          details?: Json | null
          id?: never
          occurred_at?: string
          project_id?: string | null
          request_ip?: unknown
          target_id?: string | null
          target_type?: string | null
          workspace_id?: string | null
        }
        Relationships: []
      }
      checklist_equipment: {
        Row: {
          checklist_id: string
          equipment_id: string
          project_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          checklist_id: string
          equipment_id: string
          project_id: string
          workspace_id: string
        }
        Update: {
          checklist_id?: string
          equipment_id?: string
          project_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checklist_equipment_checklist_id_project_id_workspace_id_fkey"
            columns: ["checklist_id", "project_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "checklists"
            referencedColumns: ["id", "project_id", "workspace_id"]
          },
          {
            foreignKeyName: "checklist_equipment_equipment_id_project_id_fkey"
            columns: ["equipment_id", "project_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id", "project_id"]
          },
        ]
      }
      checklist_items: {
        Row: {
          answered_at: string | null
          answered_by_participant_id: string | null
          answered_by_user_id: string | null
          checklist_id: string
          equipment_id: string | null
          help_text: string | null
          id: string
          position: number
          project_id: string
          requires_photo: boolean
          result: string
          result_note: string | null
          text: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          answered_at?: string | null
          answered_by_participant_id?: string | null
          answered_by_user_id?: string | null
          checklist_id: string
          equipment_id?: string | null
          help_text?: string | null
          id?: string
          position: number
          project_id: string
          requires_photo?: boolean
          result?: string
          result_note?: string | null
          text: string
          workspace_id: string
        }
        Update: {
          answered_at?: string | null
          answered_by_participant_id?: string | null
          answered_by_user_id?: string | null
          checklist_id?: string
          equipment_id?: string | null
          help_text?: string | null
          id?: string
          position?: number
          project_id?: string
          requires_photo?: boolean
          result?: string
          result_note?: string | null
          text?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checklist_items_answered_by_participant_id_fkey"
            columns: ["answered_by_participant_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checklist_items_checklist_id_project_id_workspace_id_fkey"
            columns: ["checklist_id", "project_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "checklists"
            referencedColumns: ["id", "project_id", "workspace_id"]
          },
          {
            foreignKeyName: "checklist_items_equipment_id_project_id_fkey"
            columns: ["equipment_id", "project_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id", "project_id"]
          },
        ]
      }
      checklist_template_items: {
        Row: {
          help_text: string | null
          id: string
          position: number
          requires_photo: boolean
          template_id: string
          text: string
        }
        ComputedFields: never
        Insert: {
          help_text?: string | null
          id?: string
          position: number
          requires_photo?: boolean
          template_id: string
          text: string
        }
        Update: {
          help_text?: string | null
          id?: string
          position?: number
          requires_photo?: boolean
          template_id?: string
          text?: string
        }
        Relationships: [
          {
            foreignKeyName: "checklist_template_items_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "checklist_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      checklist_templates: {
        Row: {
          archived_at: string | null
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          name: string
          stage_kind: string
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          stage_kind: string
          workspace_id?: string | null
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          stage_kind?: string
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "checklist_templates_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      checklists: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          assignee_user_id: string | null
          created_at: string
          id: string
          instructions: string | null
          participant_id: string | null
          project_id: string
          stage_id: string
          status: string
          submitted_at: string | null
          template_id: string | null
          title: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          assignee_user_id?: string | null
          created_at?: string
          id?: string
          instructions?: string | null
          participant_id?: string | null
          project_id: string
          stage_id: string
          status?: string
          submitted_at?: string | null
          template_id?: string | null
          title: string
          workspace_id: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          assignee_user_id?: string | null
          created_at?: string
          id?: string
          instructions?: string | null
          participant_id?: string | null
          project_id?: string
          stage_id?: string
          status?: string
          submitted_at?: string | null
          template_id?: string | null
          title?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checklists_participant_id_project_id_fkey"
            columns: ["participant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "checklists_project_id_workspace_id_fkey"
            columns: ["project_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "checklists_stage_id_project_id_fkey"
            columns: ["stage_id", "project_id"]
            isOneToOne: false
            referencedRelation: "stages"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "checklists_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "checklist_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      equipment: {
        Row: {
          created_at: string
          description: string | null
          id: string
          import_batch_id: string | null
          manufacturer: string | null
          model: string | null
          po_number: string | null
          project_id: string
          quantity: number
          serial_number: string | null
          service_contact_name: string | null
          service_contact_phone: string | null
          source: string
          tag: string | null
          updated_at: string
          warranty_months: number | null
          warranty_summary: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          import_batch_id?: string | null
          manufacturer?: string | null
          model?: string | null
          po_number?: string | null
          project_id: string
          quantity?: number
          serial_number?: string | null
          service_contact_name?: string | null
          service_contact_phone?: string | null
          source?: string
          tag?: string | null
          updated_at?: string
          warranty_months?: number | null
          warranty_summary?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          import_batch_id?: string | null
          manufacturer?: string | null
          model?: string | null
          po_number?: string | null
          project_id?: string
          quantity?: number
          serial_number?: string | null
          service_contact_name?: string | null
          service_contact_phone?: string | null
          source?: string
          tag?: string | null
          updated_at?: string
          warranty_months?: number | null
          warranty_summary?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "equipment_project_id_workspace_id_fkey"
            columns: ["project_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      equipment_internal: {
        Row: {
          equipment_id: string
          internal_note: string | null
          sell_price_cents: number | null
          unit_cost_cents: number | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          equipment_id: string
          internal_note?: string | null
          sell_price_cents?: number | null
          unit_cost_cents?: number | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          equipment_id?: string
          internal_note?: string | null
          sell_price_cents?: number | null
          unit_cost_cents?: number | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "equipment_internal_equipment_id_workspace_id_fkey"
            columns: ["equipment_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      memberships: {
        Row: {
          created_at: string
          id: string
          invited_by: string | null
          is_owner: boolean
          role: string
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          invited_by?: string | null
          is_owner?: boolean
          role: string
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          invited_by?: string | null
          is_owner?: boolean
          role?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      participants: {
        Row: {
          company_name: string | null
          created_at: string
          created_by: string | null
          email: string | null
          full_name: string
          id: string
          phone: string | null
          preferred_channel: string
          project_id: string
          removed_at: string | null
          type: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          company_name?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          full_name: string
          id?: string
          phone?: string | null
          preferred_channel?: string
          project_id: string
          removed_at?: string | null
          type: string
          workspace_id: string
        }
        Update: {
          company_name?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          full_name?: string
          id?: string
          phone?: string | null
          preferred_channel?: string
          project_id?: string
          removed_at?: string | null
          type?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "participants_project_id_workspace_id_fkey"
            columns: ["project_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      platform_admins: {
        Row: {
          created_at: string
          created_by: string | null
          note: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          note?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          note?: string | null
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          full_name: string
          notify_by: string
          phone: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          full_name: string
          notify_by?: string
          phone?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          full_name?: string
          notify_by?: string
          phone?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      project_assignments: {
        Row: {
          assigned_by: string | null
          created_at: string
          project_id: string
          user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_by?: string | null
          created_at?: string
          project_id: string
          user_id: string
          workspace_id: string
        }
        Update: {
          assigned_by?: string | null
          created_at?: string
          project_id?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_assignments_project_id_workspace_id_fkey"
            columns: ["project_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      projects: {
        Row: {
          created_at: string
          created_by: string | null
          customer_name: string | null
          external_ref: string | null
          handed_off_at: string | null
          id: string
          name: string
          site_address: string | null
          site_city: string | null
          site_postal_code: string | null
          site_state: string | null
          status: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          customer_name?: string | null
          external_ref?: string | null
          handed_off_at?: string | null
          id?: string
          name: string
          site_address?: string | null
          site_city?: string | null
          site_postal_code?: string | null
          site_state?: string | null
          status?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          customer_name?: string | null
          external_ref?: string | null
          handed_off_at?: string | null
          id?: string
          name?: string
          site_address?: string | null
          site_city?: string | null
          site_postal_code?: string | null
          site_state?: string | null
          status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "projects_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      stages: {
        Row: {
          completed_at: string | null
          completed_by: string | null
          created_at: string
          id: string
          kind: string
          name: string
          position: number
          project_id: string
          release_mode: string
          released_at: string | null
          released_by: string | null
          status: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          id?: string
          kind: string
          name: string
          position: number
          project_id: string
          release_mode?: string
          released_at?: string | null
          released_by?: string | null
          status?: string
          workspace_id: string
        }
        Update: {
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          id?: string
          kind?: string
          name?: string
          position?: number
          project_id?: string
          release_mode?: string
          released_at?: string | null
          released_by?: string | null
          status?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stages_project_id_workspace_id_fkey"
            columns: ["project_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      timeline_events: {
        Row: {
          actor_kind: string
          actor_name: string | null
          actor_participant_id: string | null
          actor_user_id: string | null
          checklist_id: string | null
          created_at: string
          id: string
          project_id: string
          stage_id: string | null
          summary: string
          type: string
          visible_to_collaborators: boolean
          visible_to_link: boolean
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          actor_kind?: string
          actor_name?: string | null
          actor_participant_id?: string | null
          actor_user_id?: string | null
          checklist_id?: string | null
          created_at?: string
          id?: string
          project_id: string
          stage_id?: string | null
          summary: string
          type: string
          visible_to_collaborators?: boolean
          visible_to_link?: boolean
          workspace_id: string
        }
        Update: {
          actor_kind?: string
          actor_name?: string | null
          actor_participant_id?: string | null
          actor_user_id?: string | null
          checklist_id?: string | null
          created_at?: string
          id?: string
          project_id?: string
          stage_id?: string | null
          summary?: string
          type?: string
          visible_to_collaborators?: boolean
          visible_to_link?: boolean
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "timeline_events_actor_participant_id_fkey"
            columns: ["actor_participant_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timeline_events_checklist_id_fkey"
            columns: ["checklist_id"]
            isOneToOne: false
            referencedRelation: "checklists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timeline_events_project_id_workspace_id_fkey"
            columns: ["project_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "timeline_events_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "stages"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_limits: {
        Row: {
          activation_code_id: string | null
          plan: string
          seat_limit: number | null
          sms_monthly_limit: number | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          activation_code_id?: string | null
          plan?: string
          seat_limit?: number | null
          sms_monthly_limit?: number | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          activation_code_id?: string | null
          plan?: string
          seat_limit?: number | null
          sms_monthly_limit?: number | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_limits_activation_code_id_fkey"
            columns: ["activation_code_id"]
            isOneToOne: false
            referencedRelation: "activation_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_limits_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          activated_at: string | null
          business_activities: string[]
          business_activities_other: string | null
          created_at: string
          created_by: string | null
          id: string
          name: string
          state: string | null
          status: string
          status_reason: string | null
          suspended_at: string | null
        }
        ComputedFields: never
        Insert: {
          activated_at?: string | null
          business_activities?: string[]
          business_activities_other?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          state?: string | null
          status?: string
          status_reason?: string | null
          suspended_at?: string | null
        }
        Update: {
          activated_at?: string | null
          business_activities?: string[]
          business_activities_other?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          state?: string | null
          status?: string
          status_reason?: string | null
          suspended_at?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      add_checklist_item: {
        Args: {
          p_checklist: string
          p_help_text?: string
          p_requires_photo?: boolean
          p_text: string
        }
        Returns: string
      }
      add_stage: {
        Args: { p_position?: number; p_project: string; p_template: string }
        Returns: string
      }
      create_project: {
        Args: {
          p_customer?: string
          p_external_ref?: string
          p_name: string
          p_site_address?: string
          p_site_city?: string
          p_site_postal_code?: string
          p_site_state?: string
          p_workspace: string
        }
        Returns: string
      }
      create_workspace: {
        Args: {
          p_activities: string[]
          p_name: string
          p_other?: string
          p_state: string
        }
        Returns: string
      }
      import_equipment: {
        Args: { p_project: string; p_rows: Json }
        Returns: Json
      }
      move_stage: {
        Args: { p_position: number; p_stage: string }
        Returns: undefined
      }
      platform_add_admin: {
        Args: { p_actor?: string; p_note?: string; p_user: string }
        Returns: undefined
      }
      platform_create_activation_code: {
        Args: {
          p_actor?: string
          p_code_hash: string
          p_expires_at?: string
          p_label: string
          p_max_uses?: number
          p_plan?: string
          p_seat_limit?: number
        }
        Returns: string
      }
      platform_revoke_activation_code: {
        Args: { p_actor?: string; p_code: string }
        Returns: undefined
      }
      platform_set_workspace_status: {
        Args: {
          p_actor?: string
          p_reason?: string
          p_status: string
          p_workspace: string
        }
        Returns: undefined
      }
      redeem_activation_code: {
        Args: { p_code_hash: string; p_user: string; p_workspace: string }
        Returns: string
      }
      remove_checklist_item: { Args: { p_item: string }; Returns: undefined }
      remove_stage: { Args: { p_stage: string }; Returns: undefined }
      rename_stage: {
        Args: { p_name: string; p_stage: string }
        Returns: undefined
      }
      set_checklist_equipment: {
        Args: { p_checklist: string; p_equipment: string[] }
        Returns: undefined
      }
      set_checklist_participant: {
        Args: { p_checklist: string; p_participant: string }
        Returns: undefined
      }
      update_checklist_item: {
        Args: {
          p_help_text?: string
          p_item: string
          p_requires_photo?: boolean
          p_text: string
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
