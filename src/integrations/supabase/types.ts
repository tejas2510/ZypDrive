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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      admin_log: {
        Row: {
          action: string
          admin_email: string
          created_at: string
          id: number
          target: string | null
          value: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          admin_email: string
          created_at?: string
          id?: never
          target?: string | null
          value?: string | null
        }
        Update: {
          action?: string
          admin_email?: string
          created_at?: string
          id?: never
          target?: string | null
          value?: string | null
        }
        Relationships: []
      }
      admins: {
        Row: {
          added_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          user_id: string
        }
        Update: {
          added_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "admins_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "riders"
            referencedColumns: ["user_id"]
          },
        ]
      }
      company_domains: {
        Row: {
          created_at: string
          domain: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          domain: string
          status?: string
        }
        Update: {
          created_at?: string
          domain?: string
          status?: string
        }
        Relationships: []
      }
      contact_messages: {
        Row: {
          created_at: string
          email: string
          id: string
          message: string
          name: string
          phone: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          message: string
          name: string
          phone?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          message?: string
          name?: string
          phone?: string | null
        }
        Relationships: []
      }
      didit_webhook_events: {
        Row: {
          event_id: string
          received_at: string
        }
        ComputedFields: never
        Insert: {
          event_id: string
          received_at?: string
        }
        Update: {
          event_id?: string
          received_at?: string
        }
        Relationships: []
      }
      kyc_verifications: {
        Row: {
          created_at: string
          decision: Json | null
          id: string
          last_event_at: string | null
          reason: string | null
          session_id: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decision?: Json | null
          id?: string
          last_event_at?: string | null
          reason?: string | null
          session_id?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          decision?: Json | null
          id?: string
          last_event_at?: string | null
          reason?: string | null
          session_id?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "kyc_verifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "riders"
            referencedColumns: ["user_id"]
          },
        ]
      }
      password_reset_sends: {
        Row: {
          created_at: string
          email: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
        }
        Update: {
          created_at?: string
          email?: string
        }
        Relationships: []
      }
      rider_details: {
        Row: {
          address_differs: boolean
          emergency_name: string
          emergency_phone: string
          phone: string | null
          plan: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          address_differs?: boolean
          emergency_name: string
          emergency_phone: string
          phone?: string | null
          plan: string
          updated_at?: string
          user_id: string
        }
        Update: {
          address_differs?: boolean
          emergency_name?: string
          emergency_phone?: string
          phone?: string | null
          plan?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rider_details_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "riders"
            referencedColumns: ["user_id"]
          },
        ]
      }
      rider_documents: {
        Row: {
          path: string
          reason: string | null
          status: string
          type: string
          uploaded_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          path: string
          reason?: string | null
          status?: string
          type: string
          uploaded_at?: string
          user_id: string
        }
        Update: {
          path?: string
          reason?: string | null
          status?: string
          type?: string
          uploaded_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rider_documents_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "riders"
            referencedColumns: ["user_id"]
          },
        ]
      }
      rider_payments: {
        Row: {
          enabled: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rider_payments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "riders"
            referencedColumns: ["user_id"]
          },
        ]
      }
      work_email_codes: {
        Row: {
          attempts: number
          code_hash: string
          created_at: string
          email: string
          id: number
          used: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          code_hash: string
          created_at?: string
          email: string
          id?: never
          used?: boolean
          user_id: string
        }
        Update: {
          attempts?: number
          code_hash?: string
          created_at?: string
          email?: string
          id?: never
          used?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_email_codes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "riders"
            referencedColumns: ["user_id"]
          },
        ]
      }
      work_email_verifications: {
        Row: {
          domain: string
          email: string
          user_id: string
          verified_at: string
        }
        ComputedFields: never
        Insert: {
          domain: string
          email: string
          user_id: string
          verified_at?: string
        }
        Update: {
          domain?: string
          email?: string
          user_id?: string
          verified_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_email_verifications_domain_fkey"
            columns: ["domain"]
            isOneToOne: false
            referencedRelation: "company_domains"
            referencedColumns: ["domain"]
          },
          {
            foreignKeyName: "work_email_verifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "riders"
            referencedColumns: ["user_id"]
          },
        ]
      }
    }
    Views: {
      riders: {
        Row: {
          documents_status: string | null
          emergency_name: string | null
          emergency_phone: string | null
          kyc_reason: string | null
          kyc_status: string | null
          last_sign_in_at: string | null
          login_blocked: boolean | null
          login_email: string | null
          payment_enabled: boolean | null
          payment_switch: boolean | null
          plan: string | null
          reverify_by: string | null
          signed_up_at: string | null
          user_id: string | null
          work_email: string | null
          work_email_status: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      admin_riders: {
        Args: Record<PropertyKey, never>
        Returns: {
          documents_status: string | null
          emergency_name: string | null
          emergency_phone: string | null
          kyc_reason: string | null
          kyc_status: string | null
          last_sign_in_at: string | null
          login_blocked: boolean | null
          login_email: string | null
          payment_enabled: boolean | null
          payment_switch: boolean | null
          plan: string | null
          reverify_by: string | null
          signed_up_at: string | null
          user_id: string | null
          work_email: string | null
          work_email_status: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "riders"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      allow_password_reset: { Args: { p_email: string }; Returns: boolean }
      confirm_work_email_code: {
        Args: { p_code: string; p_user_id: string }
        Returns: string
      }
      create_work_email_code: {
        Args: { p_code: string; p_email: string; p_user_id: string }
        Returns: string
      }
      prices: { Args: never; Returns: { fee: number; gst_rate: number; monthly_price: number }[] }
      my_invoices: {
        Args: Record<PropertyKey, never>
        Returns: { id: string; issued_on: string; number: string; total: number }[]
      }
      my_payments: {
        Args: Record<PropertyKey, never>
        Returns: {
          amount: number
          id: string
          is_refund: boolean
          method: string
          paid_on: string
          purpose: string
          reference: string | null
        }[]
      }
      change_count: { Args: { p_team: boolean }; Returns: number }
      has_password: { Args: never; Returns: boolean }
      my_journey: {
        Args: never
        Returns: {
          decided_on: string | null
          documents_on: string | null
          paid_amount: number | null
          paid_on: string | null
          refunded_on: string | null
          signed_up_on: string
          verified_on: string | null
        }[]
      }
      my_progress: {
        Args: Record<PropertyKey, never>
        Returns: {
          can_pay: boolean
          claim_problem: string | null
          coupon_code: string | null
          days_late: number | null
          decision: string | null
          decision_reason: string | null
          documents_status: string
          ended_on: string | null
          fee: number | null
          fee_off: number | null
          bill_off: number
          refunded_total: number
          first_due: number | null
          first_gst: number | null
          first_month: number | null
          first_paid: boolean
          gst_rate: number
          kyc_status: string | null
          later_gst: number | null
          later_months: number | null
          monthly_price: number | null
          next_due: string | null
          paid_total: number
          payment_blocked: boolean
          payment_claimed: boolean
          plan: string | null
          rent_due: number | null
          started_on: string | null
        }[]
      }
      payment_details: {
        Args: Record<PropertyKey, never>
        Returns: {
          account_name: string | null
          account_number: string | null
          bank_name: string | null
          ifsc: string | null
          payee_name: string | null
          upi_id: string | null
        }[]
      }
      remove_my_coupon: { Args: never; Returns: boolean }
      required_documents: {
        Args: { p_address_differs: boolean; p_plan: string }
        Returns: string[]
      }
      subscribe_again: { Args: never; Returns: boolean }
      use_coupon: {
        Args: { p_code: string }
        Returns: string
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
