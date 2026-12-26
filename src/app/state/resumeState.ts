export type VisionResume="home"|"studio"|"library"|"needs";
export const VISION_PATHS:Record<VisionResume,string>={home:"/home",studio:"/studio",library:"/library",needs:"/needs-you"};
export function visionFromPath(path:string):VisionResume|null{const b=(path||"").split("?")[0].replace(/\/$/,"")||"/";if(b==="/home")return "home";if(b==="/studio"||b==="/my-spark")return "studio";if(b==="/library")return "library";if(b==="/needs-you"||b.startsWith("/review"))return "needs";return null;}
export function pathForVision(v:VisionResume|null):string{return v?VISION_PATHS[v]:"/chat";}
// An explicit screen URL (/chat, /home, /studio, /library, /needs-you,
// legacy /my-spark, /review...) is the user's instruction for this load and
// must win over the saved resume screen; only the root (and non-screen
// paths such as auth callbacks) resume where they left off. Without this,
// opening /chat after visiting Needs You silently reopened Needs You and
// rewrote the URL, because visionFromPath("/chat") is null (chat is the
// absence of a vision screen) and fell through to the resumed vision.
export function hasExplicitScreenPath(path:string):boolean{const b=(path||"").split("?")[0].replace(/\/$/,"")||"/";return b==="/chat"||visionFromPath(b)!==null;}
export function initialVisionForPath(path:string,resumed:VisionResume|null|undefined):VisionResume|null{return hasExplicitScreenPath(path)?visionFromPath(path):resumed??null;}
export function isVisionPath(path:string):boolean{const b=(path||"").split("?")[0].replace(/\/$/,"")||"/";return ["/","/chat","/home","/my-spark","/studio","/library","/needs-you"].includes(b)||b.startsWith("/review");}
export type ResumeState={surface:"chat"|"studio"|"settings";vision?:VisionResume|null;settingsPage:string|null;draft:string;scrollTop:number;atBottom:boolean;sessionId?:string|null;updatedAt:number};
const key=(scope:string)=>"spark_resume:"+scope;
export function loadResume(scope:string):ResumeState|null{try{const r=JSON.parse(localStorage.getItem(key(scope))||"null");return r&&typeof r.draft==="string"?r:null;}catch{return null;}}
export function saveResume(scope:string,patch:Partial<ResumeState>){try{const cur=loadResume(scope)||{surface:"chat",settingsPage:null,draft:"",scrollTop:0,atBottom:true,updatedAt:0};localStorage.setItem(key(scope),JSON.stringify({...cur,...patch,updatedAt:Date.now()}));}catch{}}
export function hasStoredSupabaseSession(){try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i)||"";if(/^sb-.*-auth-token$/.test(k)&&localStorage.getItem(k))return true;}}catch{}return false;}
export function loadAuthSnapshot<T>():T|null{try{return JSON.parse(localStorage.getItem("spark_auth_snapshot")||"null");}catch{return null;}}
export function saveAuthSnapshot(v:unknown){try{localStorage.setItem("spark_auth_snapshot",JSON.stringify(v));}catch{}}
export function clearAuthSnapshot(){try{localStorage.removeItem("spark_auth_snapshot");}catch{}}
