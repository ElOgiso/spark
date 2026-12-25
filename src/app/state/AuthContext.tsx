import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import {
  bootstrapUserSession,
  isAuthBackendReady,
  isAuthRequired,
  restoreSession,
  signIn as sessionSignIn,
  signInWithOAuth as sessionSignInWithOAuth,
  signOut as sessionSignOut,
  signUp as sessionSignUp,
  subscribeToAuthState,
} from "../backend/sessionService";
import { markProfileOnboardingComplete } from "../backend/repositories/profileRepository";
import type { BrandRow, ProfileRow } from "../backend/database.types";
import {
  getBrandWorkspaceId,
  setActiveSessionBrand,
  clearAllStoredAccountTokens,
  setUserKnownBrands,
} from "../services/socialIntegrationService";
import {hasStoredSupabaseSession,loadAuthSnapshot,saveAuthSnapshot,clearAuthSnapshot} from "./resumeState";
type AuthSnapshot={user:User;profile:ProfileRow|null;brand:BrandRow|null;brands:BrandRow[];isOnboardingComplete:boolean};
const cachedSnapshot=()=>hasStoredSupabaseSession()?loadAuthSnapshot<AuthSnapshot>():null;

type AuthContextValue = {
  currentUser: User | null;
  session: Session | null;
  profile: ProfileRow | null;
  brand: BrandRow | null;
  brands: BrandRow[];
  role: "executive" | "admin";
  isAdmin: boolean;
  isSuperAdmin: boolean;
  accessStatus: "pending_approval" | "active" | "banned" | "rejected";
  isPendingApproval: boolean;
  isBanned: boolean;
  isRejected: boolean;
  creditBalance: number;
  loading: boolean;
  isAuthenticated: boolean;
  isConfigured: boolean;
  requireAuth: boolean;
  mode: "demo" | "authenticated";
  error: string | null;
  isOnboardingComplete: boolean;
  createWorkspaceModalOpen: boolean;
  openCreateWorkspaceModal: () => void;
  closeCreateWorkspaceModal: () => void;
  switchBrand: (brandId: string) => Promise<void>;
  deleteWorkspace: (brandId: string) => Promise<boolean>;
  refreshBrands: () => Promise<BrandRow[]>;
  setBrand: React.Dispatch<React.SetStateAction<BrandRow | null>>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, fullName?: string) => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signUpWithPassword: (email: string, password: string, fullName?: string) => Promise<void>;
  signInWithOAuth: (provider: "google" | "apple", customRedirectTo?: string) => Promise<void>;
  signOut: () => Promise<void>;
  sendPasswordResetEmail: (email: string) => Promise<{ error: string | null }>;
  resendVerificationEmail: (email: string) => Promise<{ error: string | null }>;
  markOnboardingComplete: (activeBrandId?: string, requirePersistedResult?: boolean) => Promise<void>;
  updateProfile: (displayName: string, email?: string) => void;
  refreshSession: () => Promise<void>;
  clearError: () => void;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function getStoredDemoUser(): User | null {
  try {
    const stored = localStorage.getItem("spark_demo_user");
    return stored ? JSON.parse(stored) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [snapshot]=useState(cachedSnapshot);
  const [profile, setProfile] = useState<ProfileRow | null>(snapshot?.profile??null);
  const [brand, setBrand] = useState<BrandRow | null>(snapshot?.brand??null);
  const [brands, setBrands] = useState<BrandRow[]>(snapshot?.brands??[]);
  const [createWorkspaceModalOpen, setCreateWorkspaceModalOpen] = useState(false);
  const [loading, setLoading] = useState(!snapshot);
  const [error, setError] = useState<string | null>(null);
  const [demoUser, setDemoUser] = useState<User | null>(() => getStoredDemoUser());

  // Cloud bootstrap is the single source of truth for onboarding completeness, backed by local cache
  const [isOnboardingComplete, setIsOnboardingComplete] = useState<boolean>(() => {
    try {
      if (typeof localStorage !== "undefined") {
        return snapshot?.isOnboardingComplete ?? localStorage.getItem("spark_onboarding_complete") === "true";
      }
    } catch {}
    return false;
  });

  const isConfigured = isAuthBackendReady();
  const requireAuth = isAuthRequired();

  // Synchronously evaluate active user from session, demoUser state, or localStorage
  const currentUser = useMemo(() => {
    if (session?.user) return session.user;
    if (snapshot?.user && hasStoredSupabaseSession()) return snapshot.user;
    if (!isConfigured) return demoUser ?? getStoredDemoUser();
    return null;
  }, [session, demoUser, isConfigured, snapshot]);

  const isAuthenticated = Boolean(currentUser);

  const inFlightBootstrapRef = React.useRef<Promise<any> | null>(null);
  const activeUserIdRef = React.useRef<string | null>(null);
  const retryCountRef = React.useRef(0);

  const bootstrap = useCallback(async (nextSession: Session | null) => {
    if (!nextSession?.user) {
      console.log("[SPARK AUTH] bootstrap: no session user in cloud");
      // DO NOT wipe local onboarding state or brand cache on cold start / background session probe!
      // Only explicit signOut should clear stored onboarding state.
      clearAuthSnapshot();setSession(null);setProfile(null);setBrand(null);setBrands([]);
      setActiveSessionBrand(null, null);
      setLoading(false);
      return null;
    }

    if (inFlightBootstrapRef.current) {
      return inFlightBootstrapRef.current;
    }

    const task = (async () => {
      if(!snapshot||snapshot.user.id!==nextSession.user.id)setLoading(true);
      console.log("[SPARK AUTH] session exists: true");
      console.log("[SPARK AUTH] user id:", nextSession.user.id);

      // Detect user boundary switch without explicit signOut (e.g. cross-session or tab swap)
      if (activeUserIdRef.current && activeUserIdRef.current !== nextSession.user.id) {
        console.log("[SPARK AUTH] User switch detected across sessions, clearing storage caches");
        clearAllStoredAccountTokens();
      }
      activeUserIdRef.current = nextSession.user.id;

      setSession(nextSession);

      try {
        console.log("[SPARK AUTH] profile bootstrap starting for user:", nextSession.user.id);
        const result = await bootstrapUserSession(nextSession.user);
        const profileLoaded = Boolean(result.profile);
        const isComplete = Boolean(result.isOnboardingComplete);

        console.log("[SPARK AUTH] profile loaded:", profileLoaded);
        console.log("[SPARK AUTH] onboarding_complete:", isComplete);

        setProfile(result.profile);
        setBrand(result.brand);
        setBrands(result.brands || []);
        setActiveSessionBrand(result.brand?.id || null, nextSession.user.id);
        setUserKnownBrands((result.brands || []).map((b) => b.id));
        setError(result.error);
        setIsOnboardingComplete(isComplete);
        saveAuthSnapshot({user:nextSession.user,profile:result.profile,brand:result.brand,brands:result.brands||[],isOnboardingComplete:isComplete});
        try {
          if (typeof localStorage !== "undefined") {
            if (isComplete) {
              localStorage.setItem("spark_onboarding_complete", "true");
            } else {
              localStorage.removeItem("spark_onboarding_complete");
            }
          }
        } catch {}

        return result;
      } catch (err: any) {
        console.warn("[SPARK AUTH] bootstrap error:", err);
        return null;
      } finally {
        setLoading(false);
      }
    })();

    inFlightBootstrapRef.current = task;
    try {
      return await task;
    } finally {
      inFlightBootstrapRef.current = null;
    }
  }, [snapshot]);

  const handleDemoSignIn = useCallback((email: string, fullName?: string, isNewUser: boolean = false) => {
    const name = fullName || email.split("@")[0] || "Creator";
    const demo: User = {
      id: `demo-${Date.now()}`,
      email: email,
      app_metadata: { provider: "email" },
      user_metadata: { full_name: name, display_name: name },
      aud: "authenticated",
      created_at: new Date().toISOString(),
    };
    localStorage.setItem("spark_demo_user", JSON.stringify(demo));
    setDemoUser(demo);
    if (!isNewUser) {
      setIsOnboardingComplete(true);
      try {
        localStorage.setItem("spark_onboarding_complete", "true");
      } catch {}
    }
  }, []);

  const refreshSession = useCallback(async () => {
    if (!isConfigured) {
      setLoading(false);
      return;
    }

    if(!snapshot)setLoading(true);
    try {
      console.log("[SPARK AUTH] refreshSession: restoring session from Supabase client storage");
      const result = await restoreSession();
      if (result.session) {
        console.log("[SPARK AUTH] session exists: true");
        console.log("[SPARK AUTH] user id:", result.session.user?.id);
        const bootRes = await bootstrap(result.session);
        if (bootRes?.error && retryCountRef.current < 1) {
          retryCountRef.current += 1;
          console.log("[SPARK AUTH] bootstrap encountered error, retrying refreshSession once...");
          await bootstrap(result.session);
        } else {
          retryCountRef.current = 0;
        }
      } else {
        console.log("[SPARK AUTH] session exists: false (no stored session found)");
        // Only clear if onAuthStateChange hasn't already received a session
        setSession((prev) => {
          if (prev) return prev;
          setProfile(null);
          setBrand(null);
          return null;
        });
      }
    } catch (err) {
      console.warn("[SPARK AUTH] Session restore notice:", err);
    } finally {
      setLoading(false);
    }
  }, [bootstrap, isConfigured]);

  useEffect(() => {
    if (!isConfigured) {
      setLoading(false);
      return () => {};
    }

    // Check for incoming OAuth redirect hash/query
    if (typeof window !== "undefined") {
      const hash = window.location.hash || "";
      const search = window.location.search || "";
      if (hash.includes("access_token") || search.includes("code=")) {
        console.log("[SPARK AUTH] OAuth redirect detected");
        setLoading(true);
      }
    }

    console.log("[SPARK AUTH] Subscribing to Supabase auth state changes");
    const unsubscribe = subscribeToAuthState((event, nextSession) => {
      console.log(`[SPARK AUTH] ${event}`);
      console.log("[SPARK AUTH] session exists:", Boolean(nextSession));
      if (nextSession?.user?.id) {
        console.log("[SPARK AUTH] user id:", nextSession.user.id);
      }

      if (event === "SIGNED_OUT") {
        setSession(null);
        setProfile(null);
        setBrand(null);
        setActiveSessionBrand(null, null);
        activeUserIdRef.current = null;
        setIsOnboardingComplete(false);
        clearAllStoredAccountTokens();clearAuthSnapshot();
        void import("./persistence").then(({ clearPersistedState }) => clearPersistedState());
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("spark-workspace-reset"));
        }
        setLoading(false);
        return;
      }

      if (!nextSession) {
        // Initial probe had no session yet; keep loading until restoreSession finishes
        return;
      }

      if(!snapshot||snapshot.user.id!==nextSession.user.id)setLoading(true);
      setSession(nextSession);

      // Trigger cloud bootstrap asynchronously
      void bootstrap(nextSession).finally(() => {
        // Clean up hash from URL cleanly without page reload once session is consumed
        if (typeof window !== "undefined" && window.location.hash.includes("access_token")) {
          try {
            window.history.replaceState(null, "", window.location.pathname + window.location.search);
          } catch {}
        }
        setLoading(false);
      });
    });

    // Initial session restore on mount
    void refreshSession();

    return () => {
      unsubscribe();
    };
  }, [bootstrap, isConfigured, refreshSession]);

  const signIn = useCallback(async (email: string, password: string) => {
    setError(null);
    setLoading(true);
    console.log("[SPARK AUTH] sign-in started for:", email);
    const targetEmail = email.trim() || "creator@spark.ai";
    if (!isConfigured) {
      handleDemoSignIn(targetEmail, undefined, false);
      setLoading(false);
      return;
    }
    try {
      const result = await sessionSignIn(targetEmail, password);
      console.log("[SPARK AUTH] sign-in result:", result.user ? "success" : "failed", result.error || "");
      if (result.error) {
        setError(result.error);
        throw new Error(result.error);
      }
      if (result.user) {
        const restoreRes = await restoreSession();
        if (restoreRes.session) {
          await bootstrap(restoreRes.session);
        }
      }
    } catch (err: any) {
      console.warn("[SPARK AUTH] signIn error:", err);
      setError(err?.message || "Sign in failed");
      throw err;
    } finally {
      setLoading(false);
    }
  }, [handleDemoSignIn, isConfigured, bootstrap]);

  const signUp = useCallback(async (email: string, password: string, fullName?: string) => {
    setError(null);
    setLoading(true);
    console.log("[SPARK AUTH] sign-up started for:", email);
    const targetEmail = email.trim() || "creator@spark.ai";
    if (!isConfigured) {
      handleDemoSignIn(targetEmail, fullName, true);
      setLoading(false);
      return;
    }
    try {
      const result = await sessionSignUp(targetEmail, password, fullName);
      console.log("[SPARK AUTH] sign-up result:", result.user ? "success" : "failed", result.error || "");
      if (result.error) {
        setError(result.error);
        throw new Error(result.error);
      }
      // Email confirmation required: Supabase created the user but issued no session. Do NOT pretend
      // the user is logged in (that caused the silent "form resets with no error" bug). Surface a
      // clear, actionable message and stop here so callers don't route into onboarding.
      if (result.needsEmailConfirmation) {
        const msg = "Account created. Please check your email to confirm your address, then sign in.";
        setError(msg);
        throw new Error(msg);
      }
      if (result.user) {
        const restoreRes = await restoreSession();
        if (restoreRes.session) {
          await bootstrap(restoreRes.session);
        }
      }
    } catch (err: any) {
      console.warn("[SPARK AUTH] signUp error:", err);
      setError(err?.message || "Sign up failed");
      throw err;
    } finally {
      setLoading(false);
    }
  }, [handleDemoSignIn, isConfigured, bootstrap]);

  const signInWithOAuth = useCallback(async (provider: "google" | "apple", customRedirectTo?: string) => {
    setError(null);
    setLoading(true);
    console.log("[SPARK AUTH] signInWithOAuth started for provider:", provider, "redirectTo:", customRedirectTo);
    if (!isConfigured) {
      handleDemoSignIn(`creator_${provider}@spark.ai`, `${provider.toUpperCase()} Creator`, false);
      setLoading(false);
      return;
    }
    try {
      const result = await sessionSignInWithOAuth(provider, customRedirectTo);
      if (result.error) {
        setError(result.error);
        throw new Error(result.error);
      }
    } catch (err: any) {
      console.warn("[SPARK AUTH] OAuth error:", err);
      setError(err?.message || "OAuth sign in failed");
      throw err;
    } finally {
      setLoading(false);
    }
  }, [handleDemoSignIn, isConfigured]);

  const signOut = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      if (isConfigured) {
        await sessionSignOut();
      }
      const { clearAllStoredAccountTokens } = await import("../services/socialIntegrationService");
      clearAllStoredAccountTokens();
      setActiveSessionBrand(null, null);
      activeUserIdRef.current = null;
      const { clearPersistedState } = await import("./persistence");
      clearPersistedState();
      if (typeof localStorage !== "undefined") {
        try {
          localStorage.removeItem("spark_social_account_tokens_v2");
          localStorage.removeItem("spark_current_brand_id");
          localStorage.removeItem("spark_current_brand_name");
          localStorage.removeItem("spark_current_user_id");
          localStorage.removeItem("spark_access_status");
          localStorage.removeItem("spark_user_role");
          localStorage.removeItem("spark_onboarding_complete");
          localStorage.removeItem("spark_demo_user");
        } catch {}
      }
      if (typeof sessionStorage !== "undefined") {
        try {
          sessionStorage.removeItem("spark_splash_played");
        } catch {}
      }
      setDemoUser(null);
      setSession(null);
      setProfile(null);
      setBrand(null);
      setBrands([]);
      setCreateWorkspaceModalOpen(false);
      setIsOnboardingComplete(false);

      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("spark-workspace-reset"));
      }
    } catch (err) {
      console.warn("[Spark Auth] signOut notice:", err);
    } finally {
      setLoading(false);
    }
  }, [isConfigured]);

  const sendReset = useCallback(async (email: string) => {
    const { sendPasswordResetEmail } = await import("../backend/sessionService");
    return sendPasswordResetEmail(email);
  }, []);

  const sendResendVerification = useCallback(async (email: string) => {
    const { resendVerification } = await import("../backend/sessionService");
    return resendVerification(email);
  }, []);

  const switchBrand = useCallback(async (brandId: string) => {
    if (!brandId) return;
    setLoading(true);
    try {
      let targetBrand = brands.find((b) => b.id === brandId);
      if (!targetBrand && isConfigured && currentUser?.id) {
        const { listBrandsForOwner } = await import("../backend/repositories/brandRepository");
        const bRes = await listBrandsForOwner(currentUser.id);
        if (bRes.data) {
          setBrands(bRes.data);
          targetBrand = bRes.data.find((b) => b.id === brandId);
        }
      }

      if (targetBrand) {
        setBrand(targetBrand);
        setActiveSessionBrand(targetBrand.id, currentUser?.id);
        try {
          localStorage.setItem("spark_current_brand_id", targetBrand.id);
          localStorage.setItem("spark_current_brand_name", targetBrand.name || "");
        } catch {}
      }

      if (currentUser?.id && isConfigured) {
        const { setActiveBrand } = await import("../backend/repositories/profileRepository");
        const res = await setActiveBrand(currentUser.id, brandId);
        if (res.data) {
          setProfile(res.data);
        }
      }

      // Hard reset in-memory state so previous workspace data is completely unloaded before new hydrate
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("spark-workspace-reset"));
      }
    } catch (err) {
      console.warn("[SPARK AUTH] switchBrand error:", err);
    } finally {
      setLoading(false);
    }
  }, [brands, currentUser, isConfigured]);

  const refreshBrands = useCallback(async (): Promise<BrandRow[]> => {
    if (!currentUser?.id || !isConfigured) return brands;
    try {
      const { listBrandsForOwner } = await import("../backend/repositories/brandRepository");
      const res = await listBrandsForOwner(currentUser.id);
      if (res.data) {
        setBrands(res.data);
        return res.data;
      }
    } catch (err) {
      console.warn("[SPARK AUTH] refreshBrands error:", err);
    }
    return brands;
  }, [currentUser, isConfigured, brands]);

  const openCreateWorkspaceModal = useCallback(() => {
    setCreateWorkspaceModalOpen(true);
  }, []);

  const closeCreateWorkspaceModal = useCallback(() => {
    setCreateWorkspaceModalOpen(false);
  }, []);

  const deleteWorkspace = useCallback(async (brandId: string): Promise<boolean> => {
    if (!brandId) return false;
    setLoading(true);
    try {
      const { deleteWorkspace: performDelete } = await import("../backend/workspaceSync");
      const success = await performDelete(brandId, currentUser?.id);

      const remainingBrands = brands.filter((b) => b.id !== brandId);
      setBrands(remainingBrands);

      if (brand?.id === brandId) {
        if (remainingBrands.length > 0) {
          await switchBrand(remainingBrands[0].id);
        } else {
          setBrand(null);
          setActiveSessionBrand(null, currentUser?.id);
          try {
            localStorage.removeItem("spark_current_brand_id");
            localStorage.removeItem("spark_current_brand_name");
          } catch {}
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("spark-workspace-reset"));
          }
          openCreateWorkspaceModal();
        }
      }
      return success;
    } catch (err) {
      console.warn("[SPARK AUTH] deleteWorkspace error:", err);
      return false;
    } finally {
      setLoading(false);
    }
  }, [brand, brands, currentUser, switchBrand, openCreateWorkspaceModal]);

  const userRole: "executive" | "admin" = useMemo(() => {
    const rawRole = (profile?.role || currentUser?.app_metadata?.role || currentUser?.user_metadata?.role || "").toLowerCase().trim();
    const isSuper = Boolean(profile?.is_super_admin || currentUser?.app_metadata?.is_super_admin || currentUser?.user_metadata?.is_super_admin);
    const hasAdminFlag = rawRole === "admin" || rawRole === "super_admin" || rawRole === "administrator" || rawRole === "owner" || isSuper;
    return hasAdminFlag ? "admin" : "executive";
  }, [profile?.role, profile?.is_super_admin, currentUser?.app_metadata, currentUser?.user_metadata]);

  const isAdmin = userRole === "admin" || Boolean(profile?.is_super_admin);
  const isSuperAdmin = Boolean(profile?.is_super_admin) || isAdmin;

  const userAccessStatus: "pending_approval" | "active" | "banned" | "rejected" = useMemo(() => {
    if (userRole === "admin") return "active";
    const rawStatus = (profile?.access_status || "").toLowerCase().trim();
    if (rawStatus === "pending_approval" || rawStatus === "banned" || rawStatus === "active" || rawStatus === "rejected") {
      return rawStatus as any;
    }
    return "active";
  }, [profile?.access_status, userRole]);

  const isPendingApproval = userAccessStatus === "pending_approval" && userRole !== "admin";
  const isBanned = userAccessStatus === "banned";
  const isRejected = userAccessStatus === "rejected";
  const creditBalance = Number(profile?.credit_balance ?? 0);

  useEffect(() => {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem("spark_user_role", userRole);
        if (profile?.access_status === "active" || userRole === "admin") {
          localStorage.setItem("spark_access_status", "active");
        } else if (profile?.access_status) {
          localStorage.setItem("spark_access_status", profile.access_status);
        }
      }
    } catch {}
  }, [userRole, profile?.access_status]);

  // Realtime access-status sync: subscribe to profile changes + poll while pending_approval
  useEffect(() => {
    const userId = currentUser?.id || session?.user?.id;
    if (!userId || !isConfigured) return;

    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let channelRef: any = null;

    const refreshAccessStatus = async () => {
      try {
        const { getSupabaseClient: getSb } = await import("../backend/supabaseClient");
        const sb = getSb();
        if (!sb) return;
        const { data } = await (sb.from("profiles") as any)
          .select("id, email, access_status, credit_balance, role, display_name, active_brand_id")
          .eq("id", userId)
          .maybeSingle();

        if (data?.access_status) {
          setProfile((prev) => {
            if (!prev) {
              return {
                id: userId,
                email: data.email || session?.user?.email || "creator@spark.ai",
                display_name: data.display_name || "Creator",
                full_name: data.display_name || "Creator",
                role: data.role || "executive",
                access_status: data.access_status,
                credit_balance: data.credit_balance ?? 0,
                active_brand_id: data.active_brand_id || null,
                avatar_url: null,
                onboarding_complete: true,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              };
            }
            return {
              ...prev,
              access_status: data.access_status,
              credit_balance: data.credit_balance ?? prev.credit_balance,
              role: data.role ?? prev.role,
            };
          });

          if (data.access_status === "active") {
            try {
              if (typeof localStorage !== "undefined") {
                localStorage.setItem("spark_access_status", "active");
              }
            } catch {}
          }
        }
      } catch (err) {
        console.warn("[AuthContext] realtime access poll notice:", err);
      }
    };

    // Setup Supabase Realtime subscription on user's profile row
    (async () => {
      try {
        const { getSupabaseClient: getSb } = await import("../backend/supabaseClient");
        const sb = getSb();
        if (!sb) return;
        channelRef = sb.channel(`profile-access-${userId}`)
          .on(
            "postgres_changes" as any,
            { event: "UPDATE", schema: "public", table: "profiles", filter: `id=eq.${userId}` },
            (payload: any) => {
              const row = payload?.new;
              if (row?.access_status) {
                setProfile((prev) => {
                  if (!prev) {
                    return {
                      id: userId,
                      email: row.email || session?.user?.email || "creator@spark.ai",
                      display_name: row.display_name || "Creator",
                      full_name: row.display_name || "Creator",
                      role: row.role || "executive",
                      access_status: row.access_status,
                      credit_balance: row.credit_balance ?? 0,
                      active_brand_id: row.active_brand_id || null,
                      avatar_url: null,
                      onboarding_complete: true,
                      created_at: new Date().toISOString(),
                      updated_at: new Date().toISOString(),
                    };
                  }
                  return { ...prev, ...row };
                });
                if (row.access_status === "active") {
                  try {
                    if (typeof localStorage !== "undefined") {
                      localStorage.setItem("spark_access_status", "active");
                    }
                  } catch {}
                }
              }
            }
          )
          .subscribe();
      } catch (err) {
        console.warn("[AuthContext] realtime channel setup notice:", err);
      }
    })();

    // Run immediate check on mount
    void refreshAccessStatus();

    // Poll every 4s while still pending_approval, and on window focus
    if (userAccessStatus === "pending_approval") {
      pollTimer = setInterval(refreshAccessStatus, 4000);
      window.addEventListener("focus", refreshAccessStatus);
    }

    return () => {
      if (pollTimer) clearInterval(pollTimer);
      if (userAccessStatus === "pending_approval") {
        window.removeEventListener("focus", refreshAccessStatus);
      }
      if (channelRef) {
        (async () => {
          try {
            const { getSupabaseClient: getSb } = await import("../backend/supabaseClient");
            const sb = getSb();
            if (sb) sb.removeChannel(channelRef);
          } catch {}
        })();
      }
    };
  }, [currentUser?.id, session?.user?.id, isConfigured, userAccessStatus]);

  const markOnboardingComplete = useCallback(async (activeBrandId?: string, requirePersistedResult = false) => {
    const targetUserId = currentUser?.id || session?.user?.id;
    const targetBrandId = activeBrandId || brand?.id || getBrandWorkspaceId() || undefined;
    // Access gating is configurable: default to active self-serve signup so legitimate creators
    // land immediately on their dashboard. Only enforce freeze if explicitly configured with VITE_REQUIRE_ADMIN_APPROVAL="true".
    const requireAdminApproval = import.meta.env.VITE_REQUIRE_ADMIN_APPROVAL === "true";
    const isAlreadyActive = profile?.access_status === "active";
    const targetAccessStatus = userRole === "admin" || isAlreadyActive || !requireAdminApproval ? "active" : "pending_approval";

    if (requirePersistedResult && (!targetUserId || !isConfigured)) {
      throw new Error("Your onboarding status could not be saved. Please retry.");
    }
    if (targetUserId && isConfigured) {
      try {
        const res = await markProfileOnboardingComplete(targetUserId, targetBrandId, targetAccessStatus);
        if (res.data && (!requirePersistedResult || (res.data.id===targetUserId && res.data.onboarding_complete===true))) {
          setProfile(res.data);
        } else if (requirePersistedResult) {
          throw new Error("Your onboarding status could not be saved. Please retry.");
        }
        if (targetBrandId) {
          const { updateBrand } = await import("../backend/repositories/brandRepository");
          void updateBrand(targetBrandId, {
            settings: { is_draft: false },
          });
        }
      } catch (err) {
        console.warn("[Spark Auth] markProfileOnboardingComplete notice:", err);
        if (requirePersistedResult) throw err;
      }
    }

    if (targetBrandId && targetUserId) {
      setActiveSessionBrand(targetBrandId, targetUserId);
    }

    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem("spark_onboarding_complete", "true");
        localStorage.setItem("spark_access_status", targetAccessStatus);
        localStorage.setItem("spark_user_role", userRole);
      }
    } catch {}

    setIsOnboardingComplete(true);
  }, [currentUser, session, isConfigured, brand, userRole, profile?.access_status]);

  const updateProfile = useCallback((displayName: string, email?: string) => {
    const targetEmail = email || currentUser?.email || "creator@spark.ai";
    setProfile((prev) => ({
      id: prev?.id || currentUser?.id || `user-${Date.now()}`,
      display_name: displayName,
      full_name: displayName,
      role: prev?.role || "Director",
      avatar_url: prev?.avatar_url || null,
      email: targetEmail,
      active_brand_id: prev?.active_brand_id || brand?.id || null,
      onboarding_complete: prev?.onboarding_complete ?? true,
      created_at: prev?.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString()
    }));

    if (currentUser) {
      const updatedUser = {
        ...currentUser,
        email: targetEmail,
        user_metadata: {
          ...currentUser.user_metadata,
          full_name: displayName,
          display_name: displayName
        }
      };
      localStorage.setItem("spark_demo_user", JSON.stringify(updatedUser));
      setDemoUser(updatedUser);

      // Persist to canonical profile repository when backend is configured
      void import("../backend/repositories/profileRepository").then(({ updateProfile: persistProfile }) => {
        void persistProfile(currentUser.id, { display_name: displayName }).catch((err) => {
          console.warn("[AuthContext] Profile cloud persist skipped:", err);
        });
      });
    }
  }, [currentUser, brand]);

  const value = useMemo<AuthContextValue>(() => ({
    currentUser,
    session,
    profile,
    brand,
    brands,
    role: userRole,
    isAdmin,
    isSuperAdmin,
    accessStatus: userAccessStatus,
    isPendingApproval,
    isBanned,
    isRejected,
    creditBalance,
    loading,
    isAuthenticated,
    isConfigured,
    requireAuth,
    mode: currentUser ? "authenticated" : "demo",
    error: error ?? null,
    isOnboardingComplete,
    createWorkspaceModalOpen,
    openCreateWorkspaceModal,
    closeCreateWorkspaceModal,
    switchBrand,
    deleteWorkspace,
    refreshBrands,
    setBrand,
    signIn,
    signUp,
    signInWithPassword: signIn,
    signUpWithPassword: signUp,
    signInWithOAuth,
    signOut,
    sendPasswordResetEmail: sendReset,
    resendVerificationEmail: sendResendVerification,
    markOnboardingComplete,
    updateProfile,
    refreshSession,
    clearError: () => setError(null),
  }), [
    brand,
    brands,
    closeCreateWorkspaceModal,
    createWorkspaceModalOpen,
    creditBalance,
    currentUser,
    deleteWorkspace,
    error,
    isAdmin,
    isBanned,
    isConfigured,
    isOnboardingComplete,
    isPendingApproval,
    isRejected,
    isSuperAdmin,
    isAuthenticated,
    loading,
    markOnboardingComplete,
    openCreateWorkspaceModal,
    profile,
    refreshBrands,
    refreshSession,
    requireAuth,
    sendReset,
    sendResendVerification,
    session,
    signIn,
    signInWithOAuth,
    signOut,
    signUp,
    switchBrand,
    updateProfile,
    userAccessStatus,
    userRole,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
