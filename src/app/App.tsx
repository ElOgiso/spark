import React, { useState, useEffect, useRef } from "react";
import { Navigation } from "./components/Navigation";
import { SparkHome } from "./components/SparkHome";
import { MySpark } from "./components/MySpark";
import { ViralSparks } from "./components/ViralSparks";
import { ReviewCenter } from "./components/ReviewCenter";
import { CreativeReview } from "./components/CreativeReview";
import { Calendar } from "./components/Calendar";
import { Analytics } from "./components/Analytics";
import { MorePage } from "./components/MorePage";
import { MoreSubPages, FullLegalPage } from "./components/MoreSubPages";
import { MobileHome } from "./components/mobile/MobileHome";
import { MobileMySpark } from "./components/mobile/MobileMySpark";
import { MobileViralSparks } from "./components/mobile/MobileViralSparks";
import { MobileMore } from "./components/mobile/MobileMore";
import { MobileAnalytics } from "./components/mobile/MobileAnalytics";
import { MobileReview } from "./components/mobile/MobileReview";
import { MobileApp } from "./components/mobile/MobileApp";
import { useDeviceType, detectDevice } from "./hooks/useDeviceType";
import { SparkProvider, useSpark } from "./state/SparkContext";
import { InstallPrompt } from "./components/InstallPrompt";
import { AuthProvider, useAuth, getStoredDemoUser } from "./state/AuthContext";
import { AuthGate } from "./components/auth/AuthGate";
import { AIChatModal } from "./components/AIChatModal";
import { AuthPanel } from "./components/auth/AuthPanel";
import { SparkChatWelcome, BrandGenesisFlow, BrandGenesisData } from "./components/onboarding/BrandGenesisFlow";
import { SplashReel } from "./components/splash/SplashReel";
import { SparkLogo } from "./components/SparkLogo";
import { GoogleCallbackPage } from "./components/auth/GoogleCallbackPage";
import { XCallbackPage } from "./components/auth/XCallbackPage";
import { AdminPlaceholderPage } from "./components/admin/AdminPlaceholderPage";
import { AdminLoginPage } from "./components/admin/AdminLoginPage";
import { AccessGateFreeze } from "./components/auth/AccessGateFreeze";
import { getBrandWorkspaceId } from "./services/socialIntegrationService";
import { isUuid } from "./backend/mappers/workspaceMappers";

import {getStoredTheme} from "./theme";
import {SparkV16Navigation} from "./components/muse/SparkV16Navigation";
import {SparkV16Settings} from "./components/muse/SparkV16Settings";
import {SparkV16Studio} from "./components/muse/SparkV16Studio";
import "./components/muse/spark-v16.css";

const requireAuth = import.meta.env.VITE_REQUIRE_AUTH === "true";

export type ViewState =
  | "auth"
  | "welcome"
  | "onboarding"
  | "meet_team"
  | "workspace_creation"
  | "workspace_ready"
  | "dashboard";

/**
 * PublicRoute Guard: Accessible ONLY when user == null (/auth)
 */
function PublicRoute({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  if (auth.loading) return <HydrationSplash />;
  if (auth.isAuthenticated) return <HydrationSplash />; // Transition safely to dashboard without flashing blank
  return <>{children}</>;
}

/**
 * ProtectedRoute Guard: Accessible ONLY when user != null (/)
 */
function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  if (auth.loading) return <HydrationSplash />;
  if (!auth.isAuthenticated) return <HydrationSplash />; // Transition safely to auth view without flashing blank
  return <>{children}</>;
}

import { MainLogoAnimated } from "./components/ui/SparkAnimatedLogo";

/**
 * Hydration Splash: Shown during initial session restoration (never flashes public screens)
 */
function HydrationSplash() {
  return (
    <div className="h-screen w-screen bg-[#0B0F17] flex items-center justify-center text-center p-6 select-none relative overflow-hidden">
      <div className="animate-in fade-in duration-300 flex flex-col items-center gap-4">
        <MainLogoAnimated size={96} />
        <p className="text-[11px] font-medium tracking-widest text-purple-300/60 uppercase pt-2 animate-pulse">
          Looking for your spark...
        </p>
      </div>
    </div>
  );
}

function AppContent() {
  const auth = useAuth();
  const { updateBrand, initializeBrandGenesis } = useSpark();

  // Synchronously evaluate user existence strictly from auth context
  const isUserAuthenticated = auth.isAuthenticated;
  const eligibleFirstChat = Boolean(auth.isAuthenticated && auth.brand?.id && auth.brand.owner_id === auth.currentUser?.id && !auth.error && !auth.isAdmin && !auth.isPendingApproval && !auth.isBanned && !auth.isRejected && !auth.isOnboardingComplete);
  const [theme,setTheme]=useState(getStoredTheme);
  useEffect(()=>{const sync=()=>setTheme(getStoredTheme());window.addEventListener("spark_theme_change",sync);window.addEventListener("storage",sync);return()=>{window.removeEventListener("spark_theme_change",sync);window.removeEventListener("storage",sync);};},[]);
  const v16=theme==="spark_chat";
  const [chatRoot,setChatRoot]=useState(()=>typeof window==="undefined"||["/","/chat","/auth"].includes(window.location.pathname.replace(/\/$/,"")||"/"));
  const priorV16=useRef(v16);
  useEffect(()=>{if(v16&&!priorV16.current)setChatRoot(true);priorV16.current=v16;},[v16]);
  const [welcomeDoneScope,setWelcomeDoneScope]=useState<string|null>(null);
  const [firstChatScope, setFirstChatScope] = useState<string | null>(null);
  const [firstChatDismissedScope,setFirstChatDismissedScope]=useState<string|null>(null);
  const firstScope = auth.currentUser?.id && auth.brand?.id ? auth.currentUser.id + ":" + auth.brand.id : null;
  const welcomeKey=firstScope?"spark_v16_welcome_seen:"+firstScope:null;
  const welcomeSeen=Boolean(welcomeKey&&(welcomeDoneScope===firstScope||(()=>{try{return localStorage.getItem(welcomeKey)==="1";}catch{return false;}})()));
  const showWelcome=v16&&eligibleFirstChat&&!welcomeSeen;
  const v16Agreement=(auth.brand?.audience as any)?.settings;
  const v16NeedsConsent=eligibleFirstChat&&!(v16Agreement?.chat_legal_agreement_version==="existing-genesis-v1"&&Number.isFinite(Date.parse(v16Agreement?.chat_legal_accepted_at||"")));
  const finishWelcome=()=>{if(welcomeKey){try{localStorage.setItem(welcomeKey,"1");}catch{}setWelcomeDoneScope(firstScope);}setChatRoot(true);};
  const priorV16Scope=useRef(firstScope);
  useEffect(()=>{if(priorV16Scope.current&&priorV16Scope.current!==firstScope)setChatRoot(true);priorV16Scope.current=firstScope;},[firstScope]);
  const firstChatOpen = Boolean(firstScope && firstChatDismissedScope!==firstScope && (eligibleFirstChat || firstChatScope === firstScope) && !auth.isPendingApproval && !auth.isBanned && !auth.isRejected);
  useEffect(() => {
    if (eligibleFirstChat && firstScope) setFirstChatScope(firstScope);
    else if (!auth.isAuthenticated) {setFirstChatScope(null);setFirstChatDismissedScope(null);}
  }, [eligibleFirstChat, firstScope, auth.isAuthenticated]);

  // Initialize viewState directly from cloud auth context
  const [viewState, setViewState] = useState<ViewState>(() => {
    const hasBrands = (auth.brands && auth.brands.length > 0) || Boolean(auth.brand);
    return isUserAuthenticated ? (auth.isOnboardingComplete || hasBrands ? "dashboard" : "onboarding") : "auth";
  });

  const [genesisData, setGenesisData] = useState<BrandGenesisData>({
    brandName: "",
    creatorName: "",
    niche: "",
    audience: "",
    goal: "",
    platforms: [],
    tone: "",
    vision: "",
    visualStyle: "",
    productionMode: "hybrid",
    automationMode: "balanced",
    reviewRequired: true,
  });

  const [currentPage, setCurrentPage] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const path = window.location.pathname.replace(/\/$/, "") || "/";
      if (path.startsWith("/admin")) {
        return path;
      }
      return path || "/";
    }
    return "/";
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handlePopState = () => {
      const path = window.location.pathname.replace(/\/$/, "") || "/";
      setCurrentPage(path);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);
  const deviceType = useDeviceType();

  // Social Media OAuth detection (YouTube Shorts / X publishing connect ONLY — NOT Supabase Login)
  const getSocialOAuthProvider = (): "google" | "x" | null => {
    if (typeof window === "undefined") return null;
    const pathname = window.location.pathname.replace(/\/$/, "") || "/";
    const params = new URLSearchParams(window.location.search);
    const flag = (params.get("spark_oauth") || "").toLowerCase();
    const state = params.get("state") || "";
    const hasCode = Boolean(params.get("code"));

    // 1. Dedicated YouTube Shorts publishing connector callback
    if (pathname === "/auth/google/callback" || flag === "youtube" || (hasCode && state.startsWith("spark_oauth_youtube"))) {
      return "google";
    }

    // 2. Dedicated Twitter / X publishing connector callback
    if (pathname === "/auth/x/callback" || flag === "x" || flag === "twitter" || (hasCode && state.startsWith("spark_oauth_x"))) {
      return "x";
    }

    return null;
  };

  // Splash sequence state: check if already played in session or if on OAuth route
  const [splashDone, setSplashDone] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    const pathname = window.location.pathname.replace(/\/$/, "") || "/";
    const params = new URLSearchParams(window.location.search);
    const flag = (params.get("spark_oauth") || "").toLowerCase();
    const state = params.get("state") || "";
    const hasCode = Boolean(params.get("code"));
    if (
      pathname.startsWith("/auth/google") ||
      pathname.startsWith("/auth/x") ||
      pathname.startsWith("/auth/callback") ||
      flag === "google" ||
      flag === "youtube" ||
      flag === "x" ||
      flag === "twitter" ||
      (hasCode && state.startsWith("spark_oauth_"))
    ) {
      return true;
    }
    try {
      return sessionStorage.getItem("spark_splash_played") === "true";
    } catch {
      return false;
    }
  });

  // Strict Routing Authority & URL Sync
  useEffect(() => {
    if (!auth.loading) {
      const pathname =
        typeof window !== "undefined" ? window.location.pathname : "";
      const search =
        typeof window !== "undefined" ? window.location.search : "";
      const hash =
        typeof window !== "undefined" ? window.location.hash : "";

      // Never rewrite OAuth callback URLs or in-flight OAuth token hashes / query bounces
      if (
        pathname.startsWith("/auth/google") ||
        pathname.startsWith("/auth/x") ||
        pathname.startsWith("/auth/callback") ||
        search.includes("spark_oauth=") ||
        search.includes("code=") ||
        hash.includes("access_token")
      ) {
        return;
      }

      if (isUserAuthenticated) {
        if (pathname.startsWith("/admin")) {
          setCurrentPage(pathname);
        } else if (window.history && window.history.replaceState && !pathname.startsWith("/auth/")) {
          if (!v16 && !search.includes("resume_onboarding") && pathname !== "/") {
            window.history.replaceState({}, "", "/");
          }
        }

        const isUserAdmin = Boolean(
          auth.isAdmin ||
          auth.isSuperAdmin ||
          (auth.profile?.role || "").toLowerCase().includes("admin") ||
          Boolean(auth.profile?.is_super_admin) ||
          (auth.currentUser?.app_metadata?.role || "").toLowerCase().includes("admin") ||
          (auth.currentUser?.user_metadata?.role || "").toLowerCase().includes("admin")
        );

        const hasOwnedBrands = (auth.brands && auth.brands.length > 0) || Boolean(auth.brand);

        if (isUserAdmin && (currentPage.startsWith("/admin") || !auth.brand)) {
          console.log("[SPARK AUTH] routing: ADMIN CONSOLE");
          setViewState("dashboard");
        } else if (auth.error && !hasOwnedBrands) {
          console.log("[SPARK AUTH] routing: BOOTSTRAP BRAND QUERY ERROR / STAY ON HYDRATION");
        } else if (!auth.isOnboardingComplete && !hasOwnedBrands) {
          console.log("[SPARK AUTH] routing: GENESIS");
          setViewState((prev) => (prev === "auth" || prev === "dashboard" ? "onboarding" : prev));
        } else if (auth.isPendingApproval || auth.isBanned || auth.isRejected) {
          console.log("[SPARK AUTH] routing: ACCESS GATE FREEZE");
          setViewState("dashboard");
        } else {
          console.log("[SPARK AUTH] routing: DASHBOARD");
          const hasResumeOnboarding = search.includes("resume_onboarding");
          const isAdditional = Boolean(auth.createWorkspaceModalOpen);
          if (!hasResumeOnboarding && !isAdditional) {
            setViewState("dashboard");
          } else {
            setViewState((prev) => (prev === "auth" ? "dashboard" : prev));
          }
        }
      } else {
        console.log("[SPARK AUTH] routing: AUTH");
        if (window.history && window.history.replaceState && !pathname.startsWith("/auth/")) {
          window.history.replaceState({}, "", "/auth");
        }
        setViewState("auth");
        if (typeof sessionStorage !== "undefined" && sessionStorage.getItem("spark_splash_played") !== "true") {
          const search = typeof window !== "undefined" ? window.location.search : "";
          if (
            !pathname.startsWith("/auth/google") &&
            !pathname.startsWith("/auth/x") &&
            !pathname.startsWith("/auth/callback") &&
            !search.includes("code=") &&
            !search.includes("spark_oauth=")
          ) {
            setSplashDone(false);
          }
        }
      }
    }
  }, [isUserAuthenticated, auth.loading, auth.isOnboardingComplete, auth.brand, auth.brands, auth.error, auth.isAdmin, auth.isPendingApproval, auth.isBanned, currentPage]);

  const handleAuthSuccess = async (email?: string, name?: string, mode?: "signin" | "signup") => {
    console.log("[SPARK AUTH] handleAuthSuccess called for:", email, "mode:", mode);
    if (email || name) {
      const creatorName = name || email?.split("@")[0] || "Creator";
      setGenesisData((prev) => ({
        ...prev,
        creatorName,
      }));
      // The verified sign-up profile already carries the submitted name in auth metadata.
    }

    if (auth.isAdmin || currentPage.startsWith("/admin")) {
      console.log("[SPARK AUTH] routing → Admin Console");
      if (window.history && window.history.replaceState) {
        window.history.replaceState({}, "", "/admin/inbox");
      }
      setCurrentPage("/admin/inbox");
      setViewState("dashboard");
      return;
    }

    if (window.history && window.history.replaceState) {
      window.history.replaceState({}, "", "/");
    }

    const isComplete = auth.isOnboardingComplete;
    console.log("[SPARK AUTH] routing →", isComplete ? "Spark Dashboard" : "Brand Genesis");
    setCurrentPage("/");setChatRoot(true);
    setViewState("dashboard");
  };

  const genesisCompletedInSessionRef = useRef(false);

  const handleEnterDashboard = async (data?: BrandGenesisData) => {
    const finalData = data || genesisData;
    auth.updateProfile(finalData.creatorName || "Creator");
    const isAdditional = finalData.mode === "additional_workspace";

    if ((!auth.isOnboardingComplete && !genesisCompletedInSessionRef.current) || isAdditional) {
      if (!isAdditional) {
        genesisCompletedInSessionRef.current = true;
      }
      try {
        if (!finalData.alreadyInitialized) {
          await Promise.race([
            initializeBrandGenesis(finalData),
            new Promise((resolve) => setTimeout(resolve, 8000)),
          ]);
        }
        const targetBrandId = auth.brand?.id || getBrandWorkspaceId();
        if (!isAdditional && targetBrandId && isUuid(targetBrandId)) {
          await auth.markOnboardingComplete(targetBrandId);
        }
        await auth.refreshBrands();
      } catch (err) {
        console.warn("[App] handleEnterDashboard genesis notice:", err);
      }
    }
    if (window.history && window.history.replaceState) {
      window.history.replaceState({}, "", "/my-spark");
    }
    setCurrentPage("/my-spark");
    setViewState("dashboard");
  };

  const renderDesktopPage = () => {
    const pageBase = currentPage.split("?")[0];
    switch (pageBase) {
      case "/":
        return <SparkHome onNavigate={setCurrentPage} />;
      case "/my-spark/legacy":
      case "/my-spark":
      case "my-spark":
        return <MySpark onNavigate={setCurrentPage} />;
      case "/viral-sparks":
      case "viral-sparks":
        return <ViralSparks onNavigate={setCurrentPage} />;
      case "/review/legacy":
      case "/review":
      case "review":
        return <ReviewCenter onNavigate={setCurrentPage} />;
      case "/review/creative":
        return (
          <CreativeReview
            onNavigate={setCurrentPage}
            onBack={() => setCurrentPage("/review")}
            currentPage={currentPage}
          />
        );
      case "/calendar":
        return <Calendar onNavigate={setCurrentPage} />;
      case "/analytics":
        return <Analytics onNavigate={setCurrentPage} />;
      case "/more/legacy":
      case "/more":
        return <MorePage onNavigate={setCurrentPage} />;
      case "/more/theme":
      case "/more/assets":
      case "/more/memory":
      case "/more/marketer":
      case "/more/accounts":
      case "/more/billing":
      case "/more/api":
      case "/more/integrations":
      case "/more/ai-preferences":
      case "/more/credit-control":
      case "/more/generation-controls":
      case "/more/production-settings":
      case "/more/team":
      case "/more/legal":
      case "/more/support":
      case "/more/notifications":
      case "/more/privacy":
        return <MoreSubPages onNavigate={setCurrentPage} subPath={currentPage} />;
      case "/terms":
        return <FullLegalPage onNavigate={setCurrentPage} type="terms" />;
      case "/privacy":
        return <FullLegalPage onNavigate={setCurrentPage} type="privacy" />;
      case "/admin":
      case "/admin/inbox":
      case "/admin/people":
      case "/admin/credits":
      case "/admin/coupons":
      case "admin":
        if (!auth.isAdmin) {
          return <SparkHome onNavigate={setCurrentPage} />;
        }
        return <AdminPlaceholderPage currentPath={currentPage} onNavigate={setCurrentPage} />;
      default:
        return <SparkHome onNavigate={setCurrentPage} />;
    }
  };

  const renderContent = () => {
    // 0. Social platform OAuth callbacks (YouTube Shorts / X account connect ONLY)
    const socialOAuthProvider = getSocialOAuthProvider();
    if (socialOAuthProvider === "google") {
      return <GoogleCallbackPage />;
    }
    if (socialOAuthProvider === "x") {
      return <XCallbackPage />;
    }

    // 1. Session Restoration / Hydration State (Minimal HydrationSplash only)
    // Do not route to Genesis while auth.loading or bootstrap brand query is in flight / errored with no brands
    const hasOwnedBrands = (auth.brands && auth.brands.length > 0) || Boolean(auth.brand);
    if (isUserAuthenticated && !auth.loading && !hasOwnedBrands && auth.error) {
      return <ProtectedRoute><div className="h-screen w-screen bg-[#0B0F17] flex flex-col items-center justify-center text-center p-6 gap-4">
        <MainLogoAnimated size={96}/>
        <p role="alert" className="text-sm text-purple-200">Your workspace could not be verified. Nothing has been changed.</p>
        <button type="button" className="rounded-lg bg-purple-600 px-4 py-2 text-sm text-white" onClick={()=>void auth.refreshSession()}>Retry</button>
        <button type="button" className="text-sm text-purple-200" onClick={()=>void auth.signOut()}>Sign out</button>
      </div></ProtectedRoute>;
    }
    if (auth.loading || (isUserAuthenticated && !hasOwnedBrands && (!auth.profile && !auth.isOnboardingComplete))) {
      return <HydrationSplash />;
    }

    // Evaluate device type synchronously on first authenticated paint
    const currentDevice = detectDevice();

    // 2. Authenticated Session Exists
    if (isUserAuthenticated) {
      // Evaluate admin authority comprehensively
      const isUserAdmin = Boolean(
        auth.isAdmin ||
        auth.isSuperAdmin ||
        (auth.profile?.role || "").toLowerCase().includes("admin") ||
        Boolean(auth.profile?.is_super_admin) ||
        (auth.currentUser?.app_metadata?.role || "").toLowerCase().includes("admin") ||
        (auth.currentUser?.user_metadata?.role || "").toLowerCase().includes("admin")
      );

      // A1. Admin standalone route check for verified admin
      if (isUserAdmin && (currentPage.startsWith("/admin") || (!auth.isOnboardingComplete && !auth.brand))) {
        const targetAdminPath = currentPage === "/admin" || currentPage === "/admin/" ? "/admin/inbox" : currentPage;
        return (
          <ProtectedRoute>
            <AdminPlaceholderPage currentPath={targetAdminPath} onNavigate={setCurrentPage} />
          </ProtectedRoute>
        );
      }

      // A2. Admin standalone route access for authenticated non-admin -> Show dedicated rejection screen with switch-account button
      if (currentPage.startsWith("/admin") && !isUserAdmin) {
        return (
          <AdminLoginPage
            onSuccess={() => {
              if (window.history && window.history.replaceState) {
                window.history.replaceState({}, "", "/admin/inbox");
              }
              setCurrentPage("/admin/inbox");
            }}
          />
        );
      }

      // Initial workspace is provisioned by authenticated bootstrap. Never create a second
      // onboarding spine or fake a workspace if provisioning is not yet verified.
      if (!hasOwnedBrands) return <HydrationSplash />;

      // C. Non-admin user who completed onboarding but access is pending, rejected, or banned -> Access Gate Freeze
      if (!auth.isAdmin && (auth.isPendingApproval || auth.isBanned || auth.isRejected)) {
        return (
          <ProtectedRoute>
            <AccessGateFreeze
              status={auth.accessStatus}
              onSignOut={() => void auth.signOut()}
            />
          </ProtectedRoute>
        );
      }

      // D. Additional Workspace Creation Modal (for existing authenticated user)
      if (auth.createWorkspaceModalOpen) {
        return (
          <ProtectedRoute>
            <BrandGenesisFlow
              mode="additional_workspace"
              onDraftChange={setGenesisData}
              onCancel={() => auth.closeCreateWorkspaceModal()}
              onComplete={(data) => {
                auth.closeCreateWorkspaceModal();
                if (data) {
                  setGenesisData(data);
                  void handleEnterDashboard({ ...data, mode: "additional_workspace" });
                } else {
                  void handleEnterDashboard();
                }
              }}
            />
          </ProtectedRoute>
        );
      }

      // New default presentation, same AuthGate, workspace, chat and production controllers.
      if(v16 && auth.brand?.owner_id===auth.currentUser?.id && !auth.error){
        const navigateV16=(path:string)=>{if(path==="/chat"){setChatRoot(true);return;}setCurrentPage(path);setChatRoot(false);};
        if(showWelcome)return <ProtectedRoute><SparkChatWelcome onBegin={finishWelcome}/></ProtectedRoute>;
        if(chatRoot||currentPage==="/chat"||v16NeedsConsent)return <ProtectedRoute><AIChatModal key={firstScope!} isOpen={true} onboardingEntry={eligibleFirstChat} v16Root onClose={()=>{setChatRoot(false);if(currentPage==="/chat")setCurrentPage("/");}} onNavigate={navigateV16}/></ProtectedRoute>;
        const renderV16Page=()=>{
          if(currentPage==="/more"||currentPage==="/more/theme")return <SparkV16Settings onNavigate={navigateV16} initialTheme={currentPage==="/more/theme"}/>;
          if(currentPage==="/"||currentPage==="/my-spark"||currentPage==="/studio"||currentPage==="/review")return <SparkV16Studio mode={currentPage==="/"?"home":currentPage==="/my-spark"?"projects":"studio"} key={firstScope+currentPage} review={currentPage==="/review"} onNavigate={navigateV16}/>;
          if(currentDevice==="mobile"||deviceType==="mobile"){
            switch(currentPage.split("?")[0]){
              case "/":return <MobileHome onNavigate={navigateV16}/>;
              case "/my-spark/legacy":return <MobileMySpark onNavigate={navigateV16}/>;
              case "/viral-sparks":return <MobileViralSparks onNavigate={navigateV16}/>;
              case "/review/legacy":return <MobileReview onNavigate={navigateV16}/>;
              case "/analytics":return <MobileAnalytics onNavigate={navigateV16}/>;
              case "/more/legacy":return <MobileMore onNavigate={navigateV16}/>;
            }
          }
          return renderDesktopPage();
        };
        return <ProtectedRoute><div className="spark-v16-workspace">
          <aside className="v16-workspace-sidebar">
            <div className="v16-side-brand"><span className="v16-brand-icon">✦</span><span><b>Spark</b><small>Media OS</small></span></div>
            <button className="v16-side-new" onClick={()=>navigateV16("/chat")}>＋ &nbsp; Chat with Spark</button>
            <SparkV16Navigation path={currentPage} onNavigate={navigateV16}/>
            <button className="v16-side-profile" onClick={()=>navigateV16("/more")}><span className="v16-brand-icon">{(auth.profile?.display_name||"S").slice(0,1)}</span><span><b>{auth.profile?.display_name||"Account"}</b><small>{auth.brand?.name||"Workspace"}</small></span><span aria-hidden>⚙</span></button>
          </aside>
          <main className="spark-v16-page">{renderV16Page()}</main>
        </div></ProtectedRoute>;
      }

      // E. Returning user whose onboarding is complete and active -> straight to dashboard
      if (currentDevice === "mobile" || deviceType === "mobile") {
        return (
          <ProtectedRoute>
            <MobileApp />
          </ProtectedRoute>
        );
      }

      return (
        <ProtectedRoute>
          <div className="h-screen overflow-hidden flex bg-background text-foreground antialiased">
            <Navigation currentPath={currentPage} onNavigate={setCurrentPage} />
            <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
              {renderDesktopPage()}
            </div>
          </div>
        </ProtectedRoute>
      );
    }

    // 3. Unauthenticated / No Session (Logged out / strangers)
    const isAdminRoute = currentPage.startsWith("/admin") ||
      (typeof window !== "undefined" && window.location.pathname.startsWith("/admin"));

    if (isAdminRoute) {
      return (
        <PublicRoute>
          <AdminLoginPage
            onSuccess={() => {
              if (window.history && window.history.replaceState) {
                window.history.replaceState({}, "", "/admin/inbox");
              }
              setCurrentPage("/admin/inbox");
            }}
          />
        </PublicRoute>
      );
    }

    // Optional donor marketing splash reel once per cold start (sessionStorage), then Login
    if (!splashDone) {
      return (
        <SplashReel
          onDone={() => {
            try {
              sessionStorage.setItem("spark_splash_played", "true");
            } catch {}
            setSplashDone(true);
          }}
        />
      );
    }

    // Unauthenticated -> AuthPanel / Login only (never onboard while logged out)
    return (
      <PublicRoute>
        <AuthPanel isFullScreen onSuccess={handleAuthSuccess} />
      </PublicRoute>
    );
  };

  return (
    <AuthGate requireAuth={requireAuth} appOwnsRouting={auth.isAuthenticated}>
      {renderContent()}
      {!v16 && firstChatOpen && !auth.loading && !auth.error && auth.brand?.owner_id===auth.currentUser?.id && !auth.createWorkspaceModalOpen && !getSocialOAuthProvider() && !currentPage.startsWith("/admin") && <AIChatModal key={firstScope!} isOpen={true} onboardingEntry onClose={() => { setFirstChatDismissedScope(firstScope);setFirstChatScope(null); }} onNavigate={setCurrentPage} />}
      <InstallPrompt />
    </AuthGate>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <SparkProvider>
        <AppContent />
      </SparkProvider>
    </AuthProvider>
  );
}
