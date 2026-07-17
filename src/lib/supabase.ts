import { createClient } from '@supabase/supabase-js';
import type { CategoryId } from './schedule';

export type UserRole = 'user' | 'admin';

export type ProfileRow = {
  id: string;
  display_name: string;
  role: UserRole;
  created_at: string;
  updated_at: string;
};

export type ScheduleSlotRow = {
  id: string;
  owner_id: string;
  category: CategoryId;
  starts_at: string;
  ends_at: string;
  description: string;
  created_at: string;
  updated_at: string;
};

export type ScheduleSlot = ScheduleSlotRow & {
  profiles: Pick<ProfileRow, 'display_name' | 'role'> | null;
};

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow;
        Insert: {
          id: string;
          display_name: string;
          role?: UserRole;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          display_name?: string;
          role?: UserRole;
          updated_at?: string;
        };
        Relationships: [];
      };
      schedule_slots: {
        Row: ScheduleSlotRow;
        Insert: {
          id?: string;
          owner_id: string;
          category: CategoryId;
          starts_at: string;
          ends_at: string;
          description?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          category?: CategoryId;
          starts_at?: string;
          ends_at?: string;
          description?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'schedule_slots_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: {
      is_admin: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = isSupabaseConfigured
  ? createClient<Database>(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        persistSession: true,
      },
    })
  : null;

export function getRedirectUrl() {
  return new URL(import.meta.env.BASE_URL, window.location.href).toString();
}
