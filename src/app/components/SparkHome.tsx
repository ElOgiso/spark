import { useEffect, useMemo, useState } from "react";
import { useSpark } from "../state/SparkContext";
import { useAuth } from "../state/AuthContext";
import { TopBar } from "./TopBar";
import { AIChatModal } from "./AIChatModal";
import { SparkHomeView } from "./SparkHomeView";
import { OriginalSparkClassicDesktop } from "./OriginalSparkClassicDesktop";
import { OriginalSparkMediaDesktop } from "./OriginalSparkMediaDesktop";
import { OriginalSparkClassicMobile } from "./mobile/OriginalSparkClassicMobile";
import { OriginalSparkMediaMobile } from "./mobile/OriginalSparkMediaMobile";
import { VideoFullscreenModal } from "./VideoFullscreenModal";
import type { OriginalHomeProps } from "./OriginalSparkHomeData";
import { getStoredTheme } from "../theme";
import { projectSparkHome } from "../services/production/ui/sparkHomeProjection";
import { resolveSparkUseCase, useCaseDefinition } from "../domain/sparkExperience";
import "../../styles/spark-home.css";

/** Single workspace controller; historic themes are presentation only. */
export function SparkHome({ onNavigate, compactChrome = false }: { onNavigate: (path: string) => void; compactChrome?: boolean }) {
  const spark = useSpark();
  const auth = useAuth();
  const [chatOpen, setChatOpen] = useState(false);
  const [theme, setTheme] = useState(getStoredTheme);
  const [video, setVideo] = useState<{videoUrl:string;title:string;productionId:string}|null>(null);
  const brand = spark.brand;
  const brandId = auth.brand?.id || brand?.id;
  const sameWorkspace = !auth.brand || brand?.id === auth.brand.id;
  useEffect(() => {
    setChatOpen(false);setVideo(null);
  }, [brandId,auth.currentUser?.id]);
  useEffect(()=>{
    const sync=()=>setTheme(getStoredTheme());
    window.addEventListener("spark_theme_change",sync);
    window.addEventListener("storage",sync);
    return ()=>{window.removeEventListener("spark_theme_change",sync);window.removeEventListener("storage",sync);};
  },[]);
  const status = auth.loading || !sameWorkspace || (auth.isAuthenticated && spark.workspaceLoad.brandId !== brandId)
    ? "loading" : spark.workspaceLoad.status;
  const hasWorkspace=status==="ready"||status==="local";
  const model = useMemo(() => projectSparkHome({
    brandId, productions: hasWorkspace ? spark.productions || [] : [], reviews: hasWorkspace ? spark.reviewItems || [] : [], jobs: hasWorkspace ? spark.publishJobs || [] : [],
  }), [brandId,hasWorkspace,spark.productions,spark.reviewItems,spark.publishJobs]);
  const props: OriginalHomeProps = {
    brandId, brandName: auth.brand?.name || (sameWorkspace ? brand?.name : "") || "Your Spark",
    userDisplayName:auth.profile?.display_name||auth.currentUser?.email?.split("@")[0]||"Creator",
    purpose:sameWorkspace ? brand?.purpose||"" : "",
    useCase:sameWorkspace ? useCaseDefinition(resolveSparkUseCase(brand)).label:"Workspace",
    model,status,error:spark.workspaceLoad.error||auth.error||undefined,onNavigate,onChat:()=>setChatOpen(true),onRefresh:spark.refreshWorkspace,
    accounts:hasWorkspace?spark.accounts||[]:[],viralSparks:hasWorkspace?spark.viralSparks||[]:[],memoryItems:hasWorkspace?spark.memoryItems||[]:[],
    researchSourceCount:hasWorkspace?(spark.researchSources||[]).length:0,reviews:hasWorkspace?spark.reviewItems||[]:[],
    onPlay:(videoUrl,title,productionId)=>{if(hasWorkspace&&model.productions.some(p=>p.id===productionId))setVideo({videoUrl,title,productionId});}
  };
  const media=theme==="spark_media";
  const Presentation=media?(compactChrome?OriginalSparkMediaMobile:OriginalSparkMediaDesktop):(compactChrome?OriginalSparkClassicMobile:OriginalSparkClassicDesktop);
  return <>
    {!compactChrome && (!media || !hasWorkspace) ? <TopBar onNavigate={onNavigate}/> : null}
    {!hasWorkspace?<SparkHomeView {...props}/>:<>
      {status==="local"&&<p role="status" className="px-4 py-2 text-xs text-muted-foreground">Local workspace · not cloud-verified</p>}
      <Presentation {...props}/>
    </>}
    <AIChatModal key={String(auth.currentUser?.id)+":"+String(brandId)} isOpen={chatOpen} onClose={()=>setChatOpen(false)} onNavigate={onNavigate}/>
    {video && hasWorkspace && model.productions.some(p=>p.id===video.productionId) && <VideoFullscreenModal {...video} brandId={brandId} onClose={()=>setVideo(null)}/>}
  </>;
}
