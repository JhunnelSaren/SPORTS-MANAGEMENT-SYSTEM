import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import type { AuthUser, CanonicalRole, SystemSettings } from '@/types';

interface AuthContextValue {
  user: AuthUser | null;
  settings: SystemSettings;
  loading: boolean;
  signIn: (identifier: string, password: string) => Promise<AuthUser>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  hasRole: (...roles: CanonicalRole[]) => boolean;
}

const DEFAULT_SETTINGS: SystemSettings = {
  id: 'default',
  school_name: 'School / College Sports Department',
  system_name: 'SC-SMS Sports Management System',
  school_logo_url: null,
  login_logo_url: null,
  login_heading: 'PLEASE LOG IN',
  login_description: 'School & College Sports Portal — Sign in with your institutional credentials.',
  dashboard_header_label: 'SC-SMS',
  current_academic_year_id: null,
  academic_year: '2026-2027',
  semester: '1st Semester',
  primary_color: '#142B4A',
  secondary_color: '#2563EB',
  accent_color: '#F59E0B',
  allow_multi_sport_athletes: false,
  require_score_verification: true,
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);

  const refreshSettings = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token) {
      try {
        const res = await api.get<SystemSettings>('/api/settings');
        if (res?.id) {
          setSettings({ ...DEFAULT_SETTINGS, ...res });
          return;
        }
      } catch {
        // Fallback cleanly to public branding
      }
    }
    try {
      const pub = await api.get<Partial<SystemSettings>>('/api/auth/branding');
      if (pub) setSettings((prev) => ({ ...prev, ...pub }));
    } catch {
      // Ignore pre-login network edge case cleanly
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session?.access_token) {
      setUser(null);
      await refreshSettings();
      return;
    }
    try {
      const res = await api.get<{ user: AuthUser }>('/api/auth/me');
      setUser(res.user);
      await refreshSettings();
    } catch {
      setUser(null);
    }
  }, [refreshSettings]);

  useEffect(() => {
    let mounted = true;
    refreshProfile().finally(() => {
      if (mounted) setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        setUser(null);
      } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        refreshProfile();
      }
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [refreshProfile]);

  const signIn = useCallback(
    async (identifier: string, password: string) => {
      const resolved = await api.post<{ email: string }>(
        '/api/auth/resolve-login',
        { identifier: identifier.trim() },
        true
      );
      const { error } = await supabase.auth.signInWithPassword({
        email: resolved.email,
        password,
      });
      if (error) {
        throw new Error(error.message || 'Invalid login credentials.');
      }
      const me = await api.get<{ user: AuthUser }>('/api/auth/me');
      setUser(me.user);
      await refreshSettings();
      return me.user;
    },
    [refreshSettings]
  );

  const signOut = useCallback(async () => {
    await supabase.auth.signOut({ scope: 'local' });
    setUser(null);
  }, []);

  const hasRole = useCallback(
    (...roles: CanonicalRole[]) => Boolean(user && roles.includes(user.role)),
    [user]
  );

  return (
    <AuthContext.Provider
      value={{ user, settings, loading, signIn, signOut, refreshProfile, refreshSettings, hasRole }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
