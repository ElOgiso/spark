export type SparkDevice={os:"ios"|"android"|"desktop";form:"phone"|"tablet"|"desktop";notch:boolean;standalone:boolean};
/** Classify from UA + touch + viewport; safe-area insets (CSS env) refine notch. */
export function classifySparkDevice(ua:string,maxTouch:number,width:number,height:number,safeTop=0,standalone=false):SparkDevice{
 const ios=/iPhone|iPad|iPod/.test(ua)||(/Macintosh/.test(ua)&&maxTouch>1);
 const android=/Android/.test(ua);
 const os=ios?"ios":android?"android":"desktop";
 const form=width<=600?"phone":width<=1024&&(ios||android||maxTouch>0)?"tablet":"desktop";
 return {os,form,notch:safeTop>=20||(ios&&Math.max(width,height)>=812&&form==="phone"),standalone};
}
export function readSafeAreaTop(doc:Document):number{
 const probe=doc.createElement("div");
 probe.style.cssText="position:fixed;top:0;left:0;width:0;height:env(safe-area-inset-top,0px);visibility:hidden;pointer-events:none";
 doc.body.appendChild(probe);const h=probe.getBoundingClientRect().height;probe.remove();return h;
}
