export type ResumeState={surface:"chat"|"studio"|"settings";settingsPage:string|null;draft:string;scrollTop:number;atBottom:boolean;sessionId?:string|null;updatedAt:number};
const key=(scope:string)=>"spark_resume:"+scope;
export function loadResume(scope:string):ResumeState|null{try{const r=JSON.parse(localStorage.getItem(key(scope))||"null");return r&&typeof r.draft==="string"?r:null;}catch{return null;}}
export function saveResume(scope:string,patch:Partial<ResumeState>){try{const cur=loadResume(scope)||{surface:"chat",settingsPage:null,draft:"",scrollTop:0,atBottom:true,updatedAt:0};localStorage.setItem(key(scope),JSON.stringify({...cur,...patch,updatedAt:Date.now()}));}catch{}}
export function hasStoredSupabaseSession(){try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i)||"";if(/^sb-.*-auth-token$/.test(k)&&localStorage.getItem(k))return true;}}catch{}return false;}
export function loadAuthSnapshot<T>():T|null{try{return JSON.parse(localStorage.getItem("spark_auth_snapshot")||"null");}catch{return null;}}
export function saveAuthSnapshot(v:unknown){try{localStorage.setItem("spark_auth_snapshot",JSON.stringify(v));}catch{}}
export function clearAuthSnapshot(){try{localStorage.removeItem("spark_auth_snapshot");}catch{}}
