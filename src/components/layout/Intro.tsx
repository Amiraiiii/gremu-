/**
 * First-visit splash: the GREMU logo reveals, a thin progress line fills, then the screen lifts
 * away (~1.4 s in total). Pure CSS — shown only when the boot script in <head> adds
 * `intro-on` to <html> (first page of the tab session, motion allowed, JS running). Without JS
 * it never appears, so it can't block the page.
 */
export function Intro() {
  return (
    <div className="intro" aria-hidden="true">
      <div className="intro-inner">
        {/* eslint-disable-next-line @next/next/no-img-element -- tiny static brand asset, must paint instantly */}
        <img src="/brand/gremu-logo.png" alt="" width={1097} height={266} className="intro-logo" fetchPriority="high" decoding="sync" />
        <span className="intro-bar">
          <span />
        </span>
      </div>
    </div>
  );
}

/**
 * Boot script (inline in <head>, runs before paint):
 *  - marks motion-capable pages for scroll reveals (`js-motion`, removed after 2.5 s as a fallback);
 *  - marks a Telegram Mini App launch (`in-tg`, from the #tgWebAppData hash; remembered for the session);
 *  - plays the intro once per tab session (never inside Telegram) and tells page entrances to wait for it
 *    (`window.__gremuIntroDelay`, seconds).
 */
export const bootScript = `(function(){try{
var d=document.documentElement,reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
if(!reduce){d.classList.add('js-motion');setTimeout(function(){d.classList.remove('js-motion')},2500);}
var seen=false,tgApp=location.hash.indexOf('tgWebAppData')>-1;try{seen=sessionStorage.getItem('gremu-intro')==='1';sessionStorage.setItem('gremu-intro','1');if(tgApp)sessionStorage.setItem('gremu-tg','1');tgApp=tgApp||sessionStorage.getItem('gremu-tg')==='1';}catch(e){}
if(tgApp)d.classList.add('in-tg');
if(!reduce&&!seen&&!tgApp&&!/\\/admin(\\/|$)/.test(location.pathname)){d.classList.add('intro-on');window.__gremuIntroDelay=1.05;setTimeout(function(){d.classList.remove('intro-on')},1700);}
}catch(e){}})();`;
